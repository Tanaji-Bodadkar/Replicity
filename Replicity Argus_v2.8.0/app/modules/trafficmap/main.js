'use strict';
/* The traffic map: downloading a snapshot, finding the colours in it, and pictures of its parts. */
const path = require('path');
const P = require('../../core/lib/projects');
const aoi = require('../../core/lib/aoi');
const geo = require('../../core/lib/geo');
const masks = require('../../core/lib/masks');
const platform = require('../../core/lib/platform');
const capture = require('./lib/capture');
const render = require('./lib/render');
const view = require('./lib/view');
const LV = require('./lib/maplevels');
const SCH = require('../../core/lib/schedule');
const { trafficMapSource } = require('./lib/capturesource');

const hmMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
const daysBetween = (a, b) => (!a || !b ? null : Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 864e5) + 1);
const sameGrid = (a, b) => { const k = g => g && `${g.z}|${g.x0}|${g.y0}|${g.nx}|${g.ny}`; return k(a) === k(b); };

function register(ctx) {
  const { handle, handleFrames, send } = ctx;
  const keys = () => capture.setKeys({ tomtom: ctx.getKey('tomtom') });
  keys();
  ctx.onKey(keys);
  const DETAIL = ['map', 'map0', 'map1', 'map2', 'off'];
  ctx.setting('mapDetail', { fallback: () => 'map', clean: v => (DETAIL.includes(v) ? v : 'map') });
  capture.setDetail(() => ctx.settings().mapDetail);
  ctx.on('memory', m => { capture.setMemoryProfile(m); render.setMemoryProfile(m); });
  const match = (project, date, hhmm) => ctx.service('roads').match(project, date, hhmm);
  ctx.provide('capture-source', trafficMapSource({ P, capture, match, send }));

  handle('frame:crop', (id, q) => render.crop(P.load(id), q));
  // Display tiles x0..x1, y0..y1 of one zoom level: of a snapshot, and of the base map they are drawn over.
  const part = r => ({ x0: r.x0 | 0, y0: r.y0 | 0, x1: r.x1 | 0, y1: r.y1 | 0 });
  handle('view:tiles', (id, date, hhmm, z, r) => view.read(path.join(P.framePath(id, date, hhmm), 'view.bin'), +z, part(r)));
  handle('view:base', (id, gen, z, r) => { if (!/^[\w-]+$/.test(gen)) throw new Error('There is no such base map.'); return view.read(path.join(P.dir(id), 'base', 'view', gen + '.bin'), +z, part(r)); });
  // Estimate for the study area, capture extent and schedule (also used by the start confirmation).
  handle('capture:estimate', spec => {
    let bbox = spec.bbox, info = null;
    if (spec.geometry) {
      const g = aoi.orient(spec.geometry);
      const v = aoi.validate(g);
      info = Object.assign(aoi.describe(g), { valid: v.ok, errors: v.errors, warnings: v.warnings });
      bbox = info.bbox;
    }
    const g = geo.gridFor(bbox, spec.zoom);
    const tiles = g.nx * g.ny;
    const perDay = !spec.intervalMin ? 0 : Math.max(0, Math.floor((hmMin(spec.end) - Math.ceil(hmMin(spec.start) / spec.intervalMin) * spec.intervalMin) / spec.intervalMin) + 1);
    const days = daysBetween(spec.fromDate, spec.toDate);
    const viewLevels = capture.viewLevels({ provider: spec.provider, bbox }, g), shown = LV.count(viewLevels), mb = SCH.snapshotMb(tiles, shown);
    let insideShare = null;
    if (spec.geometry && info && info.valid) {
      const W = g.nx * 256, H = g.ny * 256;
      const ras = aoi.rasterSpans(aoi.orient(spec.geometry), W, H, (lon, lat) => { const p = geo.latLonToPx(g, lat, lon); return [p.x, p.y]; });
      insideShare = aoi.insidePixels(ras) / (W * H);
    }
    const next = spec.intervalMin ? capture.nextSlot({ intervalMin: spec.intervalMin, start: spec.start, end: spec.end, fromDate: spec.fromDate, toDate: spec.toDate }) : null;
    return {
      nx: g.nx, ny: g.ny, tiles, viewTiles: shown, viewLevels, widthPx: g.nx * 256, heightPx: g.ny * 256, framesPerDay: perDay, mbPerFrame: +mb.toFixed(1), mbPerDay: Math.round(mb * perDay),
      bounds: geo.gridBounds(g), area: info, insideShare, days, totalFrames: days != null ? days * perDay : null, totalMb: days != null ? Math.round(mb * perDay * days) : null,
      freeMb: (() => { const f = platform.freeBytes(ctx.settings().projectsRoot); return f == null ? null : Math.round(f / 2 ** 20); })(), secondsPerFrame: Math.round(SCH.snapshotSec(tiles, shown)), secondsNeeded: Math.round(SCH.snapshotSec(tiles)),
      next: next ? next.toISOString() : null,
    };
  });
  handleFrames('analysis:reanalyse', async id => {
    const p = P.load(id);
    const fr = P.frames(id);
    if (!fr.length) return 0;
    masks.clearCaches();
    // Snapshots are compared with the stored base map, which exists for one capture extent. Snapshots
    // taken with another extent (before the study area was moved) are left as they were and reported.
    const bmeta = P.readJSON(path.join(P.dir(id), 'base', 'meta.json'));
    const baseGrid = (bmeta && bmeta.grid) || P.frame(id, fr[0].date, fr[0].hhmm).grid;
    const base = await capture.ensureBase(p, baseGrid);
    let done = 0, skipped = 0;
    for (let i = 0; i < fr.length; i++) {
      const f = fr[i];
      const meta = P.frame(id, f.date, f.hhmm);
      if (!sameGrid(meta.grid, baseGrid)) { skipped++; continue; }
      capture.analyseFrameFiles(p, P.framePath(id, f.date, f.hhmm), base, meta);
      try { match(p, f.date, f.hhmm); } catch { /* no road network yet */ }
      done++;
      send('context:progress', { projectId: id, message: `Re-analysing snapshots… ${i + 1} / ${fr.length}`, done: i + 1, total: fr.length, stage: 'reanalyse' });
    }
    P.log(id, `Re-analysed ${done} snapshots${skipped ? `; ${skipped} taken with an earlier capture extent were left unchanged` : ''}.`);
    if (skipped) ctx.notice('warn', `${skipped} snapshot${skipped === 1 ? ' was' : 's were'} taken with an earlier study-area extent and kept their original analysis.`);
    send('frames:changed', { projectId: id });
    return done;
  });

  // --reanalyse=<project>: finds the colours of every stored snapshot again, without a window.
  ctx.cli('reanalyse', async id => {
    const p = P.load(id);
    const base = await capture.ensureBase(p, geo.gridFor(p.bbox, p.zoom));
    for (const f of P.frames(id)) {
      const r = capture.analyseFrameFiles(p, P.framePath(id, f.date, f.hhmm), base, P.frame(id, f.date, f.hhmm));
      let m = null;
      try { m = match(p, f.date, f.hhmm); } catch (e) { console.log('match failed', e.message); }
      console.log(f.key, 'spots', r.frame.spots.length, 'ci', r.frame.stats.ci, 'slow', r.frame.stats.slowShare, m ? 'congKm ' + m.linkSummary.congKm : '');
    }
  });
  return { ensureBase: capture.ensureBase, analyse: capture.analyseFrameFiles, crop: render.crop };
}
module.exports = { register };
