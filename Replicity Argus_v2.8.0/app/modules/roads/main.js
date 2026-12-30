'use strict';
/* Road network, land use and land cover of the study area: downloading and refreshing them in the background, and matching
   the snapshots to the roads. */
const fs = require('fs');
const path = require('path');
const P = require('../../core/lib/projects');
const aoi = require('../../core/lib/aoi');
const areacheck = require('../../core/lib/areacheck');
const { LU, POI } = require('../../core/lib/roads');
const context = require('./lib/context');
const osm = require('./lib/osm');
const landcover = require('./lib/landcover');
const { ContextJobs } = require('./lib/contextjobs');

function register(ctx) {
  const { handle, logger, send } = ctx;
  // Data is fetched automatically when a project needs it, and refreshed after some days.
  ctx.setting('autoContext', { fallback: () => true, show: v => v !== false });
  ctx.setting('contextMaxAgeDays', {
    fallback: () => 365, show: v => v || 365,
    clean: v => { const d = Math.round(+v); if (!(d >= 7 && d <= 3650)) throw new Error('Refresh age must be between 7 and 3650 days.'); return d; },
  });

  // Re-matches stored snapshots after new data arrived (cancellable, yields between snapshots).
  async function rematch(p, onProgress, signal) {
    const keys = P.frameKeys(p.id);
    for (let i = 0; i < keys.length; i++) {
      if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
      try { context.matchStoredFrame(p, keys[i].date, keys[i].hhmm); } catch (e) { logger.warn(`Matching ${keys[i].date} ${keys[i].hhmm} failed: ${e.message}`); }
      onProgress(i + 1, keys.length);
      await new Promise(r => setImmediate(r));
    }
  }
  const jobs = new ContextJobs({
    fetchOsm: (p, s, o) => osm.fetchContext(p, s, o), fetchLandcover: (p, s, o) => landcover.fetchLandcover(p, s, o),
    rematch, log: m => logger.info(m), get maxAgeDays() { return ctx.settings().contextMaxAgeDays; },
  });
  jobs.on('update', u => {
    send('context:job', u);
    send('context:progress', { projectId: u.projectId, message: u.message, done: u.done, total: u.total, stage: u.state === 'running' ? u.stage : u.state });
    if (u.state === 'done' || u.state === 'partial') {
      send('frames:changed', { projectId: u.projectId });
      P.log(u.projectId, u.state === 'done' ? 'Context data (OpenStreetMap + land cover) updated.' : `OpenStreetMap updated; ${u.error ? 'land cover failed: ' + u.error : 'land cover pending'}.`);
    }
    if (u.state === 'failed') P.log(u.projectId, `Context fetch failed: ${u.error}`);
  });
  // On by default; off in automated tests unless ARGUS_AUTOFETCH=1 (tests stay offline).
  const automatic = () => ctx.settings().autoContext !== false && (!ctx.testMode || process.env.ARGUS_AUTOFETCH === '1');
  function auto(id, reason) {
    if (!automatic()) return null;
    try { return jobs.ensure(id, reason); } catch (e) { logger.warn(`Context check for ${id} failed: ${e.message}`); return null; }
  }
  // Missing data is fetched when the project is opened; outdated data waits for a capture or a refresh. Not while the study
  // area looks misplaced (core/lib/areacheck.js): the roads of the wrong city would be downloaded.
  ctx.on('project-opened', p => {
    if (!(p.studyArea || p.bbox) || areacheck.check(p)) return;
    const c = jobs.status(p.id).cache;
    if (c && (!c.osm.present || !c.landcover.present)) auto(p.id, 'project opened without context data');
  });
  ctx.on('area-changed', (id, reason) => { auto(id, reason); });
  ctx.on('capture-started', id => { auto(id, 'capture started'); });
  ctx.on('project-leaving', id => jobs.stop(id));
  ctx.on('info', () => ({ autoContextActive: automatic() }));
  ctx.on('quit', () => jobs.cancelAll());

  handle('context:status', id => {
    const p = P.load(id);
    const cdir = path.join(P.dir(id), 'context');
    const nj = fs.existsSync(path.join(cdir, 'network.json')) ? fs.statSync(path.join(cdir, 'network.json')) : null;
    const lcm = P.readJSON(path.join(cdir, 'landcover.json'));
    let counts = null;
    if (nj) { const c = context.get(p); counts = { roads: c.net.roads.length, junctions: c.net.junctions.length, landuse: c.net.landuse.length, pois: c.net.pois.length, fetched: c.net.fetched, bbox: c.net.bbox }; }
    // Context covers the study area when the fetched box contains its bounding box.
    const covers = b => !!b && b.s <= p.bbox.s + 1e-6 && b.n >= p.bbox.n - 1e-6 && b.w <= p.bbox.w + 1e-6 && b.e >= p.bbox.e - 1e-6;
    return { osm: counts, landcover: lcm ? { fetched: lcm.fetched, width: lcm.width, height: lcm.height } : null, osmCovers: counts ? covers(counts.bbox) : null, landcoverCovers: lcm ? covers(lcm.bbox) : null };
  });
  // Manual refresh (Advanced): fetches again even when the stored data is valid; resolves when the job ends.
  handle('context:fetch', async (id, what = {}) => {
    const parts = ['osm', 'landcover'].filter(k => (what || {})[k] !== false);
    const j = jobs.ensure(id, 'manual refresh', { force: true, parts, front: true });
    if (!j) return true;
    await j.promise;
    return true;
  });
  handle('context:job', id => jobs.status(id));
  handle('context:ensure', (id, reason) => { const j = jobs.ensure(id, reason || 'requested'); return jobs.status(id) && Object.assign(jobs.status(id), { started: !!j }); });
  handle('context:cancel', id => jobs.cancel(id));
  handle('context:layers', id => {
    const p = P.load(id);
    const c = context.get(p);
    const sa = aoi.studyAreaOf(p);
    if (!c.hasOsm) return { studyArea: sa, none: true };
    const round = g => g.map(q => [Math.round(q[0] * 1e5) / 1e5, Math.round(q[1] * 1e5) / 1e5]);
    return {
      roads: c.net.roads.filter(r => r.rank >= 1).map(r => ({ id: r.id, n: r.name || r.ref, hw: r.hw, k: r.rank, g: round(r.geom) })),
      junctions: c.net.junctions.map(j => ({ id: j.id, lat: j.lat, lon: j.lon, label: j.label, shape: j.shape, control: j.control, legs: j.legs, flyover: j.flyover, maxRank: j.maxRank })),
      landuse: c.net.landuse.map(l => ({ cls: l.cls, name: l.name, tag: l.tag, rings: l.rings.map(round) })),
      pois: c.net.pois,
      controls: c.net.controls,
      landcover: c.lcMeta ? { bbox: c.lcMeta.bbox, url: `argus://app/data/${encodeURIComponent(id)}/context/landcover.png` } : null,
      LU, POI, LC: landcover.CLASSES,
      studyArea: sa,
    };
  });
  handle('context:profile', (id, lat, lon, radius, opts) => context.get(P.load(id)).profile(lat, lon, radius, opts || {}));

  // --fetch-context=<project>: downloads and matches without a window.
  ctx.cli('fetch-context', async id => {
    const p = P.load(id);
    try {
      if (!ctx.flag('skip-osm')) await osm.fetchContext(p, s => console.log('osm:', s));
      if (!ctx.flag('skip-lc')) await landcover.fetchLandcover(p, s => console.log('lc:', s));
      for (const f of P.frames(id)) { const fr = context.matchStoredFrame(p, f.date, f.hhmm); console.log('matched', f.key, fr && JSON.stringify(fr.linkSummary)); }
    } catch (e) { console.log('ERROR', e.stack); }
  });
  // For other modules: match(project, date, hhmm) finds the roads under the colours of a snapshot; of(project) is the network.
  return { match: context.matchStoredFrame, of: context.get, auto };
}
module.exports = { register };
