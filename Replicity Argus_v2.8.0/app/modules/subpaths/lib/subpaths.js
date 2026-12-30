'use strict';
// Subpaths: paths between a start and an end coordinate (for example the travel-time subpaths of a traffic model),
// imported from a spreadsheet (XLSX, CSV, TSV) or typed in, routed over the project's OpenStreetMap road network
// and analysed with the road observations stored for every selected snapshot (frames/<date>/<HHMM>/obs.bin).
//
// <project>/subpaths/subpaths.json
//   { version, seq, settings: { snapRadius, prefer }, items: [...], removed: [...], imports: [...] }
//   item: { id: 'SP0001', ref: the user's subpath ID, route, name (direction / description), from, to,
//           start: { lat, lon }, end: { lat, lon }, via: [{ lat, lon }], refLengthM, source, created, updated }
//   Removed items move to "removed" with the time; nothing is erased.
//
// Routing: least-cost path over the OSM ways (one-way streets respected; turn restrictions are not modelled), from
// the road nearest the start point to the road nearest the end point. "Prefer main roads" multiplies the length of
// minor roads (residential ×1.25, unclassified ×1.1, service and unknown ×2) so that a route does not cut through
// service lanes; "Shortest" uses length only. The routed length is checked against the reference length.
//
// Measurement: every 20 m observation bin the route passes is read in each snapshot. A bin without traffic colour
// is NOT OBSERVED (never free flow). Per snapshot: observed length, length per colour class, congested share
// (slow or worse ÷ observed), severity index (same class weights as the link and ward index), coverage. A snapshot
// is valid when coverage ≥ the link coverage threshold and congested when the congested share ≥ the link
// congested-share threshold (Analysis settings). These are DERIVED from map colours: they are not travel time,
// speed or delay, which need a routing service with traffic data.

const path = require('path');
const geo = require('../../../core/lib/geo');
const obsIO = require('../../../core/lib/obs');
const LV = require('../../../core/lib/levels');
const { vertexKeys } = require('../../../core/lib/roads');
const { readTable } = require('../../../core/lib/tableread');
const { toCsv } = require('../../../core/lib/csv');
const J = require('../../../core/lib/jsonfile');

const BIN = 20;
const VERSION = 1;
const SNAP_W = 2;                // snap distance counts double against road length when choosing where to join the network
const DEFAULT_SETTINGS = { snapRadius: 50, prefer: 'main' };
const LENGTH_CHECK = [[5, 'Within 5%'], [10, 'Review (5–10%)'], [Infinity, 'Mismatch (over 10%)']];
const CLASS_NAMES = ['Not observed', 'Free flow', 'Slow', 'Heavy', 'Severe'];
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000, r6 = v => Math.round(v * 1e6) / 1e6;

// ======================================================================= storage
const fileOf = pdir => path.join(pdir, 'subpaths', 'subpaths.json');
function blank() { return { version: VERSION, seq: 0, settings: Object.assign({}, DEFAULT_SETTINGS), items: [], removed: [], imports: [] }; }
function load(pdir) {
  const s = J.read(fileOf(pdir), null);
  if (!s || typeof s !== 'object') return blank();
  const b = blank();
  return Object.assign(b, s, { settings: settingsOf(s.settings), items: Array.isArray(s.items) ? s.items : [], removed: Array.isArray(s.removed) ? s.removed : [], imports: Array.isArray(s.imports) ? s.imports : [] });
}
function save(pdir, s) {
  J.write(fileOf(pdir), Object.assign({}, s, { version: VERSION, updated: new Date().toISOString() }));
  return s;
}
function settingsOf(x) {
  const o = Object.assign({}, DEFAULT_SETTINGS, x || {});
  o.snapRadius = Math.min(200, Math.max(10, Math.round(+o.snapRadius || DEFAULT_SETTINGS.snapRadius)));
  o.prefer = o.prefer === 'shortest' ? 'shortest' : 'main';
  return o;
}
const nextId = s => { s.seq = (s.seq | 0) + 1; return 'SP' + String(s.seq).padStart(4, '0'); };
const okLat = v => Number.isFinite(v) && Math.abs(v) <= 85.06, okLon = v => Number.isFinite(v) && Math.abs(v) <= 180;
const pt = p => (p && okLat(+p.lat) && okLon(+p.lon) ? { lat: r6(+p.lat), lon: r6(+p.lon) } : null);
const txt = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));

// Validates and normalises one subpath definition (manual entry or import). Throws a readable error.
function clean(d, label = 'This subpath') {
  const start = pt(d.start), end = pt(d.end);
  if (!start) throw new Error(`${label}: the start point is not a valid latitude, longitude.`);
  if (!end) throw new Error(`${label}: the end point is not a valid latitude, longitude.`);
  if (geo.haversine(start, end) < 5) throw new Error(`${label}: the start and end points are the same place.`);
  const via = (Array.isArray(d.via) ? d.via : []).map(pt);
  if (via.some(v => !v)) throw new Error(`${label}: a via point is not a valid latitude, longitude.`);
  if (via.length > 10) throw new Error(`${label}: at most 10 via points.`);
  let refLengthM = d.refLengthM == null || d.refLengthM === '' ? null : +d.refLengthM;
  if (refLengthM != null && !(refLengthM > 0 && refLengthM < 1e6)) throw new Error(`${label}: the reference length must be a positive number of metres.`);
  return { ref: txt(d.ref, 80), route: txt(d.route), name: txt(d.name), from: txt(d.from, 120), to: txt(d.to, 120), start, end, via, refLengthM: refLengthM == null ? null : r1(refLengthM), notes: txt(d.notes, 1000) };
}
function addItem(s, d, source) {
  const c = clean(d);
  const now = new Date().toISOString();
  const it = Object.assign({ id: nextId(s) }, c, { source: source || { kind: 'manual' }, created: now, updated: now });
  if (!it.ref) it.ref = it.id;
  s.items.push(it);
  return it;
}
function updateItem(s, id, d) {
  const it = s.items.find(x => x.id === id);
  if (!it) throw new Error('This subpath no longer exists.');
  Object.assign(it, clean(Object.assign({}, it, d), it.ref || it.id), { updated: new Date().toISOString() });
  if (!it.ref) it.ref = it.id;
  return it;
}
function removeItems(s, ids, reason) {
  const set = new Set(ids), at = new Date().toISOString();
  const gone = s.items.filter(x => set.has(x.id));
  s.items = s.items.filter(x => !set.has(x.id));
  for (const g of gone) s.removed.push(Object.assign({}, g, { removedAt: at, removeReason: reason || null }));
  return gone.length;
}
function reverseOf(it) {
  return { ref: it.ref ? `${it.ref}-R` : '', route: it.route, name: it.from && it.to ? `${it.to} to ${it.from}` : (it.name ? `${it.name} (reverse)` : ''), from: it.to, to: it.from, start: it.end, end: it.start, via: (it.via || []).slice().reverse(), refLengthM: it.refLengthM, notes: '' };
}

