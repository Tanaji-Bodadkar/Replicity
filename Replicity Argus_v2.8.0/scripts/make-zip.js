#!/usr/bin/env node
'use strict';
// Builds the ZIP that users download: dist/ARGUS-<version>.zip with the source, the setup and start scripts and
// the documents. Installed components (node_modules, .runtime), local files and the data of real studies are left out.
//   node scripts/make-zip.js
// Stops when a file of the application is missing. Uses no external program, so the result is the same on Windows
// and Linux: shell scripts are marked as executable and get LF line ends, batch files get CRLF.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { check } = require('./check-source');

const ROOT = path.join(__dirname, '..');
const VERSION = require('../app/package.json').version;
const TOP = `ARGUS-${VERSION}`;
const OUT = path.join(ROOT, 'dist', `${TOP}.zip`);

const SKIP_DIRS = new Set(['node_modules', '.runtime', '.git', '.baseline', '.claude', '.vscode', '.idea', '__pycache__']);
// Not needed by the program: data of a real study, the folder of the collector script with its .env and recordings, and
// the pictures the scheduling window was modelled on.
const SKIP_PATHS = new Set(['dist', 'lucknow', 'Mapbox_Script', 'tomtom Screenshots']);
const SKIP_FILES = /^(\.DS_Store|Thumbs\.db|desktop\.ini|argus\.env|\.env)$|\.(log|tmp|swp)$|^~\$|^\.~lock|^\.write-test-/i;
const REAL_KEY = /sk-ant-[a-z]+\d\d-[A-Za-z0-9_-]{60,}|\bAIza[A-Za-z0-9_-]{35}|\bAQ\.[A-Za-z0-9_-]{30,}|\b[pst]k\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{15,}/; // Anthropic, Google, Mapbox

function stop(msg, list = []) {
  console.error(`No ZIP was made: ${msg}`);
  for (const l of list) console.error(`  ${l}`);
  process.exit(1);
}
function collect(dir, rel = '', out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !SKIP_PATHS.has(r)) collect(path.join(dir, e.name), r, out); }
    else if (e.isFile() && !SKIP_FILES.test(e.name)) out.push(r);
  }
  return out;
}

let table = null;
function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(buf) >>> 0;
  if (!table) table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  let c = 0xFFFFFFFF;
  for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function content(file, rel) {
  const buf = fs.readFileSync(file);
  if (/\.(bat|ps1)$/i.test(rel)) return Buffer.from(buf.toString('latin1').replace(/\r?\n/g, '\r\n'), 'latin1');
  if (/\.sh$/i.test(rel)) return Buffer.from(buf.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
  return buf;
}
function writeZip(files) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const part = OUT + '.part', fd = fs.openSync(part, 'w');
  const central = [];
  let at = 0;
  const put = b => { fs.writeSync(fd, b); at += b.length; };
  for (const rel of files) {
    const file = path.join(ROOT, rel), raw = content(file, rel), packed = zlib.deflateRawSync(raw, { level: 9 });
    const store = packed.length >= raw.length, data = store ? raw : packed;
    const name = Buffer.from(`${TOP}/${rel}`), d = fs.statSync(file).mtime;
    const head = Buffer.alloc(26); // the part that the local and the central header share
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x0800, 2); head.writeUInt16LE(store ? 0 : 8, 4); // UTF-8 names
    head.writeUInt16LE((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), 6);
    head.writeUInt16LE((Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), 8);
    head.writeUInt32LE(crc32(raw), 10); head.writeUInt32LE(data.length, 14); head.writeUInt32LE(raw.length, 18); head.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14); // comment length, disk, attributes, offset of the local header
    tail.writeUInt32LE(((/\.sh$/.test(rel) ? 0o100755 : 0o100644) << 16) >>> 0, 6); tail.writeUInt32LE(at, 10);
    central.push(Buffer.concat([Buffer.from([0x50, 0x4B, 1, 2, 20, 3]), head, tail, name])); // made by: 3 = Unix, for the permissions
    put(Buffer.concat([Buffer.from([0x50, 0x4B, 3, 4]), head, name])); put(data);
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  put(dir); put(end);
  fs.closeSync(fd);
  if (at >= 2 ** 32 || files.length >= 65535) { fs.unlinkSync(part); stop('the package is too large for a plain ZIP file.'); }
  fs.renameSync(part, OUT);
  return at;
}

function main() {
  if (require('../package.json').version !== VERSION) stop(`package.json says ${require('../package.json').version}, app/package.json says ${VERSION}.`);
  const missing = check({ full: true });
  if (missing.length) stop(`${missing.length} file(s) are missing in the source.`, missing.map(m => m.file));

  const files = collect(ROOT);
  // Windows does not accept these names, and treats names that differ only in case as the same file.
  const bad = files.filter(f => /[<>:"\\|?*\u0000-\u001f]|[ .](\/|$)|(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.|\/|$)/i.test(f));
  const lower = new Map(), twins = [];
  for (const f of files) { const k = f.toLowerCase(); if (lower.has(k)) twins.push(`${lower.get(k)} and ${f}`); lower.set(k, f); }
  if (bad.length || twins.length) stop('these names do not work on Windows:', bad.concat(twins));
  const keys = files.filter(f => { const p = path.join(ROOT, f); return fs.statSync(p).size < 5e6 && REAL_KEY.test(fs.readFileSync(p, 'latin1')); });
  if (keys.length) stop('these files contain an API key:', keys);

  const size = writeZip(files);
  console.log(`${OUT}\n${files.length} files, ${(size / 2 ** 20).toFixed(1)} MB`);
  console.log(`SHA-256 ${crypto.createHash('sha256').update(fs.readFileSync(OUT)).digest('hex')}`);
}

module.exports = { collect, REAL_KEY };
if (require.main === module) main();
