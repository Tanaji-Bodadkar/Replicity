'use strict';
/* Travel-time readings of a project, stored as plain files in <project>/traveltimes/:

     obs/<YYYY-MM-DD>.jsonl   one JSON object per line and reading, appended as each answer arrives and never rewritten.
                              The day is the scheduled day in the project's time zone.
     defs.json                every subpath definition that readings were collected with. A reading names its definition
                              (SP0001@1a2b3c4d), so changing the coordinates of a subpath later never re-labels old readings.
     geoms.jsonl              each distinct route line once, named by the hash of its points
     imports.json             result files of the collector script that were imported
     index.json               counts per day file (a cache; it can be deleted)

   Reading: { v, id, ref, def, job | imp, slot, round, req, res (ms since 1970, UTC), status, tries, dur, typ (s),
              dist, snapS, snapE (m), geom, cong, src, profile, late }
     slot   scheduled time of the round      round  when the round really started      req / res  request and answer
     dur, typ, dist   exactly as Mapbox returned them (see ttmath.js for what is calculated from them)
     src    'mapbox' collected by Argus · 'linktt' imported from the collector script · 'simulated' test server
   A subpath has one valid reading per scheduled time: the first successful one, else the last failed one. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const TT = require('./ttmath');
const SCH = require('../../../core/lib/schedule');
const J = require('../../../core/lib/jsonfile');

const VERSION = 1;
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const dirOf = pdir => path.join(pdir, 'traveltimes');
const obsDir = pdir => path.join(dirOf(pdir), 'obs');
const dayFile = (pdir, date) => path.join(obsDir(pdir), date + '.jsonl');
const sha = s => crypto.createHash('sha1').update(s).digest('hex');
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeJSON(f, o) { fs.writeFileSync(f + '.tmp', JSON.stringify(o, null, 1)); fs.renameSync(f + '.tmp', f); }

// ---------- definitions ----------
function defKey(it) { return `${it.id}@${sha(JSON.stringify([it.start.lat, it.start.lon, it.end.lat, it.end.lon, (it.via || []).map(v => [v.lat, v.lon]), it.refLengthM == null ? null : it.refLengthM])).slice(0, 8)}`; }
const defOf = it => ({ id: it.id, ref: it.ref, route: it.route || '', name: it.name || '', from: it.from || '', to: it.to || '', start: it.start, end: it.end, via: it.via || [], refLengthM: it.refLengthM == null ? null : it.refLengthM });
const defsFile = pdir => path.join(dirOf(pdir), 'defs.json');
const readDefs = pdir => J.read(defsFile(pdir), { defs: {} }).defs || {};
function saveDefs(pdir, items) {
  const defs = readDefs(pdir);
  let changed = false;
  for (const it of items) { const k = defKey(it); if (!defs[k]) { defs[k] = Object.assign(defOf(it), { first: new Date().toISOString() }); changed = true; } }
  if (changed) J.write(defsFile(pdir), { version: VERSION, defs });
  return defs;
}

// ---------- append ----------
const geomSeen = new Map(); // project folder -> { size, set }
function knownGeoms(pdir) {
  const f = path.join(dirOf(pdir), 'geoms.jsonl');
  let size = 0; try { size = fs.statSync(f).size; } catch { /* none yet */ }
  const c = geomSeen.get(pdir);
  if (c && c.size === size) return c;
  const set = new Set();
  if (size) for (const l of fs.readFileSync(f, 'utf8').split('\n')) { const m = /^\{"h":"([0-9a-f]+)"/.exec(l); if (m && l.endsWith('}')) set.add(m[1]); }
  const o = { size, set };
  geomSeen.set(pdir, o);
  return o;
}
function saveGeom(pdir, coords) {
  const h = sha(JSON.stringify(coords)).slice(0, 12), k = knownGeoms(pdir);
  if (!k.set.has(h)) {
    const fd = J.openAppend(path.join(dirOf(pdir), 'geoms.jsonl'));
    try { fs.appendFileSync(fd, JSON.stringify({ h, c: coords }) + '\n'); k.size = fs.fstatSync(fd).size; } finally { fs.closeSync(fd); }
    k.set.add(h);
  }
  return h;
}
function readGeoms(pdir, want) {
  const out = new Map(), set = want ? new Set(want) : null;
  let txt = ''; try { txt = fs.readFileSync(path.join(dirOf(pdir), 'geoms.jsonl'), 'utf8'); } catch { return out; }
  for (const l of txt.split('\n')) {
    const m = /^\{"h":"([0-9a-f]+)"/.exec(l);
    if (!m || (set && !set.has(m[1]))) continue;
    try { const g = JSON.parse(l); out.set(g.h, g.c); } catch { /* cut-off line */ }
  }
  return out;
}

// Writes the readings of one round as they arrive. meta: { slot, round, tz, job | imp, src, profile, late }.
class RoundWriter {
  constructor(pdir, items, meta) {
    this.pdir = pdir; this.meta = meta;
    this.date = SCH.localParts(meta.slot, meta.tz).date;
    saveDefs(pdir, items);
    J.inside(pdir, 'traveltimes', 'obs');
    this.fd = J.openAppend(dayFile(pdir, this.date));
    this.ok = 0; this.failed = 0;
  }
  add(item, r) {
    const m = this.meta;
    const o = { v: VERSION, id: item.id, ref: item.ref, def: defKey(item) };
    if (m.job) o.job = m.job; else if (m.imp) o.imp = m.imp;
    Object.assign(o, { slot: m.slot, round: m.round, req: r.req == null ? null : r.req, res: r.res == null ? null : r.res, status: r.status, tries: r.tries || 0,
      dur: r.dur == null ? null : r.dur, typ: r.typ == null ? null : r.typ, dist: r.dist == null ? null : r.dist, snapS: TT.round(r.snapS, 2), snapE: TT.round(r.snapE, 2),
      geom: r.geometry ? saveGeom(this.pdir, r.geometry) : null });
    if (r.cong) o.cong = r.cong;
    o.src = m.src; if (m.profile) o.profile = m.profile; if (m.late) o.late = 1; if (r.rounded) o.rounded = 1;
    fs.appendFileSync(this.fd, JSON.stringify(o) + '\n');
    if (o.status === 'OK') this.ok++; else this.failed++;
    return o;
  }
  close() { const fd = this.fd; if (fd == null) return; this.fd = null; try { J.flush(fd); } finally { fs.closeSync(fd); } }
}

// ---------- read ----------
function days(pdir) { try { return fs.readdirSync(obsDir(pdir)).map(f => DAY_FILE.exec(f)).filter(Boolean).map(m => m[1]).sort(); } catch { return []; } }
const dayCache = new Map();     // file -> { size, mtime, rows, bad, one }; least recently used entries go first
const CACHE_ROWS = 1000000;
// Texts that repeat in every reading (IDs, names of route lines) are kept in memory once.
const texts = new Map(), TEXTS = ['id', 'ref', 'def', 'job', 'imp', 'status', 'geom', 'src', 'profile'];
const shared = o => { for (const k of TEXTS) { const s = o[k]; if (typeof s !== 'string') continue; const t = texts.get(s); if (t === undefined) texts.set(s, s); else o[k] = t; } return o; };
const usable = o => !!(o && o.id && Number.isFinite(o.slot));
function readDay(pdir, date) {
  const f = dayFile(pdir, date);
  let st; try { st = fs.statSync(f); } catch { return { rows: [], bad: 0 }; }
  const c = dayCache.get(f);
  if (c && c.size === st.size && c.mtime === st.mtimeMs) { dayCache.delete(f); dayCache.set(f, c); return c; }
  const txt = fs.readFileSync(f, 'utf8');
  let rows = [], bad = 0;
  // All lines at once is the quick way. A file with a damaged line is read line by line.
  try { const all = JSON.parse(`[${txt.trimEnd().replaceAll('\n', ',')}]`); rows = all.filter(usable); bad = all.length - rows.length; } catch {
    const lines = txt.split('\n');
    lines.forEach((l, i) => {
      if (!l) return;
      try { const o = JSON.parse(l); if (usable(o)) rows.push(o); else bad++; } catch { if (i < lines.length - 1) bad++; } // the last line may still be being written
    });
  }
  rows.forEach(shared);
  const e = { size: st.size, mtime: st.mtimeMs, rows, bad, one: null };
  dayCache.delete(f); dayCache.set(f, e);
  let n = 0; for (const x of dayCache.values()) n += x.rows.length;
  for (const [k, x] of dayCache) { if (n <= CACHE_ROWS || k === f) break; n -= x.rows.length; dayCache.delete(k); }
  return e;
}
// One reading per subpath and scheduled time: the first successful one, else the last failed one. In the order of time, then ID.
function unique(rows) {
  const slots = new Map(); let duplicates = 0, slot = null, by = null;
  for (const o of rows) {
    if (o.slot !== slot) { slot = o.slot; by = slots.get(slot); if (!by) slots.set(slot, by = new Map()); }
    const c = by.get(o.id);
    if (c && c.status === 'OK') { if (o.status === 'OK') duplicates++; continue; }
    by.set(o.id, o);
  }
  const out = [];
  for (const t of [...slots.keys()].sort((a, b) => a - b)) for (const o of [...slots.get(t).values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) out.push(o);
  return { rows: out, duplicates };
}
const uniqueOfDay = (pdir, date) => { const e = readDay(pdir, date); return e.one || (e.one = unique(e.rows)); };
// q: { from, to } scheduled time in ms (both included), { dateFrom, dateTo } local dates, { ids } subpaths, { job }.
function readings(pdir, q = {}) {
  const near = (t, n) => SCH.addDays(new Date(t).toISOString().slice(0, 10), n); // a local date is at most one day away from the UTC date
  const lo = q.dateFrom ? SCH.addDays(q.dateFrom, -1) : q.from != null ? near(q.from, -1) : null, hi = q.dateTo ? SCH.addDays(q.dateTo, 1) : q.to != null ? near(q.to, 1) : null;
  const list = days(pdir).filter(d => !(lo && d < lo) && !(hi && d > hi)), ids = q.ids ? new Set(q.ids) : null;
  let bad = 0;
  // Whole days that follow each other are already in order and without second readings.
  if (!ids && q.from == null && q.to == null && !q.job) {
    const rows = []; let duplicates = 0, last = -Infinity, follow = true;
    for (const d of list) {
      const one = uniqueOfDay(pdir, d);
      bad += readDay(pdir, d).bad; duplicates += one.duplicates;
      if (one.rows.length && one.rows[0].slot <= last) { follow = false; break; }
      for (const o of one.rows) rows.push(o);
      if (one.rows.length) last = one.rows[one.rows.length - 1].slot;
    }
    if (follow) return { rows, duplicates, bad };
    bad = 0;
  }
  const all = [];
  for (const d of list) {
    const r = readDay(pdir, d);
    bad += r.bad;
    for (const o of r.rows) if ((!ids || ids.has(o.id)) && (q.from == null || o.slot >= q.from) && (q.to == null || o.slot <= q.to) && (!q.job || o.job === q.job)) all.push(o);
  }
  const u = unique(all);
  return { rows: u.rows, duplicates: u.duplicates, bad };
}
// Travel times (min) of every stored day between two times of day, by subpath definition: Map(def -> [min]). Read day by
// day, and kept per unchanged day file, so that months of readings need little memory.
const lowCache = new Map();
function lowTraffic(pdir, tz, from, to) {
  const a = SCH.hm(from), b = SCH.hm(to), out = new Map();
  for (const d of days(pdir)) {
    const f = dayFile(pdir, d), st = fs.statSync(f), key = [f, st.size, st.mtimeMs, tz, a, b].join('|');
    let m = lowCache.get(f);
    if (!m || m.key !== key) {
      m = { key, by: new Map() };
      for (const o of uniqueOfDay(pdir, d).rows) {
        if (o.status !== 'OK' || !TT.pos(o.dur)) continue;
        const min = SCH.localParts(o.slot, tz).min;
        if (a <= b ? min < a || min > b : min < a && min > b) continue;
        if (!m.by.has(o.def)) m.by.set(o.def, []);
        m.by.get(o.def).push(o.dur / 60);
      }
      lowCache.set(f, m);
    }
    for (const [k, v] of m.by) { if (!out.has(k)) out.set(k, []); out.get(k).push(...v); }
  }
  return out;
}
// Totals of the project, from the cached counts of unchanged day files.
function stats(pdir) {
  const f = path.join(dirOf(pdir), 'index.json');
  const ix = readJSON(f, null) || {};
  const old = ix.version === VERSION && ix.files ? ix.files : {};
  const files = {}; let changed = false;
  for (const d of days(pdir)) {
    let st; try { st = fs.statSync(dayFile(pdir, d)); } catch { continue; }
    const c = old[d];
    if (c && c.size === st.size && c.mtime === st.mtimeMs) { files[d] = c; continue; }
    const r = readDay(pdir, d), u = uniqueOfDay(pdir, d);
    const ok = u.rows.filter(o => o.status === 'OK');
    files[d] = { size: st.size, mtime: st.mtimeMs, readings: u.rows.length, ok: ok.length, duplicates: u.duplicates, bad: r.bad, rounds: new Set(u.rows.map(o => o.slot)).size, subpaths: [...new Set(u.rows.map(o => o.id))],
      first: u.rows.length ? u.rows[0].slot : null, last: u.rows.length ? u.rows[u.rows.length - 1].slot : null, lastOk: ok.length ? ok[ok.length - 1].slot : null, simulated: u.rows.filter(o => o.src === 'simulated').length };
    changed = true;
  }
  if (changed || Object.keys(old).length !== Object.keys(files).length) { try { writeJSON(f, { version: VERSION, files }); } catch { /* read-only folder: counted again next time */ } }
  const a = Object.values(files), sum = k => a.reduce((s, x) => s + (x[k] || 0), 0);
  const min = k => a.reduce((m, x) => (x[k] != null && (m == null || x[k] < m) ? x[k] : m), null), max = k => a.reduce((m, x) => (x[k] != null && (m == null || x[k] > m) ? x[k] : m), null);
  return { days: a.length, readings: sum('readings'), ok: sum('ok'), failed: sum('readings') - sum('ok'), duplicates: sum('duplicates'), bad: sum('bad'), rounds: sum('rounds'), simulated: sum('simulated'), bytes: sum('size'),
    subpaths: new Set(a.flatMap(x => x.subpaths)).size, first: min('first'), last: max('last'), lastOk: max('lastOk'), dateFrom: Object.keys(files)[0] || null, dateTo: Object.keys(files).pop() || null };
}

// ---------- import of LinkTT files ----------
const importsFile = pdir => path.join(dirOf(pdir), 'imports.json');
const readImports = pdir => J.read(importsFile(pdir), { imports: [] }).imports || [];
// Rows of a LinkTT CSV: { rows: [{ line, def, slot, … }], errors: [{ line, message }] }. geojson: text of the file
// written next to it (unrounded travel time and distance, route line), or null.
function parseLinkTT(csvBuf, name, geojson) {
  const { readTable } = require('../../../core/lib/tableread');
  const table = readTable(csvBuf, name).sheets[0].rows;
  const head = (table[0] || []).map(v => String(v == null ? '' : v).trim().toLowerCase());
  const col = Object.fromEntries(head.map((h, i) => [h, i]));
  const need = ['start_lat', 'start_lon', 'end_lat', 'end_lon', 'travel_time'].filter(k => col[k] == null);
  if (col.subpath_id == null && col.subpath == null) need.unshift('subpath_id');
  if (col.scheduled_time_ist == null && col.request_started_ist == null) need.push('scheduled_time_ist');
  if (need.length) throw new Error(`${name} is not a result file of the Mapbox collector: the column${need.length === 1 ? '' : 's'} ${need.join(', ')} ${need.length === 1 ? 'is' : 'are'} missing.`);
  const geo = new Map();
  if (geojson) { try { for (const f of JSON.parse(geojson).features || []) if (f.properties && f.properties.subpath_id != null) geo.set(String(f.properties.subpath_id), f); } catch { /* the CSV is complete without it */ } }
  const rows = [], errors = [];
  table.slice(1).forEach((r, i) => {
    if (!r || !r.some(v => v != null && String(v).trim() !== '')) return;
    const line = i + 2, at = k => (col[k] == null || r[col[k]] == null ? '' : String(r[col[k]]).trim()), n = k => TT.num(at(k));
    const ref = (at('subpath_id') || at('subpath')).replace(/\.0+$/, '');
    if (ref === 'subpath_id') return; // a repeated header in a joined file
    const time = k => { const v = at(k); if (!v) return null; const t = Date.parse(/([zZ]|[-+]\d{2}:?\d{2})$/.test(v) ? v : v.replace(' ', 'T') + '+05:30'); return Number.isFinite(t) ? t : null; };
    const slot = time('scheduled_time_ist') || time('request_started_ist');
    const start = { lat: n('start_lat'), lon: n('start_lon') }, end = { lat: n('end_lat'), lon: n('end_lon') };
    if (!ref) { errors.push({ line, message: 'no subpath ID' }); return; }
    if ([start.lat, start.lon, end.lat, end.lon].some(v => v == null) || Math.abs(start.lat) > 90 || Math.abs(end.lat) > 90) { errors.push({ line, message: 'no valid coordinates' }); return; }
    if (slot == null) { errors.push({ line, message: 'no scheduled time' }); return; }
    const g = geo.get(ref), gp = g && g.properties;
    const tt = n('travel_time'), hist = n('historic'), dist = n('api_distance');
    const exact = gp && TT.pos(gp.travel_time_min) && tt != null && Math.abs(TT.round(gp.travel_time_min) - tt) < 1e-9; // the same reading
    const dur = exact ? gp.travel_time_min * 60 : tt != null && tt > 0 ? tt * 60 : null;
    // The typical time is written with two decimals (minutes), the delay in % was calculated before rounding: the time
    // that gives this percentage is closer to Mapbox's value. Used only when it rounds to the written time.
    const pct = n('delay_vs_typical_pct'), back = dur != null && pct != null && pct > -100 ? dur / (1 + pct / 100) : null;
    const typ = hist == null || !(hist > 0) ? null : back != null && TT.round(back / 60) === hist ? back : hist * 60;
    rows.push({ line, slot, def: { ref, route: at('route'), name: at('direction'), from: at('from'), to: at('to'), start, end, refLengthM: TT.pos(n('distance')) ? n('distance') : null },
      round: time('snapshot_started_ist') || slot, req: time('request_started_ist'), res: time('response_received_ist'), status: dur != null ? 'OK' : at('status') || 'Failed', tries: 0,
      dur, typ, dist: exact && TT.pos(gp.api_distance_m) ? gp.api_distance_m : dist != null && dist > 0 ? dist : null, snapS: n('snap_start_m'), snapE: n('snap_end_m'),
      geometry: exact && g.geometry && g.geometry.type === 'LineString' ? g.geometry.coordinates : null, rounded: exact ? 0 : 1 });
  });
  return { rows, errors };
}
// files: [{ name, csv: Buffer, geojson: string | null }]. subpaths: the store of subpaths.js (changed in place: missing
// subpaths are added). dry: count only. Readings already present (same subpath and scheduled time) are not added again.
function importLinkTT(pdir, files, o) {
  const SPS = require('../../subpaths/lib/subpaths');
  const store = o.subpaths, before = new Set(store.items.map(i => i.id));
  const near = (a, b) => TT.haversineM(a.lat, a.lon, b.lat, b.lon) <= 30;
  // Stored readings by subpath and scheduled time: true with a travel time, false for a failed one. A valid reading is
  // stored once; a failed one only while nothing is stored for that time.
  const have = new Map(readings(pdir).rows.map(r => [r.id + '|' + r.slot, r.status === 'OK']));
  const rep = { files: [], added: 0, duplicates: 0, failedReadings: 0, errors: [], newSubpaths: [], dateFrom: null, dateTo: null };
  const known = readImports(pdir), impId = 'I' + String(known.length + 1).padStart(4, '0');
  const target = new Map(), rounds = new Map();
  const itemFor = d => {
    const k = JSON.stringify([d.ref, d.start, d.end, d.refLengthM]);
    if (target.has(k)) return target.get(k);
    let it = store.items.find(x => x.ref === d.ref && near(x.start, d.start) && near(x.end, d.end)) || null;
    if (!it) {
      let ref = d.ref; for (let i = 2; store.items.some(x => x.ref === ref); i++) ref = `${d.ref}-${i}`;
      it = SPS.addItem(store, Object.assign({}, d, { ref }), { kind: 'import', file: d.file || null, note: 'from Mapbox collector results' });
      rep.newSubpaths.push(ref);
    }
    // Readings keep the definition they were collected with, also when the subpath was edited since.
    const x = Object.assign({}, it, { start: d.start, end: d.end, refLengthM: d.refLengthM == null ? it.refLengthM : d.refLengthM, via: [] });
    target.set(k, x);
    return x;
  };
  for (const f of files) {
    const fr = { name: f.name, rows: 0, added: 0, duplicates: 0, routes: 0 };
    let p;
    try { p = parseLinkTT(f.csv, f.name, f.geojson); } catch (e) { rep.errors.push({ file: f.name, message: e.message }); rep.files.push(Object.assign(fr, { error: e.message })); continue; }
    for (const e of p.errors) rep.errors.push({ file: f.name, line: e.line, message: e.message });
    for (const r of p.rows) {
      fr.rows++;
      const it = itemFor(Object.assign({ file: f.name }, r.def)), key = it.id + '|' + r.slot;
      if (have.get(key) || (have.has(key) && r.status !== 'OK')) { fr.duplicates++; rep.duplicates++; continue; }
      have.set(key, r.status === 'OK'); if (r.status !== 'OK') rep.failedReadings++;
      fr.added++; rep.added++; if (r.geometry) fr.routes++;
      const d = SCH.localParts(r.slot, o.tz).date;
      if (!rep.dateFrom || d < rep.dateFrom) rep.dateFrom = d; if (!rep.dateTo || d > rep.dateTo) rep.dateTo = d;
      const rk = r.slot + '|' + r.round;
      if (!rounds.has(rk)) rounds.set(rk, { slot: r.slot, round: r.round, list: [] });
      rounds.get(rk).list.push([it, r]);
    }
    rep.files.push(fr);
  }
  rep.rounds = new Set([...rounds.values()].map(r => r.slot)).size;
  if (!o.dry && rep.added) {
    // Definitions and subpaths first: a reading never points to something that is not stored.
    if (store.items.some(i => !before.has(i.id))) SPS.save(pdir, store);
    for (const r of [...rounds.values()].sort((a, b) => a.slot - b.slot)) {
      const w = new RoundWriter(pdir, r.list.map(x => x[0]), { slot: r.slot, round: r.round, tz: o.tz, imp: impId, src: 'linktt', profile: 'driving-traffic' });
      try { for (const [it, x] of r.list) w.add(it, x); } finally { w.close(); }
    }
    known.push({ id: impId, at: new Date().toISOString(), files: rep.files, added: rep.added, duplicates: rep.duplicates, newSubpaths: rep.newSubpaths });
    J.write(importsFile(pdir), { version: VERSION, imports: known });
    rep.id = impId;
  }
  return rep;
}

// ---------- export in the format of the collector script ----------
// defs: definitions by key (readDefs). rows: readings. One table with every round, like LinkTT_combined.csv.
function linkttRows(defs, rows) { return rows.map(o => (defs[o.def] ? TT.linkttRow(defs[o.def], o) : null)).filter(Boolean); }
function linkttGeojson(defs, rows, geoms) {
  const features = [];
  for (const o of rows) {
    const d = defs[o.def], g = o.geom && geoms.get(o.geom);
    if (!d || !g) continue;
    const x = TT.derive(o, d.refLengthM), id = d.ref || d.id;
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: g }, properties: { subpath_id: id, route: d.route, subpath: id, direction: d.name, reference_distance_m: d.refLengthM, api_distance_m: x.distM, travel_time_min: x.travelMin, distance_validation: x.check } });
  }
  return { type: 'FeatureCollection', features };
}
const linkttName = slot => `LinkTT_${TT.isoAt(slot, TT.IST_MIN).slice(0, 19).replace('T', '_').replace(/:/g, '-')}`;

module.exports = { VERSION, dirOf, dayFile, defKey, defOf, readDefs, saveDefs, saveGeom, readGeoms, RoundWriter, days, readDay, unique, readings, lowTraffic, stats, readImports, parseLinkTT, importLinkTT, linkttRows, linkttGeojson, linkttName };