// ======================================================================= spreadsheet import
const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[_\-./()[\]:#]+/g, ' ').replace(/\s+/g, ' ').trim();
const SIDE = { start: '(start|from|origin|orig|source|src|begin|beginning|o|a|first)', end: '(end|to|dest|destination|target|finish|d|b|last)' };
const LAT = '(lat|latitude|y)', LON = '(lon|long|lng|longitude|x)';
const ROLE_TESTS = {
  startLat: [new RegExp(`^${SIDE.start} ?(point )?${LAT}$`), new RegExp(`^${LAT} ?(1|${SIDE.start})$`), /^s ?lat$/, /^y1$/],
  startLon: [new RegExp(`^${SIDE.start} ?(point )?${LON}$`), new RegExp(`^${LON} ?(1|${SIDE.start})$`), /^s ?(lon|lng|long)$/, /^x1$/],
  endLat: [new RegExp(`^${SIDE.end} ?(point )?${LAT}$`), new RegExp(`^${LAT} ?(2|${SIDE.end})$`), /^e ?lat$/, /^y2$/],
  endLon: [new RegExp(`^${SIDE.end} ?(point )?${LON}$`), new RegExp(`^${LON} ?(2|${SIDE.end})$`), /^e ?(lon|lng|long)$/, /^x2$/],
  startXY: [/^(start|origin|source|begin|beginning) ?(point|coordinates?|coords?|lat ?lon|lat ?long|location)?$/, /^from ?(point|coordinates?|coords?|lat ?lon|lat ?long|location)$/],
  endXY: [/^(end|dest|destination|target|finish) ?(point|coordinates?|coords?|lat ?lon|lat ?long|location)?$/, /^to ?(point|coordinates?|coords?|lat ?lon|lat ?long|location)$/],
  ref: [/^subpath ?id$/, /^sub ?path$/, /^subpath ?(no|number|name|code)$/, /^(path|link|segment|section|od|pair) ?(id|no|number|code)$/, /^id$/, /^(sr|sl|s) ?no$/],
  route: [/^route( name)?$/, /^corridor( name)?$/],
  name: [/^direction$/, /^description$/, /^(subpath )?(direction|label|title)$/, /^name$/],
  from: [/^from( name| point name| location name)?$/, /^origin( name)?$/, /^start (name|point name|location)$/],
  to: [/^to( name| point name| location name)?$/, /^destination( name)?$/, /^end (name|point name|location)$/],
  length: [/^(reference |ref |model |route |path )?(length|distance|len|dist)( ?(km|kms|m|metres|meters|in km|in m))?$/],
  url: [/google ?maps|^maps? ?(link|url)$|^(url|link)$|directions/],
};
const NOT_LENGTH = /api|straight|deviation|delay|ratio|speed|snap/;
// Header labels of a header row, optionally joined with the row above (two-row headers such as "Start | Start" over
// "Latitude | Longitude").
function headerLabels(rows, h, withAbove) {
  const row = rows[h] || [], above = withAbove && h > 0 ? rows[h - 1] || [] : [];
  const n = Math.max(row.length, above.length);
  const out = [];
  for (let c = 0; c < n; c++) {
    const a = norm(above[c]), b = norm(row[c]);
    out.push(withAbove && a && a !== b ? `${a} ${b}`.trim() : b);
  }
  return out;
}
function rolesOf(labels) {
  const m = {};
  const taken = new Set();
  const order = ['startLat', 'startLon', 'endLat', 'endLon', 'ref', 'route', 'from', 'to', 'name', 'length', 'startXY', 'endXY', 'url'];
  for (const role of order) {
    let best = -1, bestRank = 99;
    labels.forEach((l, c) => {
      if (!l || taken.has(c)) return;
      if (role === 'length' && NOT_LENGTH.test(l)) return;
      const rank = ROLE_TESTS[role].findIndex(re => re.test(l));
      if (rank >= 0 && rank < bestRank) { best = c; bestRank = rank; }
    });
    if (role === 'length') {
      // Prefer a metres column when both metres and kilometres are present.
      const cands = labels.map((l, c) => [l, c]).filter(([l, c]) => l && !taken.has(c) && !NOT_LENGTH.test(l) && ROLE_TESTS.length.some(re => re.test(l)));
      const metres = cands.find(([l]) => /( m| metres| meters| in m)$/.test(l));
      if (metres) best = metres[1];
    }
    if (best >= 0) { m[role] = best; taken.add(best); }
  }
  return m;
}
const hasCoords = m => (m.startLat != null && m.startLon != null && m.endLat != null && m.endLon != null) || (m.startXY != null && m.endXY != null) || m.url != null;
// Finds the header row and the columns of every role in a sheet.
function detectSheet(rows) {
  let best = null;
  for (let h = 0; h < Math.min(rows.length, 25); h++) {
    for (const withAbove of [false, true]) {
      if (withAbove && h === 0) continue;
      const labels = headerLabels(rows, h, withAbove);
      const roles = rolesOf(labels);
      if (!hasCoords(roles)) continue;
      const score = Object.keys(roles).length + (roles.startLat != null ? 4 : 0) - (withAbove ? 0.5 : 0);
      if (!best || score > best.score) best = { headerRow: h, twoRow: withAbove, labels, roles, score };
    }
  }
  return best;
}
const numOf = v => {
  if (typeof v === 'number') return v;
  if (v == null) return NaN;
  const s = String(v).trim().replace(/[\u00a0\s]/g, '').replace(/°$/, '');
  return /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s) ? +s : NaN;
};
function coordsOfText(v) {
  if (v == null) return null;
  const m = String(v).match(/([-+]?\d{1,3}\.\d+)\s*[,; ]\s*([-+]?\d{1,3}\.\d+)/);
  return m ? { lat: +m[1], lon: +m[2] } : null;
}
function coordsOfUrl(v) {
  if (v == null) return null;
  const s = String(v);
  const dir = s.match(/\/dir\/([-+]?\d+\.\d+),\s*([-+]?\d+\.\d+)\/([-+]?\d+\.\d+),\s*([-+]?\d+\.\d+)/);
  if (dir) return [{ lat: +dir[1], lon: +dir[2] }, { lat: +dir[3], lon: +dir[4] }];
  const qs = s.match(/[?&]origin=([-+]?\d+\.\d+),\s*([-+]?\d+\.\d+).*[?&]destination=([-+]?\d+\.\d+),\s*([-+]?\d+\.\d+)/);
  return qs ? [{ lat: +qs[1], lon: +qs[2] }, { lat: +qs[3], lon: +qs[4] }] : null;
}
const inBox = (p, b) => !!b && p.lat >= b.s && p.lat <= b.n && p.lon >= b.w && p.lon <= b.e;
const idText = v => (v == null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(v)) : String(v).trim().replace(/\.0+$/, ''));

