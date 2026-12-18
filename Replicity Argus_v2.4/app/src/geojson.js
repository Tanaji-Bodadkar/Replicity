'use strict';
// GeoJSON (RFC 7946) helpers: WGS84 positions [longitude, latitude] rounded to 6 decimals (~0.1 m),
// polygons with the right-hand rule (exterior counter-clockwise), flat properties with primitive values
// only (QGIS, ArcGIS Pro "JSON To Features" and GDAL map them straight to attribute fields).
const aoi = require('./aoi');

const r6 = v => Math.round(v * 1e6) / 1e6;
const pos = p => [r6(p[0]), r6(p[1])];

function cleanProps(props) {
  const out = {};
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined) continue;
    if (v === null || typeof v === 'string' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number') out[k] = Number.isFinite(v) ? v : null;
    else if (v instanceof Date) out[k] = v.toISOString();
    else out[k] = Array.isArray(v) ? v.join('; ') : JSON.stringify(v);
  }
  return out;
}
function feature(geometry, properties, id) {
  const f = { type: 'Feature' };
  if (id != null) f.id = id;
  f.properties = cleanProps(properties);
  f.geometry = geometry;
  return f;
}
const point = (lat, lon) => ({ type: 'Point', coordinates: pos([lon, lat]) });
// From the app's internal [lat, lon] arrays.
function lineFromLatLon(pts) {
  const c = [];
  for (const p of pts) { const q = pos([p[1], p[0]]); if (!c.length || c[c.length - 1][0] !== q[0] || c[c.length - 1][1] !== q[1]) c.push(q); }
  return c.length >= 2 ? { type: 'LineString', coordinates: c } : null;
}
function multiLineFromLatLon(lines) {
  const parts = lines.map(lineFromLatLon).filter(Boolean).map(g => g.coordinates);
  if (!parts.length) return null;
  return parts.length === 1 ? { type: 'LineString', coordinates: parts[0] } : { type: 'MultiLineString', coordinates: parts };
}
// Land-use rings arrive as [lat, lon] arrays; holes are not kept by the OSM processor.
function polygonFromLatLonRings(rings) {
  const polys = rings.map(r => [r.map(p => pos([p[1], p[0]]))]).filter(p => p[0].length >= 4);
  if (!polys.length) return null;
  return aoi.orient(polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys });
}

// Lines from [lon, lat] arrays: rounded, consecutive duplicates removed, degenerate parts dropped.
function cleanLine(l) {
  const c = [];
  for (const p of l) { const q = pos(p); if (!c.length || c[c.length - 1][0] !== q[0] || c[c.length - 1][1] !== q[1]) c.push(q); }
  return c.length >= 2 ? c : null;
}
function linesGeometry(parts) {
  const ok = parts.map(cleanLine).filter(Boolean);
  if (!ok.length) return null;
  return ok.length === 1 ? { type: 'LineString', coordinates: ok[0] } : { type: 'MultiLineString', coordinates: ok };
}

function bboxOf(features) {
  let w = 180, s = 90, e = -180, n = -90, any = false;
  const visit = c => {
    if (typeof c[0] === 'number') { any = true; if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; return; }
    for (const x of c) visit(x);
  };
  for (const f of features) if (f.geometry) visit(f.geometry.coordinates);
  return any ? [w, s, e, n].map(r6) : undefined;
}
function collection(features, foreign = {}) {
  const fc = { type: 'FeatureCollection' };
  Object.assign(fc, foreign);
  const bb = bboxOf(features);
  if (bb) fc.bbox = bb;
  fc.features = features;
  return fc;
}

// Strict validation against the RFC 7946 rules Argus relies on. Returns a list of problems (empty = valid).
function validate(fc) {
  const errs = [];
  if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) return ['not a FeatureCollection'];
  const posOk = p => Array.isArray(p) && p.length >= 2 && p.length <= 3 && p.every(Number.isFinite) && p[0] >= -180 && p[0] <= 180 && p[1] >= -90 && p[1] <= 90;
  const ringOk = (r, outer, where) => {
    if (r.length < 4) return errs.push(`${where}: ring with fewer than 4 positions`);
    if (r[0][0] !== r[r.length - 1][0] || r[0][1] !== r[r.length - 1][1]) errs.push(`${where}: ring not closed`);
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1];
    if (outer && a < 0) errs.push(`${where}: exterior ring is clockwise (RFC 7946 §3.1.6)`);
    if (!outer && a > 0) errs.push(`${where}: hole is counter-clockwise (RFC 7946 §3.1.6)`);
  };
  fc.features.forEach((f, i) => {
    const where = `feature ${i}`;
    if (f.type !== 'Feature') return errs.push(`${where}: type is not Feature`);
    if (f.properties != null && typeof f.properties !== 'object') errs.push(`${where}: properties must be an object or null`);
    for (const [k, v] of Object.entries(f.properties || {})) if (v !== null && typeof v === 'object') errs.push(`${where}: property ${k} is not a primitive`);
    const g = f.geometry;
    if (!g) return;
    const c = g.coordinates;
    switch (g.type) {
      case 'Point': if (!posOk(c)) errs.push(`${where}: bad Point`); break;
      case 'MultiPoint': if (!Array.isArray(c) || !c.every(posOk)) errs.push(`${where}: bad MultiPoint`); break;
      case 'LineString': if (!Array.isArray(c) || c.length < 2 || !c.every(posOk)) errs.push(`${where}: bad LineString`); break;
      case 'MultiLineString': if (!Array.isArray(c) || !c.length || !c.every(l => l.length >= 2 && l.every(posOk))) errs.push(`${where}: bad MultiLineString`); break;
      case 'Polygon': if (!c.every(r => r.every(posOk))) errs.push(`${where}: bad Polygon position`); c.forEach((r, k) => ringOk(r, k === 0, where)); break;
      case 'MultiPolygon': c.forEach(p => { if (!p.every(r => r.every(posOk))) errs.push(`${where}: bad MultiPolygon position`); p.forEach((r, k) => ringOk(r, k === 0, where)); }); break;
      default: errs.push(`${where}: unsupported geometry ${g.type}`);
    }
  });
  return errs;
}

module.exports = { feature, point, lineFromLatLon, multiLineFromLatLon, polygonFromLatLonRings, linesGeometry, collection, bboxOf, validate, cleanProps, r6, r6pos: pos };
