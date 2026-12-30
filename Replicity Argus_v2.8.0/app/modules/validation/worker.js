'use strict';
/* Validation in the analytics worker: operations "validation/run" and "validation/sample". Reference data is compared with
   what Argus observed at the same place and time (lib/validation.js). */
const path = require('path');
const V = require('./lib/validation');
const links = require('../links/lib/links');
const { ensureLinks, netOf, kept } = require('../links/lib/linkstore');
const geo = require('../../core/lib/geo');
const obs = require('../../core/lib/obs');

// Nearest-link index, built once per links data.
const valIndex = (args, d) => kept('validation', d, () => {
  const b = args.project.bbox, L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2);
  return { L, ix: V.linkIndex(d.links, L) };
});

module.exports = {
  run(args) {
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
  sample(args) {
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
};
