'use strict';
// Ward geometry: dissolve of adjacent polygons, exact line clipping against wards, and the non-zero winding
// raster used for analysis masks.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const APP = path.join(__dirname, '..', '..', '..', 'app', 'core', 'lib');
const aoi = require(path.join(APP, 'aoi'));
const geo = require(path.join(APP, 'geo'));
const { dissolve, PolygonIndex } = require(path.join(APP, 'geomops'));

// Square cell (i, j) of a 0.01° grid near Chh. Sambhajinagar.
const X0 = 75.30, Y0 = 19.86, D = 0.01;
const sq = (i, j, d = D) => ({ type: 'Polygon', coordinates: [[[X0 + i * D, Y0 + j * D], [X0 + i * D + d, Y0 + j * D], [X0 + i * D + d, Y0 + j * D + d], [X0 + i * D, Y0 + j * D + d], [X0 + i * D, Y0 + j * D]]] });
const areaSum = gs => gs.reduce((s, g) => s + aoi.area(g), 0);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('dissolve: two adjacent squares become one outline with the same area', () => {
  const gs = [sq(0, 0), sq(1, 0)];
  const r = dissolve(gs);
  assert.equal(r.method, 'dissolve');
  assert.equal(r.geometry.type, 'Polygon');
  assert.equal(r.geometry.coordinates.length, 1, 'no holes');
  near(aoi.area(r.geometry), areaSum(gs), 1, 'area');
  assert.ok(aoi.validate(r.geometry).ok);
});

test('dissolve: a 3 × 3 grid with the centre missing keeps the centre as a hole', () => {
  const gs = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!(i === 1 && j === 1)) gs.push(sq(i, j));
  const r = dissolve(gs);
  assert.equal(r.method, 'dissolve');
  assert.equal(r.geometry.type, 'Polygon');
  assert.equal(r.geometry.coordinates.length, 2, 'outer ring + one hole');
  near(aoi.area(r.geometry), areaSum(gs), 1, 'area');
  // The hole is outside the dissolved area; a cell centre is inside.
  assert.equal(aoi.contains(r.geometry, X0 + 1.5 * D, Y0 + 1.5 * D), false);
  assert.equal(aoi.contains(r.geometry, X0 + 0.5 * D, Y0 + 0.5 * D), true);
});

test('dissolve: squares touching at one corner stay two separate outlines', () => {
  const r = dissolve([sq(0, 0), sq(1, 1)]);
  // No shared edge at all: kept as parts.
  assert.equal(r.method, 'parts');
  // With a third square bridging them the union is one L-shaped region plus a touching corner.
  const r2 = dissolve([sq(0, 0), sq(1, 0), sq(2, 1)]);
  assert.ok(['dissolve', 'parts'].includes(r2.method));
  near(aoi.area(r2.geometry), areaSum([sq(0, 0), sq(1, 0), sq(2, 1)]), 1, 'area');
  assert.ok(aoi.validate(r2.geometry).ok);
  for (const poly of aoi.polygonsOf(r2.geometry)) assert.ok(aoi.selfIntersections(poly[0]) === 0, 'simple rings');
});

test('dissolve: separate or overlapping polygons are kept as parts', () => {
  assert.equal(dissolve([sq(0, 0), sq(3, 0)]).method, 'parts');
  const ov = [sq(0, 0), { type: 'Polygon', coordinates: [[[X0 + 0.005, Y0], [X0 + 0.015, Y0], [X0 + 0.015, Y0 + 0.01], [X0 + 0.005, Y0 + 0.01], [X0 + 0.005, Y0]]] }];
  const r = dissolve(ov);
  assert.equal(r.method, 'parts');
  assert.equal(r.geometry.type, 'MultiPolygon');
  assert.equal(dissolve([sq(0, 0)]).method, 'single');
});