// Reads the rows of a detected sheet into subpath definitions. choice: { headerRow, twoRow, roles, lengthUnit }.
function rowsToDefs(rows, det, opts = {}) {
  const R = det.roles, bbox = opts.bbox || null;
  const defs = [], skipped = [], warnings = [];
  let unit = opts.lengthUnit || null;
  if (!unit && R.length != null) {
    const l = det.labels[R.length] || '';
    if (/\bkm\b|kms|kilomet/.test(l)) unit = 'km';
    else if (/( m| metres| meters| in m)$/.test(l)) unit = 'm';
    else {
      const vals = rows.slice(det.headerRow + 1).map(r => numOf((r || [])[R.length])).filter(Number.isFinite).sort((a, b) => a - b);
      unit = vals.length && vals[Math.floor(vals.length / 2)] > 50 ? 'm' : 'km';
      warnings.push(`The length column "${det.labels[R.length]}" has no unit; read as ${unit === 'm' ? 'metres' : 'kilometres'} from its values.`);
    }
  }
  let swapped = 0, outside = 0;
  for (let i = det.headerRow + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    if (!r.some(c => c != null && String(c).trim() !== '')) continue;
    const at = c => (c == null ? null : r[c]);
    // A repeated header row (common when tables are pasted together) is skipped silently.
    if (R.startLat != null && norm(at(R.startLat)) === det.labels[R.startLat]) continue;
    let s = null, e = null;
    if (R.startLat != null && R.startLon != null && R.endLat != null && R.endLon != null) {
      s = { lat: numOf(at(R.startLat)), lon: numOf(at(R.startLon)) };
      e = { lat: numOf(at(R.endLat)), lon: numOf(at(R.endLon)) };
    } else if (R.startXY != null && R.endXY != null) { s = coordsOfText(at(R.startXY)); e = coordsOfText(at(R.endXY)); }
    if ((!s || !e || ![s.lat, s.lon, e.lat, e.lon].every(Number.isFinite)) && R.url != null) { const u = coordsOfUrl(at(R.url)); if (u) [s, e] = u; }
    const rowNo = i + 1;
    if (!s || !e || ![s.lat, s.lon, e.lat, e.lon].every(Number.isFinite)) { skipped.push({ row: rowNo, reason: 'No start and end coordinates' }); continue; }
    // Latitude and longitude entered the wrong way round: decided by the range, or by the project area.
    const fix = p => {
      if (Math.abs(p.lat) > 90 && Math.abs(p.lon) <= 90) { swapped++; return { lat: p.lon, lon: p.lat }; }
      if (bbox && !inBox(p, bbox) && inBox({ lat: p.lon, lon: p.lat }, bbox)) { swapped++; return { lat: p.lon, lon: p.lat }; }
      return p;
    };
    s = fix(s); e = fix(e);
    if (!okLat(s.lat) || !okLon(s.lon) || !okLat(e.lat) || !okLon(e.lon)) { skipped.push({ row: rowNo, reason: 'Coordinates outside the valid range' }); continue; }
    if (geo.haversine(s, e) < 5) { skipped.push({ row: rowNo, reason: 'Start and end are the same point' }); continue; }
    if (bbox && (!inBox(s, bbox) || !inBox(e, bbox))) outside++;
    let len = R.length != null ? numOf(at(R.length)) : NaN;
    len = Number.isFinite(len) && len > 0 ? (unit === 'km' ? len * 1000 : len) : null;
    defs.push({
      row: rowNo, ref: idText(at(R.ref)), route: txt(at(R.route)), name: txt(at(R.name)), from: txt(at(R.from), 120), to: txt(at(R.to), 120),
      start: { lat: r6(s.lat), lon: r6(s.lon) }, end: { lat: r6(e.lat), lon: r6(e.lon) }, refLengthM: len == null ? null : r1(len),
    });
  }
  if (swapped) warnings.push(`${swapped} point${swapped === 1 ? ' had' : 's had'} latitude and longitude the wrong way round and ${swapped === 1 ? 'was' : 'were'} swapped.`);
  // The same subpath repeated (e.g. one row per collection time in a results file) is merged.
  const seen = new Map(), out = [];
  let merged = 0;
  for (const d of defs) {
    const key = [d.ref, d.start.lat, d.start.lon, d.end.lat, d.end.lon].join('|');
    if (seen.has(key)) { merged++; continue; }
    seen.set(key, d);
    out.push(d);
  }
  if (merged) warnings.push(`${merged} row${merged === 1 ? ' repeats' : 's repeat'} an earlier subpath (same ID and coordinates) and ${merged === 1 ? 'was' : 'were'} merged.`);
  const byRef = new Map();
  for (const d of out) if (d.ref) { const n = (byRef.get(d.ref) || 0) + 1; byRef.set(d.ref, n); if (n > 1) d.ref = `${d.ref}-${n}`; }
  const clash = [...byRef.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  if (clash.length) warnings.push(`ID${clash.length === 1 ? '' : 's'} ${clash.slice(0, 5).join(', ')} appear${clash.length === 1 ? 's' : ''} with different coordinates; the later rows got a suffix (-2, -3 …).`);
  if (outside) warnings.push(`${outside} subpath${outside === 1 ? ' has' : 's have'} a point outside the project area; ${outside === 1 ? 'it' : 'they'} can only be routed if the road network reaches it.`);
  return { defs: out, skipped, warnings, unit };
}
const ROLE_LABELS = { ref: 'Subpath ID', route: 'Route / corridor', name: 'Direction / description', from: 'From (name)', to: 'To (name)', startLat: 'Start latitude', startLon: 'Start longitude', endLat: 'End latitude', endLon: 'End longitude', startXY: 'Start (lat, lon in one cell)', endXY: 'End (lat, lon in one cell)', length: 'Reference length', url: 'Map link (…/dir/lat,lon/lat,lon)' };
// Parses a file for the import preview. choice (optional): { sheet, headerRow, twoRow, roles, lengthUnit } from the user.
function parseFile(buf, fileName, opts = {}) {
  const t = readTable(buf, fileName);
  const choice = opts.choice || {};
  const tries = t.sheets.filter(s => !s.hidden).map(s => ({ s, det: detectSheet(s.rows) }));
  let pick = choice.sheet != null ? tries.find(x => x.s.name === choice.sheet) : tries.find(x => x.det) || tries[0];
  if (!pick) pick = { s: t.sheets[0], det: null };
  let det = pick.det;
  if (choice.headerRow != null || choice.roles) {
    const h = choice.headerRow != null ? Math.max(0, Math.min(pick.s.rows.length - 1, choice.headerRow | 0)) : det ? det.headerRow : 0;
    const twoRow = choice.twoRow != null ? !!choice.twoRow : det ? det.twoRow : false;
    const labels = headerLabels(pick.s.rows, h, twoRow);
    det = { headerRow: h, twoRow, labels, roles: choice.roles ? Object.fromEntries(Object.entries(choice.roles).filter(([, c]) => c != null && c !== '' && +c >= 0).map(([k, c]) => [k, +c])) : rolesOf(labels) };
  }
  const base = { format: t.format, sheets: t.sheets.map(s => ({ name: s.name, rows: s.rows.length, hidden: !!s.hidden, usable: !!(tries.find(x => x.s === s) || {}).det })), sheet: pick.s.name, merged: pick.s.merged || 0, roleLabels: ROLE_LABELS };
  if (!det || !hasCoords(det.roles)) {
    return Object.assign(base, { ok: false, headerRow: det ? det.headerRow : 0, twoRow: det ? det.twoRow : false, columns: det ? det.labels : headerLabels(pick.s.rows, 0, false), roles: det ? det.roles : {}, defs: [], skipped: [], warnings: [],
      error: 'No start and end coordinate columns were found. The table needs start latitude, start longitude, end latitude and end longitude columns (or a cell with "lat, lon" for each, or a Google Maps directions link). Choose the columns below.' });
  }
  const r = rowsToDefs(pick.s.rows, det, { bbox: opts.bbox, lengthUnit: choice.lengthUnit });
  if (!r.defs.length) {
    return Object.assign(base, { ok: false, headerRow: det.headerRow, twoRow: det.twoRow, columns: det.labels, roles: det.roles, lengthUnit: r.unit, defs: [], skipped: r.skipped, warnings: r.warnings,
      error: `No row under header row ${det.headerRow + 1} has a valid start and end coordinate. Check the header row and the columns chosen below.` });
  }
  if (pick.s.merged && det.roles.route != null) r.warnings.unshift(`${pick.s.merged} merged cell${pick.s.merged === 1 ? ' was' : 's were'} filled with the value of the merged range (for example a route name shared by both directions).`);
  return Object.assign(base, { ok: true, headerRow: det.headerRow, twoRow: det.twoRow, columns: det.labels, roles: det.roles, lengthUnit: r.unit, defs: r.defs, skipped: r.skipped, warnings: r.warnings });
}
// Adds or updates items from parsed definitions. mode: 'update' (same ID → replace its definition), 'add' (keep
// both), 'skip' (keep the existing one).
function applyImport(s, parsed, meta = {}) {
  const mode = ['update', 'add', 'skip'].includes(meta.mode) ? meta.mode : 'update';
  let added = 0, updated = 0, kept = 0;
  const errors = [];
  for (const d of parsed.defs) {
    const source = { kind: 'import', file: meta.file || null, sheet: parsed.sheet || null, row: d.row };
    const ex = d.ref ? s.items.find(x => x.ref === d.ref) : null;
    try {
      if (ex && mode === 'skip') { kept++; continue; }
      if (ex && mode === 'update') { updateItem(s, ex.id, Object.assign({}, d, { via: ex.via })); ex.source = source; updated++; continue; }
      addItem(s, d, source); added++;
    } catch (e) { errors.push({ row: d.row, reason: e.message }); }
  }
  const rec = { at: new Date().toISOString(), file: meta.file || null, format: parsed.format, sheet: parsed.sheet, rows: parsed.defs.length + parsed.skipped.length, added, updated, kept, skipped: parsed.skipped.length + errors.length, by: meta.by || null, mode };
  s.imports.push(rec);
  return Object.assign({}, rec, { errors });
}

// ======================================================================= routing graph
function costFactor(r, prefer) {
  if (prefer === 'shortest') return 1;
  const k = r.rank;
  return k >= 2.5 ? 1 : k >= 2 ? 1.1 : k >= 0.5 ? 1.25 : 2;
}
// Graph of the OSM ways in the local projection used by the observation bins (context.js): same origin (centre
// of the project bbox), same chainage, so a position on a way maps to exactly the bin that holds its colour.
function buildGraph(net, bbox, prefer = 'main') {
  const L = geo.makeLocal((bbox.s + bbox.n) / 2, (bbox.w + bbox.e) / 2);
  const roads = net.roads || [];
  const { keys } = vertexKeys(roads);
  const idx = new Map();
  const nodeOf = k => { let i = idx.get(k); if (i == null) { i = idx.size; idx.set(k, i); } return i; };
  const R = roads.map((r, ri) => {
    const xy = r.geom.map(g => L.fwd(g[0], g[1]));
    const chain = [0];
    for (let k = 1; k < xy.length; k++) chain.push(chain[k - 1] + Math.hypot(xy[k][0] - xy[k - 1][0], xy[k][1] - xy[k - 1][1]));
    const nodes = keys[ri].map(nodeOf);
    return { ri, id: r.id, name: r.name || '', ref: r.ref || '', hw: r.hw, rank: r.rank, oneway: !!r.oneway, xy, chain, nodes, f: costFactor(r, prefer), length: chain[chain.length - 1] };
  });
  const N = idx.size;
  const deg = new Int32Array(N + 1);
  for (const r of R) for (let k = 0; k < r.nodes.length - 1; k++) { deg[r.nodes[k]]++; if (!r.oneway) deg[r.nodes[k + 1]]++; }
  const start = new Int32Array(N + 1);
  for (let i = 0; i < N; i++) start[i + 1] = start[i] + deg[i];
  const E = start[N];
  const eTo = new Int32Array(E), eRi = new Int32Array(E), eK = new Int32Array(E), eDir = new Int8Array(E), eCost = new Float64Array(E);
  const fill = start.slice(0, N);
  const add = (a, b, ri, k, dir, cost) => { const e = fill[a]++; eTo[e] = b; eRi[e] = ri; eK[e] = k; eDir[e] = dir; eCost[e] = cost; };
  for (const r of R) for (let k = 0; k < r.nodes.length - 1; k++) {
    const len = r.chain[k + 1] - r.chain[k];
    add(r.nodes[k], r.nodes[k + 1], r.ri, k, 1, len * r.f);
    if (!r.oneway) add(r.nodes[k + 1], r.nodes[k], r.ri, k, -1, len * r.f);
  }
  const nodeXY = new Float64Array(N * 2);
  for (const r of R) r.nodes.forEach((n, k) => { nodeXY[n * 2] = r.xy[k][0]; nodeXY[n * 2 + 1] = r.xy[k][1]; });
  // Segment grid for snapping (60 m cells).
  const C = 60, grid = new Map();
  R.forEach(r => {
    for (let k = 0; k < r.xy.length - 1; k++) {
      const [x1, y1] = r.xy[k], [x2, y2] = r.xy[k + 1];
      for (let gx = Math.floor(Math.min(x1, x2) / C); gx <= Math.floor(Math.max(x1, x2) / C); gx++)
        for (let gy = Math.floor(Math.min(y1, y2) / C); gy <= Math.floor(Math.max(y1, y2) / C); gy++) {
          const key = gx * 100003 + gy;
          let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(r.ri, k);
        }
    }
  });
  return { L, R, N, start, eTo, eRi, eK, eDir, eCost, nodeXY, grid, C, prefer, byId: new Map(R.map(r => [r.id, r])) };
}
// Nearest point of every road within radius metres (one candidate per road, nearest first).
function candidates(G, p, radius) {
  const [x, y] = G.L.fwd(p.lat, p.lon);
  const best = new Map();
  const g0x = Math.floor((x - radius) / G.C), g1x = Math.floor((x + radius) / G.C), g0y = Math.floor((y - radius) / G.C), g1y = Math.floor((y + radius) / G.C);
  for (let gx = g0x; gx <= g1x; gx++) for (let gy = g0y; gy <= g1y; gy++) {
    const a = G.grid.get(gx * 100003 + gy);
    if (!a) continue;
    for (let i = 0; i < a.length; i += 2) {
      const r = G.R[a[i]], k = a[i + 1];
      const [x1, y1] = r.xy[k], [x2, y2] = r.xy[k + 1];
      const vx = x2 - x1, vy = y2 - y1, L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((x - x1) * vx + (y - y1) * vy) / L2));
      const d = Math.hypot(x - (x1 + t * vx), y - (y1 + t * vy));
      if (d > radius) continue;
      const cur = best.get(r.ri);
      if (!cur || d < cur.d) best.set(r.ri, { ri: r.ri, k, t, d, chain: r.chain[k] + t * (r.chain[k + 1] - r.chain[k]) });
    }
  }
  return [...best.values()].sort((a, b) => a.d - b.d).slice(0, 8);
}
// Binary min-heap of [priority, node].
class Heap {
  constructor() { this.p = []; this.n = []; }
  get size() { return this.p.length; }
  push(pr, node) {
    const p = this.p, n = this.n;
    let i = p.length; p.push(pr); n.push(node);
    while (i > 0) { const j = (i - 1) >> 1; if (p[j] <= pr) break; p[i] = p[j]; n[i] = n[j]; i = j; }
    p[i] = pr; n[i] = node;
  }
  pop() {
    const p = this.p, n = this.n;
    const top = n[0], lp = p.pop(), ln = n.pop();
    if (p.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= p.length) break;
        if (c + 1 < p.length && p[c + 1] < p[c]) c++;
        if (p[c] >= lp) break;
        p[i] = p[c]; n[i] = n[c]; i = c;
      }
      p[i] = lp; n[i] = ln;
    }
    return top;
  }
  peek() { return this.p.length ? this.p[0] : Infinity; }
}
// One leg from point a to point b. Returns { pieces (travel order), cost, snapA, snapB } or { error }.
function leg(G, a, b, radius) {
  const ca = candidates(G, a, radius), cb = candidates(G, b, radius);
  if (!ca.length) return { error: 'start', message: `No mapped road within ${radius} m of the start point.` };
  if (!cb.length) return { error: 'end', message: `No mapped road within ${radius} m of the end point.` };
  const N = G.N;
  const g = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), srcOf = new Int32Array(N).fill(-1);
  const srcs = [];   // [node, cost, piece]
  for (const c of ca) {
    const r = G.R[c.ri];
    const fw = (r.chain[c.k + 1] - c.chain) * r.f + SNAP_W * c.d;
    srcs.push([r.nodes[c.k + 1], fw, { ri: c.ri, a: c.chain, b: r.chain[c.k + 1], dir: 1 }, c]);
    if (!r.oneway) srcs.push([r.nodes[c.k], (c.chain - r.chain[c.k]) * r.f + SNAP_W * c.d, { ri: c.ri, a: r.chain[c.k], b: c.chain, dir: -1 }, c]);
  }
  const tgt = new Map();   // node -> [cost, piece, cand]
  for (const c of cb) {
    const r = G.R[c.ri];
    const put = (node, cost, piece) => { const cur = tgt.get(node); if (!cur || cost < cur[0]) tgt.set(node, [cost, piece, c]); };
    put(r.nodes[c.k], (c.chain - r.chain[c.k]) * r.f + SNAP_W * c.d, { ri: c.ri, a: r.chain[c.k], b: c.chain, dir: 1 });
    if (!r.oneway) put(r.nodes[c.k + 1], (r.chain[c.k + 1] - c.chain) * r.f + SNAP_W * c.d, { ri: c.ri, a: c.chain, b: r.chain[c.k + 1], dir: -1 });
  }
  // Both points on the same road: the direct way along it (forward always; backward on two-way roads).
  let best = { cost: Infinity };
  for (const s of ca) for (const t of cb) {
    if (s.ri !== t.ri) continue;
    const r = G.R[s.ri];
    if (t.chain >= s.chain) { const cost = (t.chain - s.chain) * r.f + SNAP_W * (s.d + t.d); if (cost < best.cost) best = { cost, direct: { ri: s.ri, a: s.chain, b: t.chain, dir: 1 }, sa: s, sb: t }; }
    else if (!r.oneway) { const cost = (s.chain - t.chain) * r.f + SNAP_W * (s.d + t.d); if (cost < best.cost) best = { cost, direct: { ri: s.ri, a: t.chain, b: s.chain, dir: -1 }, sa: s, sb: t }; }
  }
  const [bx, by] = G.L.fwd(b.lat, b.lon);
  const h = n => Math.hypot(G.nodeXY[n * 2] - bx, G.nodeXY[n * 2 + 1] - by);
  const heap = new Heap();
  srcs.forEach(([n, cost], i) => { if (cost < g[n]) { g[n] = cost; srcOf[n] = i; prev[n] = -1; heap.push(cost + h(n), n); } });
  const done = new Uint8Array(N);
  let bestT = null;
  while (heap.size) {
    if (heap.peek() >= best.cost) break;
    const u = heap.pop();
    if (done[u]) continue;
    done[u] = 1;
    const tu = tgt.get(u);
    if (tu && g[u] + tu[0] < best.cost) { best = { cost: g[u] + tu[0] }; bestT = u; }
    for (let e = G.start[u]; e < G.start[u + 1]; e++) {
      const v = G.eTo[e], nc = g[u] + G.eCost[e];
      if (nc < g[v]) { g[v] = nc; prev[v] = e; srcOf[v] = srcOf[u]; heap.push(nc + h(v), v); }
    }
  }
  if (best.direct && bestT == null) return { pieces: [best.direct], cost: best.cost, snapA: best.sa, snapB: best.sb };
  if (bestT == null) return { error: 'path', message: 'No route between the start and end points on the mapped roads (one-way streets are respected; the network may be disconnected here).' };
  const edges = [];
  for (let u = bestT, guard = 0; prev[u] >= 0 && guard <= N; guard++) { const e = prev[u]; edges.push(e); u = nodeBefore(G, e); }
  edges.reverse();
  const src = srcs[srcOf[bestT]], t = tgt.get(bestT);
  const pieces = [src[2]];
  for (const e of edges) {
    const r = G.R[G.eRi[e]], k = G.eK[e];
    pieces.push({ ri: r.ri, a: r.chain[k], b: r.chain[k + 1], dir: G.eDir[e] });
  }
  pieces.push(t[1]);
  return { pieces: mergePieces(pieces), cost: best.cost, snapA: src[3], snapB: t[2] };
}
// The node an edge starts from (its tail).
function nodeBefore(G, e) {
  const r = G.R[G.eRi[e]], k = G.eK[e];
  return G.eDir[e] === 1 ? r.nodes[k] : r.nodes[k + 1];
}
function mergePieces(list) {
  const out = [];
  for (const p of list) {
    if (!(p.b - p.a > 1e-6)) continue;
    const q = out[out.length - 1];
    if (q && q.ri === p.ri && q.dir === p.dir && (p.dir === 1 ? Math.abs(q.b - p.a) < 1e-6 : Math.abs(p.b - q.a) < 1e-6)) {
      if (p.dir === 1) q.b = p.b; else q.a = p.a;
    } else out.push(Object.assign({}, p));
  }
  return out;
}
function pointAt(r, chain) {
  let k = 0;
  while (k < r.chain.length - 2 && r.chain[k + 1] < chain) k++;
  const seg = r.chain[k + 1] - r.chain[k] || 1;
  const t = Math.max(0, Math.min(1, (chain - r.chain[k]) / seg));
  return [r.xy[k][0] + t * (r.xy[k + 1][0] - r.xy[k][0]), r.xy[k][1] + t * (r.xy[k + 1][1] - r.xy[k][1])];
}
function pieceXY(r, p) {
  const pts = [pointAt(r, p.a)];
  for (let k = 0; k < r.chain.length; k++) if (r.chain[k] > p.a + 1e-6 && r.chain[k] < p.b - 1e-6) pts.push(r.xy[k]);
  pts.push(pointAt(r, p.b));
  return p.dir === 1 ? pts : pts.reverse();
}
// Routes one subpath (start → via … → end). Returns the route record or { ok: false, reason, message }.
function route(G, item, opts = {}) {
  const radius = opts.snapRadius || DEFAULT_SETTINGS.snapRadius;
  const pts = [item.start, ...(item.via || []), item.end];
  let pieces = [], cost = 0, snapStart = null, snapEnd = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = leg(G, pts[i], pts[i + 1], radius);
    if (l.error) {
      const which = l.error === 'start' ? (i === 0 ? 'start' : `via point ${i}`) : l.error === 'end' ? (i === pts.length - 2 ? 'end' : `via point ${i + 1}`) : null;
      return { ok: false, reason: l.error === 'path' ? 'no-path' : 'no-road', message: which ? l.message.replace(/the (start|end) point/, `the ${which}`) : l.message };
    }
    if (i === 0) snapStart = l.snapA;
    snapEnd = l.snapB;
    pieces = pieces.concat(l.pieces);
    cost += l.cost;
  }
  pieces = mergePieces(pieces);
  const geomXY = [];
  for (const p of pieces) {
    const xy = pieceXY(G.R[p.ri], p);
    for (const q of xy) { const last = geomXY[geomXY.length - 1]; if (!last || Math.hypot(last[0] - q[0], last[1] - q[1]) > 0.05) geomXY.push(q); }
  }
  const lengthM = pieces.reduce((s, p) => s + (p.b - p.a), 0);
  const onewayM = pieces.reduce((s, p) => s + (G.R[p.ri].oneway ? p.b - p.a : 0), 0);
  const names = [];
  for (const p of pieces) {
    const r = G.R[p.ri], nm = r.name || r.ref || '(unnamed ' + String(r.hw || 'road').replace(/_/g, ' ') + ')';
    const last = names[names.length - 1];
    if (last && last.name === nm) last.m += p.b - p.a; else names.push({ name: nm, m: p.b - p.a });
  }
  const straightM = geo.haversine(item.start, item.end);
  const out = {
    ok: true, lengthM: r1(lengthM), straightM: r1(straightM), detour: straightM > 0 ? r3(lengthM / straightM) : null,
    snapStartM: r1(snapStart.d), snapEndM: r1(snapEnd.d), onewayM: r1(onewayM), onewayShare: lengthM > 0 ? r3(onewayM / lengthM) : 0,
    names: names.filter(n => n.m >= 1).map(n => ({ name: n.name, m: Math.round(n.m) })),
    pieces: pieces.map(p => ({ wid: G.R[p.ri].id, ri: p.ri, a: r2(p.a), b: r2(p.b), dir: p.dir, oneway: G.R[p.ri].oneway })),
    geom: geomXY.map(([x, y]) => { const q = G.L.inv(x, y); return [r6(q.lat), r6(q.lon)]; }),
    ways: [...new Set(pieces.map(p => G.R[p.ri].id))], prefer: G.prefer, snapRadius: radius,
  };
  Object.assign(out, lengthCheck(item.refLengthM, out.lengthM));
  return out;
}
function lengthCheck(ref, len) {
  if (!(ref > 0) || !(len > 0)) return { deviationPct: null, check: ref > 0 ? null : 'No reference length' };
  const dev = 100 * (len - ref) / ref;
  return { deviationPct: r2(dev), check: LENGTH_CHECK.find(([lim]) => Math.abs(dev) <= lim)[1] };
}
// Argus links along a route (share of the route on each), from the link pieces (same chainage as the bins).
function linksAlong(rt, linksData) {
  if (!linksData || !rt.ok) return [];
  const byWay = new Map();
  for (const l of linksData.links) for (const p of l.pieces || []) { let a = byWay.get(p.wid); if (!a) byWay.set(p.wid, a = []); a.push([l.id, Math.min(p.a, p.b), Math.max(p.a, p.b)]); }
  const acc = new Map();
  for (const p of rt.pieces) for (const [id, a, b] of byWay.get(p.wid) || []) {
    const o = Math.min(b, p.b) - Math.max(a, p.a);
    if (o > 0.5) acc.set(id, (acc.get(id) || 0) + o);
  }
  return [...acc.entries()].map(([id, m]) => [id, Math.round(m)]).sort((x, y) => y[1] - x[1]);
}

