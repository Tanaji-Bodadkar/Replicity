'use strict';
/* A snapshot as the map service shows it, for every zoom (maplevels.js), at double resolution so that it is sharp on every
   screen. The files, both in the format below:
     <project>/base/view/<generation>.bin        the map without traffic, all levels; shared by many snapshots
     <project>/frames/<date>/<HHMM>/view.bin     what the traffic layer shows on top of it, tile by tile
   Drawing the second over the first gives the tiles exactly as delivered. A generation never changes; after a month, or with
   other levels or another language, a new one is made, and older snapshots keep theirs.
   Format: "ARGVIEW1", length of the header (4 bytes), the header as JSON { v, size, levels: [{ z, x0, y0, nx, ny, kind, len }] },
   then the tiles row by row. kind: 0 not received, 1 nothing to draw, 2 a transparent PNG to draw over the base, 3 a whole tile. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PNG = require('./png');
const L = require('./maplevels');

const MAGIC = Buffer.from('ARGVIEW1'), MISSING = 0, SAME = 1, OVER = 2, WHOLE = 3;
const MAX_AGE = 30 * 864e5;                  // of a generation of the base map
const TIME = 90000;                          // for all display tiles of a snapshot; what has not arrived by then is left out

// ---------- the file ----------
// levels: [{ z, x0, y0, nx, ny }], tiles: for each level its tiles row by row as [kind, bytes]
async function write(file, levels, tiles) {
  const head = Buffer.from(JSON.stringify({ v: 1, size: 512, levels: levels.map((l, i) => Object.assign({}, l, { kind: tiles[i].map(t => t[0]).join(''), len: tiles[i].map(t => (t[1] ? t[1].length : 0)) })) }));
  const n = Buffer.alloc(4); n.writeUInt32LE(head.length);
  const all = Buffer.concat([MAGIC, n, head, ...tiles.flat().filter(t => t[1]).map(t => t[1])]);
  await fs.promises.writeFile(file + '.part', all);
  await fs.promises.rename(file + '.part', file);
  return all.length;
}
// Headers are kept: a time-lapse asks for the same files again and again.
const heads = new Map();
async function header(file, fh) {
  const key = `${file}|${(await fh.stat()).mtimeMs}`;
  if (heads.has(key)) return heads.get(key);
  const a = Buffer.alloc(12);
  await fh.read(a, 0, 12, 0);
  if (!MAGIC.equals(a.subarray(0, 8)) || a.readUInt32LE(8) > 5e6) throw new Error('This file has no map tiles.');
  const b = Buffer.alloc(a.readUInt32LE(8));
  await fh.read(b, 0, b.length, 12);
  const h = JSON.parse(b.toString('utf8'));
  let at = 12 + b.length;
  for (const l of h.levels) { l.at = l.len.map(n => { const p = at; at += n; return p; }); }
  heads.set(key, h);
  while (heads.size > 60) heads.delete(heads.keys().next().value);
  return h;
}
/* The tiles x0..x1, y0..y1 of a level: { tiles: [[x, y, kind, from, length]], data }. from and length point into data. */
async function read(file, z, r) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const l = (await header(file, fh)).levels.find(q => q.z === z), out = [];
    if (!l) return { tiles: [], data: Buffer.alloc(0) };
    const x0 = Math.max(r.x0, l.x0), x1 = Math.min(r.x1, l.x0 + l.nx - 1), rows = [];
    let n = 0;
    for (let y = Math.max(r.y0, l.y0); y <= Math.min(r.y1, l.y0 + l.ny - 1); y++) {
      if (x1 < x0) break;
      const a = (y - l.y0) * l.nx + x0 - l.x0, b = a + x1 - x0, from = l.at[a], len = l.at[b] + l.len[b] - from;   // a row lies in one piece
      for (let i = a; i <= b; i++) out.push([x0 + i - a, y, +l.kind[i], n + l.at[i] - from, l.len[i]]);
      rows.push([from, len, n]); n += len;
    }
    const data = Buffer.allocUnsafe(n);
    for (const [from, len, to] of rows) if (len) await fh.read(data, to, len, from);
    return { tiles: out, data };
  } finally { await fh.close(); }
}