test('dissolve: a shared border with an extra vertex on one side stays valid and keeps the area', () => {
  // Left square has an extra corner in the middle of its east edge; the right square does not.
  const a = { type: 'Polygon', coordinates: [[[X0, Y0], [X0 + D, Y0], [X0 + D, Y0 + D / 2], [X0 + D, Y0 + D], [X0, Y0 + D], [X0, Y0]]] };
  const r = dissolve([a, sq(1, 0)]);
  near(aoi.area(r.geometry), areaSum([a, sq(1, 0)]), 2, 'area');
  assert.ok(aoi.validate(r.geometry).ok, 'valid');
});

test('PolygonIndex.clip splits a road exactly at ward boundaries without double counting', () => {
  const wards = [{ geometry: sq(0, 0) }, { geometry: sq(1, 0) }];
  const L = geo.makeLocal(Y0 + D / 2, X0 + D);
  const ix = new PolygonIndex(wards, L);
  // A straight road from the west of ward 1 through ward 2 to beyond its east edge, at mid-latitude.
  const y = Y0 + D / 2;
  const road = [[X0 - 0.002, y], [X0 + 0.004, y], [X0 + 0.017, y], [X0 + 0.023, y]];
  const r = ix.clip(road);
  const byWard = [0, 0, 0];
  for (const run of r.runs) byWard[run.fi + 1] += run.to - run.from;
  const kx = L.fwd(y, X0 + D)[0] - L.fwd(y, X0)[0]; // metres per 0.01° of longitude here
  near(byWard[1], kx, 0.01, 'ward 1 length');
  near(byWard[2], kx, 0.01, 'ward 2 length');
  near(byWard[0], r.total - 2 * kx, 0.01, 'outside length');
  near(byWard[0] + byWard[1] + byWard[2], r.total, 1e-6, 'lengths add up to the road length');
  // Runs are contiguous in chainage.
  for (let i = 1; i < r.runs.length; i++) near(r.runs[i].from, r.runs[i - 1].to, 1e-6, 'contiguous');
  assert.equal(ix.locate(X0 + 0.5 * D, Y0 + 0.5 * D), 0);
  assert.equal(ix.locate(X0 + 1.5 * D, Y0 + 0.5 * D), 1);
  assert.equal(ix.locate(X0 + 5 * D, Y0 + 0.5 * D), -1);
});

test('PolygonIndex: overlapping wards count each metre once (first ward wins)', () => {
  const big = { geometry: { type: 'Polygon', coordinates: [[[X0, Y0], [X0 + 2 * D, Y0], [X0 + 2 * D, Y0 + D], [X0, Y0 + D], [X0, Y0]]] } };
  const ix = new PolygonIndex([big, { geometry: sq(1, 0) }], geo.makeLocal(Y0, X0));
  const r = ix.clip([[X0 + 0.001, Y0 + 0.005], [X0 + 0.019, Y0 + 0.005]]);
  assert.equal(r.runs.length, 1);
  assert.equal(r.runs[0].fi, 0);
  near(r.runs[0].to - r.runs[0].from, r.total, 1e-6, 'all in the first ward');
});

test('rasterSpans: non-zero winding gives the union of overlapping parts and keeps holes', () => {
  const W = 100, H = 100;
  const toPx = (lon, lat) => [lon, H - lat]; // 1 unit = 1 px
  const count = g => aoi.insidePixels(aoi.rasterSpans(aoi.orient(g), W, H, toPx));
  const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
  // Two overlapping 40 × 40 squares, overlap 20 × 40: union = 2400 px (even-odd would give 1600).
  assert.equal(count({ type: 'MultiPolygon', coordinates: [[rect(10, 10, 50, 50)], [rect(30, 10, 70, 50)]] }), 2400);
  // Adjacent squares sharing an edge: 40 × 80 = 3200 px, no seam.
  assert.equal(count({ type: 'MultiPolygon', coordinates: [[rect(10, 10, 50, 50)], [rect(50, 10, 90, 50)]] }), 3200);
  // A square with a 20 × 20 hole: 1600 − 400.
  assert.equal(count({ type: 'Polygon', coordinates: [rect(10, 10, 50, 50), rect(20, 20, 40, 40)] }), 1200);
});
