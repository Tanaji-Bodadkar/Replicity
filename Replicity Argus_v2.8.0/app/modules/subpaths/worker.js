'use strict';
/* Subpaths in the analytics worker: operations "subpaths/<name>". Least-cost routes over the OpenStreetMap roads and the
   traffic colours along them per snapshot. */
const fs = require('fs');
const path = require('path');
const obs = require('../../core/lib/obs');
const soft = require('../../core/lib/soft');
const SPA = require('./lib/subpaths');
// The Argus links along each route are shown when the links module works.
const store = soft(() => require('../links/lib/linkstore'), { ensureLinks: () => null });

const netKey = pdir => { try { const s = fs.statSync(path.join(pdir, 'context', 'network.json')); return s.mtimeMs + ':' + s.size; } catch { return 'none'; } };
const framesOf = (pdir, list) => list.map(f => ({ date: f.date, hhmm: f.hhmm, obs: () => obs.read(path.join(pdir, 'frames', f.date, f.hhmm)) }));

// Routing graph of the project's OSM network, kept while the network file, the project extent and the route
// preference are unchanged (building it takes a fraction of a second for a city).
let spCache = { key: null, G: null };
function spGraph(args) {
  const prefer = (args.route && args.route.prefer) === 'shortest' ? 'shortest' : 'main';
  const b = args.project.bbox;
  const key = [args.pdir, netKey(args.pdir), b.s, b.w, b.n, b.e, prefer].join('|');
  if (spCache.key === key) return spCache.G;
  let net;
  try { net = JSON.parse(fs.readFileSync(path.join(args.pdir, 'context', 'network.json'), 'utf8')); } catch { return null; }
  if (!net || !Array.isArray(net.roads) || !net.roads.length) return null;
  const G = SPA.buildGraph(net, b, prefer);
  G.fetched = net.fetched || null;
  spCache = { key, G };
  return G;
}

module.exports = {
  spRoute(args) {
    const G = spGraph(args);
    return G ? (args.items || []).map(it => SPA.route(G, it, args.route || {})) : null;
  },
  spAnalyse(args) {
    // Without subpaths there is nothing to route: the road graph (seconds for a large city) is not needed.
    if (!(args.items || []).length) return Object.assign(SPA.analyse({ R: [] }, [], [], { settings: args.settings, intervalMin: args.intervalMin, route: args.route || {} }), { network: null });
    const G = spGraph(args);
    if (!G) return null;
    const res = SPA.analyse(G, args.items || [], framesOf(args.pdir, args.frames || []), { settings: args.settings, intervalMin: args.intervalMin, net: G.fetched, detail: args.detail || null, route: args.route || {} });
    let d = null;
    try { d = store.ensureLinks(args); } catch { d = null; }   // Argus links along each route, when the link network is ready
    for (const r of res.items) r.links = d ? SPA.linksAlong(r.route, d) : [];
    res.network = { fetched: G.fetched, roads: G.R.length };
    return res;
  },
};
