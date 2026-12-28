'use strict';
/* The traffic map as a source of captures (modules/captures): one round is one snapshot of the study area.
   o: { P, capture, match(project, date, hhmm), send(channel, payload) } */
const geo = require('../../../core/lib/geo');
const SCH = require('../../../core/lib/schedule');
const LV = require('./maplevels');
const TRANSIENT = /tiles failed|network|fetch|timed? ?out|ECONN|ENOTFOUND|EAI_AGAIN|ERR_|HTTP 5\d\d|HTTP 429|abort/i;

function trafficMapSource({ P, capture, match, send }) {
  const last = {};        // project ID -> { ok, date, hhmm, at, error, spots } of the last snapshot
  async function round({ project, slot, retry, room, onProgress }) {
    const t0 = Date.now(), step = (stage, done, total) => onProgress({ stage, done, total, startedAt: t0 });
    try {
      const r = await capture.captureFrame(project, { slot: new Date(slot), retry: retry || undefined, room, onProgress: step });
      last[project.id] = { ok: true, date: r.frame.date, hhmm: r.frame.hhmm, at: new Date().toISOString(), spots: r.frame.spots.length };
      step('Matching roads', 0, 1);
      try { match(project, r.frame.date, r.frame.hhmm); } catch (e) { P.log(project.id, 'Road matching failed: ' + e.message); }
      send('frames:changed', { projectId: project.id, date: r.frame.date, hhmm: r.frame.hhmm });
      return { ok: 1, failed: 0, requests: 0, frame: r.frame };
    } catch (e) {
      last[project.id] = { ok: false, at: new Date().toISOString(), error: e.message };
      return { ok: 0, failed: 1, requests: 0, error: `Snapshot failed: ${e.message}`, code: e.code, retry: TRANSIENT.test(e.message) ? [] : null };
    }
  }
  // What a capture would collect, for its checks and texts.
  function context(project) {
    const prov = capture.PROVIDERS[project.provider] || {}, c = { place: (project.city || project.name || '').split(',')[0] };
    if (!project.bbox) return Object.assign(c, { sourceError: 'This project has no study area yet. Draw or import it on the Capture screen.' });
    if (prov.needsKey && !capture.hasKey(project.provider)) c.sourceError = `${prov.label}: add the API key in Settings first.`;
    const g = geo.gridFor(project.bbox, project.zoom);
    c.nx = g.nx; c.ny = g.ny; c.zoom = project.zoom; c.tiles = g.nx * g.ny; c.viewLevels = capture.viewLevels(project, g); c.viewTiles = LV.count(c.viewLevels); c.captureSec = Math.round(SCH.snapshotSec(c.tiles, c.viewTiles)); c.needSec = Math.round(SCH.snapshotSec(c.tiles)); c.minInterval = prov.minInterval || null; c.mbPerRound = +SCH.snapshotMb(c.tiles, c.viewTiles).toFixed(1);
    return c;
  }
  return { key: 'tiles', round, context, last };
}
module.exports = { trafficMapSource };
