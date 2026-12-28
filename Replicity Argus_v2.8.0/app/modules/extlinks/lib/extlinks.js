'use strict';
// External link networks: a city GIS layer, a traffic-model network or a consultant's links, imported from GeoJSON,
// KML or KMZ (LineString / MultiLineString), kept with their own IDs and attributes, and crosswalked to Argus links.
//
// <project>/links/external/<setId>/
//   source.json       what was imported: file, format, ID and name fields, source and permission note, counts
//   features.json.gz  WGS84 geometry and the original attributes of every imported line
//   matches.json      the automatic crosswalk to Argus links (with the Argus network generation it was made for)
//                     and the append-only log of manual edits (reason, user, time and the match each replaced)
// A removed set is moved to links/external/.removed/, never deleted.
//
// Metrics of an external link are DERIVED: length-weighted means of the metrics of the Argus links it overlaps.
// Nothing is measured on the external geometry itself.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const J = require('../../../core/lib/jsonfile');
const BI = require('../../../core/lib/boundary-import');
const { readZip } = require('../../../core/lib/zip');
const geo = require('../../../core/lib/geo');
const LINKS = require('../../links/lib/links');

const MAX_BYTES = 128 * 1024 * 1024, MAX_FEATURES = 100000;
const ID_KEYS = /^(link_?id|linkid|id|fid|objectid|object_?id|link|link_?no|seg_?id|segment_?id|edge_?id|road_?id|uid|gid)$/i;
const NAME_KEYS = /^(name|road|road_?name|roadname|street|street_?name|label|title|rd_?name)$/i;
const SET_RE = /^X\d{2,4}$/;
const ALGO = 1;
const TOL_DEFAULT = 15;
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;

