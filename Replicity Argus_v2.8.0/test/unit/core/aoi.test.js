'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../../../app/core/lib/aoi');

// Analytic area of a WGS84 graticule cell between two latitudes over dLon degrees.
function ellipsoidZoneArea(lat1, lat2, dLon) {
  const a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), e = Math.sqrt(e2), b = a * (1 - f);
  const Z = p => { const s = Math.sin(p * Math.PI / 180); return b * b / 2 * (s / (1 - e2 * s * s) + Math.log((1 + e * s) / (1 - e * s)) / (2 * e)); };
  return (Z(lat2) - Z(lat1)) * dLon * Math.PI / 180;
}

test('area matches the WGS84 ellipsoid for graticule cells at several latitudes', () => {
  for (const [s, n] of [[0, 1], [19.8, 19.9], [28.5, 28.7], [45, 46], [-34, -33.5], [60, 60.2]]) {
    const g = A.fromBbox({ s, w: 75, n, e: 75.3 });
    const exact = ellipsoidZoneArea(s, n, 0.3);
    assert.ok(Math.abs(A.area(g) - exact) / exact < 1e-6, `${s}..${n}: ${A.area(g)} vs ${exact}`);
  }
});

test('holes are subtracted and multipolygons add up', () => {
  const outer = A.fromBbox({ s: 19, w: 75, n: 19.1, e: 75.1 });
  const hole = A.orient({ type: 'Polygon', coordinates: [A.fromBbox({ s: 19.02, w: 75.02, n: 19.04, e: 75.04 }).coordinates[0]] }).coordinates[0];
  const withHole = A.orient({ type: 'Polygon', coordinates: [outer.coordinates[0], hole] });
  const holeArea = A.area(A.fromBbox({ s: 19.02, w: 75.02, n: 19.04, e: 75.04 }));
  assert.ok(Math.abs(A.area(withHole) - (A.area(outer) - holeArea)) < 1);
  assert.equal(A.contains(withHole, 75.03, 19.03), false, 'point in hole is outside');
  assert.equal(A.contains(withHole, 75.01, 19.01), true);
  const multi = { type: 'MultiPolygon', coordinates: [outer.coordinates, A.fromBbox({ s: 20, w: 75, n: 20.1, e: 75.1 }).coordinates] };
  assert.ok(Math.abs(A.area(multi) - A.area(outer) - A.area(A.fromBbox({ s: 20, w: 75, n: 20.1, e: 75.1 }))) < 1);
  assert.equal(A.describe(withHole).holes, 1);
  assert.equal(A.describe(multi).polygons, 2);
});

test('orientation follows the RFC 7946 right-hand rule', () => {
  const cw = { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]] };
  const o = A.orient(cw);
  let s = 0; const r = o.coordinates[0];
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  assert.ok(s > 0, 'exterior must be counter-clockwise');
  assert.deepEqual(r[0], r[r.length - 1], 'ring closed');
});

test('validation catches self-crossing, antimeridian spans and tiny areas', () => {
  assert.equal(A.validate({ type: 'Polygon', coordinates: [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]] }).ok, false);
  assert.equal(A.validate(A.fromBbox({ s: 0, w: -179, n: 1, e: 179 })).ok, false);
  assert.equal(A.validate(A.fromBbox({ s: 19, w: 75, n: 19.00001, e: 75.00001 })).ok, false);
  assert.equal(A.validate(A.fromBbox({ s: 19.835, w: 75.255, n: 19.935, e: 75.425 })).ok, true);
  assert.equal(A.validate(null).ok, false);
  assert.equal(A.validate({ type: 'Polygon', coordinates: [[[0, 0], [NaN, 1], [1, 1], [0, 0]]] }).ok, false);
});

