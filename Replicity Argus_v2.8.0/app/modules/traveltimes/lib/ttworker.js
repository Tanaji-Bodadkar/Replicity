'use strict';
// Worker thread of the travel-time screens and exports: reads the stored readings and analyses them off the main process,
// apart from the analytics worker, so that a long traffic-map analysis never delays them.
// Messages: { id, op, args } -> { id, ok, data | error }.
const { parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const ST = require('./ttstore');
const TA = require('./ttanalysis');
const X = require('./ttexport');
require('../../../core/lib/jsonfile').onBroken = x => parentPort.postMessage({ broken: x });

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
// Rounds of the captures that were missed or skipped (capture/history.jsonl; the last line of a round is valid).
function history(pdir) {
  let txt = ''; try { txt = fs.readFileSync(path.join(pdir, 'capture', 'history.jsonl'), 'utf8'); } catch { return []; }
  const by = new Map();
  for (const l of txt.split('\n')) { if (!l) continue; try { const r = JSON.parse(l); if (r.job && r.t) by.set(r.job + '|' + r.t + (r.manual ? 'm' : ''), r); } catch { /* cut-off line */ } }
  return [...by.values()];
}
// Selection and comparison period; the low-traffic hours are read from every stored day.
function input(a) {
  const q = a.q || {}, lastDay = ST.days(a.pdir).pop() || null, c = a.compareQ || (a.auto ? TA.autoPeriod(q, lastDay) : null), lo = [q.dateFrom, c && c.dateFrom], hi = [q.dateTo, c && c.dateTo], book = readJSON(path.join(a.pdir, 'capture', 'jobs.json'), { jobs: [] });
  const range = { dateFrom: q.dateFrom && (!c || c.dateFrom) ? lo.filter(Boolean).sort()[0] : null, dateTo: q.dateTo && (!c || c.dateTo) ? hi.filter(Boolean).sort().pop() : null, ids: q.ids && q.ids.length ? q.ids : null };
  const rd = ST.readings(a.pdir, range), st = TA.cleanSettings(a.settings);
  return { rows: rd.rows, duplicates: rd.duplicates, bad: rd.bad, defs: ST.readDefs(a.pdir), items: a.items || [], tz: a.tz, q, compareQ: a.compareQ || null, auto: !!a.auto, lastDay, settings: st, jobs: (book.jobs || []).concat(book.removed || []), history: history(a.pdir), low: ST.lowTraffic(a.pdir, a.tz, st.refFrom, st.refTo) };
}
const run = a => { const i = Object.assign(input(a), { geoms: ST.readGeoms(a.pdir) }); return TA.analyse(i); };
const picked = i => { const s = TA.selector(i.q, i.tz), cur = new Map(i.items.map(x => [x.id, x])), ro = i.q.routes && i.q.routes.length ? new Set(i.q.routes) : null; return i.rows.filter(o => s.keep(o.slot) && (!ro || ro.has(((cur.get(o.id) || i.defs[o.def]) || {}).route || ''))); };

// The readings of the selection. Their analysis (r) and the description of the export (meta) are made when a file needs them.
function selected(a) {
  const i = Object.assign(input(a), { geoms: ST.readGeoms(a.pdir) }), s = { i, geoms: i.geoms, rows: picked(i) }, once = (k, f) => Object.defineProperty(s, k, { get() { const v = f(); Object.defineProperty(s, k, { value: v }); return v; }, configurable: true });
  once('r', () => TA.analyse(i));
  once('meta', () => { const r = s.r; return { project: a.project, project_id: a.pid, time_zone: a.tz, filters: a.filterText, readings: r.totals.n, first: X.local(r.meta.first, a.tz), last: X.local(r.meta.last, a.tz), sources: r.meta.sources, thresholds: r.meta.settings, app: a.app, generated_at: new Date().toISOString() }; });
  return s;
}
// A file from texts that come one after the other.
function writeParts(file, parts) { const fd = fs.openSync(file, 'w'); try { for (const p of typeof parts === 'string' ? [parts] : parts) fs.writeFileSync(fd, p); } finally { fs.closeSync(fd); } }
const SINGLE = {
  'readings-csv': (a, s) => X.readingsCsv(a.pid, s.i.defs, s.rows, a.tz), 'summary-csv': (a, s) => X.summaryCsv(s.r, a.links), 'routes-geojson': (a, s) => X.routesGeojson(s.r, s.geoms, s.meta, a.links),
  'collector-csv': (a, s) => X.collectorCsv(s.i.defs, s.rows),
};
const packageFiles = (a, s) => [
  ['readings.csv', () => SINGLE['readings-csv'](a, s)], ['subpaths.csv', () => SINGLE['summary-csv'](a, s)], ['times_of_day.csv', () => X.hoursCsv(s.r)], ['routes.geojson', () => SINGLE['routes-geojson'](a, s)],
  ['columns.csv', () => X.columnsCsv()], ['metadata.json', () => JSON.stringify(Object.assign({}, s.meta, { totals: s.r.totals, quality: s.r.quality }), null, 1)],
];

const ops = {
  stats: a => ST.stats(a.pdir),
  analyse(a) { const t0 = Date.now(), r = run(a); r.ms = Date.now() - t0; return r; },
  series(a) { const i = input(Object.assign({}, a, { q: Object.assign({}, a.q, { ids: [a.id] }), compareQ: null })); return TA.series(i, a.id); },
  lines(a) { return Object.fromEntries(ST.readGeoms(a.pdir, a.hashes)); },
  // The stored records behind the figures, newest first. a.show: 'all' | 'failed'
  records(a) {
    const i = input(a), all = picked(i).reverse(), rows = a.show === 'failed' ? all.filter(o => o.status !== 'OK') : all, at = a.offset | 0, TT = require('./ttmath');
    return { total: rows.length, all: all.length, failed: a.show === 'failed' ? rows.length : all.filter(o => o.status !== 'OK').length, rows: rows.slice(at, at + Math.min(500, a.limit || 100)).map(o => { const d = i.defs[o.def] || {}; return { o: Object.assign({}, o, { cong: o.cong ? Object.assign({}, o.cong, { seg: undefined }) : null }), def: d, d: TT.derive(o, d.refLengthM), file: `traveltimes/obs/${require('../../../core/lib/schedule').localParts(o.slot, a.tz).date}.jsonl` }; }) };
  },
  export(a) {
    const s = selected(a);
    if (!s.rows.length) throw new Error('There are no travel-time readings in this selection.');
    const one = SINGLE[a.kind];
    if (one) { writeParts(a.target, one(a, s)); return true; }
    const { ZipWriter } = require('../../../core/lib/zip'), z = new ZipWriter(a.target), add = (n, d) => (typeof d === 'string' ? z.add(n, d) : z.addParts(n, d));
    try {
      if (a.kind === 'collector-zip') for (const [n, d] of X.collectorFiles(s.i.defs, s.rows, s.geoms)) add(n, d);
      else for (const [n, make] of packageFiles(a, s)) add(n, make());
      z.finish();
    } catch (e) { z.abort(); throw e; }
    return true;
  },
  // The files of the package in the folder a.dir (project package). Returns their names, or null without readings.
  files(a) {
    const s = selected(a); if (!s.rows.length) return null;
    fs.mkdirSync(a.dir, { recursive: true });
    return packageFiles(a, s).map(([n, make]) => { writeParts(path.join(a.dir, n), make()); return n; });
  },
};
parentPort.on('message', ({ id, op, args }) => {
  try { if (!ops[op]) throw new Error('Unknown operation: ' + op); parentPort.postMessage({ id, ok: true, data: ops[op](args || {}) }); } catch (e) { parentPort.postMessage({ id, ok: false, error: e.message }); }
});