// ======================================================================= measurement
// Cells of a route: the pieces cut at the 20 m bin boundaries, in travel order: [pieceIndex, bin, fromM, toM].
function cellsOf(rt) {
  const cells = [];
  let pos = 0;
  rt.pieces.forEach((p, pi) => {
    const list = [];
    let a = p.a;
    while (a < p.b - 1e-6) {
      const bi = Math.floor(a / BIN + 1e-9);
      const e = Math.min(p.b, (bi + 1) * BIN);
      list.push([bi, e - a]);
      a = e;
    }
    if (p.dir === -1) list.reverse();
    for (const [bi, len] of list) { cells.push([pi, bi, pos, pos + len]); pos += len; }
  });
  return cells;
}
// One snapshot: length by class (index 0 = not observed) and the class of every cell.
function measure(rt, cells, ways, weights) {
  const len = [0, 0, 0, 0, 0];
  const cls = new Uint8Array(cells.length);
  let run = 0, longest = 0;
  cells.forEach(([pi, bi, a, b], i) => {
    const bins = ways ? ways.get(rt.pieces[pi].wid) : null;
    const c = bins && bi < bins.length ? Math.min(4, bins[bi]) : 0;
    cls[i] = c;
    len[c] += b - a;
    if (c >= 2) { run += b - a; if (run > longest) longest = run; } else run = 0;
  });
  const total = len.reduce((s, v) => s + v, 0);
  const observed = total - len[0];
  const cong = len[2] + len[3] + len[4];
  const w = weights || LV.DEFAULTS.weights;
  const wsum = len[1] * (w[1] || 0) + len[2] * (w[2] || 0) + len[3] * (w[3] || 0) + len[4] * (w[4] || 0);
  let worst = 0;
  for (let k = 4; k >= 1; k--) if (len[k] > 0) { worst = k; break; }
  return {
    totalM: total, observedM: observed, coverage: total > 0 ? observed / total : 0, len, congM: cong, heavyM: len[3] + len[4], severeM: len[4],
    congShare: observed > 0 ? cong / observed : null, heavyShare: observed > 0 ? (len[3] + len[4]) / observed : null,
    index: observed > 0 ? 100 * wsum / observed : null, worst, longestM: longest, cls,
  };
}
const runsOf = (cells, vals) => {
  const out = [];
  cells.forEach(([, , a, b], i) => { const v = vals(i); const q = out[out.length - 1]; if (q && q[2] === v && Math.abs(q[1] - a) < 1e-6) q[1] = b; else out.push([a, b, v]); });
  return out.map(([a, b, v]) => [r1(a), r1(b), v]);
};

