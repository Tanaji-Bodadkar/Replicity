'use strict';
// Ward and link analysis in the analytics worker (core/lib/analytics-worker.js): operations "links/<name>".
const LA = require('./lib/linkanalytics');
const links = require('./lib/links');
const { ensureLinks, framesOf, netOf, wardIndex } = require('./lib/linkstore');

const optsOf = (args, data) => ({
  settings: args.settings, excluded: new Set(args.excluded || []), verified: new Set(args.verified || []), classes: args.classes || null,
  masked: !!args.masked, intervalMin: args.intervalMin, net: netOf(data), wardIndex: wardIndex(),
});

module.exports = {
  summary(args) {
    const d = ensureLinks(args);
    if (!d) return null;
    return { mode: d.mode, generation: d.generation, changes: d.changes, generatedAt: d.generatedAt, totals: d.totals, net: netOf(d), wards: d.wards.length, ms: d.ms };
  },
  analyse(args) {
    const d = ensureLinks(args);
    if (!d) return null;
    const r = LA.analyse(d, framesOf(args.pdir, args.frames), optsOf(args, d));
    r.network = { mode: d.mode, generation: d.generation, generatedAt: d.generatedAt, net: netOf(d), totals: d.totals };
    return r;
  },
  series(args) {
    const d = ensureLinks(args);
    if (!d) return null;
    return LA.linkSeries(d, framesOf(args.pdir, args.frames), args.linkId, optsOf(args, d));
  },
  // Link geometry and attributes for the map and the inspector (links inside the study area when masked).
  geometry(args) {
    const d = ensureLinks(args);
    if (!d) return null;
    const out = [];
    for (const l of d.links) {
      if (args.masked && !(l.inArea > 0)) continue;
      out.push({
        id: l.id, name: l.name, ref: l.ref, hw: l.hw, functional: l.functional, rank: l.rank, length: l.length, inArea: l.inArea,
        dir: l.dir, oneway: l.oneway, bridge: l.bridge || undefined, tunnel: l.tunnel || undefined, layer: l.layer || undefined, roundabout: l.roundabout || undefined,
        lanes: l.lanes, maxspeed: l.maxspeed, ways: l.ways, wards: l.wards, ward: l.ward, match: l.match, amb: l.amb, landuse: l.landuse,
        fromJunction: l.fromJunction, toJunction: l.toJunction, g: l.geom.flat(),
      });
    }
    return { links: out, generation: d.generation, mode: d.mode };
  },
  registry(args) {
    ensureLinks(args);
    const r = links.readRegistry(args.pdir);
    if (!r) return null;
    return { generation: r.generation, next: r.next, active: Object.keys(r.links).length, retired: Object.keys(r.retired).length, generations: r.generations.slice(-20), crosswalk: (args.linkId ? r.crosswalk.filter(c => c.from === args.linkId || c.to.some(t => t[0] === args.linkId)) : r.crosswalk.slice(-200)) };
  },
  linkIds(args) { const d = ensureLinks(args); return d ? d.links.map(l => l.id) : null; },
};
