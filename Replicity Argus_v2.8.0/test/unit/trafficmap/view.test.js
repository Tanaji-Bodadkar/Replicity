'use strict';
// The display tiles of a snapshot: stored small, read back exactly (modules/trafficmap/lib/view.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT, APP } = require('../../support/source');
const mocks = require('../../support/mock-tiles');
const LIB = path.join(APP, 'modules', 'trafficmap', 'lib');
const view = require(path.join(LIB, 'view')), PNG = require(path.join(LIB, 'png')), L = require(path.join(LIB, 'maplevels'));

const net = mocks.loadNetwork(path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz')), draw = mocks.createRenderer(net);
// The middle of the main roads: every tile around it has traffic.
const main = net.roads.filter(r => r.rank >= 3).flatMap(r => r.geom), mid = k => main.map(p => p[k]).sort((a, b) => a - b)[main.length >> 1], tileOf = z => ({ z, x0: Math.floor(L.X(mid(1)) * 2 ** z), y0: Math.floor(L.Y(mid(0)) * 2 ** z) });
const LEVELS = [Object.assign(tileOf(15), { nx: 2, ny: 2 }), Object.assign(tileOf(14), { nx: 2, ny: 1 })];
const WHEN = new Date('2026-12-14T19:00:00'), store = new Map();
const tile = (z, x, y, when) => { const k = `${z}/${x}/${y}/${when ? when.getTime() : 0}`; if (!store.has(k)) store.set(k, draw(z, x, y, when, 2)); return store.get(k); };
const base = async (z, x, y) => tile(z, x, y, null), traffic = async (z, x, y) => tile(z, x, y, WHEN);
const temp = [], folder = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-view-')); temp.push(d); return d; };
test.after(() => { for (const d of temp) fs.rmSync(d, { recursive: true, force: true }); });
const now = dir => path.join(dir, 'base', 'view', 'now.json');
const pixels = async (under, over) => {   // what is seen when one is drawn over the other
  const a = await PNG.decode(under), out = new Uint32Array(a.width * a.height), d = over && await PNG.decode(over);
  for (let i = 0; i < out.length; i++) { const c = d ? d.colours[d.idx[i]] : 0; out[i] = d && (c & 255) ? c : a.colours[a.idx[i]]; }
  return out;
};
async function shot(dir, o = {}) {
  const b = await view.ensureBase(dir, 'mock|en', LEVELS, o.base || base), tiles = await view.fetchAll(LEVELS, o.traffic || traffic, o), file = path.join(dir, 'view.bin');
  return { b, tiles, file, info: await view.save(file, b, LEVELS, tiles) };
}

test('base map and difference together are exactly the tiles of the service, at every level', async () => {
  const dir = folder(), s = await shot(dir);
  assert.deepEqual(s.info.levels, LEVELS); assert.equal(s.info.missing, 0); assert.equal(s.info.size, 512);
  for (const l of LEVELS) {
    const all = { x0: l.x0, y0: l.y0, x1: l.x0 + l.nx - 1, y1: l.y0 + l.ny - 1 }, a = await view.read(s.b.file, l.z, all), d = await view.read(s.file, l.z, all);
    assert.equal(d.tiles.length, l.nx * l.ny);
    for (const [i, [x, y, kind, from, len]] of d.tiles.entries()) {
      const [bx, by, bk, bf, bl] = a.tiles[i]; assert.deepEqual([bx, by, bk], [x, y, view.WHOLE]); assert.equal(kind, view.OVER);
      assert.deepEqual(await pixels(a.data.subarray(bf, bf + bl), d.data.subarray(from, from + len)), await pixels(tile(l.z, x, y, WHEN)));
    }
  }
  assert.ok(s.info.bytes < s.tiles.flat().reduce((n, t) => n + t.length, 0), 'and need less space');
  // Only what is asked for, also when more is asked for than there is.
  const l = LEVELS[0], one = await view.read(s.file, l.z, { x0: l.x0 + 1, y0: l.y0 + 1, x1: l.x0 + 9, y1: l.y0 + 9 }); assert.deepEqual(one.tiles.map(t => t.slice(0, 2)), [[l.x0 + 1, l.y0 + 1]]); assert.equal(one.data.length, one.tiles[0][4]);
  assert.deepEqual((await view.read(s.file, 9, { x0: 0, y0: 0, x1: 9, y1: 9 })).tiles, []); assert.deepEqual((await view.read(s.file, l.z, { x0: 0, y0: 0, x1: 1, y1: 1 })).tiles, []);
});
test('tiles that do not arrive are left out; the others are kept', async () => {
  const dir = folder(), l = LEVELS[0], s = await shot(dir, { traffic: async (z, x, y) => { if (z === l.z && x === l.x0) throw new Error('HTTP 500'); return z === 14 ? tile(z, x, y, null) : traffic(z, x, y); } });
  assert.equal(s.info.missing, 2);
  assert.deepEqual((await view.read(s.file, 15, { x0: 0, y0: 0, x1: 1e9, y1: 1e9 })).tiles.map(t => t[2]), [view.MISSING, view.OVER, view.MISSING, view.OVER]);
  assert.deepEqual((await view.read(s.file, 14, { x0: 0, y0: 0, x1: 1e9, y1: 1e9 })).tiles.map(t => t[2]), [view.SAME, view.SAME], 'no traffic on a tile: nothing to draw');
});
test('a service that refuses is not asked again and again', async () => {
  let asked = 0; const many = [{ z: 15, x0: 0, y0: 0, nx: 20, ny: 20 }];
  const t = await view.fetchAll(many, async () => { asked++; throw new Error('HTTP 429'); }); assert.equal(view.missing(t), 400); assert.ok(asked < 30, String(asked));
  asked = 0; const late = await view.fetchAll(many, () => { asked++; return new Promise(r => setTimeout(() => r(Buffer.alloc(500)), 30)); }, { time: 100 }); assert.ok(asked < 80 && view.missing(late) > 300);
});
test('the farthest level is asked for first, and a tile that hangs holds nobody up', async () => {
  const order = [], hangs = (z, x, y) => { order.push(z); return z === 15 && x === LEVELS[0].x0 ? new Promise(() => {}) : traffic(z, x, y); };
  const t0 = Date.now(), t = await view.fetchAll(LEVELS, hangs, { time: 1500, concurrency: 2 });
  assert.deepEqual(order.slice(0, 3), [14, 14, 15]); assert.deepEqual(t.map(l => l.map(Boolean)), [[false, true, false, false], [true, true]]); assert.ok(Date.now() - t0 < 5000);
  // Worth storing is what shows the area from afar; beside the closest level the analysed picture looks nearly the same.
  assert.ok(view.enough(t)); assert.ok(!view.enough([[1, 1, 1, 1], [null, null]])); assert.ok(view.enough([[1, null]]) && !view.enough([[null, null, 1]]));
});
test('a base map that does not arrive in one go is completed with the next snapshots', async () => {
  const dir = folder(); let asked = [];
  const upTo = n => async (z, x, y) => { asked.push(`${z}/${x}/${y}`); if (asked.length > n) throw new Error('no'); return base(z, x, y); };
  await assert.rejects(view.ensureBase(dir, 'mock|en', LEVELS, upTo(3)), /3 of 6 tiles failed/); assert.ok(!view.hasBase(dir, 'mock|en', LEVELS));
  const first = asked.slice(0, 3); asked = [];
  const b = await view.ensureBase(dir, 'mock|en', LEVELS, upTo(9)); assert.equal(asked.length, 3); assert.ok(!asked.some(a => first.includes(a)), 'only what was missing'); assert.ok(view.hasBase(dir, 'mock|en', LEVELS));
  for (const l of LEVELS) { const d = await view.read(b.file, l.z, { x0: 0, y0: 0, x1: 1e9, y1: 1e9 }); for (const [x, y, kind, from, len] of d.tiles) { assert.equal(kind, view.WHOLE); assert.ok(d.data.subarray(from, from + len).equals(tile(l.z, x, y, null))); } }
});
test('the base map is shared, and renewed when it is old, incomplete or for something else', async () => {
  const dir = folder(), a = await shot(dir), change = o => fs.writeFileSync(now(dir), JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(now(dir), 'utf8')), o)));
  let asked = 0; const counted = async (...q) => { asked++; return base(...q); };
  assert.equal((await view.ensureBase(dir, 'mock|en', LEVELS, counted)).gen, a.b.gen); assert.equal(asked, 0);
  assert.notEqual((await view.ensureBase(dir, 'mock|hi', LEVELS, counted)).gen, a.b.gen, 'another language'); assert.ok(asked > 0);
  await view.ensureBase(dir, 'mock|en', LEVELS, base); change({ made: '2026-10-01T00:00:00Z' }); asked = 0; await view.ensureBase(dir, 'mock|en', LEVELS, counted); assert.equal(asked, 6, 'older than a month');
  assert.ok(fs.existsSync(a.b.file), 'the one of older snapshots stays');
  asked = 0; await view.ensureBase(dir, 'mock|en', LEVELS, async (z, x, y) => { asked++; if (z === 15) throw new Error('no'); return tile(z, x, y, null); }); assert.equal(asked, 0);
  change({ made: '2026-10-01T00:00:00Z' }); const kept = await view.ensureBase(dir, 'mock|en', LEVELS, async () => { throw new Error('no'); }); assert.ok(fs.existsSync(kept.file), 'when the service does not answer, the old one is used');
  await assert.rejects(view.ensureBase(folder(), 'mock|en', LEVELS, async () => { throw new Error('no'); }), /6 of 6 tiles failed/);
});
test('when the service has changed its map, the picture is still right and the next snapshot gets a new base map', async () => {
  const dir = folder(), other = async (z, x, y) => { const p = tile(z, x, y, WHEN), d = await PNG.decode(p), b = Buffer.alloc(512 * 512 * 4); for (let i = 0; i < d.idx.length; i++) { const c = d.colours[d.idx[i]]; b[i * 4] = 255 - ((c >>> 8) & 255); b[i * 4 + 1] = 255 - ((c >>> 16) & 255); b[i * 4 + 2] = 255 - (c >>> 24); b[i * 4 + 3] = 255; } return PNG.encode(b, 512, 512); };
  const s = await shot(dir, { traffic: other }), l = LEVELS[1], d = await view.read(s.file, l.z, { x0: 0, y0: 0, x1: 1e9, y1: 1e9 }), a = await view.read(s.b.file, l.z, { x0: 0, y0: 0, x1: 1e9, y1: 1e9 });
  for (const [i, [x, y, kind, from, len]] of d.tiles.entries()) assert.deepEqual(await (kind === view.WHOLE ? pixels(d.data.subarray(from, from + len)) : pixels(a.data.subarray(a.tiles[i][3], a.tiles[i][3] + a.tiles[i][4]), d.data.subarray(from, from + len))), await pixels(await other(l.z, x, y)));
  assert.equal(JSON.parse(fs.readFileSync(now(dir), 'utf8')).old, true);
});
test('the small picture is the part of the map that was analysed, from the level drawn for that size', async () => {
  const grid = { z: 16, x0: LEVELS[0].x0 * 2 + 1, y0: LEVELS[0].y0 * 2 + 1, nx: 2, ny: 3 }, tiles = await view.fetchAll(LEVELS, traffic);
  const p = await view.picture(grid, LEVELS, tiles, 500); assert.deepEqual([p.width, p.height], [512, 768]);
  const at = async (x, y) => { const t = await PNG.decode(tile(15, LEVELS[0].x0 + (x >> 9), LEVELS[0].y0 + (y >> 9), WHEN)); return t.colours[t.idx[(y & 511) * 512 + (x & 511)]]; };
  for (const [x, y] of [[0, 0], [511, 767], [300, 200], [256, 256], [255, 255], [17, 700]]) { const c = await at(x + 256, y + 256), i = (y * 512 + x) * 4; assert.deepEqual([...p.buf.subarray(i, i + 4)], [(c >>> 8) & 255, (c >>> 16) & 255, c >>> 24, 255], `${x},${y}`); }
  assert.equal(await view.picture(grid, LEVELS, tiles, 5000), null, 'no level is that large'); tiles[0][3] = null; assert.equal(await view.picture(grid, LEVELS, tiles, 500), null, 'a tile is missing');
});
test('a damaged file is an error, not a wrong picture', async () => {
  const f = path.join(folder(), 'x.bin'); fs.writeFileSync(f, 'something else entirely'); await assert.rejects(view.read(f, 15, { x0: 0, y0: 0, x1: 1, y1: 1 }), /no map tiles/);
});