test('raster spans reproduce a polygon mask in Web Mercator pixel space', () => {
  // 100×100 image over 0..1°, with a triangle; compare spans against per-pixel point-in-polygon.
  const tri = A.orient({ type: 'Polygon', coordinates: [[[0.1, 0.1], [0.9, 0.2], [0.4, 0.85], [0.1, 0.1]]] });
  const W = 100, H = 100;
  const toPx = (lon, lat) => [lon * W, (1 - lat) * H];
  const r = A.rasterSpans(tri, W, H, toPx);
  const arr = new Uint8Array(W * H).fill(1);
  A.maskOutside(arr, r);
  let diff = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const inside = A.contains(tri, (x + 0.5) / W, 1 - (y + 0.5) / H);
    if (inside !== (arr[y * W + x] === 1)) diff++;
  }
  assert.equal(diff, 0, 'every pixel centre agrees with point-in-polygon');
  assert.equal(A.insidePixels(r), arr.reduce((s, v) => s + v, 0));
  // stride (BGRA buffers)
  const rgba = new Uint8Array(W * H * 4).fill(7);
  A.maskOutside(rgba, r, 4, 0);
  assert.equal(rgba.filter(v => v === 7).length, A.insidePixels(r) * 4);
});

test('simplification reduces vertices but keeps the area close', () => {
  const ring = [];
  for (let i = 0; i < 2000; i++) { const t = i / 2000 * 2 * Math.PI; const rr = 0.05 * (1 + 0.02 * Math.sin(t * 40)); ring.push([75.3 + rr * Math.cos(t), 19.9 + rr * Math.sin(t)]); }
  const g = A.orient({ type: 'Polygon', coordinates: [ring] });
  const { geom, tolM } = A.simplifyTo(g, 300);
  assert.ok(A.vertexCount(geom) <= 300, `vertices ${A.vertexCount(geom)}`);
  assert.ok(tolM > 0);
  assert.ok(Math.abs(A.area(geom) - A.area(g)) / A.area(g) < 0.02);
});

test('length inside a polygon from sampled points', () => {
  const box = A.prepare(A.fromBbox({ s: 19.85, w: 75.30, n: 19.90, e: 75.35 }));
  const line = [[75.28, 19.875], [75.37, 19.875]]; // crosses the 0.05° wide box
  const r = A.lengthInside(line, box, 5);
  const expected = A.haversine([75.30, 19.875], [75.35, 19.875]);
  assert.ok(Math.abs(r.inside - expected) < 15, `${r.inside} vs ${expected}`);
});

test('legacy v0.1 projects become unmasked rectangles', () => {
  const sa = A.studyAreaOf({ bbox: { s: 1, w: 2, n: 3, e: 4 } });
  assert.equal(sa.legacy, true);
  assert.equal(sa.mask, false);
  assert.equal(sa.kind, 'rectangle');
  const sa2 = A.studyAreaOf({ bbox: { s: 1, w: 2, n: 3, e: 4 }, studyArea: { kind: 'polygon', geometry: A.fromBbox({ s: 1, w: 2, n: 2, e: 3 }) } });
  assert.equal(sa2.legacy, false);
  assert.equal(sa2.mask, true);
});

test('hash, WKT, KML and Leaflet conversions', () => {
  const g = A.fromBbox({ s: 19.8, w: 75.2, n: 19.9, e: 75.3 });
  assert.equal(A.hash(g), A.hash(JSON.parse(JSON.stringify(g))));
  assert.notEqual(A.hash(g), A.hash(A.fromBbox({ s: 19.8, w: 75.2, n: 19.9, e: 75.31 })));
  assert.match(A.toWkt(g), /^POLYGON \(\(75\.2 19\.8, /);
  assert.match(A.toKml(g, 'Area <1>'), /<name>Area &lt;1&gt;<\/name>/);
  const ll = A.toLatLngs(g);
  assert.deepEqual(ll[0][0][0], [19.8, 75.2]);
  const back = A.fromLatLngs(ll);
  assert.ok(Math.abs(A.area(back) - A.area(g)) < 1e-3);
  assert.equal(A.isRectangle(back), true);
});
