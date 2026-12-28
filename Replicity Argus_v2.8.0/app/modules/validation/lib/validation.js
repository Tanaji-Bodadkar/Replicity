'use strict';
/* Traffic data validation: the engine behind the Validation screen (pure Node; the analytics worker and the tests
   call it, the main process stores what it returns).

   Three questions are kept apart and never mixed in one figure:
   1. Capture quality: is each snapshot complete and correctly placed? (modules/snapshots/lib/snapqa.js)
   2. Source consistency: does Argus read its own source correctly? A reviewer compares Argus's result with the
      authorised original snapshot (the image-review sample), or a reference from the same provider is compared.
      Agreement here says the processing is faithful to the source, not that the source is right.
   3. Independent accuracy: does Argus agree with independently collected, authorised reference data
      (field surveys, licensed feeds, measured speeds or travel times)?

   A comparison needs a snapshot within the configured time difference of the reference observation, a road link
   within the distance tolerance, a traffic colour that Argus observed there and a reference value that maps to a
   congestion class. Whatever is missing makes the comparison Not Verifiable, with the reason; it is never counted as
   agreement. Speed and travel-time errors (MAE, RMSE) are not computed: Argus records colour classes, not speeds.
   No verdict is given without data: too few comparisons give "insufficient sample", none give "not assessed". */
const fs = require('fs');
const path = require('path');
const J = require('../../../core/lib/jsonfile');

const VERSION = 1;
const DEFAULTS = Object.freeze({
  maxDtMin: 10, // largest time difference between a reference observation and the snapshot it is compared with
  pointTolM: 25, // largest distance from a reference point to the road link it is matched to
  lineTolM: 15, // corridor half-width when matching reference lines to links
  radiusM: 30, // the Argus class is read along the link within this distance of the matched point
  minObsShare: 0.25, // share of that stretch Argus must have observed (coloured) for a comparison
  minSample: 30, // comparisons needed before agreement is judged
  minAgreement: 0.8, // class agreement needed to meet the criterion
  minPerStratum: 3, // strata (wards, road classes…) with fewer comparisons are reported as thin
  sampleSize: 60, // image-review sample size
  windowM: 200, // length of road reviewed per sample item
  peaks: '08:00-11:00, 17:00-20:00', // local time
});
const LIMITS = { maxDtMin: [1, 120], pointTolM: [5, 100], lineTolM: [5, 60], radiusM: [10, 200], minObsShare: [0.05, 1], minSample: [5, 5000], minAgreement: [0.3, 1], minPerStratum: [1, 100], sampleSize: [10, 400], windowM: [60, 1000] };
const CLASS_KEYS = ['none', 'free', 'slow', 'heavy', 'severe'];
const CLASS_LABELS = ['No colour', 'Free', 'Slow', 'Heavy', 'Severe'];
const STATUS = ['pending', 'matched', 'mismatch', 'invalid', 'not_verifiable'];
const STATUS_LABELS = { pending: 'Pending', matched: 'Matched', mismatch: 'Mismatch', invalid: 'Invalid', not_verifiable: 'Not Verifiable' };
const ISSUES = { false_detection: 'False detection', missing_segment: 'Missing segment', wrong_road: 'Wrong road', wrong_carriageway: 'Wrong carriageway', misaligned: 'Misaligned' };
const KINDS = { field: 'Field survey', feed: 'Licensed traffic feed', probe: 'Measured speeds / travel times', other: 'Other authorised data' };
const VALUE_KINDS = { class: 'Congestion class', speed_ratio: 'Speed ratio (speed ÷ free-flow speed)', speed: 'Speed', travel_time: 'Travel time' };
// Default reading of class labels found in reference files; the import can change every entry.
const CLASS_WORDS = {
  1: ['1', 'free', 'free flow', 'freeflow', 'green', 'fast', 'no delay', 'low', 'light', 'smooth'],
  2: ['2', 'slow', 'orange', 'yellow', 'amber', 'moderate', 'medium', 'slight delay'],
  3: ['3', 'heavy', 'red', 'high', 'congested', 'busy'],
  4: ['4', 'severe', 'dark red', 'darkred', 'maroon', 'very high', 'jam', 'standstill', 'stopped', 'blocked'],
};
const DEFAULT_THRESHOLDS = [0.75, 0.5, 0.25]; // speed ratio at or above: free, slow, heavy; below the last: severe
// Sources that are the same as a capture provider: a comparison with them is a source consistency check.
const SOURCE_RE = { google: /google|waze/i, tomtom: /tomtom/i, mock: /mock|simulat|test tile/i };
const GOOGLE_RE = /google|waze/i;

const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
const clampNum = (v, [a, b], d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);

// ---------------- settings ----------------
function parsePeaks(s) {
  const out = [];
  for (const part of String(s || '').split(/[,;]/)) {
    const m = /^\s*(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})\s*$/.exec(part);
    if (!m) continue;
    const a = +m[1] * 60 + +m[2], b = +m[3] * 60 + +m[4];
    if (a < b && b <= 24 * 60) out.push([a, b]);
  }
  return out;
}
function cleanSettings(s = {}) {
  const o = { ...DEFAULTS };
  for (const k of Object.keys(LIMITS)) o[k] = clampNum(s[k] != null ? s[k] : DEFAULTS[k], LIMITS[k], DEFAULTS[k]);
  for (const k of ['minSample', 'minPerStratum', 'sampleSize']) o[k] = Math.round(o[k]);
  o.peaks = s.peaks != null && parsePeaks(s.peaks).length ? parsePeaks(s.peaks).map(([a, b]) => `${hm(a)}-${hm(b)}`).join(', ') : DEFAULTS.peaks;
  return o;
}
const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function periodOf(hhmm, peaks) {
  const m = +String(hhmm).slice(0, 2) * 60 + +String(hhmm).slice(2, 4);
  return peaks.some(([a, b]) => m >= a && m < b) ? 'peak' : 'off-peak';
}

// ---------------- time ----------------
const tzFmt = new Map();
function fmtFor(tz) {
  let f = tzFmt.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); tzFmt.set(tz, f); }
  return f;
}
function validTz(tz) { if (!tz || typeof tz !== 'string') return false; try { fmtFor(tz); return true; } catch { return false; } }
// Offset of the zone from UTC at an instant, in minutes (Asia/Kolkata: +330).
function tzOffsetMin(ms, tz) {
  const p = {};
  for (const x of fmtFor(tz).formatToParts(new Date(ms))) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}
