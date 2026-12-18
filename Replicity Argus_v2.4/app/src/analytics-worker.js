'use strict';
// Analytics worker thread: link derivation and ward / link metrics off the main process.
// Messages: { id, op, args } -> { id, ok, data | error }.
const { parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const links = require('./links');
const LA = require('./linkanalytics');
const obs = require('./obs');
const geo = require('./geo');
const { PolygonIndex } = require('./geomops');
const EX = require('./extlinks');
const SQ = require('./snapqa');
const V = require('./validation');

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
// Nearest-link index for validation, built once per links data.
function valIndex(args, d) {
  if (cur.vix && cur.vix.d === d) return cur.vix;
  const b = args.project.bbox;
  const L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2);
  cur.vix = { d, L, ix: V.linkIndex(d.links, L) };
  return cur.vix;
}
const framesOf = (pdir, list) => list.map(f => ({ date: f.date, hhmm: f.hhmm, obs: () => obs.read(path.join(pdir, 'frames', f.date, f.hhmm)) }));
const optsOf = (args, data) => ({
  settings: args.settings, excluded: new Set(args.excluded || []), verified: new Set(args.verified || []), classes: args.classes || null,
  masked: !!args.masked, intervalMin: args.intervalMin, net: netOf(data), wardIndex: cur.wardIndex,
});

