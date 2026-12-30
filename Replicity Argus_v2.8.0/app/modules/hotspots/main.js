'use strict';
// Congested spots, corridors and how often a stretch is congested, over a selection of snapshots.
const P = require('../../core/lib/projects');
const analysis = require('./lib/analysis');

function register(ctx) {
  ctx.handleFrames('analysis:hotspots', (id, q) => analysis.hotspots(id, q));
  ctx.handleFrames('analysis:recurrence', (id, q) => {
    const c = ctx.service('roads').of(P.load(id));
    const r = analysis.recurrence(id, q);
    if (!c.hasOsm || !r.n) return { n: r.n, stretches: [] };
    const out = analysis.stretches(r, q.minShare).filter(s => c.roadById.get(s.rid) != null);
    for (const s of out) { const ri = c.roadById.get(s.rid); s.g = c.stretchGeom(ri, s.a, Math.min(c.net.roads[ri].length, s.b)); }
    return { n: r.n, stretches: out.sort((a, b) => a.share - b.share) };
  });
  ctx.handleFrames('analysis:boxTimeline', (id, q, box) => analysis.boxTimeline(id, q, box));
}
module.exports = { register };
