'use strict';
// PNG without Electron (modules/trafficmap/lib/png.js): reading map tiles, and what differs between two of them.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const zlib = require('zlib');
const { APP } = require('../../support/source');
const PNG = require(path.join(APP, 'modules', 'trafficmap', 'lib', 'png'));
const { crc32 } = require(path.join(APP, 'core', 'lib', 'zip'));

const chunk = (name, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(name, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
// values: the bytes of the picture without filters; each line gets the filter lines[y % n]. IDAT in two pieces, as servers send it.
function make(w, h, type, values, filters, extra = [], o = {}) {
  const n = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], row = w * n, raw = Buffer.alloc((row + 1) * h);
  for (let y = 0; y < h; y++) {
    const f = filters[y % filters.length]; raw[y * (row + 1)] = f;
    for (let x = 0; x < row; x++) {
      const a = x >= n ? values[y * row + x - n] : 0, b = y ? values[(y - 1) * row + x] : 0, c = y && x >= n ? values[(y - 1) * row + x - n] : 0, p = a + b - c, d = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const pred = [0, a, b, (a + b) >> 1, d[0] <= d[1] && d[0] <= d[2] ? a : d[1] <= d[2] ? b : c][f];
      raw[y * (row + 1) + 1 + x] = values[y * row + x] - pred;
    }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = o.depth || 8; head[9] = type; head[12] = o.interlace || 0;
  const z = zlib.deflateSync(raw), half = z.length >> 1;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), ...extra, chunk('IDAT', z.subarray(0, half)), chunk('IDAT', z.subarray(half)), chunk('IEND', Buffer.alloc(0))]);
}
const rnd = (n, max, seed = 7) => { const b = Buffer.alloc(n); let s = seed; for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; b[i] = (s >> 8) % max; } return b; };
const colour = (d, i) => (d.px ? d.px[i] : d.colours[d.idx[i]]) >>> 0;

test('every kind of line and every kind of colour is read', async () => {
  const w = 23, h = 17;
  for (const type of [0, 2, 3, 4, 6]) {
    const n = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], v = rnd(w * h * n, type === 3 ? 9 : 256), table = rnd(27, 256, 3), alpha = Buffer.from([0, 128]);
    const d = await PNG.decode(make(w, h, type, v, [0, 1, 2, 3, 4], type === 3 ? [chunk('PLTE', table), chunk('tRNS', alpha)] : []));
    assert.equal(d.width, w); assert.equal(d.height, h);
    for (let i = 0; i < w * h; i++) {
      const p = i * n, c = type === 3 ? [table[v[i] * 3], table[v[i] * 3 + 1], table[v[i] * 3 + 2], v[i] < 2 ? alpha[v[i]] : 255] : type === 0 ? [v[p], v[p], v[p], 255] : type === 4 ? [v[p], v[p], v[p], v[p + 1]] : type === 2 ? [v[p], v[p + 1], v[p + 2], 255] : [v[p], v[p + 1], v[p + 2], v[p + 3]];
      assert.equal(colour(d, i), ((c[0] << 24) | (c[1] << 16) | (c[2] << 8) | c[3]) >>> 0, `type ${type}, pixel ${i}`);
    }
  }
});
test('what cannot be read is said to be so, not read wrongly', async () => {
  const v = rnd(64, 5), t = [chunk('PLTE', rnd(15, 256))];
  assert.equal(await PNG.decode(Buffer.from('<html>not a picture</html> '.repeat(4))), null); assert.equal(PNG.size(Buffer.alloc(3)), null);
  assert.equal(await PNG.decode(make(8, 8, 3, v, [0], t, { interlace: 1 })), null); assert.equal(await PNG.decode(make(8, 8, 3, v, [0], t, { depth: 4 })), null);
  assert.equal(await PNG.decode(make(8, 8, 3, v, [0])), null, 'no table of colours');
  assert.deepEqual(PNG.size(make(8, 5, 3, v, [0], t)), { width: 8, height: 5 });
  await assert.rejects(PNG.decode(Buffer.concat([make(8, 8, 3, v, [0], t).subarray(0, 90), chunk('IDAT', Buffer.from('broken')), chunk('IEND', Buffer.alloc(0))])));
});
test('the difference drawn over the first picture gives the second one', async () => {
  const w = 64, h = 64, table = rnd(256 * 3, 256, 11), a = rnd(w * h, 200, 5), b = Buffer.from(a);
  for (let i = 500; i < 900; i++) b[i] = (a[i] + 50) % 256;
  const next = Buffer.from(table); next[0] += next[0] > 250 ? -3 : 3;                        // the tables of two tiles are never quite equal
  const A = await PNG.decode(make(w, h, 3, a, [0], [chunk('PLTE', table)])), B = await PNG.decode(make(w, h, 3, b, [2], [chunk('PLTE', next)])), r = await PNG.difference(A, B), D = await PNG.decode(r.png);
  let clear = 0;
  for (let i = 0; i < w * h; i++) { const c = colour(D, i), shown = (c & 255) === 0 ? (clear++, colour(A, i)) : c, want = colour(B, i); for (const s of [24, 16, 8, 0]) assert.ok(Math.abs(((shown >>> s) & 255) - ((want >>> s) & 255)) <= 4); }
  assert.ok(clear >= w * h - 400 && r.share > 0 && r.share <= 400 / (w * h));
  assert.deepEqual(await PNG.difference(A, A), { png: null, share: 0 });
  assert.equal(await PNG.difference(A, await PNG.decode(make(8, 8, 3, rnd(64, 5), [0], [chunk('PLTE', table)]))), null, 'pictures of another size');
  // More new colours than a table can hold beside "transparent": the tile has to be kept whole.
  const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i)), grey = Buffer.from(Array.from({ length: 768 }, (_, i) => i / 3 | 0)), blue = Buffer.from(Array.from({ length: 768 }, (_, i) => (i % 3 === 2 ? 255 : 100 + (i / 3 | 0) / 2)));
  assert.equal(await PNG.difference(await PNG.decode(make(16, 16, 3, Buffer.alloc(256, 9), [0], [chunk('PLTE', grey)])), await PNG.decode(make(16, 16, 3, all, [0], [chunk('PLTE', blue)]))), null);
});
test('a whole picture is written without a change', async () => {
  const w = 37, h = 11, bgra = rnd(w * h * 4, 256, 9), d = await PNG.decode(await PNG.encode(bgra, w, h));
  for (let i = 0; i < w * h; i++) assert.equal(colour(d, i), ((bgra[i * 4 + 2] << 24) | (bgra[i * 4 + 1] << 16) | (bgra[i * 4] << 8) | 255) >>> 0);
});