// ---------- parsing ----------
const okLonLat = p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 85.06;
function lengthOf(parts) {
  let m = 0;
  for (const p of parts) for (let i = 1; i < p.length; i++) m += geo.haversine({ lat: p[i - 1][1], lon: p[i - 1][0] }, { lat: p[i][1], lon: p[i][0] });
  return m;
}
function cleanParts(parts, conv) {
  const out = [];
  for (const raw of parts) {
    if (!Array.isArray(raw)) continue;
    const pts = [];
    for (const q of raw) {
      const p = conv(q);
      if (!okLonLat(p)) return null;                          // a bad coordinate makes the whole feature unreadable
      const r = [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6];
      if (!pts.length || pts[pts.length - 1][0] !== r[0] || pts[pts.length - 1][1] !== r[1]) pts.push(r);
    }
    if (pts.length >= 2) out.push(pts);
  }
  return out;
}
function linesGeoJSON(text) {
  let obj;
  try { obj = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new Error('Not valid JSON: ' + e.message); }
  const crs = BI.crsOf(obj);
  if (crs.startsWith('other:')) throw new Error(`The file uses the coordinate system ${crs.slice(6)}. Re-project it to WGS84 (EPSG:4326), for example with QGIS "Export → Save Features As", and import again.`);
  const conv = crs === 'mercator' ? BI.mercToLonLat : p => [+p[0], +p[1]];
  const feats = [], skipped = { points: 0, polygons: 0, other: 0, empty: 0, invalid: 0 }, warnings = [];
  if (crs === 'mercator') warnings.push('Coordinates were converted from Web Mercator (EPSG:3857) to WGS84.');
  const take = (geom, props) => {
    const lines = [];
    const walk = g => {
      if (!g) return;
      if (g.type === 'GeometryCollection') (g.geometries || []).forEach(walk);
      else if (g.type === 'LineString') lines.push(g.coordinates);
      else if (g.type === 'MultiLineString') (g.coordinates || []).forEach(c => lines.push(c));
      else if (g.type === 'Polygon' || g.type === 'MultiPolygon') skipped.polygons++;
      else if (g.type === 'Point' || g.type === 'MultiPoint') skipped.points++;
      else skipped.other++;
    };
    walk(geom);
    if (!lines.length) { if (!geom) skipped.empty++; return; }
    const parts = cleanParts(lines, conv);
    if (parts === null) { skipped.invalid++; return; }
    if (!parts.length) { skipped.empty++; return; }
    feats.push({ props: props && typeof props === 'object' ? props : {}, parts });
  };
  if (obj.type === 'FeatureCollection') (obj.features || []).forEach(f => take(f && f.geometry, f && f.properties));
  else if (obj.type === 'Feature') take(obj.geometry, obj.properties);
  else if (obj.type) take(obj, {});
  else throw new Error('No GeoJSON object found in the file.');
  return { feats, skipped, warnings };
}
function linesKML(text) {
  const doc = BI.parseXml(String(text).replace(/^﻿/, ''));
  if (!BI.descendants(doc, 'kml').length && !BI.descendants(doc, 'Placemark').length) throw new Error('No KML document found in the file.');
  const feats = [], skipped = { points: 0, polygons: 0, other: 0, empty: 0, invalid: 0 }, warnings = [];
  for (const pm of BI.descendants(doc, 'Placemark')) {
    const lines = BI.descendants(pm, 'LineString').map(BI.coordsOf).filter(l => l.length);
    if (!lines.length) {
      if (BI.descendants(pm, 'Polygon').length) skipped.polygons++;
      else if (BI.descendants(pm, 'Point').length) skipped.points++;
      else skipped.empty++;
      continue;
    }
    const parts = cleanParts(lines, p => p);
    if (parts === null) { skipped.invalid++; continue; }
    if (!parts.length) { skipped.empty++; continue; }
    const props = BI.kmlProps(pm);
    const nm = BI.kid(pm, 'name');
    if (nm && nm.text.trim() && props.name == null) props.name = nm.text.trim();
    feats.push({ props, parts });
  }
  return { feats, skipped, warnings };
}
// buf: file contents; fileName decides the format, with content sniffing as a fallback.
function parse(buf, fileName) {
  if (buf.length > MAX_BYTES) throw new Error('The file is larger than 128 MB. Clip it to the study area first.');
  const ext = String(fileName || '').toLowerCase().replace(/^.*\./, '');
  let res, format;
  if (ext === 'kmz' || (buf[0] === 0x50 && buf[1] === 0x4B)) {
    const files = readZip(buf, { maxBytes: 512 * 1024 * 1024 });
    const kml = [...files.keys()].find(n => /(^|\/)doc\.kml$/i.test(n)) || [...files.keys()].find(n => /\.kml$/i.test(n));
    if (!kml) throw new Error('The KMZ archive contains no .kml file.');
    res = linesKML(files.get(kml).toString('utf8')); format = 'KMZ';
  } else {
    const text = buf.toString('utf8');
    if (ext === 'kml' || text.replace(/^﻿/, '').trimStart().startsWith('<')) { res = linesKML(text); format = 'KML'; }
    else { res = linesGeoJSON(text); format = 'GeoJSON'; }
  }
  const s = res.skipped;
  if (!res.feats.length) {
    const found = [s.polygons && `${s.polygons} polygon${s.polygons === 1 ? '' : 's'}`, s.points && `${s.points} point${s.points === 1 ? '' : 's'}`, s.invalid && `${s.invalid} line${s.invalid === 1 ? '' : 's'} with coordinates outside WGS84`].filter(Boolean).join(', ');
    throw new Error(`No line features (LineString or MultiLineString) found in this ${format} file${found ? ` (it contains ${found})` : ''}.`);
  }
  if (res.feats.length > MAX_FEATURES) throw new Error(`The file has ${res.feats.length.toLocaleString('en-IN')} lines; at most ${MAX_FEATURES.toLocaleString('en-IN')} can be imported. Clip it to the study area first.`);
  for (const f of res.feats) f.length = lengthOf(f.parts);
  // Attribute fields: candidates for the ID (present and unique on every line) and for the name.
  const keys = [];
  const seen = new Set();
  for (const f of res.feats.slice(0, 5000)) for (const k of Object.keys(f.props)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
  const idFields = keys.filter(k => {
    const vals = new Set();
    for (const f of res.feats) { const v = f.props[k]; if (v == null || String(v).trim() === '' || typeof v === 'object') return false; vals.add(String(v).trim()); }
    return vals.size === res.feats.length;
  }).sort((a, b) => ID_KEYS.test(b) - ID_KEYS.test(a));
  const nameFields = keys.filter(k => res.feats.some(f => typeof f.props[k] === 'string' && f.props[k].trim())).sort((a, b) => NAME_KEYS.test(b) - NAME_KEYS.test(a));
  let bb = { s: 90, w: 180, n: -90, e: -180 };
  for (const f of res.feats) for (const p of f.parts) for (const [lon, lat] of p) bb = { s: Math.min(bb.s, lat), w: Math.min(bb.w, lon), n: Math.max(bb.n, lat), e: Math.max(bb.e, lon) };
  return {
    format, features: res.feats, keys, idFields, nameFields,
    idDefault: idFields.find(k => ID_KEYS.test(k)) || idFields[0] || null, nameDefault: nameFields.find(k => NAME_KEYS.test(k)) || null,
    skipped: s, warnings: res.warnings, lengthKm: r3(res.feats.reduce((a, f) => a + f.length, 0) / 1000), bbox: bb,
  };
}
// Share of the lines' length inside a bounding box (a quick "is this file for this city?" check before importing).
function shareInBbox(features, b) {
  let tot = 0, inn = 0;
  for (const f of features) for (const p of f.parts) for (let i = 1; i < p.length; i++) {
    const m = geo.haversine({ lat: p[i - 1][1], lon: p[i - 1][0] }, { lat: p[i][1], lon: p[i][0] });
    tot += m;
    const lon = (p[i - 1][0] + p[i][0]) / 2, lat = (p[i - 1][1] + p[i][1]) / 2;
    if (lat >= b.s && lat <= b.n && lon >= b.w && lon <= b.e) inn += m;
  }
  return tot ? inn / tot : 0;
}

// ---------- files ----------
const root = pdir => path.join(pdir, 'links', 'external');
const sdir = (pdir, setId) => { if (!SET_RE.test(String(setId))) throw new Error('Unknown link set'); return path.join(root(pdir), setId); };
function writeAtomic(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
function readSource(pdir, setId) { return readJson(path.join(sdir(pdir, setId), 'source.json')); }
function readFeatures(pdir, setId) {
  try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(sdir(pdir, setId), 'features.json.gz'))).toString('utf8')); } catch { return null; }
}
function readMatches(pdir, setId) { return J.read(path.join(sdir(pdir, setId), 'matches.json'), null); }
function writeMatches(pdir, setId, m) { J.write(path.join(sdir(pdir, setId), 'matches.json'), m); }
function setIds(pdir) {
  try { return fs.readdirSync(root(pdir)).filter(n => SET_RE.test(n) && fs.existsSync(path.join(root(pdir), n, 'source.json'))).sort(); } catch { return []; }
}
function nextSetId(pdir) {
  let max = 0;
  for (const d of [root(pdir), path.join(root(pdir), '.removed')]) {
    try { for (const n of fs.readdirSync(d)) { const m = /^X(\d+)/.exec(n); if (m) max = Math.max(max, +m[1]); } } catch { /* none yet */ }
  }
  return 'X' + String(max + 1).padStart(2, '0');
}

