'use strict';
/* The figures of the Dashboard in the analytics worker: operation "dashboard/dashboard". Reading hundreds of snapshot files
   never blocks the main process; only the small result goes back. */
const P = require('../../core/lib/projects');
const soft = require('../../core/lib/soft');
const dataset = require('../exports/lib/dataset');
const { build } = require('./lib/dashboard');
// Ward and link figures take part when the links module works.
const LINKS = soft(() => require('../links/worker'), null);

module.exports = {
  // args: { root, external, id, filters, q, link: arguments of links/analyse or null }
  dashboard(args) {
    const t0 = Date.now();
    require('../../core/lib/frameindex').keepLite(1000);   // the next answers for the same project need not read its files again
    P.setRoot(args.root);
    P.setExternal(args.external || {});
    const d = dataset.build(args.id, args.filters || {}, { lite: true });
    const la = args.link && LINKS ? LINKS.analyse(args.link) : { none: args.link ? 'off' : 'osm' };
    const out = build(d, la, args.q || {});
    out.ms = Date.now() - t0;
    return out;
  },
};
