'use strict';
/* "How was this calculated?" for the figures of one snapshot, spot, corridor, junction, ward, road link or subpath, of the
   study area, of a capture plan and of the validation: every screen except the Dashboard (explain.js) and the travel times
   (ttexplain.js).

   A screen passes what it is showing, and the figure is worked out again here from the values behind it, then compared
   with the stored one:
     { fig: 'snapshot', f, sections }      f: frame.json; sections: { free, slow, heavy, severe } 20 m road sections
     { fig: 'snapshot', round }            round: { planned, started, ended, at, end } of a capture, times as text and in ms
     { fig: 'spot', s, mPerPx }            s: a spot of the snapshot
     { fig: 'corridor', r, c }             r: analysis.hotspots(), c: one of r.corridors
     { fig: 'junction', r, j }             j: one of r.junctions
     { fig: 'ward', r, w }                 r: linkanalytics.analyse(), w: a ward row, or null for all wards together
     { fig: 'link', r, l, series }         l: a link row, or null for all links; series: linkanalytics.linkSeries().series
     { fig: 'subpath', r, s, def }         r: subpaths.analyse() with linkSettings, s: one of its items, def: its definition
     { fig: 'area', g, est, geo }          g: GeoJSON of the study area, est: { nx, ny, tiles, insideShare }, geo: { bounds, zoom, mpp } of a snapshot
     { fig: 'plan', job, est, ctx, w }     job: a capture, est: capturejob.estimate() or totals(), ctx: { tiles, mbPerRound }, w: one time window
     { fig: 'validation', m, st, a, issues }  m: validation.metrics(), st: the settings, a: { n, wrong } reviewed stretches, issues: { mark: count }
     { fig: 'place', p, names }            p: context.profile(), names: labels of the kinds of places
     { fig: 'ext', r, rows }               r: an external link with its figures (extlinks.rowsOf), rows: Map of the Argus link rows
     { fig: 'quality', s | c }             s: a snapshot with its checks (snapqa.evaluate), c: counts { total, ok, warning, problem }
   x.where: said instead of a calculation where a screen shows a figure without the values behind it.
   x.wait with x.load(): the values are read when the explanation opens (modules/explain/ui/explain.js).
   Shared by the renderer (window.ArgusFigures) and the tests (UMD). Pure: no I/O, no DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./explain'), require('../../../core/lib/aoi'), require('../../../core/lib/schedule'));
  else root.ArgusFigures = factory(root.ArgusExplain, root.ArgusAoi, root.ArgusSchedule);
})(typeof self !== 'undefined' ? self : this, function (EX, AOI, SCH) {
  const { nf, pct, dmy, hourLabel } = EX._fmt;
  const isNum = v => v != null && Number.isFinite(+v);
  const sum = a => a.reduce((x, y) => x + (+y || 0), 0);
  const mean = a => (a.length ? sum(a) / a.length : null);
  const n0 = v => nf(v, 0);
  const pl = (n, one, many) => `${n0(n)} ${n === 1 ? one : many || one + 's'}`;
  const hm = t => (t ? `${String(t).slice(0, 2)}:${String(t).slice(-2)}` : '–');
  const at = x => `${dmy(x.date)} ${hm(x.hhmm)}`;
  const m2 = m => (m >= 1000 ? `${nf(m / 1000, 2)} km` : `${n0(m)} m`);
  const pp = v => `${Math.round(v * 100)}%`;
  const na = note => ({ available: false, note });
  // Compares with the figure on the screen; tol covers the rounding of the stored values.
  const same = (computed, stored, show, tol) => (isNum(computed) && isNum(stored) ? { stored: show(stored), computed: show(computed), match: Math.abs(computed - stored) <= tol + 1e-9 } : null);
  // Terms of a mean: written out while they are few, otherwise their sum.
  const terms = (v, show) => (v.length <= 12 ? `(${v.map(show).join(' + ')}) ÷ ${v.length}` : `(sum of ${n0(v.length)} values = ${show(sum(v))}) ÷ ${n0(v.length)}`);
  const list = (items, show, more) => (items.length <= 12 ? items.map(show).join(', ') : `${items.slice(0, 6).map(show).join(', ')} … (${n0(items.length)} ${more})`);

  // ------------------------------------------------------------------ a snapshot
  const SECTION = 20;
  const when = f => `the snapshot of ${at(f)}`;
  function px(f) { const s = f.stats || {}; return { free: s.freePx || 0, slow: s.slowPx || 0, heavy: s.heavyPx || 0, severe: s.severePx || 0, all: s.trafficPx || 0, ci: s.ci, share: s.slowShare }; }
  const pxInputs = p => [{ label: 'Pixels by colour', value: `free ${n0(p.free)}, slow ${n0(p.slow)}, heavy ${n0(p.heavy)}, severe ${n0(p.severe)}` }, { label: 'All pixels with a traffic colour', value: n0(p.all) }];
  const NO_COLOUR = 'The map showed no traffic colour in this snapshot. That is missing data, so there is no figure.';
  function roadLength(x, keys, stored, dp, name) {
    const ls = x.f.linkSummary, s = x.sections;
    if (!px(x.f).all) return na(NO_COLOUR);
    if (!ls) return na('Road lengths need the road network, and the snapshot matched to it.');
    if (!s) return na('The road sections of this snapshot are not stored. It was taken with an older version; preparing it on the Wards or Links screen adds them.');
    const n = sum(keys.map(k => s[k])), km = n * SECTION / 1000, all = keys.length === 4;
    const by = new Map();
    for (const l of x.f.links || []) { const k = l.name || l.ref; if (k) by.set(k, (by.get(k) || 0) + l.congM); }
    const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3);
    return {
      available: true, scope: when(x.f),
      inputs: keys.map(k => ({ label: `Road sections of ${SECTION} m coloured ${k === 'free' ? 'free-flowing' : k}`, value: n0(s[k]) })),
      formula: `${name} = number of ${SECTION} m road sections ${all ? 'with any traffic colour' : `coloured ${keys.join(', ').replace(/, (\w+)$/, ' or $1')}`} × ${SECTION} m`,
      steps: [`Every coloured pixel is assigned to the nearest road within 22 m; each ${SECTION} m section of a road keeps the worst colour found on it.`, `Sections counted: ${keys.map(k => n0(s[k])).join(' + ')} = ${n0(n)}.`],
      substitution: `${n0(n)} × ${SECTION} m = ${n0(n * SECTION)} m = ${nf(km, dp)} km`, result: `${nf(km, dp)} km`,
      check: same(km, stored, v => `${nf(v, dp)} km`, 0.5 * 10 ** -dp),
      note: all ? 'Roads without any traffic colour are missing data and are not part of it.' : top.length ? `Roads with the longest congestion: ${top.map(([k, v]) => `${k} (${m2(v)})`).join(', ')}.` : null,
    };
  }
  // Congested share of the road length that showed a colour, from the lengths on the screen.
  const roadShare = f => (f && f.linkSummary && f.linkSummary.coveredKm > 0 ? f.linkSummary.congKm / f.linkSummary.coveredKm : null);

  const SNAP = {
    ci: x => {
      const p = px(x.f); if (!p.all) return na(NO_COLOUR);
      const v = (p.slow + 2 * p.heavy + 3 * p.severe) / p.all;
      return { available: true, scope: when(x.f), inputs: pxInputs(p), formula: 'index = (slow + 2 × heavy + 3 × severe) ÷ all traffic pixels', substitution: `(${n0(p.slow)} + 2 × ${n0(p.heavy)} + 3 × ${n0(p.severe)}) ÷ ${n0(p.all)} = ${n0(p.slow + 2 * p.heavy + 3 * p.severe)} ÷ ${n0(p.all)} = ${nf(v, 3)}`, result: nf(v, 2), check: same(v, p.ci, t => nf(t, 2), 0.001), note: 'The weights 1, 2 and 3 were chosen for Argus. They put the colours in order and are not a standard.' };
    },
    slowShare: x => {
      const p = px(x.f); if (!p.all) return na(NO_COLOUR);
      const v = (p.slow + p.heavy + p.severe) / p.all;
      return { available: true, scope: when(x.f), inputs: pxInputs(p), formula: 'share = (slow + heavy + severe) ÷ all traffic pixels', substitution: `(${n0(p.slow)} + ${n0(p.heavy)} + ${n0(p.severe)}) ÷ ${n0(p.all)} = ${pct(v)}`, result: pct(v), check: same(v, p.share, t => pct(t), 0.0001) };
    },
    congKm: x => roadLength(x, ['slow', 'heavy', 'severe'], x.f.linkSummary && x.f.linkSummary.congKm, 2, 'congested road length'),
    heavyKm: x => roadLength(x, ['heavy', 'severe'], x.f.linkSummary && x.f.linkSummary.heavyKm, 2, 'heavy and severe road length'),
    coveredKm: x => roadLength(x, ['free', 'slow', 'heavy', 'severe'], x.f.linkSummary && x.f.linkSummary.coveredKm, 1, 'road length with traffic colour'),
    congPctObserved: x => {
      const ls = x.f.linkSummary, v = roadShare(x.f), s = x.sections;
      if (v == null) return na('This share needs the road network, and the snapshot matched to it.');
      const exact = s && s.free + s.slow + s.heavy + s.severe ? (s.slow + s.heavy + s.severe) / (s.free + s.slow + s.heavy + s.severe) : null;
      return {
        available: true, scope: when(x.f), inputs: [{ label: 'Congested road length', value: `${nf(ls.congKm, 2)} km` }, { label: 'Road length with traffic colour', value: `${nf(ls.coveredKm, 1)} km` }],
        formula: 'congested share = congested road length ÷ road length with traffic colour × 100', substitution: `${nf(ls.congKm, 2)} ÷ ${nf(ls.coveredKm, 1)} × 100 = ${pct(v, 2)}`, result: pct(v, 2),
        check: same(exact, v, t => pct(t, 2), 0.002), note: 'Roads without traffic colour are missing data, not free-flowing roads, so they are not in the denominator.',
      };
    },
    'px.traffic': x => {
      const p = px(x.f), v = p.free + p.slow + p.heavy + p.severe; if (!p.all) return na(NO_COLOUR);
      return { available: true, scope: when(x.f), inputs: pxInputs(p).slice(0, 1), formula: 'pixels with a traffic colour = free + slow + heavy + severe', substitution: `${n0(p.free)} + ${n0(p.slow)} + ${n0(p.heavy)} + ${n0(p.severe)} = ${n0(v)}`, result: n0(v), check: same(v, p.all, n0, 0) };
    },
    'col.duration': x => {
      if (x.round) { const r = x.round, s = (r.end - r.at) / 1000; return { available: true, scope: `the round planned for ${r.planned}`, inputs: [{ label: 'Started', value: r.started }, { label: 'Ended', value: r.ended }], formula: 'duration = end of the round − start of the round', substitution: `${r.ended} − ${r.started} = ${nf(s, 0)} s`, result: `${nf(s, 0)} s`, note: 'It includes the waiting time between requests and a second try.' }; }
      const ms = x.f.captureMs, t = x.f.grid ? x.f.grid.nx * x.f.grid.ny : null; if (!ms) return na('The duration of this snapshot is not stored.');
      return { available: true, scope: when(x.f), inputs: [{ label: 'Time from the start to the end of the capture', value: `${n0(ms)} ms` }].concat(t ? [{ label: 'Map tiles', value: n0(t) }] : []), formula: 'duration = end of the capture − start of the capture', substitution: `${n0(ms)} ms ÷ 1,000 = ${nf(ms / 1000, 1)} s`, result: `${nf(ms / 1000, 1)} s` };
    },
    'col.missingTiles': x => {
      const n = x.f.missingTiles || 0, t = x.f.grid ? x.f.grid.nx * x.f.grid.ny : null; if (!t) return na('The number of tiles of this snapshot is not stored.');
      return { available: true, scope: when(x.f), inputs: [{ label: 'Map tiles of the snapshot', value: n0(t) }, { label: 'Not downloaded after 3 attempts', value: n0(n) }], formula: 'share = missing tiles ÷ all tiles of the snapshot', substitution: `${n0(n)} ÷ ${n0(t)} = ${pct(n / t)}`, result: `${n0(n)} · ${pct(n / t)}`, note: 'A snapshot with more than 25% missing tiles is not stored.' };
    },
    spots: x => {
      const c = { Severe: 0, Heavy: 0, Moderate: 0 }; for (const s of x.f.spots || []) c[s.level] = (c[s.level] || 0) + 1;
      const n = c.Severe + c.Heavy + c.Moderate;
      return { available: true, scope: when(x.f), inputs: Object.entries(c).map(([k, v]) => ({ label: `${k} spots`, value: n0(v) })).concat({ label: 'Sensitivity of the detection', value: x.f.sensitivity || 'normal' }), formula: 'spots = groups of neighbouring congested pixel blocks that are large enough', substitution: `${c.Severe} + ${c.Heavy} + ${c.Moderate} = ${n}`, result: n0(n), check: same(n, (x.f.spots || []).length, n0, 0) };
    },
  };
  for (const k of ['free', 'slow', 'heavy', 'severe']) SNAP['px.' + k] = x => {
    const p = px(x.f); if (!p.all) return na(NO_COLOUR);
    return { available: true, scope: when(x.f), inputs: pxInputs(p), formula: `share = ${k} pixels ÷ all pixels with a traffic colour`, substitution: `${n0(p[k])} ÷ ${n0(p.all)} = ${pct(p[k] / p.all)}`, result: `${n0(p[k])} pixels · ${pct(p[k] / p.all)}` };
  };
  const SPOT = {
    'spot.index': x => {
      const s = x.s, t = s.slowPx + s.heavyPx + s.severePx; if (!t) return na('This spot has no stored pixel counts.');
      const v = (s.slowPx + 2 * s.heavyPx + 3 * s.severePx) / t;
      return {
        available: true, scope: `spot ${s.id}`, inputs: [{ label: 'Congested pixels of the spot', value: `slow ${n0(s.slowPx)}, heavy ${n0(s.heavyPx)}, severe ${n0(s.severePx)}` }], formula: 'index = (slow + 2 × heavy + 3 × severe) ÷ (slow + heavy + severe)',
        steps: [`Share of heavy or severe pixels: (${n0(s.heavyPx)} + ${n0(s.severePx)}) ÷ ${n0(t)} = ${pp((s.heavyPx + s.severePx) / t)}.`, 'Level: Severe from 2.2, Heavy from 1.5, otherwise Moderate.'],
        substitution: `(${n0(s.slowPx)} + 2 × ${n0(s.heavyPx)} + 3 × ${n0(s.severePx)}) ÷ ${n0(t)} = ${nf(v, 2)}`, result: `${nf(v, 2)}, level ${v >= 2.2 ? 'Severe' : v >= 1.5 ? 'Heavy' : 'Moderate'}`, check: same(v, s.index, t2 => nf(t2, 2), 0.0051),
      };
    },
    'spot.estLength': x => {
      const s = x.s, t = s.slowPx + s.heavyPx + s.severePx, v = t / 5 * x.mPerPx; if (!t || !x.mPerPx) return na('This spot has no stored pixel counts.');
      return { available: true, scope: `spot ${s.id}`, inputs: [{ label: 'Congested pixels of the spot', value: n0(t) }, { label: 'Ground length of one pixel', value: `${nf(x.mPerPx, 2)} m` }, { label: 'Assumed width of a traffic line', value: '5 pixels' }], formula: 'length ≈ congested pixels ÷ 5 × metres per pixel', substitution: `${n0(t)} ÷ 5 × ${nf(x.mPerPx, 2)} m = ${n0(v)} m`, result: `≈ ${m2(v)}`, check: null, note: 'An estimate: a line can be wider or narrower than 5 pixels, and two directions drawn side by side count as two lines.' };
    },
  };

  // ------------------------------------------------------------------ corridors and junctions
  const used = r => r.frames.filter(f => f.usable !== false).length;
  const over = x => `${pl(used(x.r), 'snapshot')} with traffic data`;
  const vals = x => x.r.frames.map((f, i) => ({ f, m: x.c.series[i] })).filter(v => v.m != null);
  const CORRIDOR = {
    'corridor.kmh': x => {
      const v = vals(x), km = sum(v.map(y => y.m)) / 1000, h = x.r.intervalMin / 60, k = km * h, some = v.filter(y => y.m > 0);
      return {
        available: true, scope: `${x.c.name}, ${over(x)}`,
        inputs: [{ label: 'Congested length in each snapshot', value: some.length ? list(some, y => `${hm(y.f.hhmm)} ${m2(y.m)}`, 'snapshots with congestion') : 'none' }, { label: 'Time one snapshot stands for', value: `${nf(x.r.intervalMin, 0)} min (the usual gap between two snapshots)` }],
        formula: 'km·h = (congested length of all snapshots added up, in km) × (minutes between snapshots ÷ 60)', substitution: `${nf(km, 2)} km × (${nf(x.r.intervalMin, 0)} ÷ 60) h = ${nf(k, 2)} km·h`, result: `${nf(k, 2)} km·h`, check: same(k, x.c.kmh, t => `${nf(t, 2)} km·h`, 0.006),
        note: 'A missing snapshot adds nothing, so gaps make the sum smaller. Compare corridors only over the same snapshots.',
      };
    },
    'corridor.recurrence': x => {
      const v = vals(x), c = v.filter(y => y.m >= 100), s = v.length ? c.length / v.length : null; if (s == null) return na('No snapshot of this selection has traffic data matched to roads.');
      return { available: true, scope: `${x.c.name}, ${over(x)}`, inputs: [{ label: 'Snapshots with at least 100 m congested', value: n0(c.length) + (c.length && c.length <= 12 ? ` (${c.map(y => hm(y.f.hhmm)).join(', ')})` : '') }, { label: 'Snapshots with traffic data', value: n0(v.length) }], formula: 'recurrence = snapshots with at least 100 m congested ÷ snapshots with traffic data', substitution: `${n0(c.length)} ÷ ${n0(v.length)} = ${pct(s)}`, result: pct(s), check: same(s, x.c.recurrence, t => pct(t), 0.0006) };
    },
    'corridor.peak': x => {
      const v = vals(x).filter(y => y.m > 0).sort((a, b) => b.m - a.m); if (!v.length) return na('This road was not congested in the selection.');
      return { available: true, scope: `${x.c.name}, ${over(x)}`, inputs: v.slice(0, 5).map(y => ({ label: at(y.f), value: m2(y.m) })), formula: 'peak = the snapshot with the longest congested length on this road', substitution: `longest: ${m2(v[0].m)} at ${at(v[0].f)}`, result: `${m2(v[0].m)} at ${at(v[0].f)}`, check: x.c.peak ? { stored: m2(x.c.peak.congM), computed: m2(v[0].m), match: Math.abs(v[0].m - x.c.peak.congM) < 0.5 } : null };
    },
  };
  CORRIDOR['corridor.days'] = x => {
    const v = vals(x).filter(y => y.m >= 100), k = [...new Set(v.map(y => y.f.date))], all = new Set(vals(x).map(y => y.f.date)).size; if (!all) return na('No snapshot of this selection has traffic data matched to roads.');
    return { available: true, scope: `${x.c.name}, ${over(x)}`, inputs: [{ label: 'Snapshots with at least 100 m congested', value: n0(v.length) }, { label: 'Days with snapshots', value: n0(all) }], formula: 'days = different dates of the snapshots with at least 100 m congested', substitution: k.length ? list(k, dmy, 'days') : 'none', result: pl(k.length, 'day'), check: same(k.length, x.c.days, n0, 0) };
  };
  CORRIDOR['corridor.series'] = x => {
    const v = vals(x), k = v.filter(y => y.m > 0), top = k.slice().sort((a, b) => b.m - a.m)[0], last = k[k.length - 1]; if (!top) return na('This road was not congested in the selection.');
    return { available: true, scope: `${x.c.name}, ${over(x)}`, inputs: [{ label: 'Congested length in each snapshot', value: list(v, y => `${hm(y.f.hhmm)} ${m2(y.m)}`, 'snapshots with traffic data') }, { label: 'Longest', value: `${m2(top.m)} at ${at(top.f)}` }], formula: 'shade of a cell = congested length in the snapshot ÷ longest congested length of this road', substitution: `last congested snapshot, ${at(last.f)}: ${m2(last.m)} ÷ ${m2(top.m)} = ${pct(last.m / top.m, 0)}`, result: `${pct(last.m / top.m, 0)} of the darkest shade`, check: null, note: 'Each row has its own scale. In a long selection one cell stands for several snapshots and shows the longest of them.' };
  };
  const STRIP = {
    'spot.strip': x => {
      const v = (x.cells || []).filter(c => c.w != null), top = v.slice().sort((a, b) => b.w - a.w)[0]; if (!top) return na('No snapshot of this day has a traffic colour in this area.'); if (!top.w) return na('No congested pixel lies in this area on this day.');
      const w = top.slow + 2 * top.heavy + 3 * top.severe;
      return { available: true, scope: `the ${pl(v.length, 'snapshot')} of the day with traffic colour in this area`, inputs: [{ label: `Darkest cell, ${hm(top.hhmm)}`, value: `slow ${n0(top.slow)}, heavy ${n0(top.heavy)}, severe ${n0(top.severe)} pixels` }], formula: 'value of a cell = slow + 2 × heavy + 3 × severe pixels in the area', substitution: `${n0(top.slow)} + 2 × ${n0(top.heavy)} + 3 × ${n0(top.severe)} = ${n0(w)}`, result: n0(w), check: same(w, top.w, n0, 0), note: 'The shade is the value ÷ the highest value of the day. Pixels are counted at half the image resolution.' };
    },
  };
  const JUNCTION = {
    'junction.frames': x => JUNCTION['junction.recurrence'](x),
    'junction.recurrence': x => {
      const n = used(x.r), s = n ? x.j.frames / n : null; if (s == null) return na('No snapshot of this selection has traffic data matched to roads.');
      return { available: true, scope: `${x.j.label}, ${over(x)}`, inputs: [{ label: 'Snapshots with a congested spot within 150 m of the junction', value: n0(x.j.frames) }, { label: 'Snapshots with traffic data', value: n0(n) }], formula: 'share = snapshots with a congested spot at the junction ÷ snapshots with traffic data', substitution: `${n0(x.j.frames)} ÷ ${n0(n)} = ${pct(s)}`, result: `${n0(x.j.frames)} · ${pct(s)}`, check: same(s, x.j.recurrence, t => pct(t), 0.0006), note: 'A spot counts for its nearest junction only.' };
    },
  };

  JUNCTION['junction.weight'] = x => {
    const h = (x.j.hits || []).slice().sort((a, b) => b[1] - a[1]); if (!h.length) return na('The spots at this junction are not listed. Only the 40 junctions of the table are.');
    const n = sum(h.map(y => y[2])), t = sum(h.map(y => y[1])), p = x.j.peak;
    return {
      available: true, scope: `${x.j.label}, ${over(x)}`,
      inputs: h.slice(0, 5).map(([i, w, k]) => ({ label: at(x.r.frames[i]), value: `weight ${n0(w)}${k > 1 ? ` (${k} spots)` : ''}` })).concat(h.length > 5 ? { label: `The other ${pl(h.length - 5, 'snapshot')}`, value: `weight ${n0(sum(h.slice(5).map(y => y[1])))}` } : []),
      formula: 'severity of a junction = weights of all congested spots within 150 m of it added up; weight of a spot = slow + 2 × heavy + 3 × severe pixels',
      steps: [`${pl(n, 'spot')} in ${pl(h.length, 'snapshot')}.`].concat(p ? [`The single spot with the highest weight (${n0(p.weight)}) was seen at ${at(p)}: this is the time in the column “Worst”.`] : []),
      substitution: h.length <= 12 ? `${h.map(y => n0(y[1])).join(' + ')} = ${n0(t)}` : `sum of ${n0(h.length)} values = ${n0(t)}`, result: n0(t), check: same(t, x.j.weight, n0, 0.5),
      note: 'Pixel counts depend on the zoom of the snapshots. Compare junctions only within a project whose snapshots have the same zoom.',
    };
  };

  // ------------------------------------------------------------------ wards
  const wScope = x => (x.w ? `${x.w.name}, ${pl(x.w.valid, 'valid snapshot')}` : 'all wards, over their valid snapshots');
  const wSums = x => (x.w ? x.w.sums : x.r.totals.sums);
  const NO_WARD = 'No snapshot of this selection is valid for the ward: too little of its roads had traffic colour.';
  const share3 = (x, keys, stored, name) => {
    const s = wSums(x); if (!s || !(s.observedKm > 0)) return na(NO_WARD);
    const c = sum(keys.map(k => s[k + 'Km'])), v = c / s.observedKm;
    return { available: true, scope: wScope(x), inputs: [{ label: 'Observed road length, added up over the valid snapshots', value: `${nf(s.observedKm, 2)} km` }, ...keys.map(k => ({ label: `Of which ${k}`, value: `${nf(s[k + 'Km'], 2)} km` }))], formula: `${name} = (${keys.join(' + ')} length) ÷ observed length, both added up over the valid snapshots`, substitution: `${keys.length > 1 ? `(${keys.map(k => nf(s[k + 'Km'], 2)).join(' + ')})` : nf(s[keys[0] + 'Km'], 2)} ÷ ${nf(s.observedKm, 2)} = ${pct(v)}`, result: pct(v), check: same(v, stored, t => pct(t), 0.0006), note: 'The same stretch of road counts once in every snapshot in which it was observed.' };
  };
  const WARD = {
    'ward.wci': x => {
      if (!x.w) return !isNum(x.r.totals.wci) ? na('No ward has a valid snapshot in this selection.') : EX.breakdown('area.wci', { frames: [], links: { totals: x.r.totals, settings: x.r.settings } });
      return isNum(x.w.wci) ? Object.assign(EX.wci(x.w.sums, x.r.settings.weights, x.w.wci), { scope: wScope(x) }) : na(NO_WARD);
    },
    'ward.pctCongested': x => share3(x, ['slow', 'heavy', 'severe'], x.w ? x.w.pctCongested : x.r.totals.pctCongested, 'congested share'),
    'ward.severity': x => { const b = share3(x, ['heavy', 'severe'], x.w ? x.w.pctHeavy : null, 'heavy or severe share'), s = wSums(x); if (b.available) b.steps = [`Severe alone: ${nf(s.severeKm, 2)} ÷ ${nf(s.observedKm, 2)} = ${pct(s.severeKm / s.observedKm)}.`]; return b; },
    'ward.frequency': x => {
      const w = x.w; if (!w || !w.valid) return na(NO_WARD); const c = w.sums.congested, v = c / w.valid, lim = pp(x.r.settings.wardCongShare);
      return { available: true, scope: wScope(x), inputs: [{ label: `Valid snapshots with at least ${lim} of the observed road length congested`, value: n0(c) }, { label: 'Valid snapshots', value: n0(w.valid) }], formula: 'frequency = congested valid snapshots ÷ valid snapshots', substitution: `${n0(c)} ÷ ${n0(w.valid)} = ${pct(v)}`, result: pct(v), check: same(v, w.frequency, t => pct(t), 0.0006), note: `The limit of ${lim} is a setting (Analysis settings).` };
    },
    'ward.congestedKm': x => {
      const w = x.w; if (!w || !w.valid) return na(NO_WARD); const s = w.sums, c = s.slowKm + s.heavyKm + s.severeKm, v = c / w.valid;
      return { available: true, scope: wScope(x), inputs: [{ label: 'Congested length, added up over the valid snapshots', value: `${nf(c, 2)} km` }, { label: 'Valid snapshots', value: n0(w.valid) }], formula: 'mean congested length = congested length of all valid snapshots ÷ number of valid snapshots', substitution: `${nf(c, 2)} km ÷ ${n0(w.valid)} = ${nf(v, 2)} km`, result: `${nf(v, 2)} km`, check: same(v, w.congestedKm, t => `${nf(t, 2)} km`, 0.0011) };
    },
    'ward.coverage': x => {
      const o = x.w || x.r.totals; if (!(o.roadKm > 0)) return na('No road of the network lies in this ward.'); const v = o.analysedKm / o.roadKm;
      return { available: true, scope: x.w ? `${x.w.name}, all snapshots of the selection` : 'all wards, all snapshots of the selection', inputs: [{ label: 'Road length that showed a traffic colour at least once', value: `${nf(o.analysedKm, 1)} km` }, { label: 'Road length in the ' + (x.w ? 'ward' : 'wards'), value: `${nf(o.roadKm, 1)} km` }], formula: 'coverage = road length seen with a colour at least once ÷ road length', substitution: `${nf(o.analysedKm, 1)} ÷ ${nf(o.roadKm, 1)} = ${pct(v)}`, result: pct(v), check: x.w ? same(v, x.w.coverage, t => pct(t), 0.0011) : null, note: 'The rest never showed a colour. Nothing is known about it; it is not counted as free-flowing.' };
    },
    'ward.valid': x => {
      const t = x.r.totals, lim = pp(x.r.settings.wardMinCoverage), n = x.w ? x.w.valid : t.wardSnapshotsValid, all = x.w ? x.w.snapshots : t.wardSnapshots; if (!all) return na('No snapshot in this selection.');
      return { available: true, scope: x.w ? x.w.name : `${pl(t.wards, 'ward')} × ${pl(t.used, 'snapshot')} = ${n0(all)} ward snapshots`, inputs: [{ label: 'Needed in a snapshot', value: x.w ? `${lim} of ${nf(x.w.analysedKm, 1)} km = ${nf(x.r.settings.wardMinCoverage * x.w.analysedKm, 1)} km with traffic colour` : `${lim} of the analysed road length of the ward with traffic colour` }, { label: 'Snapshots that reach it', value: n0(n) }, { label: 'Snapshots in all', value: n0(all) }], formula: `valid = observed length ≥ ${lim} × analysed length of the ward`, substitution: `${n0(n)} of ${n0(all)} = ${pct(n / all)}`, result: `${n0(n)} / ${n0(all)}`, check: x.w ? same(n / all, x.w.validShare, t2 => pct(t2), 0.0006) : null, note: `Other snapshots are left out, never counted as free flow. The limit of ${lim} is a setting (Analysis settings).` };
    },
    'ward.peakHour': x => {
      const w = x.w; if (!w || !w.valid) return na(NO_WARD); const few = w.valid < 6, h = w.hourly.filter(y => few || y.n >= 2).sort((a, b) => b.share - a.share);
      if (!h.length || !(h[0].share > 0)) return na(h.length ? 'No congestion was seen in this ward.' : 'No hour has 2 valid snapshots yet.');
      return { available: true, scope: wScope(x), inputs: h.slice(0, 5).map(y => ({ label: hourLabel(y.h), value: `${pct(y.share)} congested on average (${pl(y.n, 'snapshot')})` })), formula: `peak hour = the hour with the highest mean congested share${few ? '' : ' (hours with at least 2 valid snapshots)'}`, substitution: `highest: ${pct(h[0].share)} at ${hourLabel(h[0].h)}`, result: hourLabel(h[0].h), check: w.peakHour == null ? null : { stored: hourLabel(w.peakHour), computed: hourLabel(h[0].h), match: h.some(y => y.h === w.peakHour && y.share === h[0].share) }, note: 'Only hours in which snapshots were taken can be the peak.' };
    },
    'ward.peak': x => (!x.w || !x.w.peak ? na(x.w && x.w.valid ? 'No congestion was seen in this ward.' : NO_WARD) : na(`The longest congested length of all ${pl(x.w.valid, 'valid snapshot')}: ${nf(x.w.peak.congestedKm, 2)} km at ${at(x.w.peak)}. Open that snapshot to see the roads.`)),
    'ward.rank': x => {
      const all = x.r.wards.filter(w => w.wci != null).sort((a, b) => b.wci - a.wci), w = x.w || all[0]; if (!w || w.wci == null) return na('A ward without a valid snapshot has no index and no rank.');
      const n = all.filter(y => y.wci > w.wci).length + 1, tie = all.filter(y => y.wci === w.wci).length;
      return { available: true, scope: pl(all.length, 'ward') + ' with an index', inputs: all.slice(0, 5).map(y => ({ label: `${y.rank}. ${y.name}`, value: nf(y.wci, 1) })), formula: 'rank = position when the wards are sorted by congestion index, highest first', substitution: `${pl(n - 1, 'ward')} ${n - 1 === 1 ? 'has' : 'have'} a higher index than ${w.name} (${nf(w.wci, 1)})`, result: String(w.rank), check: { stored: String(w.rank), computed: String(n), match: w.rank >= n && w.rank < n + tie }, note: tie > 1 ? `${tie} wards have the same index; their order says nothing.` : null };
    },
  };
  WARD['area.wci'] = x => WARD['ward.wci']({ r: x.r, w: null });
  const km3 = v => `${nf(v, 3)} km`;
  Object.assign(WARD, {
    'ward.byTime': x => {
      const w = x.w; if (!w || !w.valid) return na(NO_WARD); const h = w.hourly, m = sum(h.map(y => y.share * y.n)) / w.valid;
      return { available: true, scope: wScope(x), inputs: [{ label: 'Mean congested share in each hour (valid snapshots)', value: h.map(y => `${hourLabel(y.h)} ${pct(y.share)} (${y.n})`).join(', ') }], formula: 'mean of an hour, weekday or day = congested shares of its valid snapshots added up ÷ their number', steps: ['Congested share of a snapshot = congested ÷ observed road length of the ward in it.', `Every valid snapshot is in exactly one hour: ${h.map(y => y.n).join(' + ')} = ${w.valid}.`], substitution: `all hours together: (${h.map(y => `${y.n} × ${pct(y.share)}`).join(' + ')}) ÷ ${w.valid} = ${pct(m)}`, result: `${pct(m)} on average`, check: same(m, w.meanShare, t => pct(t), 0.0011), note: `Here every snapshot counts the same. In the congested share of the ward (${pct(w.pctCongested)}), snapshots with more observed road count more, so the two can differ.` };
    },
    'ward.byClass': x => {
      const w = x.w; if (!w || !w.valid) return na(NO_WARD); const c = w.byClass.filter(y => y.sumObservedKm > 0); if (!c.length) return na('The lengths of the road classes are not stored for this result.');
      const top = c.slice().sort((a, b) => b.pctCongested - a.pctCongested)[0], all = sum(c.map(y => y.sumCongestedKm)), s = w.sums;
      return { available: true, scope: wScope(x), inputs: c.map(y => ({ label: y.cls, value: `${km3(y.sumCongestedKm)} congested of ${km3(y.sumObservedKm)} observed: ${pct(y.pctCongested)}` })), formula: 'share of a class = congested length of its roads ÷ observed length of its roads, both added up over the valid snapshots', steps: [`Congested length of all classes: ${nf(all, 2)} km, the same as for the whole ward (${nf(s.slowKm + s.heavyKm + s.severeKm, 2)} km).`], substitution: `highest, ${top.cls}: ${nf(top.sumCongestedKm, 3)} ÷ ${nf(top.sumObservedKm, 3)} = ${pct(top.sumCongestedKm / top.sumObservedKm)}`, result: `${top.cls}: ${pct(top.sumCongestedKm / top.sumObservedKm)}`, check: Math.abs(all - s.slowKm - s.heavyKm - s.severeKm) > 0.001 * (c.length + 3) ? { stored: `${nf(s.slowKm + s.heavyKm + s.severeKm, 2)} km`, computed: `${nf(all, 2)} km`, match: false } : same(top.sumCongestedKm / top.sumObservedKm, top.pctCongested, t => pct(t), 0.0006 + 0.001 / top.sumObservedKm), note: 'The table shows the observed length per valid snapshot; here it is added up over all of them.' };
    },
    'ward.byLanduse': x => {
      const w = x.w, t = w && (w.byLanduse || [])[0]; if (!t || !x.r.links) return na('No link of this ward has enough valid observations to be ranked.');
      const l = x.r.links.filter(y => y.ward === w.ward_id && y.ranked && (y.landuse || 'unmapped') === t.landuse), len = sum(l.map(y => y.length)), s = sum(l.map(y => y.meanCong * y.length)); if (!len) return na('No link of this ward has enough valid observations to be ranked.');
      return { available: true, scope: `${w.name}, longest group: ${t.label}`, inputs: [{ label: 'Links of the group, length and mean congested share', value: list(l, y => `${lName(y)} ${m2(y.length)} ${pct(y.meanCong)}`, 'links') }, { label: 'Length of these links', value: m2(len) }], formula: 'share = (mean congested share of a link × its length), added up over the links ÷ length of the links', substitution: `${l.length <= 8 ? l.map(y => `${pct(y.meanCong)} × ${n0(y.length)} m`).join(' + ') : `sum over ${n0(l.length)} links`} = ${n0(s)} m; ${n0(s)} ÷ ${n0(len)} = ${pct(s / len)}`, result: pct(s / len), check: same(s / len, t.meanCong, v => pct(v), 0.0011), note: 'The land use is the one mapped in OpenStreetMap at the middle of the link. Only ranked links count.' };
    },
    'ward.spots': x => {
      const w = x.w, n = x.r.totals.withColour; if (!w || !n) return na('No snapshot of this selection has traffic data matched to roads.');
      return { available: true, scope: `${w.name}, ${pl(n, 'snapshot')} with traffic data`, inputs: [{ label: 'Congested spots with their centre in the ward', value: n0(w.spots) }, { label: 'Snapshots with traffic data', value: n0(n) }], formula: 'spots per snapshot = congested spots in the ward ÷ snapshots with traffic data', substitution: `${n0(w.spots)} ÷ ${n0(n)} = ${nf(w.spots / n, 2)}`, result: `${nf(w.spots / n, 2)} spots per snapshot`, check: same(w.spots / n, w.spotsPerSnapshot, v => nf(v, 2), 0.0006), note: 'One place that is congested in several snapshots is counted once in each of them.' };
    },
  });

  // ------------------------------------------------------------------ links
  const lName = l => l.name || l.ref || `link ${l.id}`;
  const lScope = l => `${lName(l)} (${l.id}), ${pl(l.valid, 'valid observation')}`;
  const LOADING = 'The snapshots of this link are still being read. Open this again in a moment.';
  const NO_LINK = 'No snapshot has a valid observation of this link.';
  // Mean over the valid snapshots of a link or subpath.
  function meanOf(scope, valid, key, stored, o) {
    if (!valid.length) return na(o.none || NO_LINK);
    const v = valid.map(y => (typeof key === 'function' ? key(y) : y[key])), m = mean(v);
    return { available: true, scope, inputs: [{ label: o.label, value: list(valid, (y, i) => `${hm(y.hhmm)} ${o.show(v[i])}`, 'valid snapshots') }, { label: 'Valid snapshots', value: n0(v.length) }], formula: `${o.name} = values of all valid snapshots added up ÷ their number`, steps: o.steps, substitution: `${terms(v, o.show)} = ${o.show(m)}`, result: o.show(m), check: same(m, stored, o.show, o.tol), note: o.note };
  }
  const weighted = (w, y) => { const c = y.congShare, h = y.heavyShare, s = y.severeShare; return 100 * (w[1] * (1 - c) + w[2] * (c - h) + w[3] * (h - s) + w[4] * s); };
  const wText = w => `Weights: free ${w[1]}, slow ${w[2]}, heavy ${w[3]}, severe ${w[4]} (Analysis settings).`;
  function hoursOf(valid) { const m = new Map(); for (const y of valid) { const h = +y.hhmm.slice(0, 2), a = m.get(h) || { h, n: 0, c: 0 }; a.n++; if (y.congested) a.c++; m.set(h, a); } return [...m.values()].map(a => Object.assign(a, { v: a.c / a.n })); }
  function peakHour(scope, valid, stored) {
    const all = hoursOf(valid), h = all.filter(y => y.n >= 2).sort((a, b) => b.v - a.v || a.h - b.h);
    if (!h.length) return na('No hour has 2 valid snapshots yet, so no hour is named.');
    if (!h[0].c) return na('No congestion was seen in the hours with at least 2 valid snapshots.');
    return { available: true, scope, inputs: h.slice(0, 5).map(y => ({ label: hourLabel(y.h), value: `congested in ${y.c} of ${y.n} = ${pct(y.v)}` })), formula: 'peak hour = the hour with the highest share of congested snapshots (hours with at least 2 valid snapshots)', substitution: `highest: ${pct(h[0].v)} at ${hourLabel(h[0].h)}`, result: hourLabel(h[0].h), check: stored == null ? null : { stored: hourLabel(stored), computed: hourLabel(h[0].h), match: h.some(y => y.h === stored && Math.abs(y.v - h[0].v) < 1e-9) }, note: 'Only hours in which snapshots were taken can be the peak.' };
  }
  const freq = (scope, cong, valid, stored, lim, times) => ({ available: true, scope, inputs: [{ label: `Valid snapshots with at least ${lim} of the observed length congested`, value: n0(cong) + (times && times.length && times.length <= 12 ? ` (${times.map(at).join(', ')})` : '') }, { label: 'Valid snapshots', value: n0(valid) }], formula: 'frequency = congested valid snapshots ÷ valid snapshots', substitution: `${n0(cong)} ÷ ${n0(valid)} = ${pct(cong / valid)}`, result: pct(cong / valid), check: same(cong / valid, stored, t => pct(t), 0.0006), note: `The limit of ${lim} is a setting (Analysis settings).` });
  const hours = (scope, n, I, stored, dp) => ({ available: true, scope, inputs: [{ label: 'Snapshots in which it was congested', value: n0(n) }, { label: 'Time one snapshot stands for', value: `${nf(I, 0)} min (the usual gap between two snapshots)` }], formula: 'congested time = congested snapshots × minutes between snapshots ÷ 60', substitution: `${n0(n)} × ${nf(I, 0)} ÷ 60 = ${nf(n * I / 60, dp)} h`, result: `${nf(n * I / 60, dp)} h`, check: same(n * I / 60, stored, t => `${nf(t, dp)} h`, 0.6 * 10 ** -dp), note: 'Counts only the times that were captured; between two snapshots nothing is known.' });
  const LINK = {
    'link.freq': x => { const l = x.l; if (!l || !l.valid) return na(NO_LINK); const v = x.series && x.series.filter(y => y.valid); return freq(lScope(l), v ? v.filter(y => y.congested).length : l.cong, v ? v.length : l.valid, l.freq, pp(x.r.settings.linkCongShare), v && v.filter(y => y.congested)); },
    'link.heavyFreq': x => {
      const l = x.l, lim = x.r.settings.linkCongShare; if (!l || !l.valid) return na(NO_LINK); if (!x.series) return na(LOADING);
      const v = x.series.filter(y => y.valid), c = v.filter(y => y.heavyShare >= lim && y.heavyShare > 0), s = c.length / v.length;
      return { available: true, scope: lScope(l), inputs: [{ label: `Valid snapshots with at least ${pp(lim)} of the observed length heavy or severe`, value: n0(c.length) }, { label: 'Valid snapshots', value: n0(v.length) }], formula: 'share = snapshots with heavy or severe traffic ÷ valid snapshots', substitution: `${n0(c.length)} ÷ ${n0(v.length)} = ${pct(s)}`, result: pct(s), check: same(s, l.heavyFreq, t => pct(t), 0.0006) };
    },
    'link.valid': x => {
      const t = x.r.totals, lim = pp(x.r.settings.linkMinCoverage);
      if (!x.l) return { available: true, scope: 'all links of the study area', inputs: [{ label: 'Links in the study area', value: n0(t.links) }, { label: 'With at least one valid observation', value: n0(t.linksAnalysed) }, { label: `Ranked (at least ${x.r.settings.minValidObs} valid observations)`, value: n0(t.linksRanked) }], formula: `valid = at least ${lim} of the link had traffic colour in the snapshot`, substitution: `${n0(t.linksAnalysed)} of ${n0(t.links)} links = ${pct(t.links ? t.linksAnalysed / t.links : null)}`, result: n0(t.linksAnalysed), check: x.r.links ? same(x.r.links.filter(l => l.valid > 0).length, t.linksAnalysed, n0, 0) : null };
      const l = x.l; if (!x.series) return na(LOADING); const v = x.series.filter(y => y.valid).length, part = x.series.filter(y => !y.valid && y.observedM > 0).length;
      return { available: true, scope: `${lName(l)} (${l.id})`, inputs: [{ label: 'Snapshots of the selection', value: n0(x.series.length) }, { label: `Left out: less than ${lim} of the link had a colour`, value: n0(part) }, { label: 'Left out: no colour on the link at all', value: n0(x.series.length - v - part) }], formula: `valid = at least ${lim} of the link had traffic colour in the snapshot`, substitution: `${n0(x.series.length)} − ${n0(part)} − ${n0(x.series.length - v - part)} = ${n0(v)}`, result: n0(v), check: same(v, l.valid, n0, 0), note: 'Snapshots that are left out are missing data for this link, not free flow.' };
    },
    'link.length': x => {
      const g = x.g; if (!g) return na('Open a link to see its own values.'); const n = (g.ways || []).length;
      return { available: true, scope: `${lName(g)} (${g.id})`, inputs: [{ label: 'Length of the link', value: `${nf(g.length, 1)} m` }, { label: 'Of which inside the study area', value: `${nf(g.inArea, 1)} m` }].concat(n ? [{ label: 'Lines in OpenStreetMap it consists of', value: n0(n) }] : []), formula: 'length = lengths of the pieces of road on the link added up; only the part inside the study area can be observed', substitution: `${nf(g.inArea, 1)} ÷ ${nf(g.length, 1)} = ${pct(g.length ? g.inArea / g.length : null)} inside`, result: `${m2(g.length)}, ${m2(g.inArea)} inside the study area` };
    },
    'link.meanCong': x => (!x.l || !x.l.valid ? na(NO_LINK) : !x.series ? na(LOADING) : meanOf(lScope(x.l), x.series.filter(y => y.valid), 'congShare', x.l.meanCong, { label: 'Congested share of the observed length in each valid snapshot', name: 'mean congested share', show: v => pct(v), tol: 0.0011 })),
    'link.index': x => {
      const w = x.r.settings.weights; if (!x.l || !x.l.valid) return na(NO_LINK); if (!x.series) return na(LOADING);
      const v = x.series.filter(y => y.valid), y = v.reduce((a, b) => (weighted(w, b) > weighted(w, a) ? b : a), v[0]), c = y.congShare, h = y.heavyShare, s = y.severeShare;
      return meanOf(lScope(x.l), v, z => weighted(w, z), x.l.index, { label: 'Weighted share in each valid snapshot (0 to 100)', name: 'index', show: t => nf(t, 1), tol: 0.16, steps: [wText(w), `Example ${at(y)}: 100 × (${w[2]} × ${pct(c - h)} slow + ${w[3]} × ${pct(h - s)} heavy + ${w[4]} × ${pct(s)} severe) = ${nf(weighted(w, y), 1)}.`] });
    },
    'link.coverage': x => (!x.l || !x.l.valid ? na(NO_LINK) : !x.series ? na(LOADING) : meanOf(lScope(x.l), x.series.filter(y => y.valid), 'coverage', x.l.coverage, { label: 'Share of the link with traffic colour in each valid snapshot', name: 'coverage', show: v => pct(v), tol: 0.0011 })),
    'link.congHours': x => (!x.l || !x.l.valid ? na(NO_LINK) : hours(lScope(x.l), x.l.cong, x.r.totals.intervalMin, x.l.congHours, 1)),
    'link.peakHour': x => (!x.l || !x.l.valid ? na(NO_LINK) : !x.series ? na(LOADING) : peakHour(lScope(x.l), x.series.filter(y => y.valid), x.l.peakHour)),
    'link.peak': x => {
      if (!x.l || !x.l.valid) return na(NO_LINK); if (!x.series) return na(LOADING);
      const v = x.series.filter(y => y.valid).sort((a, b) => b.congShare - a.congShare); if (!v[0].congShare) return na('No congestion was seen on this link.');
      return { available: true, scope: lScope(x.l), inputs: v.slice(0, 5).map(y => ({ label: at(y), value: `${pct(y.congShare)} congested` })), formula: 'worst = the valid snapshot with the highest congested share', substitution: `highest: ${pct(v[0].congShare)}`, result: `${pct(v[0].congShare)} at ${at(x.l.peak || v[0])}`, check: x.l.peak ? same(v[0].congShare, x.l.peak.share, t => pct(t), 0.0006) : null };
    },
    'link.conf': x => {
      const l = x.l; if (!l) return na('Open a link to see its own values.'); const L = { high: 'high', medium: 'medium', low: 'low' };
      if (l.conf === 'excluded') return na('This link was excluded from the analysis by a manual correction.');
      const min = x.r.settings.minValidObs, o = ['low', 'medium', 'high'], own = o[Math.min(o.indexOf(l.match), o.indexOf(l.sufficiency))], want = l.verified ? (l.sufficiency === 'low' ? 'low' : 'verified') : own;
      return { available: true, scope: lScope(l), inputs: [{ label: 'Part of the link beside a parallel road (within 10 m)', value: `${pct(l.amb)}: matching ${L[l.match]}` }, { label: 'Valid observations', value: `${n0(l.valid)}: data ${L[l.sufficiency]}` }], formula: 'confidence = the lower of matching and data', steps: [`Data: high from 10 valid observations, medium from ${min}, otherwise low.`].concat(l.verified ? ['The matching was marked as verified by hand, so only the data decide.'] : []), substitution: `lower of ${L[l.match]} and ${L[l.sufficiency]} = ${want}`, result: want, check: { stored: l.conf, computed: want, match: l.conf === want } };
    },
    'link.amb': x => {
      const l = x.l; if (!l || !isNum(l.amb)) return na('Open a link to see its own values.'); const w = l.amb < 0.1 ? 'high' : l.amb < 0.4 ? 'medium' : 'low';
      return { available: true, scope: `${lName(l)} (${l.id})`, inputs: [{ label: 'Length of the link', value: `${nf(l.length, 1)} m` }, { label: 'Of which beside a parallel road (within 10 m)', value: `about ${n0(l.amb * l.length)} m` }], formula: 'share = length beside a parallel road that does not join the link there ÷ length of the link', steps: ['The link is checked in steps of 20 m, when the road network is prepared; the share is stored with the link.', 'Below 10%: matching high; below 40%: medium; otherwise low.'], substitution: `${n0(l.amb * l.length)} ÷ ${nf(l.length, 1)} = ${pct(l.amb)}`, result: `${pct(l.amb)}: matching ${w}`, check: { stored: l.match, computed: w, match: l.match === w } };
    },
    'link.count': x => { const t = x.r.totals; return { available: true, scope: 'the road network inside the study area', inputs: [{ label: 'Links', value: n0(t.links) }, { label: 'Length that showed a traffic colour at least once', value: `${nf(t.linkAnalysedKm, 1)} km` }], formula: 'number of road pieces between two junctions', substitution: `${n0(t.links)} links`, result: n0(t.links), check: x.r.links ? same(x.r.links.length, t.links, n0, 0) : null }; },
    'kpi.recurringLinks': x => { const t = x.r.totals, l = (x.r.links || []).filter(y => y.ranked), n = l.filter(y => y.freq >= 0.5).length; return { available: true, scope: 'the ranked links', inputs: [{ label: 'Ranked links', value: n0(l.length) }, { label: 'Of those, congested in at least half of their valid observations', value: n0(n) }], formula: 'recurring = ranked links with a congestion frequency of at least 50%', substitution: `${n0(n)} of ${n0(l.length)} ranked links`, result: n0(n), check: same(n, t.linksRecurring, n0, 0) }; },
    'dq.interval': x => na(`Argus uses the usual (median) gap between two snapshots of the same day: ${nf(x.r.totals.intervalMin, 0)} minutes in this selection.`),
  };

  // ------------------------------------------------------------------ subpaths on the traffic map
  const sScope = x => `${x.def ? x.def.ref || x.def.name || x.s.id : x.s.id}, ${pl(x.s.summary.valid, 'valid snapshot')}`;
  const NO_SUB = 'No snapshot has a valid observation of this subpath.';
  const sVal = x => x.s.series.filter(y => y.status === 'ok' && y.valid);
  const items = x => x.r.items || [];
  const has = fn => x => (!x.s ? na('Open a subpath to see the calculation with its own values.') : !x.s.route || !x.s.route.ok ? na('Argus found no route for this subpath on the road network.') : fn(x));
  const some = fn => has(x => (x.s.summary && x.s.summary.valid ? fn(x) : na(NO_SUB)));
  const subFreq = some(x => { const v = sVal(x), c = v.filter(y => y.congested); return freq(sScope(x), c.length, v.length, x.s.summary.freq, pp(x.r.linkSettings.linkCongShare), c); });
  const subLength = has(x => {
    const r = x.s.route, ref = x.def && x.def.refLengthM; if (!ref) return na('This subpath has no reference length to compare with.'); const v = 100 * (r.lengthM - ref) / ref, a = Math.abs(v);
    return { available: true, scope: x.def.ref || x.def.name || x.s.id, inputs: [{ label: 'Route found by Argus', value: `${n0(r.lengthM)} m` }, { label: 'Reference length', value: `${n0(ref)} m` }], formula: 'difference = 100 × (route length − reference length) ÷ reference length', steps: ['Up to 5% is within the tolerance, up to 10% should be reviewed, more is a mismatch.'], substitution: `100 × (${nf(r.lengthM, 1)} − ${nf(ref, 1)}) ÷ ${nf(ref, 1)} = ${v > 0 ? '+' : ''}${nf(v, 2)}%`, result: `${v > 0 ? '+' : ''}${nf(v, 2)}%: ${a <= 5 ? 'within 5%' : a <= 10 ? 'review' : 'mismatch'}`, check: same(v, r.deviationPct, t => `${nf(t, 2)}%`, 0.02) };
  });
  const SUBPATH = {
    'sp.count': x => { const all = items(x), ok = all.filter(i => i.route && i.route.ok).length; return { available: true, scope: 'the subpaths of this project', inputs: [{ label: 'Subpaths', value: n0(all.length) }, { label: 'Argus found a route', value: n0(ok) }, { label: 'No route found', value: n0(all.length - ok) }], formula: 'routed = both ends join a road and a route exists between them', substitution: `${n0(all.length)} − ${n0(all.length - ok)} = ${n0(ok)}`, result: `${n0(all.length)}, ${n0(ok)} routed`, check: null }; },
    'sp.freq': x => { if (x.s) return subFreq(x); const v = items(x).filter(i => i.summary && i.summary.valid).map(i => i.summary.freq); if (!v.length) return na(NO_SUB); const m = mean(v); return { available: true, scope: `${pl(v.length, 'subpath')} with a valid snapshot`, inputs: [{ label: 'Congestion frequency of each subpath', value: v.length <= 12 ? v.map(y => pct(y)).join(', ') : `${n0(v.length)} values (see the table)` }], formula: 'mean = congestion frequencies of the subpaths added up ÷ number of subpaths', substitution: `${terms(v, y => pct(y))} = ${pct(m)}`, result: pct(m), check: null, note: 'Every subpath counts the same, whatever its length.' }; },
    'sp.congShare': some(x => meanOf(sScope(x), sVal(x), 'congShare', x.s.summary.meanCongShare, { label: 'Congested share of the observed length in each valid snapshot', name: 'mean congested share', show: v => pct(v), tol: 0.0011 })),
    'sp.heavyShare': some(x => meanOf(sScope(x), sVal(x), 'heavyShare', x.s.summary.meanHeavyShare, { label: 'Heavy or severe share of the observed length in each valid snapshot', name: 'mean heavy share', show: v => pct(v), tol: 0.0011 })),
    'sp.index': some(x => {
      const v = sVal(x), w = x.r.linkSettings.weights, y = v.reduce((a, b) => (b.index > a.index ? b : a), v[0]), own = 100 * (w[1] * y.freeM + w[2] * y.slowM + w[3] * y.heavyM + w[4] * y.severeM) / y.observedM;
      return meanOf(sScope(x), v, 'index', x.s.summary.meanIndex, { label: 'Index of each valid snapshot (0 to 100)', name: 'mean index', show: t => nf(t, 1), tol: 0.11, steps: [wText(w), `Highest, ${at(y)}: 100 × (${w[2]} × ${n0(y.slowM)} m slow + ${w[3]} × ${n0(y.heavyM)} m heavy + ${w[4]} × ${n0(y.severeM)} m severe) ÷ ${n0(y.observedM)} m observed = ${nf(own, 1)}.`] });
    }),
    'sp.coverage': has(x => { const ok = x.s.series.filter(y => y.status === 'ok'); return meanOf(sScope(x), ok, 'coverage', x.s.summary.meanCoverage, { label: 'Share of the route with traffic colour in each snapshot', name: 'mean coverage', show: v => pct(v), tol: 0.0011, none: NO_SUB, note: 'Here all snapshots with road observations count, not only the valid ones.' }); }),
    'sp.congHours': some(x => hours(sScope(x), x.s.summary.congested, x.r.intervalMin, x.s.summary.congHours, 2)),
    'sp.peakHour': some(x => peakHour(sScope(x), sVal(x), x.s.summary.peakHour)),
    'sp.valid': x => {
      const lim = pp(x.r.linkSettings.linkMinCoverage);
      if (!x.s) return { available: true, scope: 'the selection', inputs: [{ label: 'Snapshots in the selection', value: n0(x.r.frames) }, { label: 'With current road observations', value: n0(x.r.used) }, { label: 'Not matched to the roads yet, or matched to an older network', value: n0(x.r.missing + x.r.stale) }], formula: `valid = at least ${lim} of the route had traffic colour in the snapshot`, substitution: `${n0(x.r.frames)} − ${n0(x.r.missing + x.r.stale)} = ${n0(x.r.frames - x.r.missing - x.r.stale)}`, result: n0(x.r.used), check: same(x.r.frames - x.r.missing - x.r.stale, x.r.used, n0, 0) };
      if (!x.s.summary) return na(NO_SUB); const ok = x.s.series.filter(y => y.status === 'ok'), v = ok.filter(y => y.coverage >= x.r.linkSettings.linkMinCoverage - 0.0005).length;
      return { available: true, scope: x.def ? x.def.ref || x.def.name || x.s.id : x.s.id, inputs: [{ label: 'Snapshots with road observations', value: n0(ok.length) }, { label: `Of those, at least ${lim} of the route coloured`, value: n0(v) }], formula: `valid = at least ${lim} of the route had traffic colour in the snapshot`, substitution: `${n0(v)} of ${n0(ok.length)}`, result: n0(v), check: same(v, x.s.summary.valid, n0, 1), note: 'Other snapshots are left out, not counted as free flow.' };
    },
    'sp.routeLength': has(x => { const r = x.s.route, p = r.names || [], q = r.pieces || [], one = p.length === 1 && q.length > 0, v = one ? q.map(y => y.b - y.a) : p.map(y => y.m); return { available: true, scope: x.def ? x.def.ref || x.def.name || x.s.id : x.s.id, inputs: p.slice(0, 12).map(y => ({ label: y.name, value: m2(y.m) })), formula: 'route length = lengths of the road pieces on the route added up', steps: one ? [q.length === 1 ? 'The route stays on one road of OpenStreetMap. The two numbers are the distances of its end and its start from the beginning of that road.' : `The route stays on this road, which OpenStreetMap holds in ${n0(q.length)} pieces.`] : null, substitution: `${one && q.length === 1 ? `${nf(q[0].b, 1)} − ${nf(q[0].a, 1)}` : v.length <= 12 ? v.map(n0).join(' + ') : `sum of ${v.length} pieces`} m = ${n0(sum(v))} m`, result: m2(r.lengthM), check: same(sum(v), r.lengthM, m2, Math.max(1, v.length)) }; }),
    'sp.lengthCheck': x => { if (x.s) return subLength(x); const c = {}; for (const i of items(x)) if (i.route && i.route.ok) c[i.route.check] = (c[i.route.check] || 0) + 1; const k = Object.keys(c); return k.length ? { available: true, scope: 'the subpaths with a route', inputs: k.map(y => ({ label: y, value: n0(c[y]) })), formula: 'difference = 100 × (route length − reference length) ÷ reference length', steps: ['Up to 5% is within the tolerance, up to 10% should be reviewed, more is a mismatch.'], substitution: k.map(y => `${n0(c[y])} ${y.toLowerCase()}`).join(', '), result: `${n0(c['Within 5%'] || 0)} within 5%`, check: null, note: 'Open a subpath to see its own lengths.' } : na('No subpath has a route yet.'); },
  };

  // Distance of two points on the ground (haversine, mean earth radius), as in geo.js.
  function groundM(a, b) { const r = Math.PI / 180, p = Math.sin((b.lat - a.lat) * r / 2), q = Math.sin((b.lon - a.lon) * r / 2); return 2 * 6371008.8 * Math.asin(Math.sqrt(p * p + Math.cos(a.lat * r) * Math.cos(b.lat * r) * q * q)); }
  const sName = x => (x.def ? x.def.ref || x.def.name || x.s.id : x.s.id);
  Object.assign(SUBPATH, {
    'sp.snap': has(x => {
      const r = x.s.route, d = x.def, g = r.geom || []; if (!d || g.length < 2) return na('The end points of this subpath are not at hand.'); const p = (lat, lon) => `${(+lat).toFixed(6)}, ${(+lon).toFixed(6)}`, [a, b] = [g[0], g[g.length - 1]], v = [groundM(d.start, { lat: a[0], lon: a[1] }), groundM(d.end, { lat: b[0], lon: b[1] })];
      return { available: true, scope: sName(x), inputs: [{ label: 'A as entered', value: p(d.start.lat, d.start.lon) }, { label: 'A on the road', value: p(a[0], a[1]) }, { label: 'B as entered', value: p(d.end.lat, d.end.lon) }, { label: 'B on the road', value: p(b[0], b[1]) }], formula: 'joining distance = distance on the ground between the point as entered and the point where the route joins the road', steps: r.snapRadius ? [`A road is looked for within ${n0(r.snapRadius)} m of the point (routing settings).`] : [], substitution: `A: ${nf(v[0], 1)} m; B: ${nf(v[1], 1)} m`, result: `${nf(v[0], 1)} m from A, ${nf(v[1], 1)} m from B`, check: { stored: `${nf(r.snapStartM, 1)} m, ${nf(r.snapEndM, 1)} m`, computed: `${nf(v[0], 1)} m, ${nf(v[1], 1)} m`, match: Math.abs(v[0] - r.snapStartM) <= 0.5 + 0.005 * r.snapStartM && Math.abs(v[1] - r.snapEndM) <= 0.5 + 0.005 * r.snapEndM } };
    }),
    'sp.detour': has(x => {
      const r = x.s.route, d = x.def; if (!d || !r.detour) return na('The end points of this subpath are not at hand.'); const s = groundM(d.start, d.end), v = r.lengthM / s;
      return { available: true, scope: sName(x), inputs: [{ label: 'Length of the route', value: `${n0(r.lengthM)} m` }, { label: 'Straight line from A to B', value: `${n0(s)} m` }], formula: 'detour factor = length of the route ÷ straight distance', substitution: `${n0(r.lengthM)} ÷ ${n0(s)} = ${nf(v, 2)}`, result: nf(v, 2), check: same(v, r.detour, t => nf(t, 2), 0.002) };
    }),
    'sp.sufficiency': has(x => {
      const s = x.s.summary, min = x.r.linkSettings.minValidObs, L = { high: 'enough', medium: 'limited', low: 'too few' }; if (!s) return na(NO_SUB); const v = s.valid >= 10 ? 'high' : s.valid >= min ? 'medium' : 'low';
      return { available: true, scope: sName(x), inputs: [{ label: 'Valid snapshots', value: n0(s.valid) }, { label: 'Needed for “limited” (setting)', value: n0(min) }, { label: 'Needed for “enough” (fixed)', value: '10' }], formula: 'enough from 10 valid snapshots, limited from the number in the settings, otherwise too few', substitution: `${n0(s.valid)} valid snapshots: ${L[v]}`, result: L[v], check: { stored: L[s.sufficiency], computed: L[v], match: s.sufficiency === v } };
    }),
    'sp.oneway': has(x => {
      const r = x.s.route, p = r.pieces || [], one = sum(p.filter(y => y.oneway).map(y => y.b - y.a)), all = sum(p.map(y => y.b - y.a)); if (!(all > 0)) return na('The pieces of this route are not stored.'); const n = p.filter(y => y.oneway).length;
      return { available: true, scope: sName(x), inputs: [{ label: `One-way roads on the route (${pl(n, 'piece')})`, value: `${n0(one)} m` }, { label: `The whole route (${pl(p.length, 'piece')})`, value: `${n0(all)} m` }], formula: 'share = length on roads mapped as one-way ÷ length of the route', substitution: `${n0(one)} ÷ ${n0(all)} = ${pct(one / all)}`, result: pct(one / all), check: same(one / all, r.onewayShare, t => pct(t), 0.0011), note: 'Each side of a divided road is mapped as a one-way road of its own.' };
    }),
    'sp.profile': some(x => {
      const p = x.s.profile || [], t = x.s.summary.worstPart, seen = p.filter(y => y[2] >= 0), len = sum(seen.map(y => y[1] - y[0])), often = sum(p.filter(y => y[2] >= 50).map(y => y[1] - y[0])), none = sum(p.filter(y => y[2] < 0).map(y => y[1] - y[0]));
      if (!t) return na(len ? 'No part of this route was congested in a valid snapshot.' : NO_SUB);
      return { available: true, scope: sScope(x), inputs: [{ label: 'Part congested most often', value: `${n0(t.from)} to ${n0(t.to)} m after A` }, { label: 'Valid snapshots in which it showed a colour', value: n0(t.observed) }, { label: 'Of those, slow, heavy or severe', value: n0(t.congested) }], formula: 'share of a 20 m step = valid snapshots in which it was slow or worse ÷ valid snapshots in which it showed a colour', steps: [`Congested in at least half of them: ${m2(often)} of ${m2(len)} that showed a colour.`].concat(none > 0.5 ? [`${m2(none)} never showed a colour: missing data, not free flow.`] : []), substitution: `${n0(t.congested)} ÷ ${n0(t.observed)} = ${pct(t.congested / t.observed)}`, result: `up to ${pct(t.congested / t.observed, 0)}`, check: same(100 * t.congested / t.observed, t.share, v => `${n0(v)}%`, 0.5) };
    }),
  });

  // ------------------------------------------------------------------ recurrence layer of the Spatial map
  const RECUR = {
    'recurring.share': x => {
      const s = (x.r && x.r.stretches || []).slice().sort((a, b) => b.share - a.share || b.sections - a.sections).slice(0, 5), t = s[0]; if (!t) return na(!x.r ? 'Tick the layer to calculate it for this day.' : x.r.n ? 'No stretch was congested in at least 5% of the snapshots of this day.' : 'No snapshot of this day has traffic data matched to roads.');
      const v = t.sum / (t.sections * x.r.n);
      return {
        available: true, scope: `the most persistent stretch of the day: ${t.name || 'unnamed road'}, ${n0(t.a)} to ${n0(t.b)} m along the road`,
        inputs: [{ label: 'Snapshots of the day with traffic data', value: n0(x.r.n) }, { label: 'Sections of 20 m in the stretch', value: n0(t.sections) }, { label: 'Times a section was slow or worse, added up over the sections', value: n0(t.sum) }],
        formula: 'share = times a section was congested, added up ÷ (sections × snapshots)', steps: ['Neighbouring sections that were congested about equally often (within 10% of the snapshots) form one stretch.'],
        substitution: `${n0(t.sum)} ÷ (${n0(t.sections)} × ${n0(x.r.n)}) = ${pct(v)}`, result: pct(v), check: same(v, t.share, y => pct(y), 0.0006),
        note: s.length > 1 ? `Next: ${s.slice(1).map(y => `${y.name || 'unnamed road'} ${pct(y.share, 0)}`).join(', ')}. Stretches below 5% are not drawn.` : 'Stretches below 5% are not drawn.',
      };
    },
  };

  // ------------------------------------------------------------------ study area and size of a snapshot
  const NO_AREA = 'Draw or import a study area first.';
  const km2 = v => `${nf(v / 1e6, v < 1e6 ? 4 : 2)} km²`;
  const sum12 = (v, show) => (v.length <= 12 ? v.map(show).join(' + ') : `sum of ${n0(v.length)} values`);
  const AREA = {
    'sa.resolution': x => {
      const o = x.geo; if (!o) return na('The tile grid of this snapshot is not stored.'); const la = (o.bounds.n + o.bounds.s) / 2, w = 256 * 2 ** o.zoom, c = Math.cos(la * Math.PI / 180), v = 2 * Math.PI * 6378137 * c / w;
      return { available: true, scope: 'the middle of the picture', inputs: [{ label: 'Latitude in the middle', value: `${la.toFixed(5)}°` }, { label: 'Zoom', value: String(o.zoom) }, { label: 'Width of the world map at this zoom', value: `256 × 2^${o.zoom} = ${n0(w)} pixels` }], formula: 'm per pixel = 2πR × cos(latitude) ÷ width of the world map in pixels', substitution: `${n0(2 * Math.PI * 6378137)} m × ${c.toFixed(4)} ÷ ${n0(w)} = ${nf(v, 2)} m`, result: `${nf(v, 2)} m per pixel`, check: same(v, o.mpp, t => `${nf(t, 2)} m`, 0.005) };
    },
    'sa.area': x => {
      if (!x.g) return na(NO_AREA); const p = AOI.polygonsOf(x.g), out = p.map(r => AOI.ringArea(r[0])), holes = p.flatMap(r => r.slice(1).map(AOI.ringArea)), v = sum(out) - sum(holes);
      return {
        available: true, scope: 'the study area', inputs: [{ label: 'Outlines', value: `${n0(p.length)}, with ${pl(AOI.vertexCount(x.g), 'corner')}` }, { label: 'Area inside the outlines', value: list(out, km2, 'outlines') }].concat(holes.length ? [{ label: 'Area of the holes', value: list(holes, km2, 'holes') }] : []),
        formula: 'size = area inside the outlines − area of the holes, on the curved surface of the earth',
        steps: [`Area inside one outline = |Σ| × R² ÷ 2, with R = ${n0(AOI.R_AUTHALIC)} m. Σ adds up, for each corner, (longitude of the next corner − longitude of the corner before, in radians) × sine of its latitude on a sphere of equal surface.`],
        substitution: `${out.length === 1 && !holes.length ? `${Math.abs(AOI.ringSum(p[0][0])).toExponential(5).replace('e-', ' × 10^−')} × ${n0(AOI.R_AUTHALIC)}² m² ÷ 2` : sum12(out, km2)}${holes.length ? ` − (${sum12(holes, km2)})` : ''} = ${km2(v)}`, result: km2(v), check: same(v, AOI.area(x.g), km2, 1),
      };
    },
    'sa.perimeter': x => {
      if (!x.g) return na(NO_AREA); const s = AOI.polygonsOf(x.g).flatMap(p => p.flatMap(r => { const c = AOI.closeRing(r); return c.slice(1).map((q, i) => AOI.haversine(c[i], q)); })), v = sum(s);
      return { available: true, scope: 'the study area', inputs: [{ label: 'Sides of the outline', value: n0(s.length) }, { label: 'Longest side', value: m2(s.reduce((a, b) => Math.max(a, b), 0)) }], formula: 'perimeter = lengths of all sides added up, those of holes included', substitution: `${sum12(s, m2)} = ${m2(v)}`, result: m2(v), check: same(v, AOI.perimeter(x.g), m2, 0.5) };
    },
    'sa.bbox': x => {
      if (!x.g) return na(NO_AREA); const b = AOI.bbox(x.g), d = v => `${v.toFixed(6)}°`;
      return { available: true, scope: 'the study area', inputs: [{ label: 'Corners of the outline', value: n0(AOI.vertexCount(x.g)) }], formula: 'north and south = largest and smallest latitude, east and west = largest and smallest longitude of all corners', substitution: `latitude ${d(b.s)} to ${d(b.n)}, longitude ${d(b.w)} to ${d(b.e)}`, result: `N ${d(b.n)}, S ${d(b.s)}, E ${d(b.e)}, W ${d(b.w)}` };
    },
    'sa.centroid': x => {
      if (!x.g) return na(NO_AREA); const f = v => `${v.toFixed(5)}°`, c = AOI.centroid(x.g);
      // Twice the signed area of an outline and its first moments, in degrees counted from the first corner.
      const p = AOI.polygonsOf(x.g).map(q => { const r = AOI.closeRing(q[0]), o = r[0], g = r.map(z => [z[0] - o[0], z[1] - o[1]]); let a = 0, mx = 0, my = 0; for (let i = 1; i < g.length; i++) { const k = g[i - 1][0] * g[i][1] - g[i][0] * g[i - 1][1]; a += k; mx += (g[i - 1][0] + g[i][0]) * k; my += (g[i - 1][1] + g[i][1]) * k; } return a ? { a: Math.abs(a) / 2, lon: o[0] + mx / (3 * a), lat: o[1] + my / (3 * a), n: r.length - 1 } : null; }).filter(Boolean);
      const t = sum(p.map(q => q.a)); if (!t) return na('The outline encloses no area, so the middle of its box is shown.'); const lat = sum(p.map(q => q.a * q.lat)) / t, lon = sum(p.map(q => q.a * q.lon)) / t;
      return { available: true, scope: 'the study area', inputs: p.slice(0, 6).map((q, i) => ({ label: p.length > 1 ? `Outline ${i + 1}, ${pp(q.a / t)} of the area` : `Outline with ${pl(q.n, 'corner')}`, value: `${f(q.lat)}, ${f(q.lon)}` })), formula: 'centre of an outline = Σ (corner + next corner) × cross product ÷ (3 × Σ cross products)', steps: p.length > 1 ? ['The centres of the outlines are averaged with their areas as weights.'] : null, substitution: `latitude ${f(lat)}, longitude ${f(lon)}`, result: `${f(lat)}, ${f(lon)}`, check: { stored: `${f(c.lat)}, ${f(c.lon)}`, computed: `${f(lat)}, ${f(lon)}`, match: Math.abs(lat - c.lat) < 1e-5 && Math.abs(lon - c.lon) < 1e-5 } };
    },
    'sa.tiles': x => {
      const e = x.est; if (!e || !(e.nx > 0)) return na(NO_AREA); const v = e.nx * e.ny;
      return { available: true, scope: `one snapshot${e.zoom ? ` at zoom ${e.zoom}` : ''}`, inputs: [{ label: 'Columns of tiles from west to east', value: n0(e.nx) }, { label: 'Rows of tiles from north to south', value: n0(e.ny) }], formula: 'tiles = columns × rows', substitution: `${n0(e.nx)} × ${n0(e.ny)} = ${n0(v)}`, result: n0(v), check: same(v, e.tiles, n0, 0), note: 'One zoom level more doubles the columns and the rows, so it needs about four times as many tiles.' };
    },
    'sa.viewTiles': x => {
      const e = x.est, n = e && e.viewTiles, l = (e && e.viewLevels) || []; if (!e || !(e.tiles > 0)) return na(NO_AREA); if (!n) return na('No further tiles are loaded: the map source has only one picture of its map, or they are switched off in Settings.');
      return { available: true, scope: 'one snapshot', inputs: l.map(v => ({ label: `Zoom ${v.z}: columns × rows`, value: `${n0(v.nx)} × ${n0(v.ny)} = ${n0(v.nx * v.ny)}` })), formula: 'tiles for display = columns × rows, added up over all zoom levels', substitution: `${l.map(v => n0(v.nx * v.ny)).join(' + ')} = ${n0(n)}`, result: n0(n), check: same(sum(l.map(v => v.nx * v.ny)), n, n0, 0), note: 'These tiles are only for the eye. No figure is taken from them.' };
    },
    'sa.insideShare': x => {
      const e = x.est; if (!e || !isNum(e.insideShare)) return na('Without a boundary the whole picture is analysed.'); const all = e.nx * e.ny * 65536, n = Math.round(e.insideShare * all);
      return { available: true, scope: 'one snapshot', inputs: [{ label: 'Pixels of the picture', value: `${n0(e.nx * 256)} × ${n0(e.ny * 256)} = ${n0(all)}` }, { label: 'Of those inside the boundary', value: n0(n) }], formula: 'analysed share = pixels inside the boundary ÷ all pixels of the picture', substitution: `${n0(n)} ÷ ${n0(all)} = ${pct(n / all)}`, result: pct(n / all) };
    },
    'sa.storagePerCapture': x => {
      const e = x.est || {}, t = e.tiles, s = e.viewTiles || 0; if (!t) return na(NO_AREA); const v = SCH.snapshotMb(t, s);
      return { available: true, scope: 'one snapshot', inputs: [{ label: 'Map tiles that are analysed', value: n0(t) }, { label: 'Space for one of them (experience value)', value: `${SCH.MB_PER_TILE} MB` }, ...(s ? [{ label: 'Map tiles for display', value: n0(s) }, { label: 'Space for one of them (experience value)', value: `${SCH.MB_PER_SHOWN_TILE} MB` }] : [])],
        formula: `disk space = analysed tiles × ${SCH.MB_PER_TILE} MB${s ? ` + tiles for display × ${SCH.MB_PER_SHOWN_TILE} MB` : ''}`, substitution: `${n0(t)} × ${SCH.MB_PER_TILE} MB${s ? ` + ${n0(s)} × ${SCH.MB_PER_SHOWN_TILE} MB` : ''} = ${nf(v, 1)} MB`, result: `about ${nf(v, 1)} MB` };
    },
    'sa.secondsPerCapture': x => {
      const e = x.est || {}, t = e.tiles, s = e.viewTiles || 0; if (!t) return na(NO_AREA); const v = SCH.snapshotSec(t, s);
      return { available: true, scope: 'one snapshot', inputs: [{ label: 'Map tiles, 8 loaded at the same time', value: s ? `${n0(t)} analysed + ${n0(s)} for display = ${n0(t + s)}` : n0(t) }, { label: 'Fixed part and time for 8 tiles (experience values)', value: `${SCH.SEC_FIXED} s and ${SCH.SEC_PER_8} s` }],
        formula: `time = ${SCH.SEC_FIXED} s + tiles ÷ 8 × ${SCH.SEC_PER_8} s`, substitution: `${SCH.SEC_FIXED} + ${n0(t + s)} ÷ 8 × ${SCH.SEC_PER_8} = ${nf(v, 1)} s`, result: `about ${n0(v)} s` };
    },
    'sa.wards': x => (x.wards == null ? na('This project has no ward boundaries.') : { available: true, scope: 'the ward boundaries of this project', inputs: [{ label: 'Valid polygons in the imported file', value: n0(x.wards) }], formula: 'wards = number of valid polygons', substitution: n0(x.wards), result: pl(x.wards, 'ward') }),
    'sa.junctions': x => {
      const c = x.junctions, n = c ? sum(Object.values(c)) : 0; if (!c) return na('This needs the road network.');
      return { available: true, scope: 'the junctions on the map', inputs: Object.entries(c).map(([k, v]) => ({ label: k, value: n0(v) })), formula: 'junctions = places inside the study area where three or more roads meet, counted by control', substitution: Object.keys(c).length === 1 ? n0(n) : `${Object.values(c).map(n0).join(' + ')} = ${n0(n)}`, result: n0(n) };
    },
  };

  // ------------------------------------------------------------------ the plan of a capture
  const NO_END = 'This capture has no end, so there is no total.';
  const burst = j => { const e = j.end || {}; return e.kind === 'duration' ? e.minutes : e.kind === 'until' && e.at != null && j.start != null ? (e.at - j.start) / 60000 : null; };
  // One line for each time window: its rounds on one day. Rounds that two windows share are collected once.
  const winRow = w => ({ label: `${w.name || 'Time window'}, ${w.start} to ${w.end}`, value: `⌊${n0(SCH.windowSpan(w))} min ÷ ${n0(w.intervalMin)} min⌋ + 1 = ${n0(SCH.windowCount(w))}` });
  const PLAN = {
    'sch.total': x => {
      const j = x.job, e = x.est; if (!j || !e) return na('Complete the times to see the rounds.'); if (e.rounds == null) return na(`${NO_END}${e.perDay ? ` It makes ${n0(e.perDay.typical)} rounds on a usual day.` : ` It makes ${nf(e.perHour, 1)} rounds per hour.`}`);
      if (j.mode === 'recurring') {
        const c = SCH.explainCount(Object.assign({ timezone: j.timezone }, j.plan)), t = c.lines.map(l => l.total), less = c.sum - c.total;
        return { available: true, scope: 'all collection days and time windows of the plan', inputs: c.lines.map(l => ({ label: l.name, value: l.text.replace(/^.*?: /, '').replace('captures a day', 'rounds a day') })).concat(less > 0 ? [{ label: 'Rounds that fall together, or into an hour the clock skips', value: `− ${n0(less)}` }] : []), formula: 'rounds = for each time window (⌊length ÷ interval⌋ + 1) × its collection days, added up; rounds at the same moment count once', substitution: `${c.lines.length === 1 && c.lines[0].days ? `${n0(c.lines[0].perDay)} × ${n0(c.lines[0].days)}` : t.map(n0).join(' + ')}${less > 0 ? ` − ${n0(less)}` : ''} = ${n0(c.total)}`, result: pl(c.total, 'round'), check: same(c.total, e.rounds, n0, 0) };
      }
      if (j.end && j.end.kind === 'rounds') return { available: true, scope: 'the whole capture', inputs: [{ label: 'Rounds you set', value: n0(j.end.rounds) }], formula: 'rounds = the number you set', substitution: n0(j.end.rounds), result: pl(j.end.rounds, 'round'), check: same(j.end.rounds, e.rounds, n0, 0) };
      const m = burst(j); if (m == null) return na('Complete the times to see the rounds.'); const v = Math.floor(m / j.intervalMin) + 1;
      return { available: true, scope: 'the whole capture', inputs: [{ label: 'Length of the capture', value: `${n0(m)} min` }, { label: 'Capture interval', value: `${n0(j.intervalMin)} min` }], formula: 'rounds = ⌊length ÷ interval⌋ + 1 (the first and the last round both count)', substitution: `⌊${n0(m)} ÷ ${n0(j.intervalMin)}⌋ + 1 = ${n0(v)}`, result: pl(v, 'round'), check: same(v, e.rounds, n0, 0) };
    },
    'sch.perWindow': x => {
      const w = x.w ? [x.w] : ((x.job && x.job.plan && x.job.plan.windows) || []).filter(y => y.enabled !== false), ok = w.filter(SCH.windowOk); if (!ok.length) return na('Enter a start and an end time.');
      const t = ok.map(SCH.windowCount), day = !x.w && x.est && x.est.perDay ? x.est.perDay.typical : null, less = day != null ? sum(t) - day : 0;
      return { available: true, scope: x.w ? 'one day with this time window' : 'the most frequent kind of collection day', inputs: ok.slice(0, 12).map(winRow), formula: 'rounds per window and day = ⌊length of the window ÷ interval⌋ + 1 (start and end included)', substitution: ok.length === 1 ? winRow(ok[0]).value : `${t.map(n0).join(' + ')} = ${n0(sum(t))}`, result: pl(day != null ? day : sum(t), 'round'), note: less > 0 ? 'Fewer rounds than the sum: windows overlap, or some do not apply on every day.' : null };
    },
    'sch.days': x => {
      const r = ((x.job && x.job.plan && x.job.plan.dateRanges) || []).filter(y => y.enabled !== false && y.from); if (!r.length) return na('Add dates first.'); if (r.some(y => y.openEnd)) return na('The dates have no end, so there is no total.');
      const s = r.map(y => SCH.rangeStats(y)), t = s.map(y => y.effective), n = x.est && x.est.days != null ? x.est.days : sum(t);
      return { available: true, scope: 'the dates of the plan', inputs: r.slice(0, 12).map((y, i) => ({ label: y.name || `${dmy(y.from)} to ${dmy(y.to)}`, value: `${pl(t[i], 'collection day')}${s[i].excluded ? `, ${n0(s[i].excluded)} excluded` : ''}` })), formula: 'collection days = days of all date ranges that fall on a chosen weekday and are not excluded; a day in two ranges counts once', substitution: `${s.length === 1 ? `${n0(s[0].selected)} chosen${s[0].excluded ? ` − ${n0(s[0].excluded)} excluded` : ''}` : t.map(n0).join(' + ')}${sum(t) > n ? ` − ${n0(sum(t) - n)} counted twice` : ''} = ${n0(n)}`, result: pl(n, 'day') };
    },
    'sch.storage': x => {
      const e = x.est, t = x.ctx && x.ctx.tiles; if (!t || !e) return na('Only snapshots of the traffic map need this space.'); if (e.rounds == null) return na(NO_END); const s = x.ctx.viewTiles || 0, one = SCH.snapshotMb(t, s), v = one * e.rounds;
      return { available: true, scope: 'the whole capture', inputs: [{ label: 'Snapshots', value: n0(e.rounds) }, { label: 'Disk space of one snapshot', value: `${n0(t)} tiles × ${SCH.MB_PER_TILE} MB${s ? ` + ${n0(s)} for display × ${SCH.MB_PER_SHOWN_TILE} MB` : ''} = ${nf(one, 1)} MB` }], formula: 'disk space = snapshots × disk space of one snapshot', substitution: `${n0(e.rounds)} × ${nf(one, 2)} MB = ${n0(v)} MB`, result: v >= 1024 ? `about ${nf(v / 1024, 1)} GB` : `about ${n0(v)} MB`, check: same(v, e.diskMB, y => `${n0(y)} MB`, 0.5) };
    },
  };
  PLAN['sch.sessions'] = x => {
    const j = x.job, e = x.est; if (!j || !e) return na('Complete the times to see the sessions.'); if (e.sessions == null) return na(NO_END);
    if (j.mode !== 'recurring') return { available: true, scope: 'the whole capture', inputs: [{ label: 'Kind of capture', value: 'runs once, without a break' }], formula: 'sessions = 1 for a capture that starts now or once at a later time', substitution: '1', result: '1 session', check: same(1, e.sessions, n0, 0) };
    const l = SCH.explainCount(Object.assign({ timezone: j.timezone }, j.plan)).lines, t = l.map(y => y.days), less = sum(t) - e.sessions;
    return { available: true, scope: 'all collection days and time windows of the plan', inputs: l.map(y => ({ label: y.name, value: `on ${pl(y.days, 'collection day')}` })), formula: 'sessions = collection days of each time window, added up; time windows that overlap or touch form one session', substitution: `${l.length === 1 ? `1 time window × ${pl(t[0], 'day')}` : t.map(n0).join(' + ')}${less > 0 ? ` − ${n0(less)} joined` : ''} = ${n0(e.sessions)}`, result: pl(e.sessions, 'session'), check: less > 0 ? null : same(sum(t), e.sessions, n0, 0) };
  };
  const ONLY_TT = 'Only a capture of travel times sends requests to Mapbox.';
  PLAN['sch.requests'] = x => {
    const j = x.job, e = x.est; if (!j || !e) return na('Complete the times to see the requests.'); if (j.source !== 'mapbox') return na(ONLY_TT); if (!e.perRound) return na('Choose the subpaths first.');
    const open = e.rounds == null, r = open ? (e.perDay ? e.perDay.typical : Math.floor(1440 / j.intervalMin)) : e.rounds, v = r * e.perRound, per = open ? ' per day' : '';
    return { available: true, scope: open ? 'one usual day; this capture has no end' : 'the whole capture', inputs: [{ label: open ? 'Rounds on a usual day' : 'Rounds', value: n0(r) }, { label: 'Subpaths per round', value: n0(e.perRound) }], formula: 'requests = rounds × subpaths per round', substitution: `${n0(r)} × ${n0(e.perRound)} = ${n0(v)}`, result: `${pl(v, 'request')}${per}`, check: same(v, open ? e.requestsPerDay : e.requests, n0, 0), note: 'A request that fails and is sent again comes on top.' };
  };
  PLAN['sch.roundTime'] = x => {
    const j = x.job, e = x.est; if (!j || !e) return na('Complete the times to see the time per round.'); if (j.source !== 'mapbox') return na(ONLY_TT); if (!e.perRound) return na('Choose the subpaths first.');
    const rate = Math.max(1, +(x.ctx || {}).ratePerMin || 280), v = e.perRound / rate * 60, t = Math.max(1, v), show = s => (s < 90 ? `${nf(s, 1)} s` : `${nf(s / 60, 1)} min`);
    return { available: true, scope: 'one round', inputs: [{ label: 'Subpaths per round, one request each', value: n0(e.perRound) }, { label: 'Requests per minute (setting)', value: n0(rate) }], formula: 'time per round = subpaths ÷ requests per minute × 60 s, but at least 1 s', substitution: `${n0(e.perRound)} ÷ ${n0(rate)} × 60 s = ${nf(v, 1)} s`, result: `about ${show(t)}`, check: same(t, e.roundSec, show, 0.05) };
  };
  PLAN['col.expected'] = PLAN['sch.total'];

  // ------------------------------------------------------------------ validation
  const NO_CMP = 'Nothing has been compared yet.';
  const VAL = {
    'val.agreement': x => {
      const m = x.m; if (!m || !m.n) return na(x.where || NO_CMP); const d = m.confusion.map((r, i) => r[i]), v = sum(d) / m.n;
      return { available: true, scope: pl(m.n, 'comparison'), inputs: m.labels.map((l, i) => ({ label: `Both say “${l}”`, value: n0(d[i]) })).concat({ label: 'All comparisons', value: n0(m.n) }), formula: 'class agreement = comparisons with the same class ÷ all comparisons', substitution: `(${d.map(n0).join(' + ')}) ÷ ${n0(m.n)} = ${pct(v)}`, result: pct(v), check: same(v, m.agreement, t => pct(t), 0.0006) };
    },
    'val.kappa': x => {
      const m = x.m; if (!m || !m.n) return na(x.where || NO_CMP); const po = sum(m.confusion.map((r, i) => r[i])) / m.n, t = m.perClass.map(c => c.support * c.predicted), pe = sum(t) / (m.n * m.n), v = pe < 1 ? (po - pe) / (1 - pe) : null;
      if (v == null) return na('All comparisons lie in one class, so agreement by chance is complete and kappa has no value.');
      return { available: true, scope: pl(m.n, 'comparison'), inputs: [{ label: 'Observed agreement p_o', value: nf(po, 3) }].concat(m.perClass.map(c => ({ label: `“${c.label}”: reference × Argus`, value: `${n0(c.support)} × ${n0(c.predicted)}` }))), formula: 'kappa = (p_o − p_e) ÷ (1 − p_e); p_e = agreement expected by chance', steps: [`p_e = (${t.map(n0).join(' + ')}) ÷ ${n0(m.n)}² = ${nf(pe, 3)}.`], substitution: `(${nf(po, 3)} − ${nf(pe, 3)}) ÷ (1 − ${nf(pe, 3)}) = ${nf(v, 2)}`, result: nf(v, 2), check: same(v, m.kappa, y => nf(y, 2), 0.0006) };
    },
    'val.f1': x => {
      const m = x.m; if (!m || !m.n) return na(x.where || NO_CMP); const g = v => (v == null ? '–' : nf(v, 2)), rows = m.perClass.map((c, i) => { const tp = m.confusion[i][i], p = c.predicted ? tp / c.predicted : null, r = c.support ? tp / c.support : null; return { c, tp, p, r, f: p && r ? 2 * p * r / (p + r) : p === 0 || r === 0 ? 0 : null }; });
      const k = rows.filter(y => y.c.support > 0 && y.f != null), v = mean(k.map(y => y.f)); if (v == null) return na('No class has both a reference and a class of Argus.'); const a = k[0];
      return { available: true, scope: pl(m.n, 'comparison'), inputs: rows.map(y => ({ label: y.c.label, value: `right ${n0(y.tp)}, Argus ${n0(y.c.predicted)}, reference ${n0(y.c.support)}: precision ${g(y.p)}, recall ${g(y.r)}, F1 ${g(y.f)}` })), formula: 'precision = right ÷ all Argus gave this class; recall = right ÷ all the reference gave this class; F1 = 2 × precision × recall ÷ (precision + recall)', steps: [`“${a.c.label}”: 2 × ${g(a.p)} × ${g(a.r)} ÷ (${g(a.p)} + ${g(a.r)}) = ${g(a.f)}.`, 'Macro F1 is the mean of the classes the reference contains.'].slice(a.f ? 0 : 1), substitution: `macro F1 = (${k.map(y => g(y.f)).join(' + ')}) ÷ ${k.length} = ${g(v)}`, result: `macro F1 ${g(v)}`, check: same(v, m.macroF1, g, 0.0011) };
    },
    'val.verdict': x => {
      const m = x.m, s = x.st; if (!m || !s) return na(x.where || NO_CMP); if (!m.n) return na(`${m.verdict.text}.`); const ok = m.n >= s.minSample;
      return { available: true, scope: pl(m.n, 'comparison'), inputs: [{ label: 'Comparisons, and how many are needed', value: `${n0(m.n)} of at least ${n0(s.minSample)}` }, { label: 'Class agreement, and the required value', value: `${pct(m.agreement)} of at least ${pct(s.minAgreement, 0)}` }], formula: 'verdict = enough comparisons? If so: agreement at or above the required value?', steps: ok ? null : ['With too few comparisons the agreement is not judged.'], substitution: ok ? `${n0(m.n)} ≥ ${n0(s.minSample)}; ${pct(m.agreement)} ${m.agreement >= s.minAgreement ? '≥' : '<'} ${pct(s.minAgreement, 0)}` : `${n0(m.n)} < ${n0(s.minSample)}`, result: m.verdict.text };
    },
  };
  VAL['val.assign'] = x => {
    const a = x.a, k = x.issues || {}; if (!a || !a.n) return na('No stretch has been reviewed yet.');
    return { available: true, scope: 'the reviewed road stretches of the sample', inputs: [{ label: 'Reviewed stretches', value: n0(a.n) }, { label: 'Marked “Wrong road”', value: n0(k.wrong_road || 0) }, { label: 'Marked “Wrong carriageway”', value: n0(k.wrong_carriageway || 0) }, { label: 'Marked “Misaligned”', value: n0(k.misaligned || 0) }], formula: 'reviewed stretches with at least one of the three marks, of all reviewed stretches', substitution: `${n0(a.wrong)} of ${n0(a.n)} = ${pct(a.wrong / a.n)}`, result: `${n0(a.wrong)} of ${n0(a.n)}`, note: 'A stretch with two of these marks counts once.' };
  };

  // ------------------------------------------------------------------ the surroundings of a place
  const NO_POINTS = 'The number of points was not kept for this place. Open the place again to see the calculation.';
  const word = w => (w >= 3 ? 'strong' : w >= 2 ? 'moderate' : 'possible');
  const mixOf = (key, none, of) => x => {
    const r = x.p[key] || []; if (!r.length) return na(none); if (r.some(y => y.n == null)) return na(NO_POINTS); const t = sum(r.map(y => y.n)), a = r[0], v = a.n / t;
    return { available: true, scope: `a circle of ${n0(x.p.radius)} m around this place`, inputs: r.slice(0, 10).map(y => ({ label: y.label, value: `${n0(y.n)} of ${pl(t, 'point')}` })), formula: `share = points in the class ÷ ${of}`, steps: r.length > 1 ? [`Written out for “${a.label}”.`] : null, substitution: `${n0(a.n)} ÷ ${n0(t)} = ${pct(v)}`, result: `${a.label}: ${pct(v)}`, check: same(100 * v, a.pct, y => `${nf(y, 1)}%`, 0.05) };
  };
  const PLACE = {
    'ctx.junctions': x => {
      const p = x.p, j = (p.junctions || []).slice(0, 4); if (!j.length) return na(`No mapped junction lies within ${n0(p.radius + 100)} m of this place.`);
      const d = y => { const r = Math.PI / 180 * 6378137, e = (y.lon - p.lon) * r * Math.cos(p.lat * Math.PI / 180), n = (y.lat - p.lat) * r; return { e, n, v: Math.hypot(e, n) }; }, a = d(j[0]);
      return { available: true, scope: `this place, radius ${n0(p.radius)} m`, inputs: j.map(y => ({ label: y.label, value: `${n0(y.dist)} m` })), formula: 'distance = √(Δx² + Δy²); listed when it is at most radius + 100 m', steps: [`${j[0].label}: ${n0(Math.abs(a.e))} m ${a.e < 0 ? 'west' : 'east'} and ${n0(Math.abs(a.n))} m ${a.n < 0 ? 'south' : 'north'} of the place.`], substitution: `√(${n0(Math.abs(a.e))}² + ${n0(Math.abs(a.n))}²) = ${n0(a.v)} m`, result: `nearest junction: ${n0(a.v)} m`, check: same(a.v, j[0].dist, y => `${n0(y)} m`, 2) };
    },
    'ctx.landuse': mixOf('landuse', 'This needs the road network and the land use of OpenStreetMap.', 'all points in the circle'),
    'ctx.landcover': mixOf('landcover', 'This needs the land-cover data (Capture → Context data).', 'points with a land-cover value'),
    'ctx.places': x => {
      const o = x.p.pois || {}, c = Object.entries(o.counts || {}).sort((a, b) => b[1] - a[1]), v = sum(c.map(y => y[1])); if (!v) return na(`No place of OpenStreetMap lies within ${n0(x.p.radius)} m.`);
      return { available: true, scope: `a circle of ${n0(x.p.radius)} m around this place`, inputs: c.slice(0, 12).map(([k, n]) => ({ label: (x.names || {})[k] || k, value: n0(n) })), formula: 'places = number of places with distance ≤ radius, by kind', substitution: c.length > 1 ? `${c.map(y => n0(y[1])).join(' + ')} = ${n0(v)}` : n0(v), result: pl(v, 'place'), check: same(v, o.total, n0, 0) };
    },
    'ctx.signals': x => {
      const s = x.p.signals || [], a = s[0]; if (!a) return na('Nothing in the surroundings met one of the rules.');
      return { available: true, scope: `this place, radius ${n0(x.p.radius)} m`, inputs: s.slice(0, 6).map(y => ({ label: y.title, value: `weight ${n0(y.weight)}: ${word(y.weight)}` })), formula: 'strength = basic weight + 1 in its usual hours; 1 = possible, 2 = moderate, 3 or more = strong', substitution: `${a.title}: ${n0(a.weight)} → ${word(a.weight)}`, result: word(a.weight), check: { stored: a.strength.toLowerCase(), computed: word(a.weight), match: a.strength.toLowerCase() === word(a.weight) }, note: s.length > 6 ? `${pl(s.length - 6, 'weaker point')} ${s.length === 7 ? 'is' : 'are'} not shown.` : null };
    },
  };

  // ------------------------------------------------------------------ a link of another source
  const NO_VALID = 'No Argus link of this line has a valid observation in this selection.';
  // The Argus links of the line with the length they share with it; a link set by hand that does not run along it counts with its own length.
  const extParts = x => x.r.to.map(([id, share, m]) => { const l = x.rows && x.rows.get(id); return { id, share, l, w: m != null ? m : l ? l.length : 0 }; });
  const extValid = x => extParts(x).filter(y => y.l && !y.l.excluded && y.l.valid && y.w > 0);
  function extMean(x, key, stored, name, show, tol, more) {
    const u = extValid(x); if (!u.length) return na(NO_VALID); const w = sum(u.map(y => y.w)), of = k => sum(u.map(y => y.w * y.l[k])) / w, v = of(key), few = u.length <= 8;
    return { available: true, scope: `the ${pl(u.length, 'Argus link')} of this line with valid observations`, inputs: u.slice(0, 12).map(y => ({ label: y.id, value: `${m2(y.w)} in common, ${show(y.l[key])}` })), formula: `${name} = Σ (common length × value of the link) ÷ Σ common length`, steps: more ? more(of, w) : null, substitution: `${few ? `(${u.map(y => `${n0(y.w)} × ${show(y.l[key])}`).join(' + ')})` : `(sum of ${n0(u.length)} products)`} ÷ ${n0(w)} m = ${show(v)}`, result: show(v), check: same(v, stored, show, tol) };
  }
  const EXTL = {
    'ext.match': x => {
      const r = x.r, u = extParts(x), v = r.covered >= 0.8 ? 'matched' : r.covered >= 0.2 ? 'partial' : 'unmatched'; if (r.source === 'manual') return na('This match was set by hand, so the share does not decide it.');
      return { available: true, scope: `a line of ${m2(r.length)}, with a point every 5 m`, inputs: u.length ? u.slice(0, 12).map(y => ({ label: y.id, value: `${pp(y.share)} of the points, ${m2(y.w)}` })) : [{ label: 'Argus links within the matching distance', value: 'none' }], formula: 'share = matching points ÷ all points of the line; matched from 80%, partial from 20%', substitution: `${pct(r.covered)} of the points match`, result: v, check: { stored: r.status, computed: v, match: r.status === v }, note: 'Links with less than 5% of the points and less than 20 m are not listed, so the listed shares can add up to less.' };
    },
    'ext.freq': x => extMean(x, 'freq', x.r.freq, 'frequency', y => pct(y), 0.0006),
    'ext.meanCong': x => extMean(x, 'meanCong', x.r.meanCong, 'share', y => pct(y), 0.0006, of => [`The index is worked out in the same way: ${nf(of('index'), 1)}.`]),
    'ext.observed': x => {
      const u = extValid(x), v = sum(u.map(y => y.w)); if (!u.length) return na(NO_VALID);
      return { available: true, scope: 'the Argus links of this line', inputs: extParts(x).slice(0, 12).map(y => ({ label: y.id, value: `${m2(y.w)}${!y.l ? ', not in the analysis' : y.l.excluded ? ', excluded' : y.l.valid ? '' : ', no valid observation'}` })), formula: 'observed length = Σ common length of the links with a valid observation', substitution: `${u.length <= 12 ? u.map(y => n0(y.w)).join(' + ') : `sum of ${n0(u.length)} lengths`} = ${n0(v)} m`, result: m2(v), check: same(v, x.r.observedM, m2, 0.06) };
    },
    'ext.valid': x => {
      const u = extValid(x).sort((a, b) => b.w - a.w), v = Math.min(...u.map(y => y.l.valid)), h = u.find(y => y.l.peakHour != null); if (!u.length) return na(NO_VALID);
      return { available: true, scope: 'the Argus links of this line', inputs: u.slice(0, 12).map(y => ({ label: y.id, value: `${pl(y.l.valid, 'valid observation')}, ${m2(y.w)} in common` })), formula: 'smallest number of valid observations of its links', steps: h ? [`The peak hour, ${hourLabel(h.l.peakHour)}, is that of ${h.id}, the link with the longest common length that has one.`] : null, substitution: `smallest of ${list(u, y => n0(y.l.valid), 'links')}`, result: pl(v, 'valid observation'), check: same(v, x.r.minValid, n0, 0) };
    },
  };

  // ------------------------------------------------------------------ the quality of a snapshot
  const QSAY = { pass: 'passed', warn: 'warning', fail: 'problem', info: 'for information' }, QST = { ok: 'no issues', warning: 'warning', problem: 'problem' };
  const nOf = (s, k) => s.checks.filter(c => c.status === k).length;
  const QUALITY = {
    'dq.status': x => {
      const s = x.s, c = x.c;
      if (s) { const f = nOf(s, 'fail'), w = nOf(s, 'warn'), v = f ? 'problem' : w ? 'warning' : 'ok'; return { available: true, scope: when(s), inputs: s.checks.map(y => ({ label: y.label, value: QSAY[y.status] })), formula: 'problem = at least one failed check; warning = at least one warning and no failed check; otherwise no issues', substitution: `${pl(f, 'failed check')}, ${pl(w, 'warning')} → ${QST[v]}`, result: QST[v], check: { stored: QST[s.status], computed: QST[v], match: s.status === v } }; }
      if (!c || !c.total) return na('This project has no snapshot yet.'); const v = c.total - c.warning - c.problem;
      return { available: true, scope: 'all snapshots of the project', inputs: [{ label: 'Snapshots', value: n0(c.total) }, { label: 'With a warning and no problem', value: n0(c.warning) }, { label: 'With a problem', value: n0(c.problem) }], formula: 'snapshots without issues = all snapshots − those with a warning − those with a problem', substitution: `${n0(c.total)} − ${n0(c.warning)} − ${n0(c.problem)} = ${n0(v)}`, result: n0(v), check: same(v, c.ok, n0, 0) };
    },
  };
  const TABLE = { place: PLACE, ext: EXTL, quality: QUALITY, snapshot: SNAP, recurrence: RECUR, spot: SPOT, corridor: CORRIDOR, junction: JUNCTION, strip: STRIP, ward: WARD, link: LINK, subpath: SUBPATH, area: AREA, plan: PLAN, validation: VAL };
  function breakdown(id, x) {
    const fn = x && TABLE[x.fig] && TABLE[x.fig][id];
    if (!fn) return { id, available: false };
    return Object.assign({ id }, fn(x));
  }

  // One sentence on the present value. Nothing is called good or bad: Argus has no sourced limit for that.
  const SAY = {
    snapshot: x => {
      if (x.round) return { 'col.duration': `The round planned for ${x.round.planned} took ${nf((x.round.end - x.round.at) / 1000, 0)} seconds.` };
      const f = x.f, p = px(f), ls = f.linkSummary, s = roadShare(f), t = `At ${hm(f.hhmm)} on ${dmy(f.date)}`, tiles = f.grid ? f.grid.nx * f.grid.ny : null;
      const own = { 'col.duration': f.captureMs && `This snapshot took ${nf(f.captureMs / 1000, 1)} seconds${tiles ? ` for ${pl(tiles, 'map tile')}` : ''}.`, 'col.missingTiles': tiles && (f.missingTiles ? `${n0(f.missingTiles)} of ${pl(tiles, 'map tile')} of this snapshot could not be loaded.` : `All ${pl(tiles, 'map tile')} of this snapshot were loaded.`) };
      if (!p.all) return own;
      const lv = (f.spots || []).reduce((a, q) => { a[q.level] = (a[q.level] || 0) + 1; return a; }, {});
      return {
        ...own, 'px.traffic': `${n0(p.all)} pixels inside the study area had a traffic colour.`,
        ...Object.fromEntries(['free', 'slow', 'heavy', 'severe'].map(k => ['px.' + k, `${t}, ${pct(p[k] / p.all)} of the coloured pixels were ${k === 'free' ? 'free-flowing' : k}.`])),
        congKm: ls && `${t}, about ${nf(ls.congKm, 2)} km of road were coloured slow or worse${s != null ? `, ${pct(s, 2)} of the ${nf(ls.coveredKm, 1)} km that showed a traffic colour` : ''}.${x.prev ? ` That is ${nf(Math.abs(ls.congKm - x.prev.links.congKm), 1)} km ${ls.congKm >= x.prev.links.congKm ? 'more' : 'less'} than at ${hm(x.prev.hhmm)}.` : ''}`,
        heavyKm: ls && `${t}, ${nf(ls.heavyKm, 2)} km of road were red or dark red${ls.congKm > 0 ? `, ${pct(ls.heavyKm / ls.congKm, 0)} of the congested length` : ''}.`,
        coveredKm: ls && `${t}, ${nf(ls.coveredKm, 1)} km of road showed a traffic colour. All road figures of this snapshot describe these roads only.`,
        congPctObserved: s != null && `${t}, about ${pct(s, 2)} of the road length with traffic colour was congested (${nf(ls.congKm, 2)} of ${nf(ls.coveredKm, 1)} km).`,
        ci: `The index is ${nf(p.ci, 2)} on a scale from 0 (every coloured pixel green) to 3 (every one dark red).`,
        slowShare: `${pct(p.share)} of the coloured pixels were slow, heavy or severe; the other ${pct(1 - p.share)} were free-flowing.`,
        spots: `${t}, ${pl(f.spots ? f.spots.length : f.spotCount || 0, 'place')} had enough congestion to count as a spot${lv.Severe ? `, ${lv.Severe} of them severe` : ''}.`,
      };
    },
    recurrence: x => { const s = (x.r && x.r.stretches || []).slice().sort((a, b) => b.share - a.share)[0]; return { 'recurring.share': s && `The most persistent stretch is on ${s.name || 'an unnamed road'}: congested in ${pct(s.share, 0)} of ${pl(x.r.n, 'snapshot')}.` }; },
    spot: x => ({ 'spot.index': `This spot has an index of ${nf(x.s.index, 2)} between 1 (all slow) and 3 (all severe), which makes it “${x.s.level}”.` }),
    corridor: x => { const v = vals(x), c = v.filter(y => y.m >= 100).length; return {
      'corridor.kmh': `${x.c.name} collected ${nf(x.c.kmh, 2)} km·h: as much as ${nf(x.c.kmh, 2)} km of it being congested for one hour.`,
      'corridor.days': x.c.days != null && `${x.c.name} had at least 100 m of congestion on ${pl(x.c.days, 'day')}.`, 'corridor.recurrence': `At least 100 m of ${x.c.name} were congested in ${c} of ${pl(v.length, 'snapshot')} with traffic data.`,
      'corridor.series': seriesNote(x.r.frames.map((f, i) => Object.assign({ m: x.c.series[i] }, f)), y => y.m, m2, `The congested length of ${x.c.name}`),
      'corridor.peak': x.c.peak && `It was worst at ${at(x.c.peak)}, with ${m2(x.c.peak.congM)} congested.` }; },
    junction: x => { const t = `A congested spot lay within 150 m of ${x.j.label} in ${x.j.frames} of ${pl(used(x.r), 'snapshot')} with traffic data.`; return { 'junction.frames': t, 'junction.recurrence': t, 'junction.weight': isNum(x.j.weight) && `The spots at ${x.j.label} have a total weight of ${n0(x.j.weight)}${x.j.peak ? `; the heaviest was seen at ${at(x.j.peak)}` : ''}.` }; },
    ward: x => {
      const w = x.w, t = x.r.totals, o = w || t, who = w ? w.name : 'The wards together'; if (w && !w.valid) return {};
      return {
        'ward.wci': isNum(o.wci) && `${who}: ${nf(o.wci, 1)} out of 100. 0 would mean that all observed road was free-flowing, 100 that all of it was severe.`, 'area.wci': isNum(t.wci) && `${nf(t.wci, 1)} out of 100 over all wards. 0 would mean that all observed road was free-flowing, 100 that all of it was severe.`,
        'ward.pctCongested': isNum(o.pctCongested) && `${pct(o.pctCongested)} of the observed road length was slow or worse${w ? ` in ${w.name}` : ''}, taken over all valid snapshots.`,
        'ward.severity': w && isNum(w.pctHeavy) && `${pct(w.pctHeavy)} of the observed road length was heavy or severe, ${pct(w.pctSevere)} severe.`,
        'ward.frequency': w && isNum(w.frequency) && `${w.name} counted as congested in ${w.sums ? w.sums.congested : Math.round(w.frequency * w.valid)} of ${pl(w.valid, 'valid snapshot')}.`,
        'ward.congestedKm': w && isNum(w.congestedKm) && `At any one time, ${nf(w.congestedKm, 2)} km of road were congested in ${w.name} on average.`,
        'ward.coverage': isNum(o.roadKm) && o.roadKm > 0 && `${nf(o.analysedKm, 1)} of ${nf(o.roadKm, 1)} km of road showed a colour at least once. About the rest nothing is known.`,
        'ward.valid': w ? `${w.valid} of ${pl(w.snapshots, 'snapshot')} saw enough of the roads of ${w.name}.` : `${n0(t.wardSnapshotsValid)} of ${n0(t.wardSnapshots)} ward snapshots saw enough road to be used.`,
        'ward.peakHour': w && w.peakHour != null && w.hourly && (w.hourly.length > 1 ? `Of the hours with snapshots, the congested share was highest at ${hourLabel(w.peakHour)}.` : `All valid snapshots are from ${hourLabel(w.peakHour)}, so this is not yet a peak hour.`),
        'ward.peak': w && w.peak && `${w.name} was worst at ${at(w.peak)}, with ${nf(w.peak.congestedKm, 2)} km congested.`,
        'ward.byTime': w && w.hourly && (hoursNote(w.hourly.map(y => ({ h: y.h, v: y.share, n: y.n })), 'The mean congested share') || '').replace(/ Hours without a dot.*$/, ''),
        'ward.byClass': (() => { const c = w && w.byClass && w.byClass.filter(y => y.pctCongested != null).sort((a, b) => b.pctCongested - a.pctCongested); return c && c.length > 1 ? `In ${w.name}, ${c[0].cls} roads had the highest congested share (${pct(c[0].pctCongested)}), ${c[c.length - 1].cls} roads the lowest (${pct(c[c.length - 1].pctCongested)}).` : c && c.length ? `Only ${c[0].cls} roads were observed: ${pct(c[0].pctCongested)} congested.` : null; })(),
        'ward.byLanduse': w && (w.byLanduse || []).length > 0 && `Beside “${w.byLanduse[0].label}”, the longest group with ${nf(w.byLanduse[0].km, 2)} km of links, ${pct(w.byLanduse[0].meanCong)} of the observed length was congested on average.`,
        'ward.spots': w && t.withColour > 0 && `${pl(w.spots, 'congested spot')} in ${pl(t.withColour, 'snapshot')} with traffic data: ${nf(w.spots / t.withColour, 2)} per snapshot.`,
        'ward.rank': w && w.rank && `${w.name} has rank ${w.rank} of ${x.r.wards.filter(y => y.rank).length} wards by congestion index.`,
      };
    },
    link: x => {
      const l = x.l, t = x.r.totals;
      if (!l) return { 'kpi.recurringLinks': t.linksRanked ? `${n0(t.linksRecurring)} of ${pl(t.linksRanked, 'ranked link')} were congested in at least half of their valid observations.` : null, 'link.valid': `${n0(t.linksAnalysed)} of ${pl(t.links, 'link')} have at least one valid observation, ${n0(t.linksRanked)} have enough to be ranked.`, 'link.count': `The study area has ${pl(t.links, 'road link')}.`, 'dq.interval': `In this selection a snapshot stands for ${nf(t.intervalMin, 0)} minutes.` };
      const net = { 'link.length': x.g && `${m2(x.g.inArea)} of this link lie inside the study area. Only this part can be observed.`, 'link.amb': isNum(l.amb) && `${pct(l.amb)} of this link runs within 10 m of a parallel road${l.amb >= 0.1 ? ', so a colour there may belong to that road' : ''}.`, 'link.dir': l.dir && (l.dir === 'both' ? 'OpenStreetMap does not mark this road as one-way, so both directions share one reading.' : 'OpenStreetMap marks this road as one-way, so the reading belongs to that direction.') };
      if (!l.valid) return net;
      return Object.assign(net, {
        'link.freq': `Congested in ${l.cong} of ${pl(l.valid, 'valid observation')}${l.ranked ? '' : ', too few to rank it'}.`, 'link.heavyFreq': `Heavy or severe traffic in ${pct(l.heavyFreq)} of ${pl(l.valid, 'valid observation')}.`, 'link.valid': `${pl(l.valid, 'snapshot')} saw enough of this link to be used.`,
        'link.meanCong': `On average ${pct(l.meanCong)} of the observed length was congested.`, 'link.index': `${nf(l.index, 1)} out of 100, where 0 is free-flowing over its whole observed length and 100 severe.`, 'link.coverage': `On average ${pct(l.coverage)} of the link showed a traffic colour.`,
        'link.peak': l.peak && `It was worst at ${at(l.peak)}, with ${pct(l.peak.share)} of the observed length congested.`, 'link.congHours': `The congested snapshots stand for ${nf(l.congHours, 1)} hours.`, 'link.peakHour': l.peakHour != null && `Congestion was most frequent at ${hourLabel(l.peakHour)}.`, 'link.conf': `The confidence is “${l.conf}”. It says how sure the reading is, not how congested the link was.`,
      });
    },
    subpath: x => {
      const s = x.s && x.s.summary, r = x.s && x.s.route;
      if (!x.s) {
        const a = items(x), ok = a.filter(i => i.route && i.route.ok), v = ok.filter(i => i.summary && i.summary.valid);
        return { 'sp.valid': `${n0(x.r.used)} of ${pl(x.r.frames, 'snapshot')} can be used for subpaths.`, 'sp.count': `Argus found a route for ${ok.length} of ${pl(a.length, 'subpath')}.`, 'sp.freq': v.length ? `On average, a subpath was congested in ${pct(mean(v.map(i => i.summary.freq)))} of its valid snapshots.` : null, 'sp.lengthCheck': ok.length ? `${ok.filter(i => i.route.check === 'Within 5%').length} of ${pl(ok.length, 'routed subpath')} ${ok.length === 1 ? 'is' : 'are'} within 5% of the reference length.` : null };
      }
      if (!r || !r.ok) return {};
      const o = { 'sp.routeLength': `Argus follows ${m2(r.lengthM)} of road from start to end.`, 'sp.lengthCheck': r.deviationPct != null && `The route is ${nf(Math.abs(r.deviationPct), 1)}% ${r.deviationPct >= 0 ? 'longer' : 'shorter'} than the reference length.`, 'sp.snap': `The route starts ${nf(r.snapStartM, 1)} m from A and ends ${nf(r.snapEndM, 1)} m from B.`, 'sp.detour': r.detour && `The route is ${nf(r.detour, 2)} times as long as the straight line.`, 'sp.sufficiency': s && `${pl(s.valid, 'valid snapshot')}: ${{ high: 'enough to judge this subpath', medium: 'a limited basis, single snapshots weigh a lot', low: 'too few to judge this subpath' }[s.sufficiency]}.`, 'sp.oneway': `${pct(r.onewayShare)} of the route runs on roads mapped as one-way. On the rest, both directions share one colour.` };
      if (!s || !s.valid) return o;
      return Object.assign(o, {
        'sp.freq': `Congested in ${s.congested} of ${pl(s.valid, 'valid snapshot')}.`, 'sp.congShare': `On average ${pct(s.meanCongShare)} of the observed length was slow or worse.`, 'sp.heavyShare': `On average ${pct(s.meanHeavyShare)} of the observed length was heavy or severe.`, 'sp.index': `${nf(s.meanIndex, 1)} out of 100 on average, at most ${nf(s.maxIndex, 1)}${s.maxAt ? ` at ${at(s.maxAt)}` : ''}.`,
        'sp.coverage': `On average ${pct(s.meanCoverage)} of the route showed a traffic colour.`, 'sp.congHours': `The congested snapshots stand for ${nf(s.congHours, 2)} hours.`, 'sp.peakHour': s.peakHour != null && `Congestion was most frequent at ${hourLabel(s.peakHour)}.`, 'sp.valid': `${s.valid} of ${pl(s.used, 'snapshot')} saw enough of the route.`,
        'sp.profile': s.worstPart ? `The part from ${n0(s.worstPart.from)} to ${n0(s.worstPart.to)} m after A was congested most often: in ${s.worstPart.congested} of ${pl(s.worstPart.observed, 'valid snapshot')} in which it showed a colour.` : null,
      });
    },
  };
  Object.assign(SAY, {
    area: x => {
      const e = x.est || {}, j = x.junctions, t = e.tiles;
      return {
        'sa.area': x.g && `The study area covers ${km2(AOI.area(x.g))}.`, 'sa.perimeter': x.g && `The outline is ${m2(AOI.perimeter(x.g))} long.`, 'sa.centroid': x.g && (c => `The centre lies at latitude ${c.lat.toFixed(5)}°, longitude ${c.lon.toFixed(5)}°.`)(AOI.centroid(x.g)),
        'sa.resolution': x.geo && isNum(x.geo.mpp) && `One pixel of this picture covers ${nf(x.geo.mpp, 2)} m on the ground.`, 'sa.tiles': t && e.nx && `One snapshot of this area consists of ${n0(e.nx)} × ${n0(e.ny)} = ${pl(t, 'map tile')}.`, 'sa.insideShare': isNum(e.insideShare) && `${pct(e.insideShare)} of the picture lies inside your boundary. The rest is not analysed.`,
        'sa.viewTiles': t && e.viewTiles && `For the look of the map ${pl(e.viewTiles, 'further tile')} ${e.viewTiles === 1 ? 'is' : 'are'} loaded with every snapshot.`,
        'sa.storagePerCapture': t && `One snapshot of this area needs about ${nf(SCH.snapshotMb(t, e.viewTiles), 1)} MB.`, 'sa.secondsPerCapture': t && `One snapshot of this area takes about ${n0(SCH.snapshotSec(t, e.viewTiles))} seconds.`,
        'sa.wards': x.wards != null && `This project has ${pl(x.wards, 'ward')}.`, 'sa.junctions': j && `The map shows ${pl(sum(Object.values(j)), 'junction')}: ${Object.entries(j).filter(([, v]) => v).map(([k, v]) => `${n0(v)} ${k.toLowerCase()}`).join(', ')}.`,
      };
    },
    plan: x => {
      const e = x.est, d = x.done; if (x.w) return SCH.windowOk(x.w) ? { 'sch.perWindow': `This time window makes ${pl(SCH.windowCount(x.w), 'round')} on each of its days.` } : {}; if (!e) return {};
      const all = e.rounds == null ? (e.perDay ? `This capture has no end. It makes ${pl(e.perDay.typical, 'round')} on a usual day.` : `This capture has no end. It makes ${nf(e.perHour, 1)} rounds per hour.`) : `This capture makes ${pl(e.rounds, 'round')}${e.days ? ` on ${pl(e.days, 'day')}` : ''}.`;
      return { 'sch.total': all, 'col.expected': `${all}${d != null ? ` So far, ${n0(d)} ${d === 1 ? 'is' : 'are'} over: collected, failed, missed or skipped.` : ''}`, 'sch.perWindow': e.perDay && `A usual collection day has ${pl(e.perDay.typical, 'round')}.`, 'sch.days': e.days != null && `Argus collects on ${pl(e.days, 'day')}.`, 'sch.sessions': e.sessions != null && `Argus collects in ${pl(e.sessions, 'session')}.`, 'sch.requests': x.job && x.job.source === 'mapbox' && e.perRound && (e.requests == null ? `This capture has no end. It sends about ${pl(e.requestsPerDay, 'request')} per day.` : `This capture sends ${pl(e.requests, 'request')} when every round is collected.`), 'sch.roundTime': x.job && x.job.source === 'mapbox' && e.perRound && `One round asks for ${pl(e.perRound, 'subpath')}.`, 'sch.storage': isNum(e.diskMB) && `The ${pl(e.rounds, 'snapshot')} need about ${e.diskMB >= 1024 ? `${nf(e.diskMB / 1024, 1)} GB` : `${n0(e.diskMB)} MB`}.` };
    },
    validation: x => {
      const m = x.m, a = x.a, own = a && a.n ? { 'val.assign': `${n0(a.wrong)} of ${pl(a.n, 'reviewed stretch', 'reviewed stretches')} ${a.wrong === 1 ? 'was' : 'were'} on the wrong road or carriageway, or beside the road.` } : {}; if (!m) return own; if (!m.n) return { ...own, 'val.verdict': `${m.verdict.text}.` };
      const f = m.perClass.filter(c => c.support > 0 && c.f1 != null).sort((a, b) => b.f1 - a.f1), l = f[f.length - 1];
      return {
        ...own, 'val.agreement': `Argus and the reference gave the same class in ${n0(sum(m.confusion.map((r, i) => r[i])))} of ${pl(m.n, 'comparison')}.`, 'val.kappa': isNum(m.kappa) && `Kappa is ${nf(m.kappa, 2)}. 0 means no better than chance, 1 means full agreement.`,
        'val.f1': f.length > 1 ? `The class “${f[0].label}” is recognised best (F1 ${nf(f[0].f1, 2)}), “${l.label}” least well (${nf(l.f1, 2)}).` : f.length ? `Only the class “${l.label}” can be judged (F1 ${nf(l.f1, 2)}).` : null, 'val.verdict': `${m.verdict.text}.`,
      };
    },
  });
  Object.assign(SAY, {
    place: x => {
      const p = x.p, j = (p.junctions || [])[0], u = (p.landuse || []).find(y => y.cls !== 'unmapped'), c = (p.landcover || [])[0], o = p.pois || {}, k = Object.entries(o.counts || {}).sort((a, b) => b[1] - a[1])[0], s = p.signals || [];
      return {
        'ctx.junctions': j && `The nearest mapped junction is “${j.label}”, ${n0(j.dist)} m away.`, 'ctx.landuse': u ? `The largest mapped use is “${u.label}” with ${nf(u.pct, 1)}% of the circle.` : (p.landuse || []).length ? 'OpenStreetMap has no land use in this circle.' : null,
        'ctx.landcover': c && `The largest class is “${c.label}” with ${nf(c.pct, 1)}% of the circle.`, 'ctx.places': k && `${pl(o.total, 'mapped place')} within ${n0(p.radius)} m. The most frequent kind is “${(x.names || {})[k[0]] || k[0]}” (${n0(k[1])}).`,
        'ctx.signals': s.length > 0 && `${pl(s.length, 'point')} to check here. The strongest is “${s[0].title}” (${word(s[0].weight)}).`,
      };
    },
    ext: x => {
      const r = x.r; return {
        'ext.match': r.source === 'manual' ? 'This match was set by hand.' : `${pct(r.covered)} of this line runs along Argus links.`, 'ext.freq': isNum(r.freq) && `The road under this line was congested in ${pct(r.freq)} of its valid observations.`, 'ext.meanCong': isNum(r.meanCong) && `On average ${pct(r.meanCong)} of the observed road under this line was congested.`,
        'ext.observed': r.observedM > 0 && `${m2(r.observedM)} of ${m2(r.matchedM)} matched road have valid observations.`, 'ext.valid': r.minValid != null && `Every link of this line has at least ${pl(r.minValid, 'valid observation')}.`,
      };
    },
    quality: x => {
      const s = x.s, c = x.c; if (s) { const b = s.checks.filter(y => y.status === 'fail' || y.status === 'warn'); return { 'dq.status': b.length ? `Checks with a finding: ${b.map(y => `${y.label} (${QSAY[y.status]})`).join(', ')}.` : 'No check of this snapshot has a finding.' }; }
      return { 'dq.status': c && c.total > 0 && `${n0(c.ok)} of ${pl(c.total, 'snapshot')} ${c.ok === 1 ? 'has' : 'have'} no issues, ${n0(c.warning)} ${c.warning === 1 ? 'has' : 'have'} a warning and ${n0(c.problem)} a problem.` };
    },
  });
  function valueSentence(id, x) { const m = x && SAY[x.fig] ? SAY[x.fig](x) : null; return (m && m[id]) || null; }

  // ------------------------------------------------------------------ the sentence under a chart
  // rows: [{ h, v, n }] with v a share of 0 to 1.
  function hoursNote(rows, what) {
    if (!rows.length) return null;
    if (rows.length === 1) return `All valid snapshots are from ${hourLabel(rows[0].h)}, so no other hour can be compared.`;
    const s = rows.slice().sort((a, b) => b.v - a.v), top = s[0], low = s[s.length - 1], one = r => (r.n === 1 ? ' (a single snapshot)' : '');
    if (top.v === low.v) return `${what} was the same in all ${rows.length} hours with snapshots: ${pct(top.v)}.`;
    return `${what} was highest at ${hourLabel(top.h)} with ${pct(top.v)}${one(top)} and lowest at ${hourLabel(low.h)} with ${pct(low.v)}${one(low)}. Hours without a dot have no valid snapshot.`;
  }
  // items: snapshots { date, hhmm } in the order of time, v(item) a value or null.
  function seriesNote(items, v, show, what) {
    const k = items.map(y => ({ y, v: v(y) })).filter(p => p.v != null); if (!k.length) return null;
    if (k.length === 1) return `There is one valid snapshot, at ${at(k[0].y)}: ${show(k[0].v)}. A course over time needs more.`;
    const top = k.reduce((a, b) => (b.v > a.v ? b : a)), none = k.filter(p => !(p.v > 0)).length, gap = items.length - k.length;
    if (!(top.v > 0)) return `${what} was zero in all ${k.length} snapshots with data.`;
    return `${what} was highest at ${at(top.y)} with ${show(top.v)}.${none ? ` In ${none} of ${k.length} snapshots there was none.` : ` It was above zero in all ${k.length} snapshots.`}${gap ? ` ${pl(gap, 'snapshot')} without data ${gap === 1 ? 'leaves' : 'leave'} a gap.` : ''}`;
  }
  const NOTES = {
    roads: x => {
      const t = x.f.linkSummary && x.f.linkSummary.congKm * 1000, r = x.roads.filter(y => y.v > 0); if (!r.length || !(t > 0)) return null;
      const s = Math.min(1, sum(r.slice(0, 3).map(y => y.v)) / t);
      return `${r[0].label} has the longest congestion: ${m2(r[0].v)}, ${pct(Math.min(1, r[0].v / t))} of all congested road length in this snapshot.${r.length > 3 ? ` The three longest together account for ${pct(s)}.` : ''}`;
    },
    corridor: x => seriesNote(x.r.frames.map((f, i) => Object.assign({ m: x.c.series[i] }, f)), y => y.m, m2, 'The congested length'),
    wardHours: x => hoursNote(x.w.hourly.map(y => ({ h: y.h, v: y.share, n: y.n })), 'The mean congested share'),
    wardDays: x => { const d = x.w.daily.slice().sort((a, b) => b.share - a.share), t = d[0], l = d[d.length - 1]; return d.length > 1 ? `The mean congested share was highest on ${dmy(t.date)} (${pct(t.share)}, ${pl(t.n, 'snapshot')}) and lowest on ${dmy(l.date)} (${pct(l.share)}, ${pl(l.n, 'snapshot')}). Days with snapshots at other hours cannot be compared directly.` : null; },
    link: x => seriesNote(x.series.filter(y => y.valid), y => y.congShare, v => pct(v, 0), 'The congested share of this link'),
    linkHours: x => hoursNote(hoursOf(x.series.filter(y => y.valid)).sort((a, b) => a.h - b.h), 'The share of congested snapshots'),
    subpath: x => seriesNote(sVal(x), y => y.congShare, v => pct(v), 'The congested share of this subpath'),
  };
  const note = (kind, x) => (x && NOTES[kind] ? NOTES[kind](x) : null);

  // The most congested roads of one snapshot, from its road links (one for each OSM way): named roads are added up over their
  // ways; unnamed ways stay separate, because adding them up by class would join unrelated streets. v: congested metres.
  function roadRanking(links) {
    const by = new Map();
    for (const l of links || []) {
      const name = l.name || l.ref || '', k = name || '#' + l.rid;
      if (!by.has(k)) by.set(k, { name, label: name || 'Unnamed ' + (l.hw || 'road').replace(/_/g, ' '), v: 0 });
      by.get(k).v += l.congM;
    }
    return [...by.values()].sort((a, b) => b.v - a.v);
  }

  return { breakdown, valueSentence, note, roadShare, roadRanking, IDS: Object.fromEntries(Object.entries(TABLE).map(([k, t]) => [k, Object.keys(t)])) };
});