// A wall-clock time in a zone to UTC milliseconds (the second pass settles daylight-saving changes).
function zonedToUtc(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s || 0);
  const off = tzOffsetMin(guess, tz);
  let ms = guess - off * 60000;
  const off2 = tzOffsetMin(ms, tz);
  if (off2 !== off) ms = guess - off2 * 60000;
  return ms;
}
// A timestamp from a reference file. Accepted: ISO 8601 with Z or an offset (absolute); ISO or DD/MM/YYYY without an
// offset (wall-clock time in the dataset's time zone); Unix seconds or milliseconds. US-style MM/DD is not guessed.
function parseTime(v, tz) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\s*\d{9,13}(\.\d+)?\s*$/.test(String(v))) {
    const n = +v;
    const ms = n > 1e12 ? n : n * 1000;
    return Number.isFinite(ms) ? { ms: Math.round(ms), how: 'epoch' } : null;
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i.exec(s);
  if (m) { const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4].padStart(2, '0')}:${m[5]}:${m[6] || '00'}${m[7].toUpperCase() === 'Z' ? 'Z' : m[7].length === 5 ? m[7].slice(0, 3) + ':' + m[7].slice(3) : m[7]}`); return Number.isFinite(ms) ? { ms, how: 'offset' } : null; }
  m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/.exec(s) || null;
  let parts = m ? [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)] : null;
  if (!parts) {
    m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (m) parts = [+m[3], +m[2], +m[1], +m[4], +m[5], +(m[6] || 0)];
  }
  if (!parts || !validTz(tz)) return null;
  const [y, mo, d, h, mi, se] = parts;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  const ms = zonedToUtc(y, mo, d, h, mi, se, tz);
  // 31/02 and similar roll over in Date.UTC: refuse them.
  const back = new Date(ms + tzOffsetMin(ms, tz) * 60000);
  if (back.getUTCDate() !== d || back.getUTCMonth() + 1 !== mo) return null;
  return { ms, how: 'local' };
}

// ---------------- reading reference files ----------------
function parseCSV(text) {
  const t = String(text).replace(/^﻿/, '');
  const first = t.split(/\r?\n/, 1)[0] || '';
  const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.length > 1 || row[0] !== '') rows.push(row); }
  if (!rows.length) return { columns: [], rows: [] };
  const columns = rows[0].map((h, i) => h.trim() || `column ${i + 1}`);
  return { columns, rows: rows.slice(1).map(r => Object.fromEntries(columns.map((h, i) => [h, r[i] != null ? r[i].trim() : '']))) };
}
function parseGeoJSON(text) {
  let j;
  try { j = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new Error(`The file is not valid GeoJSON (${e.message})`); }
  const feats = j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : null;
  if (!Array.isArray(feats)) throw new Error('The GeoJSON file has no features');
  const columns = new Set();
  const rows = feats.map(f => {
    const p = (f && f.properties) || {};
    Object.keys(p).forEach(k => columns.add(k));
    const g = f && f.geometry;
    const row = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)]));
    if (g && g.type === 'Point' && Array.isArray(g.coordinates)) row.__point = [+g.coordinates[1], +g.coordinates[0]];
    else if (g && g.type === 'LineString') row.__line = g.coordinates.map(c => [+c[1], +c[0]]);
    else if (g && g.type === 'MultiLineString') row.__line = g.coordinates.flat().map(c => [+c[1], +c[0]]);
    return row;
  });
  return { columns: [...columns], rows };
}
// Guess which columns hold what (the import dialog shows the guess and lets the user change it).
function guessMapping(columns) {
  const pick = res => { for (const re of res) { const c = columns.find(x => re.test(x)); if (c) return c; } return ''; };
  return {
    time: pick([/^(time|timestamp|datetime|date_?time|observed_?at|recorded_?at|t)$/i, /^(?!.*(travel|journey|duration|free)).*time/i]),
    date: '',
    lat: pick([/^(lat|latitude|y)$/i]), lon: pick([/^(lon|lng|long|longitude|x)$/i]),
    linkId: pick([/^(link_?id|argus_?link|link)$/i]),
    heading: pick([/^(heading|bearing|direction_?deg|course)$/i]),
    value: pick([/^(class|congestion|level|status|colour|color|speed|speed_?kmh|ratio|travel_?time|tt|value)$/i]),
    freeflow: pick([/^(free_?flow|freeflow|ff_?speed|reference_?speed)$/i]),
    length: pick([/^(length|length_?m|len|distance_?m)$/i]),
  };
}
function classMapOf(user) {
  const m = new Map();
  for (const [k, words] of Object.entries(CLASS_WORDS)) for (const w of words) m.set(w, +k);
  if (user) for (const [w, k] of Object.entries(user)) { const c = +k; if (c >= 1 && c <= 4) m.set(String(w).trim().toLowerCase(), c); else m.delete(String(w).trim().toLowerCase()); }
  return m;
}
const numOf = v => +String(v).trim().replace(',', '.');
const ratioClass = (r, th) => (r >= th[0] ? 1 : r >= th[1] ? 2 : r >= th[2] ? 3 : 4);
// The congestion class of one reference value, or null with the reason.
function classify(raw, row, meta, cmap) {
  const kind = meta.valueKind;
  const th = Array.isArray(meta.thresholds) && meta.thresholds.length === 3 ? meta.thresholds.map(Number) : DEFAULT_THRESHOLDS;
  if (raw == null || raw === '') return { cls: null, why: 'no value' };
  if (kind === 'class') {
    const c = cmap.get(String(raw).trim().toLowerCase());
    return c ? { cls: c } : { cls: null, why: `"${String(raw).slice(0, 40)}" is not in the class mapping` };
  }
  const num = numOf(raw);
  if (!Number.isFinite(num) || num < 0) return { cls: null, why: `"${String(raw).slice(0, 40)}" is not a number` };
  if (kind === 'speed_ratio') {
    if (num > 1.6) return { cls: null, num, why: `speed ratio ${num} is implausible` };
    return { cls: ratioClass(num, th), num };
  }
  const toKmh = v => (meta.units === 'mph' ? v * 1.609344 : meta.units === 'm/s' ? v * 3.6 : v);
  // A free-flow column is in the dataset's units; the constant free-flow speed is always in km/h.
  const ffCol = meta.map && meta.map.freeflow && row[meta.map.freeflow] !== '' && row[meta.map.freeflow] != null ? numOf(row[meta.map.freeflow]) : null;
  const ff = ffCol != null ? (Number.isFinite(ffCol) && ffCol > 0 ? toKmh(ffCol) : null) : (Number.isFinite(+meta.freeflowKmh) && +meta.freeflowKmh > 0 ? +meta.freeflowKmh : null);
  let kmh;
  if (kind === 'speed') kmh = toKmh(num);
  else if (kind === 'travel_time') {
    const len = meta.map && meta.map.length ? numOf(row[meta.map.length]) : NaN;
    if (!(len > 0) || !(num > 0)) return { cls: null, num, why: 'a travel time needs the segment length' };
    const sec = meta.units === 'min' ? num * 60 : num;
    kmh = (len / sec) * 3.6;
  } else return { cls: null, why: 'unknown value kind' };
  if (kmh > 200) return { cls: null, num, why: `speed ${r1(kmh)} km/h is implausible` };
  if (!ff) return { cls: null, num, kmh: r1(kmh), why: 'no free-flow speed: a speed alone does not give a congestion class' };
  return { cls: ratioClass(kmh / ff, th), num, kmh: r1(kmh) };
}
// Reference records from a parsed file. meta: { timezone, valueKind, units, thresholds, classMap, freeflowKmh,
// map: { time, date, lat, lon, linkId, heading, value, freeflow, length } }.
function buildRecords(parsed, meta) {
  const mp = meta.map || {};
  const cmap = classMapOf(meta.classMap);
  const records = [], skipped = [];
  parsed.rows.forEach((row, i) => {
    const tRaw = mp.date ? `${row[mp.date] || ''} ${row[mp.time] || ''}`.trim() : row[mp.time];
    const t = parseTime(tRaw, meta.timezone);
    let lat = null, lon = null, line = null;
    if (row.__point) [lat, lon] = row.__point;
    else if (mp.lat && mp.lon && row[mp.lat] !== '' && row[mp.lon] !== '') { lat = numOf(row[mp.lat]); lon = numOf(row[mp.lon]); }
    if (row.__line && row.__line.length > 1) line = row.__line;
    if (lat != null && !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && Number.isFinite(lat) && Number.isFinite(lon))) { lat = null; lon = null; }
    const linkId = mp.linkId && row[mp.linkId] ? String(row[mp.linkId]).trim() : null;
    const headRaw = mp.heading ? row[mp.heading] : '';
    const heading = headRaw !== '' && headRaw != null && Number.isFinite(+headRaw) ? ((+headRaw % 360) + 360) % 360 : null;
    const c = classify(row[mp.value], row, meta, cmap);
    const rec = { i, ms: t ? t.ms : null, how: t ? t.how : null, lat, lon, line, linkId, heading, raw: row[mp.value] != null ? String(row[mp.value]).slice(0, 60) : '', cls: c.cls, why: c.why || null };
    if (c.num != null) rec.num = c.num;
    if (c.kmh != null) rec.kmh = c.kmh;
    if (!t) rec.bad = tRaw ? `time "${String(tRaw).slice(0, 40)}" could not be read` : 'no time';
    else if (lat == null && !line && !linkId) rec.bad = 'no location (coordinates, line or link ID)';
    records.push(rec);
    if (rec.bad) skipped.push({ row: i + 2, reason: rec.bad });
  });
  return { records, skipped };
}

// ---------------- permissions ----------------
// What a reference dataset must declare before it is imported. project: { provider }.
function checkMeta(meta, project = {}) {
  const errors = [], notes = [];
  const txt = `${meta.source || ''} ${meta.label || ''} ${meta.licence || ''}`;
  if (!String(meta.label || '').trim()) errors.push('Give the dataset a name.');
  if (!String(meta.source || '').trim()) errors.push('Name the source: who collected or supplied the data.');
  if (!String(meta.licence || '').trim()) errors.push('State the licence or permission under which the data may be used.');
  if (!meta.permits || !meta.permits.analysis) errors.push('Confirm that the licence or permission allows using this data for validation.');
  if (!validTz(meta.timezone)) errors.push('Choose the time zone of the timestamps.');
  if (!VALUE_KINDS[meta.valueKind]) errors.push('Choose what the value column holds.');
  // Swapped or empty limits would put speeds into the wrong class without a word.
  if (meta.valueKind !== 'class' && Array.isArray(meta.thresholds)) {
    const t = meta.thresholds.map(Number);
    if (t.length !== 3 || !t.every(x => x >= 0.05 && x <= 1.2) || t[0] <= t[1] || t[1] <= t[2]) errors.push('Give three class limits for the speed ratio between 0.05 and 1.2, each lower than the one before.');
  }
  const google = GOOGLE_RE.test(txt);
  if (google && !String(meta.googleLicence || '').trim()) {
    errors.push('Google Maps (or Waze) data may only be imported when a Google licence or written agreement expressly permits storing and analysing it for this purpose. Name that agreement, or compare with Google Maps by eye instead (Review → Open in Google Maps), which stores no Google data.');
  }
  const provRe = SOURCE_RE[project.provider];
  const auto = !!(provRe && provRe.test(`${meta.source || ''} ${meta.label || ''}`));
  const sameSource = !!meta.sameSource || auto;
  if (auto && !meta.sameSource) notes.push('The source names the project’s traffic provider: comparisons are labelled Source Consistency Check, not independent accuracy.');
  if (!(meta.permits && meta.permits.redistribution)) notes.push('Redistribution is not declared: exports leave out the reference values and keep only the comparison results.');
  return { ok: !errors.length, errors, notes, sameSource, google };
}

// ---------------- spatial matching ----------------
// Index of link segments in local metres for nearest-link queries.
function linkIndex(links, L, cell = 50) {
  const xy = links.map(l => l.geom.map(([lat, lon]) => L.fwd(lat, lon)));
  const cum = xy.map(p => { const c = [0]; for (let k = 1; k < p.length; k++) c.push(c[k - 1] + Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1])); return c; });
  const grid = new Map();
  xy.forEach((p, li) => {
    for (let k = 0; k < p.length - 1; k++) {
      const [x1, y1] = p[k], [x2, y2] = p[k + 1];
      for (let gx = Math.floor(Math.min(x1, x2) / cell); gx <= Math.floor(Math.max(x1, x2) / cell); gx++)
        for (let gy = Math.floor(Math.min(y1, y2) / cell); gy <= Math.floor(Math.max(y1, y2) / cell); gy++) {
          const key = gx * 1048576 + gy; let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(li, k);
        }
    }
  });
  return { links, L, xy, cum, grid, cell, byId: new Map(links.map((l, i) => [l.id, i])) };
}
const bearing = (dx, dy) => ((Math.atan2(dx, dy) * 180 / Math.PI) + 360) % 360;
const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
function projectOn(ix, li, x, y) {
  const p = ix.xy[li];
  let best = null;
  for (let k = 0; k < p.length - 1; k++) {
    const [x1, y1] = p[k], [x2, y2] = p[k + 1];
    const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L2)) : 0;
    const d = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
    if (!best || d < best.d) best = { li, k, t, d, s: ix.cum[li][k] + t * Math.sqrt(L2), brg: bearing(dx, dy) };
  }
  return best;
}
// The nearest link to a point within tol metres. With a heading (degrees), a one-way link running the other way is
// not a match (the point is on the opposite carriageway); a two-way link cannot be resolved by direction.
function nearestLink(ix, lat, lon, tol, heading) {
  const [x, y] = ix.L.fwd(lat, lon);
  const seen = new Set();
  let best = null, against = null, nearestAny = null;
  const r = Math.ceil(tol / ix.cell);
  const gx0 = Math.floor(x / ix.cell), gy0 = Math.floor(y / ix.cell);
  for (let gx = gx0 - r; gx <= gx0 + r; gx++) for (let gy = gy0 - r; gy <= gy0 + r; gy++) {
    const a = ix.grid.get(gx * 1048576 + gy);
    if (!a) continue;
    for (let j = 0; j < a.length; j += 2) {
      const li = a[j];
      if (seen.has(li)) continue;
      seen.add(li);
      const p = projectOn(ix, li, x, y);
      if (!nearestAny || p.d < nearestAny.d) nearestAny = p;
      if (p.d > tol) continue;
      const l = ix.links[li];
      if (heading != null && l.dir === 'forward' && angDiff(heading, p.brg) > 90) { if (!against || p.d < against.d) against = p; continue; }
      if (!best || p.d < best.d) best = p;
    }
  }
  // A two-way link carries one colour for both directions: the direction of travel cannot be checked on it.
  if (best) { best.dirUnresolved = ix.links[best.li].dir !== 'forward'; return best; }
  return { none: true, against, nearest: nearestAny };
}
// Position and bearing at chainage s (metres) along a link's drawn geometry.
function pointAt(ix, li, s) {
  const p = ix.xy[li], c = ix.cum[li];
  let k = 0;
  while (k < p.length - 2 && c[k + 1] < s) k++;
  const len = c[k + 1] - c[k], t = len > 0 ? Math.max(0, Math.min(1, (s - c[k]) / len)) : 0;
  const [x1, y1] = p[k], [x2, y2] = p[k + 1];
  return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1), brg: bearing(x2 - x1, y2 - y1) };
}
// Traffic lines are drawn a few pixels wide, so two roads whose centre lines are closer than about OVERLAP_PX pixels
// share pixels in the snapshot and the colour read for one may be the other's (dual carriageways, flyovers over the
// road below, slip roads). The nearest other link running alongside (within 30°, either way) at chainage s, within
// tol metres; links that only touch it (a continuation or a crossing, projected onto their own end) do not count.
const OVERLAP_PX = 6;
function alongside(ix, li, s, tol) {
  const q = pointAt(ix, li, s);
  const seen = new Set([li]);
  let best = null;
  const r = Math.ceil(tol / ix.cell), gx0 = Math.floor(q.x / ix.cell), gy0 = Math.floor(q.y / ix.cell);
  for (let gx = gx0 - r; gx <= gx0 + r; gx++) for (let gy = gy0 - r; gy <= gy0 + r; gy++) {
    const a = ix.grid.get(gx * 1048576 + gy);
    if (!a) continue;
    for (let j = 0; j < a.length; j += 2) {
      const lj = a[j];
      if (seen.has(lj)) continue;
      seen.add(lj);
      const p = projectOn(ix, lj, q.x, q.y);
      if (p.d > tol) continue;
      if ((p.k === 0 && p.t <= 0) || (p.k === ix.xy[lj].length - 2 && p.t >= 1)) continue;
      const da = angDiff(p.brg, q.brg);
      if (Math.min(da, 180 - da) > 30) continue;
      if (!best || p.d < best.d) best = { li: lj, d: p.d };
    }
  }
  return best;
}
const metresPerPx = (lat, z) => 156543.03392 * Math.cos(lat * Math.PI / 180) / 2 ** z;
const SPACING = { shared: 'Beside another road', clear: 'No road alongside' };
// Link chainage (metres along the drawn geometry) to the way intervals the observations are stored on.
function wayIntervals(link, geomLen, s0, s1) {
  const tot = link.pieces.reduce((a, p) => a + (p.b - p.a), 0);
  const k = geomLen > 0 ? tot / geomLen : 1;
  const a0 = Math.max(0, s0 * k), b0 = Math.min(tot, s1 * k);
  const out = [];
  let c0 = 0;
  for (const p of link.pieces) {
    const len = p.b - p.a, c1 = c0 + len;
    const a = Math.max(a0, c0), b = Math.min(b0, c1);
    if (b > a) out.push(p.rev ? { wid: p.wid, w: p.w, a: p.b - (b - c0), b: p.b - (a - c0) } : { wid: p.wid, w: p.w, a: p.a + (a - c0), b: p.a + (b - c0) });
    c0 = c1;
  }
  return out;
}
// What Argus observed along way intervals: metres per class (0 = no traffic colour) and the dominant observed class
// (by length; a tie goes to the more severe class).
function observe(ways, ivs, binM = 20) {
  const len = [0, 0, 0, 0, 0];
  let total = 0;
  for (const iv of ivs) {
    total += iv.b - iv.a;
    const bins = ways && ways.get(iv.wid);
    if (!bins) { len[0] += iv.b - iv.a; continue; }
    for (let j = Math.floor(iv.a / binM); j * binM < iv.b; j++) {
      const l = Math.min(iv.b, (j + 1) * binM) - Math.max(iv.a, j * binM);
      if (l > 0) len[j < bins.length ? bins[j] : 0] += l;
    }
  }
  const observed = len[1] + len[2] + len[3] + len[4];
  let cls = 0, best = 0;
  for (let c = 1; c <= 4; c++) if (len[c] > 0 && len[c] >= best) { best = len[c]; cls = c; }
  return { cls, observed: r1(observed), total: r1(total), share: total ? r3(observed / total) : 0, len: len.map(r1) };
}
// Polyline of a link between two chainages (lat/lon), for outlines on images and for exports.
function cutLine(ix, li, s0, s1) {
  const p = ix.xy[li], c = ix.cum[li], out = [];
  const at = s => { let k = 0; while (k < c.length - 2 && c[k + 1] < s) k++; const L2 = c[k + 1] - c[k]; const t = L2 ? Math.max(0, Math.min(1, (s - c[k]) / L2)) : 0; return [p[k][0] + t * (p[k + 1][0] - p[k][0]), p[k][1] + t * (p[k + 1][1] - p[k][1])]; };
  out.push(at(s0));
  for (let k = 1; k < p.length - 1; k++) if (c[k] > s0 && c[k] < s1) out.push(p[k]);
  out.push(at(s1));
  return out.map(([x, y]) => { const g = ix.L.inv(x, y); return [r6(g.lat), r6(g.lon)]; });
}
const r6 = v => Math.round(v * 1e6) / 1e6;
function wardAt(d, iv, ch) {
  const w = d.ways[iv.w];
  if (!w) return null;
  for (const v of w.iv) if (ch >= v[0] && ch <= v[1]) return v[3] != null && v[3] >= 0 && d.wards && d.wards[v[3]] ? (d.wards[v[3]].name || d.wards[v[3]].ward_id || null) : null;
  return null;
}

// ---------------- snapshots ----------------
// snaps: [{ key, ms (takenAt, UTC), excluded, problem (capture-quality problem labels or null), review }]
function timeline(snaps) { return snaps.filter(s => Number.isFinite(s.ms)).sort((a, b) => a.ms - b.ms); }
// The snapshot nearest in time within maxMs that may be used. A snapshot marked invalid, or one with a capture
// problem that nobody marked valid, is not used; when only such snapshots are near, the comparison is Invalid.
function nearestSnapshot(tl, ms, maxMs) {
  let lo = 0, hi = tl.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (tl[m].ms < ms) lo = m + 1; else hi = m; }
  const cand = [];
  for (let i = lo - 1; i >= 0 && ms - tl[i].ms <= maxMs; i--) cand.push(tl[i]);
  for (let i = lo; i < tl.length && tl[i].ms - ms <= maxMs; i++) cand.push(tl[i]);
  cand.sort((a, b) => Math.abs(a.ms - ms) - Math.abs(b.ms - ms));
  const usable = cand.find(s => !s.excluded && !(s.problem && s.review !== 'valid'));
  if (usable) return { snap: usable, dtMs: usable.ms - ms };
  if (cand.length) {
    const s = cand[0];
    return { blocked: s, dtMs: s.ms - ms, why: s.excluded ? 'the snapshot at that time is marked invalid' : `the snapshot at that time has capture problems (${s.problem})` };
  }
  const near = [tl[lo - 1], tl[lo]].filter(Boolean).sort((a, b) => Math.abs(a.ms - ms) - Math.abs(b.ms - ms))[0];
  return { none: true, dtMs: near ? near.ms - ms : null };
}

// ---------------- comparisons ----------------
// ctx: { d (links data), ix, net (current network stamp), settings, peaks, snaps (timeline), obsOf(key) → { header, ways }
//        | null, overrides: Map(itemId → { linkId, refCls, status, note }) }
function compareRef(ref, ctx) {
  const st = ctx.settings, maxMs = st.maxDtMin * 60000;
  const items = [];
  for (const rec of ref.records) {
    const it = { id: `${ref.meta.id}:${rec.i}`, kind: 'ref', src: ref.meta.id, i: rec.i, status: 'pending', reason: '', key: null, dtMin: null, linkId: null, linkName: '', dist: null, method: null,
      refCls: rec.cls, argusCls: null, obsShare: null, ward: null, functional: null, dir: null, dirUnresolved: false, period: null, lat: rec.lat, lon: rec.lon, raw: rec.raw, ms: rec.ms };
    const ov = ctx.overrides && ctx.overrides.get(it.id);
    if (ov && ov.refCls != null) it.refCls = ov.refCls;
    items.push(it);
    const done = (status, reason) => { it.status = status; it.reason = reason; };
    if (rec.bad) { done('invalid', rec.bad); continue; }
    // 1. time
    const ns = nearestSnapshot(ctx.snaps, rec.ms, maxMs);
    if (ns.none) { it.dtMin = ns.dtMs != null ? r1(ns.dtMs / 60000) : null; done('not_verifiable', ns.dtMs != null ? `no snapshot within ±${st.maxDtMin} min (nearest ${fmtDt(ns.dtMs)})` : 'no snapshots'); continue; }
    if (ns.blocked) { it.key = ns.blocked.key; it.dtMin = r1(ns.dtMs / 60000); done('invalid', ns.why); continue; }
    it.key = ns.snap.key; it.dtMin = r1(ns.dtMs / 60000);
    it.period = periodOf(ns.snap.key.slice(11), ctx.peaks);
    // 2. place
    let li = -1, s0 = 0, s1 = 0;
    const wantId = ov && ov.linkId ? ov.linkId : rec.linkId;
    if (wantId) {
      li = ctx.ix.byId.has(wantId) ? ctx.ix.byId.get(wantId) : -1;
      if (li < 0) { done('not_verifiable', `link ${wantId} is not in the current road network`); continue; }
      it.method = ov && ov.linkId ? 'corrected' : 'id';
      if (rec.lat != null) {
        const [x, y] = ctx.ix.L.fwd(rec.lat, rec.lon);
        const p = projectOn(ctx.ix, li, x, y);
        it.dist = r1(p.d);
        s0 = p.s - st.radiusM; s1 = p.s + st.radiusM;
      } else { s0 = 0; s1 = ctx.ix.cum[li][ctx.ix.cum[li].length - 1]; }
    } else if (rec.lat != null) {
      const p = nearestLink(ctx.ix, rec.lat, rec.lon, st.pointTolM, rec.heading);
      if (p.none) {
        done('not_verifiable', p.against ? `the road within ${st.pointTolM} m is one-way in the other direction` : `no road link within ${st.pointTolM} m${p.nearest ? ` (nearest ${Math.round(p.nearest.d)} m)` : ''}`);
        it.unmatched = true; continue;
      }
      li = p.li; it.dist = r1(p.d); it.method = 'nearest'; it.dirUnresolved = p.dirUnresolved;
      s0 = p.s - st.radiusM; s1 = p.s + st.radiusM;
    } else if (rec.line) {
      const m = ctx.matchLine ? ctx.matchLine(rec) : null;
      if (!m || m.against) { done('not_verifiable', m ? 'the road along the reference line is one-way in the other direction' : `no road link along the reference line (within ${st.lineTolM} m)`); it.unmatched = true; continue; }
      li = m.li; it.method = 'line'; s0 = m.s0; s1 = m.s1; it.dist = m.dist != null ? r1(m.dist) : null;
    }
    const l = ctx.d.links[li];
    const glen = ctx.ix.cum[li][ctx.ix.cum[li].length - 1];
    s0 = Math.max(0, s0); s1 = Math.min(glen, s1);
    it.linkId = l.id; it.linkName = l.name || l.ref || '';
    it.functional = l.functional || null; it.dir = l.dir === 'forward' ? 'one-way' : 'two-way';
    if (l.dir !== 'forward') it.dirUnresolved = true;
    it.s0 = r1(s0); it.s1 = r1(s1);
    // Is another road drawn close enough to share pixels at this snapshot's zoom?
    if (ns.snap.zoom) {
      const mid = pointAt(ctx.ix, li, (s0 + s1) / 2), lat = ctx.ix.L.inv(mid.x, mid.y).lat;
      const tol = OVERLAP_PX * metresPerPx(lat, ns.snap.zoom);
      const nb = alongside(ctx.ix, li, (s0 + s1) / 2, tol);
      it.spacing = nb ? SPACING.shared : SPACING.clear;
      if (nb) { const o = ctx.d.links[nb.li]; it.nextRoad = { id: o.id, name: o.name || o.ref || '', m: r1(nb.d), zoom: ns.snap.zoom }; }
    }
    const ivs = wayIntervals(l, glen, s0, s1);
    it.ward = ivs.length ? wardAt(ctx.d, ivs[Math.floor(ivs.length / 2)], (ivs[Math.floor(ivs.length / 2)].a + ivs[Math.floor(ivs.length / 2)].b) / 2) : null;
    // 3. reference class
    if (it.refCls == null) { done('not_verifiable', rec.why || 'the reference value has no congestion class'); continue; }
    // 4. what Argus observed there
    const o = ctx.obsOf(it.key);
    if (!o) { done('not_verifiable', 'the snapshot has no road observations yet (prepare or reprocess it)'); continue; }
    if (ctx.net && o.header && o.header.net && o.header.net !== ctx.net) { done('not_verifiable', 'the snapshot was matched to an older road network (reprocess it)'); continue; }
    const ob = observe(o.ways, ivs, (o.header && o.header.bin) || 20);
    it.obsShare = ob.share;
    if (ob.observed <= 0) { done('not_verifiable', 'Argus observed no traffic colour on this road at that time'); continue; }
    if (ob.share < st.minObsShare) { done('not_verifiable', `Argus observed only ${Math.round(ob.observed)} m of the ${Math.round(ob.total)} m around this point`); continue; }
    it.argusCls = ob.cls;
    const nr = it.nextRoad ? `; ${it.nextRoad.name || it.nextRoad.id} is drawn ${Math.round(it.nextRoad.m)} m away and shares pixels at zoom ${it.nextRoad.zoom}` : '';
    done(it.argusCls === it.refCls ? 'matched' : 'mismatch', it.argusCls === it.refCls ? '' : `Argus ${CLASS_LABELS[it.argusCls].toLowerCase()}, reference ${CLASS_LABELS[it.refCls].toLowerCase()}${nr}`);
  }
  // A reviewer's decision stands over the automatic one; it is applied last so the evidence above is kept.
  for (const it of items) {
    const ov = ctx.overrides && ctx.overrides.get(it.id);
    if (ov && ov.status && STATUS.includes(ov.status)) { it.auto = { status: it.status, reason: it.reason }; it.status = ov.status; it.reason = ov.note || `set by reviewer (was ${STATUS_LABELS[it.auto.status]})`; it.reviewed = true; }
  }
  return items;
}
const fmtDt = ms => { const m = Math.abs(ms) / 60000; return m >= 120 ? `${r1(m / 60)} h` : `${Math.round(m)} min`; };

// ---------------- review sample (source consistency of the processing) ----------------
// Deterministic pseudo-random numbers (mulberry32).
function rng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : [...String(seed)].reduce((h, c) => (Math.imul(h ^ c.charCodeAt(0), 2654435761) >>> 0), 2166136261);
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Stratified sample: candidates are grouped by road class × period × Argus class; the groups take turns (each draw
// at random within the group, preferring wards and directions not yet drawn) so rare groups are represented.
function drawSample(cands, size, seed) {
  const R = rng(seed);
  const groups = new Map();
  for (const c of cands) { const k = `${c.functional || '–'}|${c.period}|${c.level}`; let g = groups.get(k); if (!g) groups.set(k, g = []); g.push(c); }
  const keys = [...groups.keys()].sort();
  const out = [], wards = new Map(), dirs = new Map(), used = new Set();
  let progress = true;
  while (out.length < size && progress) {
    progress = false;
    for (const k of keys) {
      if (out.length >= size) break;
      const g = groups.get(k).filter(c => !used.has(c));
      if (!g.length) continue;
      // Prefer the least-drawn ward and direction; random among equals.
      const score = c => (wards.get(c.ward) || 0) * 4 + (dirs.get(c.dir) || 0) + R() * 0.99;
      let best = null, bs = Infinity;
      for (let j = 0; j < Math.min(g.length, 60); j++) { const c = g[Math.floor(R() * g.length)]; const sc = score(c); if (sc < bs) { bs = sc; best = c; } }
      used.add(best);
      wards.set(best.ward, (wards.get(best.ward) || 0) + 1);
      dirs.set(best.dir, (dirs.get(best.dir) || 0) + 1);
      out.push(best);
      progress = true;
    }
  }
  return out.map((c, i) => ({ ...c, id: `S${String(i + 1).padStart(3, '0')}` }));
}

// ---------------- reviews (append-only audit trail) ----------------
function readJSON(f, d) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } }
function writeJSON(f, v) { J.subfolder(path.dirname(f)); const t = `${f}.${process.pid}.tmp`; fs.writeFileSync(t, JSON.stringify(v, null, 1)); fs.renameSync(t, f); }
const vdir = pdir => path.join(pdir, 'validation');
function readReviews(pdir) { const j = J.read(path.join(vdir(pdir), 'reviews.json'), null); return j && Array.isArray(j.entries) ? j : { version: 1, entries: [] }; }
// entries: [{ item, action: 'review' | 'status' | 'link' | 'class' | 'note' | 'google' | 'reprocess' | 'reset', … }]
function addReviews(pdir, entries, by) {
  const log = readReviews(pdir);
  let seq = log.entries.length ? log.entries[log.entries.length - 1].seq : 0;
  const at = new Date().toISOString();
  const state = reviewState(log);
  const added = [];
  for (const e of entries) {
    if (!e || !e.item || !e.action) continue;
    const cur = state.get(e.item) || {};
    const from = {};
    for (const k of ['status', 'seen', 'issues', 'linkId', 'refCls', 'note']) if (k in e && cur[k] !== undefined) from[k] = cur[k];
    const x = { seq: ++seq, at, by: by || '', ...e };
    if (Object.keys(from).length) x.from = from;
    log.entries.push(x); added.push(x);
    state.set(e.item, applyEntry(cur, x));
  }
  J.write(path.join(vdir(pdir), 'reviews.json'), log);
  return added;
}
function applyEntry(cur, e) {
  const s = { ...cur, history: (cur.history || []).concat(e.seq) };
  if (e.action === 'reset') return { history: s.history };
  for (const k of ['status', 'seen', 'issues', 'linkId', 'refCls', 'note', 'gmCls', 'gmDtMin', 'gmGeom']) if (k in e) s[k] = e[k];
  s.at = e.at; s.by = e.by;
  return s;
}
// Current state of every reviewed item, replayed from the log.
function reviewState(log) {
  const m = new Map();
  for (const e of log.entries) m.set(e.item, applyEntry(m.get(e.item) || {}, e));
  return m;
}
// Status of an image-review sample item from its review: the reviewer's reading of the original (0–4) against Argus.
function sampleStatus(item, rv) {
  if (!rv) return { status: 'pending', reason: 'not reviewed yet' };
  if (rv.status === 'invalid' || rv.status === 'not_verifiable') return { status: rv.status, reason: rv.note || (rv.status === 'invalid' ? 'the original image is not usable' : 'the reviewer could not tell') };
  if (rv.seen == null) return { status: 'pending', reason: rv.note ? 'note only' : 'not reviewed yet' };
  const issues = rv.issues || [];
  const same = rv.seen === item.argusCls && !issues.some(k => k === 'wrong_road' || k === 'wrong_carriageway' || k === 'misaligned');
  return { status: same ? 'matched' : 'mismatch', reason: same ? '' : [rv.seen !== item.argusCls ? `reviewer sees ${CLASS_LABELS[rv.seen].toLowerCase()}, Argus ${CLASS_LABELS[item.argusCls].toLowerCase()}` : '', ...issues.map(k => ISSUES[k] ? ISSUES[k].toLowerCase() : k)].filter(Boolean).join('; ') };
}

// ---------------- metrics ----------------
const quant = (a, q) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const stats = a => (a.length ? { n: a.length, mean: r1(a.reduce((x, y) => x + y, 0) / a.length), median: r1(quant(a, 0.5)), p95: r1(quant(a, 0.95)), max: r1(Math.max(...a)) } : null);
// items: comparisons with refCls / argusCls (for the review sample: seen / argusCls); classes: the class codes compared.
function metrics(items, settings, o = {}) {
  const st = cleanSettings(settings);
  const K = o.classes || [1, 2, 3, 4];
  const refOf = o.refOf || (x => x.refCls);
  const byStatus = Object.fromEntries(STATUS.map(s => [s, 0]));
  for (const x of items) byStatus[x.status] = (byStatus[x.status] || 0) + 1;
  const cmp = items.filter(x => (x.status === 'matched' || x.status === 'mismatch') && K.includes(refOf(x)) && K.includes(x.argusCls));
  const n = cmp.length;
  const cm = K.map(() => K.map(() => 0));
  for (const x of cmp) cm[K.indexOf(refOf(x))][K.indexOf(x.argusCls)]++;
  const diag = K.reduce((a, _, i) => a + cm[i][i], 0);
  const rowS = cm.map(r => r.reduce((a, b) => a + b, 0)), colS = K.map((_, j) => cm.reduce((a, r) => a + r[j], 0));
  const perClass = K.map((k, i) => {
    const tp = cm[i][i], fp = colS[i] - tp, fn = rowS[i] - tp;
    const p = tp + fp ? tp / (tp + fp) : null, r = tp + fn ? tp / (tp + fn) : null;
    return { cls: k, label: CLASS_LABELS[k], support: rowS[i], predicted: colS[i], precision: p == null ? null : r3(p), recall: r == null ? null : r3(r), f1: p && r ? r3(2 * p * r / (p + r)) : (p === 0 || r === 0) ? 0 : null };
  });
  const f1s = perClass.filter(c => c.support > 0 && c.f1 != null).map(c => c.f1);
  const pe = n ? K.reduce((a, _, i) => a + rowS[i] * colS[i], 0) / (n * n) : null;
  const po = n ? diag / n : null;
  // Congested (slow or worse) against free.
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const x of cmp) { const a = refOf(x) >= 2, b = x.argusCls >= 2; if (a && b) tp++; else if (!a && b) fp++; else if (a && !b) fn++; else tn++; }
  const bp = tp + fp ? tp / (tp + fp) : null, br = tp + fn ? tp / (tp + fn) : null;
  const reasons = {};
  for (const x of items) if ((x.status === 'not_verifiable' || x.status === 'invalid') && x.reason) { const k = x.reason.replace(/\(nearest [^)]*\)|\d+(\.\d+)? m of the \d+ m/g, '…').trim(); reasons[k] = (reasons[k] || 0) + 1; }
  const linkSet = new Set(cmp.map(x => x.linkId).filter(Boolean));
  const strata = {};
  for (const dim of ['ward', 'functional', 'dir', 'period', 'level', 'spacing']) {
    if (dim === 'spacing' && !cmp.some(x => x.spacing)) continue; // not assessed (no zoom known, or review sample)
    const g = new Map();
    for (const x of cmp) {
      const key = dim === 'level' ? CLASS_LABELS[refOf(x)] : (x[dim] || 'unknown');
      let a = g.get(key); if (!a) g.set(key, a = { key, n: 0, agree: 0 }); a.n++; if (refOf(x) === x.argusCls) a.agree++;
    }
    strata[dim] = [...g.values()].map(a => ({ ...a, agreement: r3(a.agree / a.n), thin: a.n < st.minPerStratum })).sort((a, b) => b.n - a.n);
  }
  const m = {
    total: items.length, n, byStatus, agreement: po == null ? null : r3(po), kappa: n && pe < 1 ? r3((po - pe) / (1 - pe)) : null,
    classes: K, labels: K.map(k => CLASS_LABELS[k]), confusion: cm, perClass, macroF1: f1s.length ? r3(f1s.reduce((a, b) => a + b, 0) / f1s.length) : null,
    congested: n ? { tp, fp, fn, tn, precision: bp == null ? null : r3(bp), recall: br == null ? null : r3(br), f1: bp && br ? r3(2 * bp * br / (bp + br)) : null, agreement: r3((tp + tn) / n) } : null,
    reasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count })),
    links: linkSet.size, linkIds: [...linkSet],
    spatial: stats(cmp.filter(x => x.dist != null && x.method !== 'id' && x.method !== 'corrected').map(x => x.dist)),
    dt: stats(cmp.filter(x => x.dtMin != null).map(x => Math.abs(x.dtMin))),
    unmatched: items.filter(x => x.unmatched).length,
    dirUnresolved: cmp.filter(x => x.dirUnresolved).length,
    strata,
    numeric: { mae: null, rmse: null, why: 'Not computed: this comparison uses the colours of the traffic map, which are classes and hold no speeds or travel times.' },
  };
  m.verdict = verdict(m, st);
  return m;
}
function verdict(m, st) {
  const thin = Object.values(m.strata).flat().filter(s => s.thin).length;
  if (!m.n) return { outcome: 'none', text: 'Not assessed: no comparable observations', thin };
  if (m.n < st.minSample) return { outcome: 'insufficient', text: `Insufficient sample: ${m.n} comparison${m.n === 1 ? '' : 's'}, at least ${st.minSample} needed`, thin };
  const pct = v => `${Math.round(v * 100)}%`;
  return m.agreement >= st.minAgreement
    ? { outcome: 'pass', text: `Meets the criterion: ${pct(m.agreement)} class agreement on ${m.n} comparison${m.n === 1 ? '' : 's'} (needed ${pct(st.minAgreement)})`, thin }
    : { outcome: 'fail', text: `Below the criterion: ${pct(m.agreement)} class agreement on ${m.n} comparison${m.n === 1 ? '' : 's'} (needed ${pct(st.minAgreement)})`, thin };
}

// ---------------- storage of reference datasets ----------------
const refsDir = pdir => path.join(vdir(pdir), 'references');
function readSettings(pdir) { return cleanSettings(readJSON(path.join(vdir(pdir), 'settings.json'), {})); }
function writeSettings(pdir, s) { const c = cleanSettings(s); writeJSON(path.join(vdir(pdir), 'settings.json'), c); return c; }
function listRefs(pdir) {
  let names = [];
  try { names = fs.readdirSync(refsDir(pdir)).filter(n => /^RF\d{3,}$/.test(n)).sort(); } catch { /* none yet */ }
  return names.map(n => readJSON(path.join(refsDir(pdir), n, 'meta.json'), null)).filter(Boolean);
}
function readRef(pdir, id) {
  if (!/^RF\d{3,}$/.test(id)) throw new Error('Unknown reference dataset');
  const meta = readJSON(path.join(refsDir(pdir), id, 'meta.json'), null);
  const recs = readJSON(path.join(refsDir(pdir), id, 'records.json'), null);
  if (!meta || !recs) throw new Error(`Reference dataset ${id} could not be read`);
  return { meta, records: recs.records || [] };
}
function saveRef(pdir, meta, records, source) {
  const have = listRefs(pdir).map(m => +m.id.slice(2));
  let all = [];
  try { all = fs.readdirSync(refsDir(pdir)).concat(fs.existsSync(path.join(refsDir(pdir), '.removed')) ? fs.readdirSync(path.join(refsDir(pdir), '.removed')) : []); } catch { /* new */ }
  const used = new Set(have.concat(all.map(n => (/^RF(\d{3,})/.exec(n) || [])[1]).filter(Boolean).map(Number)));
  let n = 1; while (used.has(n)) n++;
  const id = `RF${String(n).padStart(3, '0')}`;
  const dir = J.inside(pdir, 'validation', 'references', id);
  if (source && source.buf) fs.writeFileSync(path.join(dir, `source${source.ext}`), source.buf);
  writeJSON(path.join(dir, 'records.json'), { version: VERSION, records });
  const m = { ...meta, id, version: VERSION };
  writeJSON(path.join(dir, 'meta.json'), m);
  return m;
}
function removeRef(pdir, id) {
  if (!/^RF\d{3,}$/.test(id)) throw new Error('Unknown reference dataset');
  const src = path.join(refsDir(pdir), id);
  if (!fs.existsSync(src)) throw new Error('Unknown reference dataset');
  const dst = path.join(refsDir(pdir), '.removed', `${id}_${new Date().toISOString().replace(/[:.]/g, '-')}`);
  J.subfolder(path.dirname(dst));
  fs.renameSync(src, dst);
  return dst;
}
function readSample(pdir) { return readJSON(path.join(vdir(pdir), 'sample.json'), null); }
function writeSample(pdir, s) { writeJSON(path.join(vdir(pdir), 'sample.json'), s); return s; }

module.exports = {
  VERSION, DEFAULTS, LIMITS, CLASS_KEYS, CLASS_LABELS, STATUS, STATUS_LABELS, ISSUES, KINDS, VALUE_KINDS, DEFAULT_THRESHOLDS,
  cleanSettings, parsePeaks, periodOf, validTz, tzOffsetMin, zonedToUtc, parseTime,
  parseCSV, parseGeoJSON, guessMapping, classMapOf, classify, buildRecords, checkMeta,
  linkIndex, nearestLink, projectOn, pointAt, alongside, OVERLAP_PX, SPACING, wayIntervals, observe, cutLine, wardAt,
  timeline, nearestSnapshot, compareRef, rng, drawSample, sampleStatus,
  metrics, verdict, readReviews, addReviews, reviewState,
  readSettings, writeSettings, listRefs, readRef, saveRef, removeRef, readSample, writeSample, vdir,
};
