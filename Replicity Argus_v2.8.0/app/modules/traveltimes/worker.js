'use strict';
// Argus links along the routes of Mapbox, in the analytics worker: operation "traveltimes/ttLinks".
const geo = require('../../core/lib/geo');
const soft = require('../../core/lib/soft');
const links = soft(() => require('../links/lib/links'), null);
const store = soft(() => require('../links/lib/linkstore'), null);

module.exports = {
  // Argus road links along route lines from another source (Mapbox): { key: [[link ID, metres], …] } in the order of the
  // length they share. A one-way link counts only when the line runs in its direction.
  ttLinks(args) {
    if (!links || !store) return null;
    const d = store.ensureLinks(args);
    if (!d) return null;
    const b = args.project.bbox, L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2), out = {};
    const ov = links.overlap(args.lines.map(([, c]) => ({ parts: [c.map(([lon, lat]) => [lat, lon])] })), d.links, L, { tol: 12, step: 5, minCos: 0.8 });
    args.lines.forEach(([key], i) => { out[key] = [...ov[i].hits].filter(([li, n]) => n * 5 >= 15 && !(d.links[li].dir === 'forward' && (ov[i].sign.get(li) || 0) < 0)).map(([li, n]) => [d.links[li].id, n * 5]).sort((x, y) => y[1] - x[1]); });
    return out;
  },
};