const ops = {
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
  linkIds(args) { const d = ensureLinks(args); return d ? d.links.map(l => l.id) : null; },
  // Dashboard payload (src/dashboard.js): the export dataset in lite mode plus the ward / link analysis, built here so
  // that reading hundreds of snapshot files never blocks the main process. Only the small payload goes back.
  // args: { root, external, id, filters, q, link: analyse args | null }
  dashboard(args) {
    const t0 = Date.now();
    const P = require('./projects');
    P.setRoot(args.root);
    P.setExternal(args.external || {});
    const d = require('./export/dataset').build(args.id, args.filters || {}, { lite: true });
    const la = args.link ? ops.analyse(args.link) : { none: 'osm' };
    const out = require('./dashboard').build(d, la, args.q || {});
    out.ms = Date.now() - t0;
    return out;
  },
  // Integrity and content hash of snapshot originals (capture-quality checks). items: [{ key, file, sig }].
  // Validation (src/validation.js): reference datasets compared with what Argus observed at the same place and time.
  valRun(args) {
    const d = ensureLinks(args);
    if (!d) return null;
    const t0 = Date.now();
    const st = V.cleanSettings(args.settings);
    const { L, ix } = valIndex(args, d);
    const net = netOf(d);
    const snaps = V.timeline(args.snaps);
    const obsCache = new Map();
    const obsOf = key => {
      if (!obsCache.has(key)) { let o = null; try { o = obs.read(path.join(args.pdir, 'frames', key.slice(0, 10), key.slice(11))); } catch { o = null; } obsCache.set(key, o); }
      return obsCache.get(key);
    };
    const overrides = new Map(args.overrides || []);
    const out = [];
    for (const id of args.refs) {
      const ref = V.readRef(args.pdir, id);
      // Reference lines are matched together (one spatial index for all of them).
      const lineRecs = ref.records.filter(r => r.line && !r.linkId && r.lat == null);
      const lm = new Map();
      if (lineRecs.length) {
        const ov = links.overlap(lineRecs.map(r => ({ parts: [r.line] })), d.links, L, { tol: st.lineTolM, step: 5 });
        lineRecs.forEach((r, j) => {
          const o = ov[j];
          let best = -1, bc = 0;
          for (const [li, c] of o.hits) if (c > bc) { bc = c; best = li; }
          if (best < 0 || bc / Math.max(1, o.n) < 0.5) return;
          const ends = [r.line[0], r.line[r.line.length - 1]].map(([lat, lon]) => { const [x, y] = L.fwd(lat, lon); return V.projectOn(ix, best, x, y); });
          const against = d.links[best].dir === 'forward' && (o.sign.get(best) || 0) < 0;
          lm.set(r.i, { li: best, s0: Math.min(ends[0].s, ends[1].s), s1: Math.max(ends[0].s, ends[1].s), dist: (ends[0].d + ends[1].d) / 2, against });
        });
      }
      const items = V.compareRef(ref, { d, ix, net, settings: st, peaks: V.parsePeaks(st.peaks), snaps, obsOf, overrides, matchLine: rec => lm.get(rec.i) || null });
      for (const it of items) if (it.linkId && it.s1 > it.s0) it.geom = V.cutLine(ix, ix.byId.get(it.linkId), it.s0, it.s1);
      out.push({ id, items });
    }
    return { refs: out, net, ms: Date.now() - t0 };
  },
  // The image-review sample: road stretches on snapshots spread over the days and both periods, stratified by road
  // class, period and the class Argus found (including stretches where it found no colour).
  valSample(args) {
    const d = ensureLinks(args);
    if (!d) return null;
    const st = V.cleanSettings(args.settings);
    const { ix } = valIndex(args, d);
    const net = netOf(d);
    const peaks = V.parsePeaks(st.peaks);
    const R = V.rng(`${args.seed}:snapshots`);
    const per = { peak: [], 'off-peak': [] };
    for (const s of args.snaps) per[V.periodOf(s.key.slice(11), peaks)].push(s);
    const spread = (a, n) => { if (a.length <= n) return a.slice(); const step = a.length / n, off = R() * step; return Array.from({ length: n }, (_, i) => a[Math.min(a.length - 1, Math.floor(off + i * step))]); };
    const nP = Math.min(per.peak.length, 12);
    const chosen = spread(per.peak, nP).concat(spread(per['off-peak'], Math.min(per['off-peak'].length, 24 - nP)));
    const RL = V.rng(`${args.seed}:links`);
    const eligible = [];
    d.links.forEach((l, li) => { if ((args.masked ? l.inArea > 0 : true) && l.length >= 40) eligible.push(li); });
    const cands = [];
    let used = 0;
    for (const s of chosen) {
      let o = null;
      try { o = obs.read(path.join(args.pdir, 'frames', s.key.slice(0, 10), s.key.slice(11))); } catch { o = null; }
      if (!o || (net && o.header && o.header.net && o.header.net !== net)) continue;
      used++;
      const period = V.periodOf(s.key.slice(11), peaks);
      for (let j = 0, n = Math.min(eligible.length, 400); j < n; j++) {
        const li = eligible[Math.floor(RL() * eligible.length)];
        const l = d.links[li];
        const glen = ix.cum[li][ix.cum[li].length - 1];
        const W = Math.min(st.windowM, glen);
        const s0 = RL() * (glen - W), s1 = s0 + W;
        const ivs = V.wayIntervals(l, glen, s0, s1);
        const ob = V.observe(o.ways, ivs, (o.header && o.header.bin) || 20);
        const mid = ivs[Math.floor(ivs.length / 2)];
        cands.push({ key: s.key, li, s0, s1, level: ob.observed > 0 && ob.share >= st.minObsShare ? ob.cls : 0, obsShare: ob.share, functional: l.functional || null,
          dir: l.dir === 'forward' ? 'one-way' : 'two-way', period, ward: mid ? V.wardAt(d, mid, (mid.a + mid.b) / 2) : null });
      }
    }
    const picked = V.drawSample(cands, Math.min(st.sampleSize, cands.length), args.seed);
    const r1 = v => Math.round(v * 10) / 10;
    return {
      items: picked.map(c => { const l = d.links[c.li]; return { id: c.id, kind: 'sample', key: c.key, linkId: l.id, linkName: l.name || l.ref || '', functional: c.functional, dir: c.dir, period: c.period, ward: c.ward, s0: r1(c.s0), s1: r1(c.s1), argusCls: c.level, obsShare: c.obsShare, geom: V.cutLine(ix, c.li, c.s0, c.s1) }; }),
      candidates: cands.length, snapshots: used, net,
    };
  },
  snapInspect(args) {
    const out = {};
    for (const it of args.items || []) out[it.key] = Object.assign({ sig: it.sig }, SQ.inspectOriginal(it.file));
    return out;
  },
  reset() { cur = { key: null, data: null, wardIndex: null }; return true; },
};

parentPort.on('message', msg => {
  const { id, op, args } = msg;
  try {
    if (!ops[op]) throw new Error('Unknown analytics operation: ' + op);
    parentPort.postMessage({ id, ok: true, data: ops[op](args || {}) });
  } catch (e) {
    parentPort.postMessage({ id, ok: false, error: e.message });
  }
});
