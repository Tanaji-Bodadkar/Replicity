#!/usr/bin/env node
'use strict';
// Downloads Electron (about 115 MB, from github.com) into the cache of its own installer, which setup.js starts next to
// unpack it. By itself that installer shows no progress, does not retry, and waits without end when the connection
// stalls. Here a broken download is continued where it stopped. Exit code 1 when the download failed.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const { ROOT } = require('./lib/env');

const TRIES = 8;          // in a row without progress
const SILENCE = 20000;    // ms without data before a connection counts as broken
const say = s => console.log(`         ${s}`);
const plain = e => (/ECONNRESET|PREMATURE_CLOSE/.test(e.code) ? 'The connection was interrupted.'
  : /ENOTFOUND|EAI_AGAIN/.test(e.code) ? 'No internet connection, or the server was not found.' : e.message || e.code);
const size = f => { try { return fs.statSync(f).size; } catch { return 0; } };

function request(url, headers, hops = 5) {
  return new Promise((resolve, reject) => {
    const req = require(url.startsWith('http:') ? 'http' : 'https').get(url, { headers, timeout: SILENCE }, res => {
      clearTimeout(timer);
      if (res.statusCode < 300 || res.statusCode >= 400 || !res.headers.location) return resolve(res);
      res.resume();
      return hops ? resolve(request(new URL(res.headers.location, url).href, headers, hops - 1)) : reject(new Error('Too many redirects.'));
    });
    const silent = () => req.destroy(new Error(`No answer from ${new URL(url).host}.`));
    const timer = setTimeout(silent, SILENCE); // until the answer begins: the timer of the socket starts again at every stage
    req.on('timeout', silent);                 // during the download
    req.on('error', e => { clearTimeout(timer); reject(e); });
  });
}
// Adds the missing rest of the file to part.
async function fetchRest(url, part) {
  const have = size(part);
  const res = await request(url, have ? { Range: `bytes=${have}-` } : {});
  if (res.statusCode === 416) { res.resume(); return; } // nothing is missing any more
  if (res.statusCode !== 200 && res.statusCode !== 206) {
    res.resume();
    throw Object.assign(new Error(`${new URL(url).host} answered with error ${res.statusCode}.`), { final: res.statusCode < 500 && ![408, 429].includes(res.statusCode) });
  }
  let done = res.statusCode === 206 ? have : 0, shown = '';
  const total = done + (+res.headers['content-length'] || 0), MB = n => Math.round(n / 1e6);
  if (process.stdout.isTTY) {
    res.on('data', b => {
      done += b.length;
      const s = `${MB(done)} of ${MB(total)} MB`;
      if (s !== shown) process.stdout.write(`\r         ${shown = s} `);
    });
  }
  try { await pipeline(res, fs.createWriteStream(part, { flags: res.statusCode === 206 ? 'a' : 'w' })); } finally { if (shown) process.stdout.write('\n'); }
  if (size(part) < total) throw new Error('The connection was closed too early.');
}

(async () => {
  const get = f => require(path.join(ROOT, 'node_modules', '@electron', 'get', 'dist', 'cjs', f));
  let url, file, want;
  try {
    const what = { artifactName: 'electron', version: `v${require(path.join(ROOT, 'node_modules', 'electron', 'package.json')).version}`, platform: process.platform, arch: process.arch };
    url = await get('artifact-utils').getArtifactRemoteURL(what); // knows ELECTRON_MIRROR
    file = new (get('Cache').Cache)(process.env.electron_config_cache).getCachePath(url, get('artifact-utils').getArtifactFileName(what));
    want = require(path.join(ROOT, 'node_modules', 'electron', 'checksums.json'))[path.basename(file)];
  } catch { return; } // another version of the installer: it downloads by itself
  if (process.env.HTTPS_PROXY || process.env.https_proxy) return; // the installer can use a proxy, this script cannot
  const good = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') === want;
  if (fs.existsSync(file)) { if (good(file)) return; fs.unlinkSync(file); }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.part`;
  say(`Downloading ${path.basename(file)} …`);
  for (let left = TRIES, before = size(part), damaged = 0; ;) {
    try {
      await fetchRest(url, part);
      if (good(part)) break;
      fs.unlinkSync(part);
      throw Object.assign(new Error('The downloaded file is damaged (wrong checksum).'), { final: ++damaged > 1 });
    } catch (e) {
      if (size(part) > before) left = TRIES;
      before = size(part);
      if (e.final || !--left) throw e;
      say(`${plain(e)} Trying again …`);
      await new Promise(r => setTimeout(r, 2000));
    }
  }
  fs.renameSync(part, file);
})().catch(e => { console.error(`         ${plain(e)}`); process.exit(1); });
