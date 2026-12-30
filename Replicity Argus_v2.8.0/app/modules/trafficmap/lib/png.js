'use strict';
/* PNG without Electron: reading the tiles of a map, writing what differs between two of them, and writing a whole snapshot.
   Map tiles have a table of at most 256 colours; they are compared and stored through it, so no colour changes.
   Not read: interlaced files and those with other than 8 bits per value (decode returns null; such a tile is kept as it is). */
const zlib = require('zlib');
const { promisify } = require('util');
const { crc32 } = require('../../../core/lib/zip');
const deflate = promisify(zlib.deflate), inflate = promisify(zlib.inflate);

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };      // colour type -> values per pixel

// Width and height without reading the picture; null for anything but a PNG.
function size(buf) { return buf && buf.length > 33 && SIGNATURE.equals(buf.subarray(0, 8)) ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) } : null; }

/* { width, height, idx, colours }: a number per pixel and the colour of each number as 0xRRGGBBAA.
   A picture with more than 256 colours: { width, height, px } with one colour per pixel. */
async function decode(buf) {
  if (!size(buf) || buf[24] !== 8 || !CHANNELS[buf[25]] || buf[28]) return null;
  const { width: w, height: h } = size(buf), type = buf[25], n = CHANNELS[type], parts = [];
  let table = null, alpha = null;
  for (let p = 8; p + 12 <= buf.length;) {
    const len = buf.readUInt32BE(p), name = buf.toString('latin1', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (name === 'PLTE') table = data; else if (name === 'tRNS') alpha = data; else if (name === 'IDAT') parts.push(data); else if (name === 'IEND') break;
    p += 12 + len;
  }
  const raw = await inflate(parts.length === 1 ? parts[0] : Buffer.concat(parts)), row = w * n;
  if (raw.length < (row + 1) * h || (type === 3 && !table)) return null;
  // Every line is stored as the difference to the pixels before it; the first byte says which.
  const out = Buffer.allocUnsafe(row * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)], s = y * (row + 1) + 1, d = y * row, u = d - row;
    if (f === 0) raw.copy(out, d, s, s + row);
    else for (let x = 0; x < row; x++) {
      const a = x >= n ? out[d + x - n] : 0, b = y ? out[u + x] : 0;
      let add = f === 1 ? a : f === 2 ? b : (a + b) >> 1;
      if (f === 4) { const c = y && x >= n ? out[u + x - n] : 0, q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[d + x] = raw[s + x] + add;
    }
  }
  if (type === 3) {
    const colours = new Uint32Array(table.length / 3);
    for (let i = 0; i < colours.length; i++) colours[i] = ((table[i * 3] << 24) | (table[i * 3 + 1] << 16) | (table[i * 3 + 2] << 8) | (alpha && i < alpha.length ? alpha[i] : 255)) >>> 0;
    return { width: w, height: h, idx: out, colours };
  }
  const px = new Uint32Array(w * h), grey = n < 3;
  for (let i = 0, p = 0; i < px.length; i++, p += n) px[i] = ((out[p] << 24) | (out[grey ? p : p + 1] << 16) | (out[grey ? p : p + 2] << 8) | (n === 2 ? out[p + 1] : n === 4 ? out[p + 3] : 255)) >>> 0;
  return table_(w, h, px) || { width: w, height: h, px };
}
// The same picture with a table, when it has at most 256 colours.
function table_(width, height, px) {
  const at = new Map(), idx = Buffer.allocUnsafe(px.length);
  for (let i = 0; i < px.length; i++) { let k = at.get(px[i]); if (k === undefined) { if (at.size === 256) return null; k = at.size; at.set(px[i], k); } idx[i] = k; }
  return { width, height, idx, colours: Uint32Array.from(at.keys()) };
}

function chunk(name, data) {
  const b = Buffer.allocUnsafe(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(name, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length);
  return b;
}
async function file(width, height, type, lines, extra, level) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = type;
  return Buffer.concat([SIGNATURE, chunk('IHDR', head), ...extra, chunk('IDAT', await deflate(lines, { level, memLevel: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/* What `next` shows and `base` does not, as a PNG that is transparent everywhere else; drawn over `base` it gives `next`.
   Two colours count as the same when no channel differs by more than `near` (the tables of two tiles are never quite equal).
   → { png, share } (share: part of the pixels that differ), png null when nothing differs; null when it cannot be done so. */
async function difference(base, next, near = 4) {
  if (!base || !next || !base.idx || !next.idx || base.width !== next.width || base.height !== next.height) return null;
  const { width: w, height: h } = next, nc = next.colours.length, same = new Uint8Array(256 * 256);
  const far = (a, b, s) => Math.abs(((a >>> s) & 255) - ((b >>> s) & 255)) > near;
  for (let b = 0; b < base.colours.length; b++) for (let t = 0; t < nc; t++) { const x = base.colours[b], y = next.colours[t]; if (!(far(x, y, 24) || far(x, y, 16) || far(x, y, 8) || far(x, y, 0))) same[(b << 8) | t] = 1; }
  const to = new Uint8Array(256), used = [], lines = Buffer.alloc((w + 1) * h);
  let count = 0;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0, d = y * (w + 1) + 1; x < w; x++, i++, d++) {
    const t = next.idx[i];
    if (same[(base.idx[i] << 8) | t]) continue;
    if (!to[t]) { if (used.length === 255) return null; used.push(t); to[t] = used.length; }   // number 0 is "transparent"
    lines[d] = to[t]; count++;
  }
  if (!count) return { png: null, share: 0 };
  const table = Buffer.alloc((used.length + 1) * 3), alpha = Buffer.alloc(used.length + 1);
  used.forEach((t, k) => { const c = next.colours[t]; table[k * 3 + 3] = c >>> 24; table[k * 3 + 4] = (c >>> 16) & 255; table[k * 3 + 5] = (c >>> 8) & 255; alpha[k + 1] = c & 255; });
  return { png: await file(w, h, 3, lines, [chunk('PLTE', table), chunk('tRNS', alpha)], 7), share: count / (w * h) };
}

// A whole picture from a BGRA buffer (as Electron delivers it), without transparency. About 40 % smaller than Electron's own
// file with the same pixels, because map pictures pack better as they are than as differences between neighbours.
async function encode(bgra, width, height) {
  const row = width * 3 + 1, lines = Buffer.allocUnsafe(row * height);
  for (let y = 0, p = 0; y < height; y++) { let d = y * row; lines[d++] = 0; for (let x = 0; x < width; x++, p += 4) { lines[d++] = bgra[p + 2]; lines[d++] = bgra[p + 1]; lines[d++] = bgra[p]; } }
  return file(width, height, 2, lines, [], 6);
}
module.exports = { size, decode, difference, encode };
