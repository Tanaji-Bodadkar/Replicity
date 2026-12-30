'use strict';
/* Travel times from Mapbox: collecting them (a source of captures), their figures and records for the screens (worked out in
   lib/ttworker.js), import of result files of the Mapbox collector script, exports, and the Argus road links along the routes. */
const fs = require('fs');
const path = require('path');
const { dialog, net } = require('electron');
const P = require('../../core/lib/projects');
const SPS = require('../subpaths/lib/subpaths');
const ST = require('./lib/ttstore');
const TA = require('./lib/ttanalysis');
const MB = require('./lib/mapbox');
const SCH = require('../../core/lib/schedule');
const { client } = require('../../core/lib/analytics');
const { mapboxSource } = require('./lib/capturesource');

const KINDS = {
  'readings-csv': ['travel_time_readings', 'csv', 'Every reading (CSV)'], 'summary-csv': ['travel_times_by_subpath', 'csv', 'Results per subpath (CSV)'], 'collector-csv': ['LinkTT_combined', 'csv', 'Collector format, one table (CSV)'],
  'collector-zip': ['LinkTT_files', 'zip', 'Collector format, one CSV and GeoJSON per round (ZIP)'], 'routes-geojson': ['travel_time_routes', 'geojson', 'Routes with results (GeoJSON)'], package: ['travel_times', 'zip', 'Everything with column descriptions (ZIP)'],
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// The active filters in words, as written into exports.
function filterText(q = {}) {
  const a = [];
  a.push(q.dateFrom || q.dateTo ? (q.dateFrom === q.dateTo ? SCH.toDMY(q.dateFrom) : `${q.dateFrom ? SCH.toDMY(q.dateFrom) : 'first day'} to ${q.dateTo ? SCH.toDMY(q.dateTo) : 'last day'}`) : 'all dates');
  if (q.dates) a[0] = q.dates.map(SCH.toDMY).join(', ');
  if (q.from || q.to) a.push(`${q.from || '00:00'}–${q.to || '23:59'}`);
  if (q.dows && q.dows.length && q.dows.length < 7) a.push(q.dows.map(d => DAYS[d]).join(', '));
  if (q.routes && q.routes.length) a.push('routes ' + q.routes.join(', '));
  if (q.ids && q.ids.length) a.push(`${q.ids.length} subpath${q.ids.length === 1 ? '' : 's'}`);
  return a.join(' · ');
}

// A selection of the Dashboard (times as HHMM) or of the export window (timeFrom, timeTo, dates) for travel times.
const colon = v => (v ? (String(v).includes(':') ? v : `${v.slice(0, 2)}:${v.slice(2, 4)}`) : null);
const asQuery = (f = {}) => ({ dates: f.dates && f.dates.length ? f.dates : null, dateFrom: f.dateFrom || null, dateTo: f.dateTo || null, from: colon(f.from || f.timeFrom), to: colon(f.to || f.timeTo), dows: f.dows || [], routes: [], ids: [] });

function register(ctx) {
  const { handle, send, logger, saveTarget, analytics } = ctx;
  // ARGUS_MAPBOX_URL points to a test server; its readings are marked as simulated.
  const source = mapboxSource({
    P, getToken: () => ctx.getKey('mapbox'), settings: () => ctx.settings().mapbox, base: process.env.ARGUS_MAPBOX_URL || null,
    // Not cached: the address holds the access token, and an old answer is not a new reading.
    fetch: (url, o) => net.fetch(url, Object.assign({ bypassCustomProtocolHandlers: true, cache: 'no-store' }, o)),
  });
  ctx.setting('mapbox', { fallback: () => ({}), clean: v => MB.cleanOptions(Object.assign({}, source.options(null), v)), show: () => source.options(null) });   // for new captures; only changed values are stored
  ctx.provide('capture-source', source);
  handle('mapbox:check', token => source.checkToken(token));
  // Start screen: the counts kept beside the readings; only then is the store asked.
  ctx.on('summary', s => {
    if (s.missing || s.error || !fs.existsSync(path.join(P.dir(s.id), 'traveltimes', 'obs'))) return null;
    const st = ST.stats(P.dir(s.id));
    return st.readings ? { travelTimes: { readings: st.readings, dateFrom: st.dateFrom, dateTo: st.dateTo } } : null;
  });

  const worker = client(path.join(__dirname, 'lib', 'ttworker.js'), { name: 'Travel-time worker', idleMs: 5 * 60000 });
  const args = (id, q, compareQ) => {
    const p = P.need(id);
    const pdir = P.dir(id);
    return { pdir, pid: id, project: p.name, app: P.APP_VERSION, tz: SCH.validTz(p.timezone) ? p.timezone : 'UTC', items: SPS.load(pdir).items, q: q || {}, compareQ: compareQ || null, settings: p.travelTimeSettings };
  };
  // Argus road links along route lines: { hash: [[link ID, metres], …] }, empty while there is no road network.
  async function linksOf(id, hashes) {
    const a = ctx.scope(id), want = [...new Set((hashes || []).filter(Boolean))];
    if (!a || !want.length) return {};
    const lines = [...ST.readGeoms(a.pdir, want)];
    return (lines.length && await analytics.call('traveltimes/ttLinks', Object.assign({}, a, { lines }))) || {};
  }
  handle('tt:stats', async id => { const a = args(id); return Object.assign(await worker.call('stats', a), { imports: ST.readImports(a.pdir).slice(-20), subpathsDefined: a.items.length, settings: TA.cleanSettings(a.settings), timezone: a.tz }); });
  handle('tt:analyse', (id, q, compareQ) => worker.call('analyse', Object.assign(args(id, q, compareQ), { auto: !compareQ })));
  handle('tt:series', (id, spId, q) => worker.call('series', Object.assign(args(id, q), { id: spId })));
  handle('tt:records', (id, q, o) => worker.call('records', Object.assign(args(id, q), o || {})));
  handle('tt:lines', (id, hashes) => worker.call('lines', Object.assign(args(id), { hashes })));
  handle('tt:links', linksOf);
  handle('tt:settings', (id, patch) => {
    const p = P.need(id);
    p.travelTimeSettings = TA.cleanSettings(patch === null ? {} : Object.assign({}, p.travelTimeSettings, patch));
    P.save(p);
    return p.travelTimeSettings;
  });

  // ---------- results of the collector script ----------
  let pending = null;
  handle('tt:pick', async id => {
    const a = args(id);
    let files = process.env.ARGUS_OPEN_LINKTT ? process.env.ARGUS_OPEN_LINKTT.split(path.delimiter) : null;
    if (!files) {
      const r = await dialog.showOpenDialog(ctx.window(), { title: 'Import results of the Mapbox collector (LinkTT files)', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Collector results (CSV)', extensions: ['csv'] }] });
      if (r.canceled || !r.filePaths.length) return null;
      files = r.filePaths;
    }
    // A chosen GeoJSON file stands for the CSV of the same name, which brings its route lines along.
    files = [...new Set(files.map(f => { const c = f.replace(/\.(geo)?json$/i, '.csv'); return c !== f && fs.existsSync(c) ? c : f; }))];
    const list = files.map(f => {
      if (fs.statSync(f).size > 128 * 2 ** 20) throw new Error(`${path.basename(f)} is larger than 128 MB. Import the files of the single rounds instead.`);
      const g = f.replace(/\.csv$/i, '.geojson');
      return { name: path.basename(f), csv: fs.readFileSync(f), geojson: g !== f && fs.existsSync(g) ? fs.readFileSync(g, 'utf8') : null };
    }).sort((x, y) => (y.geojson ? 1 : 0) - (x.geojson ? 1 : 0) || (x.name < y.name ? -1 : 1)); // files with their route lines first
    pending = { id, token: require('crypto').randomBytes(8).toString('hex'), list };
    return Object.assign({ token: pending.token }, ST.importLinkTT(a.pdir, list, { tz: a.tz, subpaths: SPS.load(a.pdir), dry: true }));
  });
  handle('tt:import', (id, token) => {
    if (!pending || pending.id !== id || pending.token !== token) throw new Error('Choose the files again.');
    const a = args(id), rep = ST.importLinkTT(a.pdir, pending.list, { tz: a.tz, subpaths: SPS.load(a.pdir) });
    pending = null;
    if (rep.added) P.log(id, `Imported ${rep.added} travel-time readings of ${rep.rounds} rounds from ${rep.files.length} collector file${rep.files.length === 1 ? '' : 's'} (${rep.id})${rep.newSubpaths.length ? `, with ${rep.newSubpaths.length} new subpaths` : ''}${rep.duplicates ? `; ${rep.duplicates} were already stored` : ''}.`);
    send('traveltimes:changed', { projectId: id });
    return rep;
  });

  // ---------- for the Dashboard report and the project exports ----------
  // Null without readings, so that a project without travel times needs no worker.
  const any = id => ST.days(P.dir(id)).length > 0;
  const selection = async (id, f, compareF) => { if (!any(id)) return null; const r = await worker.call('analyse', args(id, asQuery(f), compareF ? asQuery(compareF) : null)); return r.meta.rounds ? r : null; };
  const linksFor = async (id, a) => { try { const l = await linksOf(id, (await worker.call('analyse', a)).items.map(i => i.geom)); return Object.keys(l).length ? l : null; } catch (e) { logger.warn(`Road links of the travel-time routes: ${e.message}`); return null; } };
  const files = async (id, f, dir) => { if (!any(id)) return null; const q = asQuery(f), a = Object.assign(args(id, q), { filterText: filterText(q), dir }); a.links = await linksFor(id, a); return worker.call('files', a); };

  // ---------- exports ----------
  handle('tt:export', async (id, kind, q) => {
    if (!KINDS[kind]) throw new Error('Unknown export');
    const a = Object.assign(args(id, q), { kind, filterText: filterText(q) }), [name, ext, label] = KINDS[kind];
    if (kind === 'summary-csv' || kind === 'routes-geojson' || kind === 'package') a.links = await linksFor(id, a);
    const target = await saveTarget(`${P.slug(a.project)}_${name}_${SCH.todayIn(a.tz)}.${ext}`, [{ name: label, extensions: [ext] }]);
    if (!target) return null;
    // Written next to the target first: an export that fails leaves no broken file behind.
    const part = target + '.partial';
    try { await worker.call('export', Object.assign(a, { target: part })); fs.renameSync(part, target); } catch (e) { fs.rmSync(part, { force: true }); throw e; }
    P.log(id, `Exported travel times (${kind}): ${path.basename(target)}`);
    return { target };
  });
  ctx.on('quit', () => worker.stop());
  // For the exports, the Dashboard report and Ask Argus: null when there are no readings in the selection.
  return { selection, files, any };
}
module.exports = { register, filterText, asQuery, KINDS };
