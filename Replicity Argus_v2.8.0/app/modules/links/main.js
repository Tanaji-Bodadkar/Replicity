'use strict';
/* Road links and wards as statistics: ward and link metrics from the snapshots (analytics worker), corrections by hand with
   their history, settings, preparing older snapshots, and the exports of both screens. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../../core/lib/projects');
const obsf = require('../../core/lib/obs');
const frameset = require('../../core/lib/frameset');
const { DEFAULTS, settingsOf } = require('../../core/lib/levels');
const { networkHeader } = require('../../core/lib/roads');
const LC = require('./lib/linkcorrections');
const LINKS = require('./lib/links');

const today = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD on the computer's clock, for file names
const keysOf = frames => frames.map(f => ({ date: f.date, hhmm: f.hhmm }));
function diffSettings(a, b) {
  const out = [];
  for (const k of Object.keys(b)) { const x = JSON.stringify(a[k]), y = JSON.stringify(b[k]); if (x !== y) out.push(`${k} ${x} → ${y}`); }
  return out.join('; ');
}

function register(ctx) {
  const { handle, handleFrames, send, logger, analytics } = ctx;
  // Arguments of an analysis in the worker. q: { dates, dateFrom, dateTo, from, to, dows, classes }.
  function analysisArgs(id, q, a = ctx.scope(id)) {
    if (!a) return null;
    const frames = frameset.byQuery(id, q), corr = LC.state(P.dir(id));
    return Object.assign({}, a, { frames: keysOf(frames), settings: P.load(id).analysisSettings, excluded: [...corr.excluded], verified: [...corr.verified], classes: q.classes, intervalMin: frameset.intervalMin(frames) });
  }
  // Ward / link analysis for exports. o.geometry: with the lines of the links.
  async function analysisFor(id, q, o = {}) {
    const a = ctx.scope(id), args = analysisArgs(id, q || {}, a);
    if (!args) return { none: 'osm' };
    const r = await analytics.call('links/analyse', args);
    if (!r) return { none: 'osm' };
    r.wardFeatures = a.wards ? a.wards.features : null;
    r.corrections = LC.read(P.dir(id)).entries;
    if (o.geometry) { const g = await analytics.call('links/geometry', a); r.geometry = g ? g.links : null; }
    return r;
  }

  // ---------- preparing snapshots ----------
  // Observation files (obs.bin) are missing for snapshots taken before v0.3 and outdated after an interrupted re-match.
  // Preparing matches those snapshots again (local only, cancellable).
  const jobs = new Map();
  const prepared = id => { const j = jobs.get(id); return j ? { running: true, done: j.done, total: j.total } : { running: false }; };
  function prepare(id) {
    if (jobs.has(id)) return prepared(id);
    const p = P.load(id), roads = ctx.service('roads');
    const head = networkHeader(path.join(P.dir(id), 'context', 'network.json'));
    if (!head) throw new Error('This project has no OpenStreetMap network yet.');
    const job = { done: 0, total: 0, ctl: new AbortController() };
    jobs.set(id, job);
    (async () => {
      const keys = P.frameKeys(id).filter(k => { const h = obsf.header(P.framePath(id, k.date, k.hhmm)); return !h || h.net !== head.fetched; });
      job.total = keys.length;
      let last = 0, failed = 0;
      for (const k of keys) {
        if (job.ctl.signal.aborted) break;
        try { roads.match(p, k.date, k.hhmm); } catch (e) { failed++; logger.warn(`Preparing ${k.date} ${k.hhmm} failed: ${e.message}`); }
        job.done++;
        if (Date.now() - last > 250) { last = Date.now(); send('links:prepare', { projectId: id, state: 'running', done: job.done, total: job.total }); }
        await new Promise(r => setImmediate(r));
      }
      jobs.delete(id);
      const cancelled = job.ctl.signal.aborted;
      if (job.total) P.log(id, `Link analysis: ${job.done} of ${job.total} snapshots prepared${failed ? ` (${failed} failed)` : ''}${cancelled ? ' (cancelled)' : ''}.`);
      send('links:prepare', { projectId: id, state: cancelled ? 'cancelled' : 'done', done: job.done, total: job.total, failed });
    })().catch(e => { jobs.delete(id); send('links:prepare', { projectId: id, state: 'failed', error: e.message }); });
    return { running: true, done: 0, total: 0 };
  }
  ctx.on('project-leaving', id => { const j = jobs.get(id); if (j) j.ctl.abort(); });
  ctx.on('quit', () => { for (const j of jobs.values()) j.ctl.abort(); });

  // ---------- commands ----------
  handle('links:summary', async id => {
    const a = ctx.scope(id);
    if (!a) return { none: 'osm' };
    const s = await analytics.call('links/summary', a);
    return Object.assign({ prepare: prepared(id), settings: settingsOf(P.load(id).analysisSettings), defaults: DEFAULTS }, s || { none: 'osm' });
  });
  handleFrames('links:analyse', async (id, q) => {
    const args = analysisArgs(id, q || {});
    if (!args) return { none: 'osm' };
    const text = await analytics.call('links/analyse', args, { text: true });
    return { text, prepare: prepared(id), query: q || {} };   // unpacked in ui/linkdata.js
  });
  handle('links:geometry', async id => { const a = ctx.scope(id); return a ? { text: await analytics.call('links/geometry', a, { text: true }) } : null; });
  handleFrames('links:series', async (id, linkId, q) => {
    const a = ctx.scope(id);
    return a ? analytics.call('links/series', Object.assign(a, { linkId, frames: keysOf(frameset.byQuery(id, q || {})), settings: P.load(id).analysisSettings })) : null;
  });
  handle('links:registry', async (id, linkId) => { const a = ctx.scope(id); return a ? analytics.call('links/registry', Object.assign(a, { linkId })) : null; });
  handle('links:corrections', (id, linkId) => LC.list(P.dir(id), linkId));
  handle('links:correct', (id, c) => {
    const reg = LINKS.readRegistry(P.dir(id));   // the network generation the corrected link IDs belong to
    const e = LC.apply(P.dir(id), c, { app: P.APP_VERSION, by: os.userInfo().username, generation: reg && reg.generation });
    const what = { exclude: 'excluded from analysis', include: 'included again', verify: 'marked as verified', unverify: 'verification removed', note: 'note added' }[e.action];
    P.log(id, `Link correction #${e.seq}: ${e.ids.length === 1 ? e.ids[0] : e.ids.length + ' links'} ${what}${e.reason ? ` (${e.reason})` : ''}.`);
    return LC.list(P.dir(id), e.ids.length === 1 ? e.ids[0] : undefined);
  });
  handle('links:settings', (id, s) => {
    const p = P.load(id);
    if (s === undefined || s === null) return { settings: settingsOf(p.analysisSettings), defaults: DEFAULTS };
    const next = s === 'defaults' ? null : settingsOf(s);
    const prev = settingsOf(p.analysisSettings);
    p.analysisSettings = next;
    P.save(p);
    P.log(id, next ? `Analysis settings changed: ${diffSettings(prev, next) || 'no change'}.` : 'Analysis settings reset to the defaults.');
    return { settings: settingsOf(p.analysisSettings), defaults: DEFAULTS };
  });
  handle('links:prepare', id => prepare(id));
  handle('links:prepareCancel', id => { const j = jobs.get(id); if (j) j.ctl.abort(); return !!j; });
  // Exports of the Wards / Links screens: kind wards-csv|wards-xlsx|wards-geojson|wards-kml|links-…; q: screen query.
  handle('links:export', async (id, kind, q, opts) => {
    if (!/^(wards|links)-(csv|xlsx|geojson|kml)$/.test(kind)) throw new Error('Unknown export');
    const [what, fmt] = kind.split('-'), ex = ctx.service('exports');
    const p = P.load(id);
    const la = await analysisFor(id, q || {}, { geometry: what === 'links' && (fmt === 'geojson' || fmt === 'kml') });
    if (!la || la.none) throw new Error('No ward or link analysis yet: the project needs the OpenStreetMap network and snapshots.');
    const d = { meta: ex.metaFor(id, q) };
    ex.attachLinks(d, la);
    if (q && q.classes && q.classes.length) d.meta.filterText += ` · road classes: ${q.classes.join(', ')}`;
    if (q && q.dows && q.dows.length) d.meta.filterText += ` · days: ${q.dows.map(x => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x]).join(', ')}`;
    if (opts && opts.ids) { const keep = new Set(opts.ids); d.links = d.links.filter(l => keep.has(l.id)); }
    const out = ex.linkFile(kind, d, { metric: opts && opts.metric });
    const label = { csv: 'CSV', xlsx: 'Excel workbook', geojson: 'GeoJSON', kml: 'KML' }[fmt];
    const target = await ctx.saveTarget(`${P.slug(p.name)}_${what}_${today()}.${out.ext}`, [{ name: label, extensions: [out.ext] }]);
    if (!target) return null;
    fs.writeFileSync(target, out.data);
    P.log(id, `Exported ${what} (${label}): ${path.basename(target)}`);
    return { target, wards: d.wards.length, links: d.links.length };
  });
  return { analysisFor, analysisArgs, prepared };
}
module.exports = { register };