// Analyses all items over the given frames. frames: [{ date, hhmm, obs: () => { header, ways } | null }].
// opts: { settings (link analysis settings), intervalMin, net (current network stamp), detail: { id, key } }.
function analyse(G, items, frames, opts = {}) {
  const st = LV.settingsOf(opts.settings);
  const I = opts.intervalMin || 15;
  const routes = items.map(it => route(G, it, opts.route || {}));
  const cellsAll = routes.map(rt => (rt.ok ? cellsOf(rt) : []));
  const acc = items.map((it, i) => ({ series: [], obsN: new Uint32Array(cellsAll[i].length), congN: new Uint32Array(cellsAll[i].length), heavyN: new Uint32Array(cellsAll[i].length) }));
  let missing = 0, stale = 0, used = 0;
  const detail = opts.detail || null;
  let detailRuns = null;
  for (const f of frames) {
    let o = null;
    try { o = f.obs(); } catch { o = null; }
    const key = f.date + ' ' + f.hhmm;
    if (!o) { missing++; for (const a of acc) a.series.push({ date: f.date, hhmm: f.hhmm, status: 'missing' }); continue; }
    if (opts.net && o.header.net && o.header.net !== opts.net) { stale++; for (const a of acc) a.series.push({ date: f.date, hhmm: f.hhmm, status: 'stale' }); continue; }
    used++;
    items.forEach((it, i) => {
      const rt = routes[i];
      if (!rt.ok) return;
      const m = measure(rt, cellsAll[i], o.ways, st.weights);
      const valid = m.totalM > 0 && m.coverage >= st.linkMinCoverage;
      const congested = valid && m.congShare != null && m.congShare >= st.linkCongShare;
      const a = acc[i];
      if (valid) for (let c = 0; c < m.cls.length; c++) { if (m.cls[c]) a.obsN[c]++; if (m.cls[c] >= 2) a.congN[c]++; if (m.cls[c] >= 3) a.heavyN[c]++; }
      a.series.push({
        date: f.date, hhmm: f.hhmm, takenAt: o.header.takenAt || null, status: 'ok', valid, congested,
        coverage: r3(m.coverage), observedM: r1(m.observedM), freeM: r1(m.len[1]), slowM: r1(m.len[2]), heavyM: r1(m.len[3]), severeM: r1(m.len[4]), unobservedM: r1(m.len[0]),
        congM: r1(m.congM), congShare: m.congShare == null ? null : r3(m.congShare), heavyShare: m.heavyShare == null ? null : r3(m.heavyShare),
        index: m.index == null ? null : r1(m.index), worst: m.worst, longestM: r1(m.longestM),
      });
      if (detail && detail.id === it.id && detail.key === key) detailRuns = runsOf(cellsAll[i], c => m.cls[c]);
    });
  }
  const out = items.map((it, i) => {
    const rt = routes[i], a = acc[i];
    if (!rt.ok) return { id: it.id, route: rt, summary: null, series: [] };
    const ok = a.series.filter(x => x.status === 'ok');
    const valid = ok.filter(x => x.valid);
    const cong = valid.filter(x => x.congested);
    const mean = (arr, k) => (arr.length ? arr.reduce((s, x) => s + x[k], 0) / arr.length : null);
    const byH = new Map();
    for (const x of valid) { const h = +x.hhmm.slice(0, 2); const b = byH.get(h) || { h, n: 0, cong: 0, share: 0 }; b.n++; if (x.congested) b.cong++; b.share += x.congShare; byH.set(h, b); }
    const hours = [...byH.values()].sort((p, q) => p.h - q.h).map(b => ({ h: b.h, n: b.n, freq: r3(b.cong / b.n), meanShare: r3(b.share / b.n) }));
    let peakHour = null, pv = 0;
    for (const b of hours) if (b.n >= 2 && b.freq > pv) { pv = b.freq; peakHour = b.h; }
    let maxIdx = null;
    for (const x of valid) if (x.index != null && (!maxIdx || x.index > maxIdx.index)) maxIdx = x;
    const summary = {
      snapshots: frames.length, used: ok.length, valid: valid.length, congested: cong.length,
      freq: valid.length ? r3(cong.length / valid.length) : null,
      meanCongShare: valid.length ? r3(mean(valid, 'congShare')) : null, meanHeavyShare: valid.length ? r3(mean(valid, 'heavyShare')) : null,
      meanIndex: valid.length ? r1(mean(valid, 'index')) : null, maxIndex: maxIdx ? maxIdx.index : null, maxAt: maxIdx ? { date: maxIdx.date, hhmm: maxIdx.hhmm } : null,
      meanCoverage: ok.length ? r3(mean(ok, 'coverage')) : null, meanCongM: valid.length ? r1(mean(valid, 'congM')) : null,
      congHours: r2(cong.length * I / 60), peakHour, hours, sufficiency: valid.length >= 10 ? 'high' : valid.length >= st.minValidObs ? 'medium' : 'low',
    };
    // Where along the path congestion recurs: share of valid snapshots with each cell congested (observed cells only).
    const shareOf = c => (a.obsN[c] ? Math.round(100 * a.congN[c] / a.obsN[c]) : -1), profile = runsOf(cellsAll[i], shareOf);
    // The part congested most often (the longest one if several are), with the counts behind it.
    const top = profile.filter(r => r[2] > 0).sort((p, q) => q[2] - p[2] || (q[1] - q[0]) - (p[1] - p[0]))[0];
    if (top) { const c = cellsAll[i].findIndex(([, , from], k) => shareOf(k) === top[2] && from >= top[0] - 0.06 && from < top[1]); summary.worstPart = { from: top[0], to: top[1], share: top[2], congested: a.congN[c], observed: a.obsN[c] }; }
    return { id: it.id, route: rt, summary, series: a.series, profile };
  });
  return { items: out, frames: frames.length, used, missing, stale, intervalMin: I, settings: { linkMinCoverage: st.linkMinCoverage, linkCongShare: st.linkCongShare, weights: st.weights, minValidObs: st.minValidObs }, detail: detail ? { id: detail.id, key: detail.key, runs: detailRuns } : null };
}

