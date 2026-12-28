'use strict';
// Which tiles a snapshot needs to look like the map service at every zoom (modules/trafficmap/lib/maplevels.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { APP } = require('../../support/source');
const path = require('path');
const L = require(path.join(APP, 'modules', 'trafficmap', 'lib', 'maplevels'));
const geo = require(path.join(APP, 'core', 'lib', 'geo'));

const CITY = { s: 19.02, n: 19.075, w: 72.80, e: 72.91 };
const span = (l, box) => { const n = 2 ** l.z; return { w: (L.X(box.e) - L.X(box.w)) * n * 256, h: (L.Y(box.s) - L.Y(box.n)) * n * 256 }; };

test('the levels go from the project zoom to the one that shows the whole study area in a small window', () => {
  for (const [box, z] of [[CITY, 15], [CITY, 16], [{ s: 19.05, n: 19.065, w: 72.83, e: 72.85 }, 16], [{ s: 18.95, n: 19.1, w: 72.8, e: 72.95 }, 14]]) {
    const levels = L.plan(geo.gridFor(box, z), box), low = levels[levels.length - 1], fit = span(low, box), above = span(Object.assign({}, low, { z: low.z + 1 }), box);
    assert.equal(levels[0].z, z); assert.deepEqual(levels.map(l => l.z), levels.map((_, i) => z - i));
    assert.ok(fit.w <= L.SMALL.w && fit.h <= L.SMALL.h, 'it fits');
    assert.ok(low.z === z || above.w > L.SMALL.w * 0.93 || above.h > L.SMALL.h * 0.93, 'and one level closer would not');
  }
});
test('every level covers the analysed picture and fills a large window around the middle of the study area', () => {
  const grid = geo.gridFor(CITY, 15);
  for (const l of L.plan(grid, CITY)) {
    const g = 2 ** (l.z - 15), n = 2 ** l.z, cx = (L.X(CITY.w) + L.X(CITY.e)) / 2 * n, cy = (L.Y(CITY.n) + L.Y(CITY.s)) / 2 * n;
    assert.ok(l.x0 <= grid.x0 * g && l.y0 <= grid.y0 * g && l.x0 + l.nx >= (grid.x0 + grid.nx) * g && l.y0 + l.ny >= (grid.y0 + grid.ny) * g);
    assert.ok(l.x0 <= cx - L.WIDE.w / 512 && l.x0 + l.nx >= cx + L.WIDE.w / 512 && l.y0 <= cy - L.WIDE.h / 512 && l.y0 + l.ny >= cy + L.WIDE.h / 512);
  }
});
test('closer levels cover the study area alone; a level that is too large is left out', () => {
  const grid = geo.gridFor(CITY, 15), p = L.plan(grid, CITY, 2);
  assert.deepEqual(p.slice(0, 3).map(l => l.z), [17, 16, 15]);
  const one = geo.gridFor(CITY, 16); assert.deepEqual(p[1], one);
  const big = { s: 18.9, n: 19.3, w: 72.75, e: 73.1 }, g = geo.gridFor(big, 15), q = L.plan(g, big);
  assert.ok(g.nx * g.ny > L.MOST); assert.equal(q[0].z, 14); assert.ok(q.every(l => l.nx * l.ny <= L.MOST));
  assert.equal(L.count([{ nx: 3, ny: 2 }, { nx: 1, ny: 4 }]), 10);
});
test('as close as is reasonable: two levels closer, for a large study area one or none', () => {
  const near = (box, z) => { const g = geo.gridFor(box, z), l = L.best(g, box); assert.deepEqual(l, L.plan(g, box, l[0].z - z, L.SHARP)); return [l[0].z - z, L.count(l)]; };
  const small = near({ s: 26.855, n: 26.909, w: 80.868, e: 80.969 }, 15), mid = near({ s: 22.877, n: 23.009, w: 75.985, e: 76.116 }, 15), large = near({ s: 22.877, n: 23.009, w: 75.985, e: 76.116 }, 16);
  assert.deepEqual([small[0], mid[0], large[0]], [2, 1, 0]);
  for (const [, n] of [small, mid, large]) assert.ok(n <= L.SHARP, String(n));
  const big = { s: 18.5, n: 19.5, w: 72.5, e: 73.5 }, g = geo.gridFor(big, 16); assert.ok(g.nx * g.ny > L.SHARP); assert.deepEqual(L.best(g, big), L.plan(g, big), 'an area beyond that keeps only the levels that are not too large');
});
test('at the edge of the world map no tile is asked for that does not exist', () => {
  for (const box of [{ s: 84, n: 84.9, w: -179.99, e: -179.5 }, { s: -84.9, n: -84, w: 179.5, e: 179.99 }]) for (const l of L.plan(geo.gridFor(box, 10), box)) assert.ok(l.x0 >= 0 && l.y0 >= 0 && l.x0 + l.nx <= 2 ** l.z && l.y0 + l.ny <= 2 ** l.z);
});
test('the level for a size on the screen is the one drawn nearest to it', () => {
  const levels = [{ z: 15 }, { z: 14 }, { z: 13 }], at = s => L.levelAt(levels, 15, s).z;
  assert.deepEqual([4, 1, 0.75, 0.6, 0.5, 0.26, 0.25, 0.1].map(at), [15, 15, 15, 14, 14, 13, 13, 13]);
  assert.equal(L.levelAt([], 15, 1), null);
  assert.equal(L.zoomFor(CITY, 1e6, 1e6) - L.zoomFor(CITY, 5e5, 5e5), 1);
});
