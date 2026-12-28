'use strict';
// Checks of snapshot originals (integrity, content hash) in the analytics worker: operation "snapshots/inspect".
const SQ = require('./lib/snapqa');

module.exports = {
  // args: { items: [{ key, file, sig }] }
  inspect(args) {
    const out = {};
    for (const it of args.items || []) out[it.key] = Object.assign({ sig: it.sig }, SQ.inspectOriginal(it.file));
    return out;
  },
};
