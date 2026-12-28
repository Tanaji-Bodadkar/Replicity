'use strict';
// Ward boundaries of a project. Every valid polygon feature of an imported KML / KMZ / GeoJSON file is kept as
// its own ward, with its name, ward number and attributes:
//   <project>/wards/wards.geojson   FeatureCollection, one Feature per ward (id = ward_id)
//   <project>/wards/meta.json       source file, import time, skipped features, combined-boundary method, hash
// A replaced ward set is moved to wards/history/<timestamp>/ (never deleted), so analyses can be traced.
// The project's study area is the dissolved union of the wards (geomops.dissolve).
const fs = require('fs');
const path = require('path');
const P = require('../../../core/lib/projects');
const J = require('../../../core/lib/jsonfile');
const aoi = require('../../../core/lib/aoi');
const geomops = require('../../../core/lib/geomops');

function wdir(id) { return path.join(P.dir(id), 'wards'); }
const cache = new Map();

function load(id) {
  const f = path.join(wdir(id), 'wards.geojson');
  let st;
  try { st = fs.statSync(f); } catch { return null; }
  const c = cache.get(id);
  if (c && c.mtime === st.mtimeMs && c.file === f) return c.data;
  const fc = P.readJSON(f);
  if (!fc || !Array.isArray(fc.features) || !fc.features.length) return null;
  const meta = P.readJSON(path.join(wdir(id), 'meta.json')) || {};
  const data = { meta, features: fc.features };
  cache.set(id, { mtime: st.mtimeMs, file: f, data });
  return data;
}

function fnv(s, h = 0x811c9dc5) {
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
function hashOf(features) {
  let h = 0x811c9dc5;
  for (const f of features) h = fnv(f.id + ':' + aoi.hash(f.geometry) + ';', h);
  return h.toString(36);
}
// Attributes as imported, limited to plain values (strings are capped, nested objects are flattened to JSON).
function cleanProps(props) {
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(props || {})) {
    if (++n > 120) break;
    const key = String(k).slice(0, 80);
    if (v == null || typeof v === 'number' || typeof v === 'boolean') out[key] = Number.isFinite(v) || typeof v !== 'number' ? v : null;
    else if (typeof v === 'string') out[key] = v.slice(0, 2000);
    else { try { out[key] = JSON.stringify(v).slice(0, 2000); } catch { /* skip */ } }
  }
  return out;
}
// Stable ward IDs: W<ward number> when every ward has a distinct number, otherwise W<order in the file>.
function assignIds(cands) {
  const nums = cands.map(c => c.number);
  const byNumber = nums.length > 0 && nums.every(n => Number.isInteger(n) && n >= 0 && n < 100000) && new Set(nums).size === nums.length;
  return { scheme: byNumber ? 'ward-number' : 'file-order', ids: cands.map((c, i) => `W${String(byNumber ? c.number : i + 1).padStart(3, '0')}`) };
}

// Moves the current ward set to wards/history/<stamp>/ with a note of why.
function archive(id, reason) {
  const d = wdir(id);
  if (!fs.existsSync(path.join(d, 'wards.geojson'))) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const h = J.inside(d, 'history', stamp);
  for (const f of ['wards.geojson', 'meta.json']) { const src = path.join(d, f); if (fs.existsSync(src)) fs.renameSync(src, path.join(h, f)); }
  P.writeJSON(path.join(h, 'archived.json'), { archivedAt: new Date().toISOString(), reason: reason || 'replaced' });
  cache.delete(id);
  return h;
}

// cands: [{ name, number, props, geometry, index }] (boundary-import candidates). source: { file, format,
// skipped, warnings }. Returns { meta, features, combined } where combined is the dissolved study area.
function build(cands, source = {}) {
  // Wards exported by Argus carry their original attributes under "attrs": unwrap them on re-import.
  cands = cands.map(c => (c.props && c.props.ward_id && c.props.attrs && typeof c.props.attrs === 'object' ? Object.assign({}, c, { props: c.props.attrs }) : c));
  const { ids, scheme } = assignIds(cands);
  const features = cands.map((c, i) => {
    const g = aoi.orient(c.geometry);
    return {
      type: 'Feature', id: ids[i],
      properties: {
        ward_id: ids[i], name: String(c.name || ids[i]).slice(0, 200), ward_no: Number.isInteger(c.number) ? c.number : null,
        area_km2: +(aoi.area(g) / 1e6).toFixed(4), source_index: c.index != null ? c.index : i, attrs: cleanProps(c.props),
      },
      geometry: g,
    };
  });
  const combined = geomops.dissolve(features.map(f => f.geometry));
  const meta = {
    version: 1, count: features.length, hash: hashOf(features), idScheme: scheme,
    source: { file: source.file || null, format: source.format || null, importedAt: new Date().toISOString() },
    skipped: source.skipped || [], skippedCounts: source.skippedCounts || null, warnings: source.warnings || [],
    combined: combined ? { method: combined.method, reason: combined.reason, parts: combined.parts, holes: combined.holes, areaKm2: +(combined.areaM2 / 1e6).toFixed(4), sumKm2: +(combined.inputAreaM2 / 1e6).toFixed(4) } : null,
    totalKm2: +(features.reduce((s, f) => s + f.properties.area_km2, 0)).toFixed(4),
  };
  return { meta, features, combined };
}
function save(id, cands, source = {}) {
  const b = build(cands, source);
  archive(id, 'replaced by a new import');
  J.subfolder(wdir(id));
  P.writeJSON(path.join(wdir(id), 'wards.geojson'), { type: 'FeatureCollection', name: 'wards', features: b.features });
  P.writeJSON(path.join(wdir(id), 'meta.json'), b.meta);
  cache.delete(id);
  return b;
}

// A study area made of several separate parts (v0.2 merged imports) can be turned into wards: "Part 1…n".
function partsOf(project) {
  const sa = aoi.studyAreaOf(project);
  if (!sa || sa.legacy) return [];
  const polys = aoi.polygonsOf(sa.geometry);
  if (polys.length < 2) return [];
  return polys.map((poly, i) => ({ name: `Part ${i + 1}`, number: null, props: { origin: 'study-area part' }, geometry: { type: 'Polygon', coordinates: poly }, index: i }));
}

function summary(id) {
  const w = load(id);
  if (!w) return null;
  return {
    count: w.features.length, hash: w.meta.hash || hashOf(w.features), source: w.meta.source || {}, idScheme: w.meta.idScheme, skipped: w.meta.skipped || [],
    combined: w.meta.combined || null, totalKm2: w.meta.totalKm2,
    wards: w.features.map(f => ({ id: f.id, name: f.properties.name, number: f.properties.ward_no, areaKm2: f.properties.area_km2 })),
  };
}
function history(id) {
  const h = path.join(wdir(id), 'history');
  try { return fs.readdirSync(h).sort().map(s => Object.assign({ stamp: s }, P.readJSON(path.join(h, s, 'archived.json')) || {}, { count: ((P.readJSON(path.join(h, s, 'meta.json')) || {}).count) || null })); } catch { return []; }
}

module.exports = { load, save, build, archive, summary, history, partsOf, hashOf, assignIds, cleanProps, dir: wdir };