// ======================================================================= exports
function localIso(date, hhmm, tz) {
  const base = `${date}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00`;
  if (!tz) return base;
  try {
    const guess = new Date(base + 'Z');
    const name = new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(guess).find(p => p.type === 'timeZoneName');
    const m = name && name.value.match(/GMT([+-]\d{2}):?(\d{2})?/);
    return m ? `${base}${m[1]}:${m[2] || '00'}` : name && name.value === 'GMT' ? `${base}+00:00` : base;
  } catch { return base; }
}
const DEF_COLS = ['subpath_id', 'argus_id', 'route', 'subpath', 'from', 'to', 'start_lat', 'start_lon', 'end_lat', 'end_lon', 'reference_length_m', 'argus_route_length_m', 'length_deviation_pct', 'length_check', 'snap_start_m', 'snap_end_m', 'one_way_share_pct', 'via_roads'];
function defCells(it, rt) {
  const ok = rt && rt.ok;
  return [it.ref, it.id, it.route, it.name, it.from, it.to, it.start.lat, it.start.lon, it.end.lat, it.end.lon, it.refLengthM,
    ok ? rt.lengthM : null, ok ? rt.deviationPct : null, ok ? rt.check : (rt ? 'Not routed: ' + rt.message : null), ok ? rt.snapStartM : null, ok ? rt.snapEndM : null,
    ok ? r1(rt.onewayShare * 100) : null, ok ? rt.names.map(n => `${n.name} (${n.m} m)`).join(' > ') : null];
}
const pctOrNull = v => (v == null ? null : r2(v * 100));
function seriesCsv(items, res, meta = {}) {
  const cols = DEF_COLS.concat(['snapshot_date', 'snapshot_time', 'snapshot_local', 'captured_at_utc', 'observation', 'valid', 'congested', 'coverage_pct', 'observed_m', 'unobserved_m', 'free_m', 'slow_m', 'heavy_m', 'severe_m', 'congested_m', 'congested_share_pct', 'heavy_share_pct', 'congestion_index', 'worst_class', 'longest_congested_m']);
  const byId = new Map(res.items.map(r => [r.id, r]));
  const rows = [];
  for (const it of items) {
    const r = byId.get(it.id);
    if (!r) continue;
    const head = defCells(it, r.route);
    if (!r.route.ok) { rows.push(head.concat(new Array(cols.length - head.length).fill(null))); continue; }
    for (const x of r.series) {
      const ok = x.status === 'ok';
      rows.push(head.concat([x.date, `${x.hhmm.slice(0, 2)}:${x.hhmm.slice(2)}`, localIso(x.date, x.hhmm, meta.timezone), ok ? x.takenAt : null,
        x.status === 'ok' ? 'ok' : x.status === 'stale' ? 'matched to an older road network' : 'no road observations yet',
        ok ? x.valid : null, ok ? x.congested : null, ok ? r2(x.coverage * 100) : null, ok ? x.observedM : null, ok ? x.unobservedM : null, ok ? x.freeM : null, ok ? x.slowM : null, ok ? x.heavyM : null, ok ? x.severeM : null,
        ok ? x.congM : null, ok ? pctOrNull(x.congShare) : null, ok ? pctOrNull(x.heavyShare) : null, ok ? x.index : null, ok ? CLASS_NAMES[x.worst] : null, ok ? x.longestM : null]));
    }
  }
  return toCsv(cols, rows, { bom: true });
}
function summaryCsv(items, res) {
  const cols = DEF_COLS.concat(['snapshots', 'with_observations', 'valid', 'congested', 'congestion_frequency_pct', 'mean_congested_share_pct', 'mean_heavy_share_pct', 'mean_congestion_index', 'max_congestion_index', 'max_index_at', 'mean_coverage_pct', 'congestion_hours', 'peak_hour', 'sufficiency']);
  const byId = new Map(res.items.map(r => [r.id, r]));
  const rows = items.map(it => {
    const r = byId.get(it.id), s = r && r.summary;
    const head = defCells(it, r ? r.route : null);
    if (!s) return head.concat(new Array(cols.length - head.length).fill(null));
    return head.concat([s.snapshots, s.used, s.valid, s.congested, pctOrNull(s.freq), pctOrNull(s.meanCongShare), pctOrNull(s.meanHeavyShare), s.meanIndex, s.maxIndex,
      s.maxAt ? `${s.maxAt.date} ${s.maxAt.hhmm.slice(0, 2)}:${s.maxAt.hhmm.slice(2)}` : null, pctOrNull(s.meanCoverage), s.congHours, s.peakHour == null ? null : `${String(s.peakHour).padStart(2, '0')}:00`, s.sufficiency]);
  });
  return toCsv(cols, rows, { bom: true });
}
function geojson(items, res, meta = {}) {
  const byId = new Map(res.items.map(r => [r.id, r]));
  const features = [];
  for (const it of items) {
    const r = byId.get(it.id);
    if (!r || !r.route.ok) continue;
    const s = r.summary || {};
    const props = {};
    DEF_COLS.forEach((k, i) => { props[k] = defCells(it, r.route)[i]; });
    Object.assign(props, { valid_snapshots: s.valid, congestion_frequency_pct: pctOrNull(s.freq), mean_congested_share_pct: pctOrNull(s.meanCongShare), mean_congestion_index: s.meanIndex, mean_coverage_pct: pctOrNull(s.meanCoverage), osm_ways: r.route.ways.join(' ') });
    features.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: r.route.geom.map(([la, lo]) => [lo, la]) } });
  }
  return JSON.stringify({ type: 'FeatureCollection', name: 'argus_subpaths', metadata: Object.assign({ note: 'Derived from traffic-map colours along OSM routes; not travel time or speed. Unobserved road is not free flow.' }, meta), features }, null, 1);
}
function templateCsv() {
  return toCsv(['subpath_id', 'route', 'direction', 'from', 'to', 'start_lat', 'start_lon', 'end_lat', 'end_lon', 'length_km'], [], { bom: true });
}

module.exports = {
  load, save, settingsOf, clean, addItem, updateItem, removeItems, reverseOf, parseFile, applyImport, detectSheet, rowsToDefs,
  buildGraph, route, candidates, linksAlong, cellsOf, measure, analyse, seriesCsv, summaryCsv, geojson, templateCsv, localIso, lengthCheck,
  DEFAULT_SETTINGS, CLASS_NAMES, BIN, ROLE_LABELS,
};