// Stores an imported file as a new set. opts: { label, idField, nameField, source (required: where the data comes
// from and the permission to use it), tolerance (m) }. Returns the source record.
function save(pdir, parsed, opts = {}, meta = {}) {
  const sourceNote = String(opts.source || '').trim();
  if (!sourceNote) throw new Error('Say where the link data comes from and that you may use it (source and permission).');
  const idField = opts.idField && parsed.keys.includes(opts.idField) ? opts.idField : null;
  const nameField = opts.nameField && parsed.keys.includes(opts.nameField) ? opts.nameField : null;
  const tol = Math.min(40, Math.max(5, +opts.tolerance || TOL_DEFAULT));
  const used = new Map();
  let dups = 0;
  const features = parsed.features.map((f, i) => {
    let id = idField ? String(f.props[idField]).trim() : String(i + 1);
    id = id.slice(0, 80) || String(i + 1);
    if (used.has(id)) { const n = used.get(id) + 1; used.set(id, n); id = `${id}~${n}`; dups++; } else used.set(id, 1);
    return { id, name: nameField && f.props[nameField] != null ? String(f.props[nameField]).slice(0, 200) : '', length: r1(f.length), parts: f.parts, props: f.props };
  });
  const setId = nextSetId(pdir);
  const dir = J.inside(pdir, 'links', 'external', setId);
  const src = {
    version: 1, id: setId, label: String(opts.label || '').trim().slice(0, 120) || (meta.fileName ? path.basename(meta.fileName).replace(/\.[^.]+$/, '') : setId),
    file: meta.fileName ? path.basename(meta.fileName) : null, format: parsed.format, importedAt: new Date().toISOString(), by: meta.by || undefined, app: meta.app || undefined,
    source: sourceNote.slice(0, 2000), idField, nameField, features: features.length, lengthKm: parsed.lengthKm, skipped: parsed.skipped,
    warnings: parsed.warnings.concat(dups ? [`${dups} duplicate ID${dups === 1 ? ' was' : 's were'} made unique by adding ~2, ~3, …`] : []), tolerance: tol,
  };
  writeAtomic(path.join(dir, 'features.json.gz'), zlib.gzipSync(JSON.stringify(features)));
  writeAtomic(path.join(dir, 'source.json'), JSON.stringify(src, null, 1));
  return src;
}
function remove(pdir, setId) {
  const from = sdir(pdir, setId);
  if (!fs.existsSync(from)) throw new Error('Unknown link set');
  const to = path.join(root(pdir), '.removed', `${setId}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  J.subfolder(path.dirname(to));
  fs.renameSync(from, to);
  return to;
}

// ---------- matching ----------
// features: as stored; links: Argus links ({ id, geom [[lat, lon]], dir }); L: local projection.
// Returns { extId: { to: [[argusId, shareOfExternalLength, overlapMetres, 'against'?]], covered } }.
function autoMatch(features, links, L, tol = TOL_DEFAULT) {
  const src = features.map(f => ({ parts: f.parts.map(p => p.map(([lon, lat]) => [lat, lon])) }));
  const ov = LINKS.overlap(src, links, L, { tol, step: 5 });
  const out = {};
  features.forEach((f, i) => {
    const r = ov[i];
    const n = Math.max(1, r.n);
    let hit = 0;
    const to = [];
    for (const [li, c] of r.hits) {
      hit += c;
      const share = c / n, m = share * f.length;
      if (share < 0.05 && m < 20) continue;                  // grazing contacts at junctions
      const l = links[li], s = r.sign.get(li) || 0;
      const against = (l.dir === 'forward' && s < 0) || (l.dir === 'backward' && s > 0);
      to.push(against ? [l.id, r3(share), r1(m), 'against'] : [l.id, r3(share), r1(m)]);
    }
    to.sort((a, b) => b[1] - a[1]);
    out[f.id] = { to, covered: r3(hit / n) };
  });
  return out;
}
const statusOf = covered => (covered >= 0.8 ? 'matched' : covered >= 0.2 ? 'partial' : 'unmatched');
// The match in force for every external link: the automatic one, or the latest manual edit.
// linkIds (optional Set): Argus link IDs of the current network; an edit naming an ID that no longer exists is stale.
function effective(m, features, linkIds) {
  const last = new Map();
  for (const e of (m && m.edits) || []) last.set(e.extId, e);
  const out = new Map();
  for (const f of features) {
    const a = (m && m.auto && m.auto[f.id]) || { to: [], covered: 0 };
    const e = last.get(f.id);
    if (e && e.action !== 'auto') {
      const to = e.action === 'none' ? [] : e.to;
      const covered = e.action === 'none' ? 0 : Math.min(1, to.reduce((s, t) => s + (t[1] || 0), 0));
      const stale = linkIds ? to.filter(t => !linkIds.has(t[0])).map(t => t[0]) : [];
      out.set(f.id, { to, covered: r3(covered), status: e.action === 'none' ? 'none' : 'manual', source: 'manual', edit: e.seq, stale });
    } else out.set(f.id, { to: a.to, covered: a.covered, status: statusOf(a.covered), source: 'auto', edit: e ? e.seq : null, stale: [] });
  }
  return out;
}
// Appends a manual edit. edit: { extId, action: 'set' | 'none' | 'auto', to: [[argusId, share, m]] (for set), reason }.
function addEdit(pdir, setId, edit, meta = {}) {
  const m = readMatches(pdir, setId);
  if (!m) throw new Error('This link set has not been matched yet');
  const feats = readFeatures(pdir, setId) || [];
  if (!feats.some(f => f.id === edit.extId)) throw new Error('Unknown external link ' + edit.extId);
  if (!['set', 'none', 'auto'].includes(edit.action)) throw new Error('Unknown edit');
  const reason = String(edit.reason || '').trim().slice(0, 1000);
  if (edit.action !== 'auto' && !reason) throw new Error('A reason is required');
  const to = edit.action === 'set' ? (edit.to || []).filter(t => Array.isArray(t) && /^LK\d{6,}$/.test(t[0])).slice(0, 200) : [];
  if (edit.action === 'set' && !to.length) throw new Error('Give at least one Argus link ID');
  const eff = effective(m, feats.filter(f => f.id === edit.extId)).get(edit.extId);
  const entry = {
    seq: (m.edits.length ? m.edits[m.edits.length - 1].seq : 0) + 1, at: new Date().toISOString(), extId: edit.extId, action: edit.action, to,
    reason, by: meta.by || undefined, generation: m.generation, app: meta.app || undefined, before: { source: eff.source, to: eff.to },
  };
  m.edits.push(entry);
  writeMatches(pdir, setId, m);
  return entry;
}
// Stores a fresh automatic match, keeping the manual edits.
function storeAuto(pdir, setId, auto, info) {
  const prev = readMatches(pdir, setId);
  const m = { version: 1, algo: ALGO, generation: info.generation, net: info.net || null, tolerance: info.tolerance, matchedAt: new Date().toISOString(), auto, edits: prev ? prev.edits : [], history: prev ? (prev.history || []) : [] };
  if (prev) m.history.push({ at: m.matchedAt, fromGeneration: prev.generation, toGeneration: info.generation });
  writeMatches(pdir, setId, m);
  return m;
}
const needsMatch = (m, generation) => !m || m.algo !== ALGO || m.generation !== generation;

// ---------- metrics ----------
// rows: link rows of linkanalytics.analyse. Length-weighted (by overlap) means of the matched Argus links that have
// valid observations; excluded links are left out and reported.
function metricsOf(eff, linkRows) {
  let w = 0, f = 0, c = 0, ix = 0, hv = 0, excludedM = 0, totalM = 0, minValid = null, best = null;
  for (const [id, share, m] of eff.to) {
    const r = linkRows.get(id);
    const wt = m != null ? m : r ? r.length : 0;
    totalM += wt;
    if (!r) continue;
    if (r.excluded) { excludedM += wt; continue; }
    if (!r.valid) continue;
    w += wt; f += wt * r.freq; c += wt * r.meanCong; ix += wt * r.index; hv += wt * r.heavyFreq;
    minValid = minValid == null ? r.valid : Math.min(minValid, r.valid);
    if (r.peakHour != null && (!best || wt > best.wt)) best = { wt, h: r.peakHour };
  }
  return {
    observedM: r1(w), matchedM: r1(totalM), excludedM: r1(excludedM),
    freq: w ? r3(f / w) : null, meanCong: w ? r3(c / w) : null, index: w ? r1(ix / w) : null, heavyFreq: w ? r3(hv / w) : null,
    minValid, peakHour: best ? best.h : null,
  };
}
function rowsOf(features, eff, linkRows) {
  return features.map(f => {
    const e = eff.get(f.id);
    return Object.assign({ id: f.id, name: f.name, length: f.length, status: e.status, source: e.source, covered: e.covered, to: e.to, edit: e.edit, stale: e.stale }, linkRows ? metricsOf(e, linkRows) : {});
  });
}
function counts(eff) {
  const c = { matched: 0, partial: 0, unmatched: 0, manual: 0, none: 0, stale: 0 };
  for (const e of eff.values()) { c[e.status]++; if (e.stale.length) c.stale++; }
  return c;
}

// ---------- exports ----------
const csvCell = v => { if (v == null) return ''; const s = String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvOf = rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
// One row per (external link, Argus link) pair; unmatched external links get one row with an empty Argus ID.
function crosswalkCsv(src, features, eff, edits) {
  const bySeq = new Map((edits || []).map(e => [e.seq, e]));
  const rows = [['set_id', 'external_id', 'external_name', 'external_length_m', 'match_status', 'match_source', 'argus_link_id', 'share_of_external_length', 'overlap_m', 'direction_note', 'edit_seq', 'edit_reason', 'edit_by', 'edit_at']];
  for (const f of features) {
    const e = eff.get(f.id), ed = e.edit ? bySeq.get(e.edit) : null;
    const tail = ed && e.source === 'manual' ? [ed.seq, ed.reason, ed.by || '', ed.at] : ['', '', '', ''];
    if (!e.to.length) rows.push([src.id, f.id, f.name, f.length, e.status, e.source, '', '', '', '', ...tail]);
    for (const t of e.to) rows.push([src.id, f.id, f.name, f.length, e.status, e.source, t[0], t[1], t[2], t[3] === 'against' ? 'drawn against the one-way direction of the Argus link' : (e.stale.includes(t[0]) ? 'Argus link no longer exists' : ''), ...tail]);
  }
  return csvOf(rows);
}
const METRIC_COLS = [['status', 'match_status'], ['source', 'match_source'], ['covered', 'matched_share'], ['matchedM', 'matched_m'], ['observedM', 'observed_m'], ['excludedM', 'excluded_m'],
  ['freq', 'congestion_frequency_derived'], ['meanCong', 'mean_congested_share_derived'], ['index', 'congestion_index_derived'], ['heavyFreq', 'heavy_frequency_derived'], ['minValid', 'min_valid_observations'], ['peakHour', 'peak_hour']];
function metricsCsv(src, rows) {
  const out = [['set_id', 'external_id', 'external_name', 'external_length_m', ...METRIC_COLS.map(c => c[1]), 'argus_link_ids']];
  for (const r of rows) out.push([src.id, r.id, r.name, r.length, ...METRIC_COLS.map(([k]) => r[k]), r.to.map(t => t[0]).join(' ')]);
  return csvOf(out);
}
function geojson(src, features, rows, meta = {}) {
  const byId = new Map(rows.map(r => [r.id, r]));
  const fs2 = features.map(f => {
    const r = byId.get(f.id) || {};
    const props = { external_id: f.id, external_name: f.name || null, external_length_m: f.length };
    for (const [k, c] of METRIC_COLS) props[c] = r[k] == null ? null : r[k];
    props.argus_link_ids = (r.to || []).map(t => t[0]).join(' ');
    for (const [k, v] of Object.entries(f.props || {})) if (!(k in props)) props['src_' + k] = v;
    const g = f.parts.length === 1 ? { type: 'LineString', coordinates: f.parts[0] } : { type: 'MultiLineString', coordinates: f.parts };
    return { type: 'Feature', id: f.id, properties: props, geometry: g };
  });
  return JSON.stringify({
    type: 'FeatureCollection',
    metadata: Object.assign({ set_id: src.id, label: src.label, file: src.file, source_and_permission: src.source, imported_at: src.importedAt,
      method: 'Metrics are derived: length-weighted means of the metrics of the Argus links each external link overlaps (excluded Argus links left out). Values come from map colours, not speeds, volumes or travel times.' }, meta),
    features: fs2,
  });
}

module.exports = { parse, shareInBbox, save, remove, setIds, readSource, readFeatures, readMatches, storeAuto, needsMatch, autoMatch, effective, addEdit, metricsOf, rowsOf, counts, statusOf, crosswalkCsv, metricsCsv, geojson, TOL_DEFAULT, ALGO };