// ---------- collecting ----------
/* get(level, x, y) → Promise of the bytes; tiles that fail or have not come in time are null. → one list per level, row by row.
   The farthest level comes first: it has few tiles and is seen at the first sight, while the closest one has the most, and
   beside it the analysed picture looks nearly the same. o: { time (ms), have (tiles of an earlier try), concurrency, onProgress } */
async function fetchAll(levels, get, o = {}) {
  const out = levels.map((l, i) => (o.have ? o.have[i].slice() : new Array(l.nx * l.ny).fill(null)));
  const jobs = levels.map((l, i) => i).sort((a, b) => levels[a].z - levels[b].z).flatMap(i => { const l = levels[i]; return out[i].map((t, k) => (t ? null : [i, k, l.x0 + k % l.nx, l.y0 + Math.floor(k / l.nx)])).filter(Boolean); });
  const end = Date.now() + (o.time || TIME);
  let next = 0, done = 0, failed = 0, timer;
  // A service that refuses the first tiles would refuse the others too: it is not asked any further.
  const work = async () => {
    while (next < jobs.length && Date.now() < end && !(failed >= 12 && failed > done / 2)) {
      const [i, k, x, y] = jobs[next++];
      try { const b = await get(levels[i].z, x, y); if (PNG.size(b) || b.length > 200) out[i][k] = b; else failed++; } catch { failed++; }
      if (++done % 8 === 0 || done === jobs.length) { if (o.onProgress) o.onProgress(done, jobs.length); }
    }
  };
  // A tile that hangs holds nobody up.
  await Promise.race([Promise.all(Array.from({ length: o.concurrency || 8 }, work)), new Promise(res => { timer = setTimeout(res, Math.max(0, end - Date.now())); })]);
  clearTimeout(timer);
  return out.map(l => l.slice());
}
const missing = tiles => tiles.flat().filter(t => !t).length;
// Worth storing: at least half of the levels beyond the closest one. tiles: as from fetchAll, the closest level first.
const enough = tiles => { const far = tiles.length > 1 ? tiles.slice(1) : tiles; return missing(far) <= far.flat().length / 2; };

const unfinished = new Map();   // folder and place → the tiles of a base map that is not complete yet; one at a time
// The base map for these levels: the present generation, or a new one. dir: the project folder; key: source and language.
function baseOf(dir, key, levels) {
  const folder = path.join(dir, 'base', 'view'), list = path.join(folder, 'now.json');
  const id = crypto.createHash('sha1').update(`${key}|${levels.map(l => [l.z, l.x0, l.y0, l.nx, l.ny].join('/')).join('|')}`).digest('hex').slice(0, 8);
  let now = null;
  try { now = JSON.parse(fs.readFileSync(list, 'utf8')); } catch { /* none yet */ }
  const file = gen => path.join(folder, gen + '.bin'), have = now && now.id === id && fs.existsSync(file(now.gen)) ? { gen: now.gen, file: file(now.gen) } : null;
  return { folder, list, id, file, have, good: !!have && !now.old && Date.now() - Date.parse(now.made) < MAX_AGE };
}
const hasBase = (dir, key, levels) => baseOf(dir, key, levels).good;
async function ensureBase(dir, key, levels, get, o = {}) {
  const { folder, list, id, file, have, good } = baseOf(dir, key, levels);
  if (good) return have;
  // What arrived in a try that was too short is kept for the next one.
  const tiles = await fetchAll(levels, get, Object.assign({}, o, { have: unfinished.get(folder + id) })), lost = missing(tiles);
  if (lost) { unfinished.clear(); unfinished.set(folder + id, tiles); } else unfinished.delete(folder + id);
  // An incomplete one is only used when there is none, and replaced with the next snapshot.
  if (lost > L.count(levels) * 0.2) { if (have) return have; throw new Error(`base map for display: ${lost} of ${L.count(levels)} tiles failed`); }
  const gen = `${new Date().toISOString().slice(0, 16).replace(/[-:]/g, '')}-${id}`;
  await fs.promises.mkdir(folder, { recursive: true });
  await write(file(gen), levels, tiles.map(t => t.map(b => (b ? [WHOLE, b] : [MISSING, null]))));
  await fs.promises.writeFile(list, JSON.stringify({ gen, id, key, made: new Date().toISOString(), old: lost > 0 }));
  return { gen, file: file(gen) };
}

