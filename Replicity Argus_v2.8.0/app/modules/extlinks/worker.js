'use strict';
// External link sets against the Argus links, in the analytics worker: operations "extlinks/<name>".
const links = require('../links/lib/links');
const { ensureLinks, netOf } = require('../links/lib/linkstore');
const geo = require('../../core/lib/geo');
const EX = require('./lib/extlinks');

module.exports = {
  // Automatic crosswalk of an imported external link set to the current Argus links.
  extMatch(args) {
    const d = ensureLinks(args);
    if (!d) return null;
    const feats = EX.readFeatures(args.pdir, args.setId);
    if (!feats) throw new Error('The link set could not be read');
    const t0 = Date.now();
    const b = args.project.bbox;
    const L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2);
    // Only Argus links near the external lines take part (bounding box + 60 m).
    let s = 90, w = 180, n = -90, e = -180;
    for (const f of feats) for (const p of f.parts) for (const [lon, lat] of p) { if (lat < s) s = lat; if (lat > n) n = lat; if (lon < w) w = lon; if (lon > e) e = lon; }
    const pad = 60 / 111320, padx = pad / Math.max(0.2, Math.cos((s + n) / 2 * Math.PI / 180));
    const near = d.links.filter(l => l.geom.some(([lat, lon]) => lat >= s - pad && lat <= n + pad && lon >= w - padx && lon <= e + padx));
    const auto = EX.autoMatch(feats, near, L, args.tol || EX.TOL_DEFAULT);
    return { auto, generation: d.generation, net: netOf(d), ms: Date.now() - t0 };
  },
  // Overlap of one external link with Argus links chosen by hand (shares for the length weighting of metrics).
  extOverlap(args) {
    const d = ensureLinks(args);
    if (!d) return null;
    const f = (EX.readFeatures(args.pdir, args.setId) || []).find(x => x.id === args.extId);
    if (!f) throw new Error('Unknown external link ' + args.extId);
    const byId = new Map(d.links.map(l => [l.id, l]));
    const unknown = args.ids.filter(id => !byId.has(id));
    const chosen = args.ids.filter(id => byId.has(id)).map(id => byId.get(id));
    const b = args.project.bbox;
    const L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2);
    const ov = links.overlap([{ parts: f.parts.map(p => p.map(([lon, lat]) => [lat, lon])) }], chosen, L, { tol: 50, step: 5, minCos: 0.5 })[0];
    // A link chosen by hand that does not run along the line (an offset layer…) has no overlap: it is then weighted by
    // its own length in the derived metrics (share and metres null).
    const to = chosen.map((l, i) => { const c = ov.hits.get(i) || 0; const share = c / Math.max(1, ov.n); return c ? [l.id, Math.round(share * 1000) / 1000, Math.round(share * f.length * 10) / 10] : [l.id, null, null]; });
    return { to, unknown };
  },
};
