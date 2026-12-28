'use strict';
/* The road links of the project in use, kept in the analytics worker between requests: made on the first one, and again when
   the road network, the study area or the wards have changed. Also used by the modules that compare something with links. */
const fs = require('fs');
const path = require('path');
const links = require('./links');
const obs = require('../../../core/lib/obs');
const geo = require('../../../core/lib/geo');
const { PolygonIndex } = require('../../../core/lib/geomops');

let cur = { key: null, data: null, wardIndex: null };

// args: { pdir, project: { id, bbox, studyArea }, wards: { meta, features } | null }
function netKey(pdir) {
  try { const s = fs.statSync(path.join(pdir, 'context', 'network.json')); return s.mtimeMs + ':' + s.size; } catch { return 'none'; }
}
function ensureLinks(args) {
  const key = [args.pdir, netKey(args.pdir), links.stampOf({ fetched: '' }, args.project, args.wards)].join('|');
  if (cur.key === key && cur.data) return cur.data;
  const data = links.ensure({ pdir: args.pdir, project: args.project, wards: args.wards });
  if (!data) { cur = { key: null, data: null, wardIndex: null }; return null; }
  const b = args.project.bbox;
  const L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2);
  const feats = args.wards ? args.wards.features : [];
  cur = { key, data, wardIndex: feats.length ? new PolygonIndex(feats, L) : null };
  return data;
}
const netOf = data => (data.stamp || '').split('|')[1] || null;
// The nearest-link index of validation is kept with the links it was made from.
function kept(name, d, make) { if (!cur.kept) cur.kept = {}; const k = cur.kept[name]; if (k && k.d === d) return k.v; const v = make(); cur.kept[name] = { d, v }; return v; }
const framesOf = (pdir, list) => list.map(f => ({ date: f.date, hhmm: f.hhmm, obs: () => obs.read(path.join(pdir, 'frames', f.date, f.hhmm)) }));
const reset = () => { cur = { key: null, data: null, wardIndex: null }; };

module.exports = { ensureLinks, netKey, netOf, framesOf, kept, reset, wardIndex: () => cur.wardIndex };