// Writes the display tiles of a snapshot as differences to the base map. → { gen, size, levels, missing, bytes }
async function save(file, base, levels, tiles) {
  const out = [];
  let changed = 0, count = 0;
  for (let i = 0; i < levels.length; i++) {
    const l = levels[i], b = await read(base.file, l.z, { x0: l.x0, y0: l.y0, x1: l.x0 + l.nx - 1, y1: l.y0 + l.ny - 1 }), list = [];
    for (let k = 0; k < tiles[i].length; k++) {
      const t = tiles[i][k], [, , kind, from, len] = b.tiles[k];
      if (!t) { list.push([MISSING, null]); continue; }
      const under = kind === WHOLE ? b.data.subarray(from, from + len) : null;
      if (under && under.equals(t)) { list.push([SAME, null]); count++; continue; }
      let d = null;
      try { d = under && await PNG.difference(await PNG.decode(under), await PNG.decode(t)); } catch { /* another file format: the tile is kept whole */ }
      if (d) { changed += d.share; count++; }
      list.push(!d || (d.png && d.png.length >= t.length) ? [WHOLE, t] : d.png ? [OVER, d.png] : [SAME, null]);
    }
    out.push(list);
  }
  // When the service has changed its map, everything differs: the next snapshot gets a new base map.
  if (count && changed / count > 0.5) { const f = path.join(path.dirname(base.file), 'now.json'); try { fs.writeFileSync(f, JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(f, 'utf8')), { old: true }))); } catch { /* it is renewed by its age */ } }
  return { gen: base.gen, size: 512, levels: levels.map(l => ({ z: l.z, x0: l.x0, y0: l.y0, nx: l.nx, ny: l.ny })), missing: missing(tiles), bytes: await write(file, levels, out) };
}

/* The part of the map the analysed picture covers, from the tiles of one level, as a BGRA picture; for the small pictures
   (preview.jpg). width: the least width it needs. null when no level is that large or a tile is missing. */
async function picture(grid, levels, tiles, width) {
  const i = levels.reduce((a, l, k) => (l.z <= grid.z && grid.nx * 512 * 2 ** (l.z - grid.z) >= width * 0.98 ? k : a), -1);
  if (i < 0) return null;
  const l = levels[i], f = 512 * 2 ** (l.z - grid.z), W = Math.round(grid.nx * f), H = Math.round(grid.ny * f), ox = Math.round(grid.x0 * f) - l.x0 * 512, oy = Math.round(grid.y0 * f) - l.y0 * 512;
  const out = Buffer.allocUnsafe(W * H * 4), view = new Uint32Array(out.buffer, out.byteOffset, W * H);
  for (let ty = Math.floor(oy / 512); ty * 512 < oy + H; ty++) for (let tx = Math.floor(ox / 512); tx * 512 < ox + W; tx++) {
    const t = tx >= 0 && ty >= 0 && tx < l.nx && ty < l.ny ? await PNG.decode(tiles[i][ty * l.nx + tx]) : null;
    if (!t || t.width !== 512 || t.height !== 512) return null;
    const bgra = c => (0xFF000000 | ((c >>> 24) << 16) | (((c >>> 16) & 255) << 8) | ((c >>> 8) & 255)) >>> 0;     // in memory: B, G, R, A
    const table = t.colours && t.colours.map(bgra), px = t.idx || t.px;
    for (let y = Math.max(0, oy - ty * 512); y < Math.min(512, oy + H - ty * 512); y++) {
      const x0 = Math.max(0, ox - tx * 512), x1 = Math.min(512, ox + W - tx * 512);
      for (let x = x0, s = y * 512 + x0, d = (ty * 512 + y - oy) * W + tx * 512 + x0 - ox; x < x1; x++, s++, d++) view[d] = table ? table[px[s]] : bgra(px[s]);
    }
  }
  return { buf: out, width: W, height: H };
}
module.exports = { MISSING, SAME, OVER, WHOLE, TIME, write, read, fetchAll, missing, enough, hasBase, ensureBase, save, picture };
