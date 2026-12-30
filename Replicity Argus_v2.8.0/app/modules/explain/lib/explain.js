'use strict';
/* Calculation explorer (ARG-016). "How was this calculated?" for the figures on the Dashboard.

   Given a metric id and the dashboard payload (the exact object modules/dashboard/lib/dashboard.build produced and the screen is
   already showing), it returns the metric's real inputs, formula, step-by-step substitution and result for the
   current selection, plus a check against the figure the backend stored. It never re-implements a formula from a
   label: every number is read from the payload the backend computed, and the arithmetic shown is the arithmetic
   that produced the displayed value, so a reader can reproduce it by hand with the same inputs.

   Shared by the renderer (window.ArgusExplain), and the tests (UMD). Pure: no I/O, no DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusExplain = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const isNum = v => v != null && Number.isFinite(+v);
  const round = (v, d = 2) => (isNum(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
  const sum = a => a.reduce((x, y) => x + (+y || 0), 0);
  // One formatter for each number of decimals: making a new one for every figure takes most of the time of a large screen.
  const nfs = [], fixed = (v, d) => (nfs[d] || (nfs[d] = new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }))).format(v);
  // Indian-grouped number with a fixed or size-based number of decimals.
  function nf(v, d) {
    if (!isNum(v)) return '–';
    const dp = d != null ? d : Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
    return fixed(+v, dp);
  }
  const pct = (v, d = 1) => (isNum(v) ? (v * 100).toFixed(d) + '%' : '–');
  const withUnit = (v, u, d) => (u === '%' || u === 'pct' ? pct(v) : nf(v, d) + (u ? ' ' + u : ''));
  const hourLabel = h => (isNum(h) ? `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59` : '–');
  const dmy = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d || '–');

  // A list of per-snapshot values written out when there are few, or summarised as a sum + count when there are
  // many (every term is still in the per-snapshot chart and table, so the figure stays reproducible).
  function termList(vals, unit, d) {
    const shown = vals.map(v => nf(v, d));
    if (vals.length <= 12) return `(${shown.join(' + ')}) ÷ ${vals.length}`;
    return `(sum of ${vals.length} snapshot values = ${nf(sum(vals), d)}${unit ? ' ' + unit : ''}) ÷ ${vals.length}`;
  }
  function check(computed, stored, d = 2) {
    if (!isNum(computed) || !isNum(stored)) return null;
    const match = Math.abs(round(computed, d) - round(stored, d)) <= 1.5 * 10 ** -d;
    return { stored: nf(stored, d), computed: nf(computed, d), match };
  }

  // The severity-weighted share of the observed road length (WCI) of all wards together or of one ward, from the lengths
  // the ward analysis added up over the valid ward snapshots (linkanalytics: sums).
  function wci(s, weightsSet, stored, more = []) {
    const w = Object.assign({ 1: 0, 2: 0.4, 3: 0.75, 4: 1 }, weightsSet || {});
    const base = {
      available: true, result: nf(stored, 1),
      formula: 'WCI = 100 × Σ (severity weight × road length) ÷ Σ (observed road length), both added up over every valid ward snapshot',
    };
    const weights = { label: 'Severity weights', value: `free ${w[1]}, slow ${w[2]}, heavy ${w[3]}, severe ${w[4]}` };
    // Without the length totals nothing can be worked out again here, so no check is claimed.
    if (!s || !(s.observedKm > 0)) return Object.assign(base, { inputs: [weights, ...more], substitution: `read from the ward analysis: ${nf(stored, 1)}`, check: null });
    if (s.roadWeighted) {
      const v = s.weightedObservedKm ? 100 * s.weightedSeverityKm / s.weightedObservedKm : null;
      return Object.assign(base, {
        formula: 'WCI = 100 × Σ (road-class weight × severity weight × road length) ÷ Σ (road-class weight × observed road length), over every valid ward snapshot',
        inputs: [weights, { label: 'Weighted severity, added up', value: `${nf(s.weightedSeverityKm, 2)} km` }, { label: 'Weighted observed length, added up', value: `${nf(s.weightedObservedKm, 2)} km` }, ...more],
        substitution: `100 × ${nf(s.weightedSeverityKm, 2)} ÷ ${nf(s.weightedObservedKm, 2)} = ${nf(v, 1)}`,
        check: check(v, stored, 1),
      });
    }
    const v = 100 * (w[1] * s.freeKm + w[2] * s.slowKm + w[3] * s.heavyKm + w[4] * s.severeKm) / s.observedKm;
    const free = w[1] ? `${w[1]} × ${nf(s.freeKm, 2)} + ` : '';
    return Object.assign(base, {
      inputs: [
        weights,
        { label: 'Observed road length, added up over the snapshots', value: `${nf(s.observedKm, 2)} km` },
        { label: 'Of which slow / heavy / severe', value: `${nf(s.slowKm, 2)} / ${nf(s.heavyKm, 2)} / ${nf(s.severeKm, 2)} km` },
        ...more,
      ],
      substitution: `100 × (${free}${w[2]} × ${nf(s.slowKm, 2)} + ${w[3]} × ${nf(s.heavyKm, 2)} + ${w[4]} × ${nf(s.severeKm, 2)}) ÷ ${nf(s.observedKm, 2)} = ${nf(v, 1)}`,
      check: check(v, stored, 1),
      note: 'The same stretch of road counts once in every snapshot in which it was observed, so these lengths are larger than the road network itself.',
    });
  }

  // One breakdown object: { id, name, scope, available, inputs[], formula, substitution, result, check, note }.
  // scope: what the figure is over ('this selection', 'the road network', …). available=false means the live
  // substitution is not derivable from the dashboard payload (the popover then shows the formula only).
  function meanOver(d, key, { unit = '', dp, kpi, scope = 'the snapshots in this selection', what } = {}) {
    const vals = d.frames.map(f => f[key]).filter(isNum);
    const stored = kpi && d.kpis[kpi] ? d.kpis[kpi].value : null;
    const m = vals.length ? sum(vals) / vals.length : null;
    return {
      available: vals.length > 0,
      scope,
      inputs: [
        { label: `${what || key} of each snapshot`, value: vals.length <= 12 ? vals.map(v => nf(v, dp)).join(', ') + (unit ? ' ' + unit : '') : `${vals.length} values (see the per-snapshot chart)` },
        { label: 'Number of snapshots (N)', value: String(vals.length) },
      ],
      formula: `mean = (sum of ${what || key} over all snapshots) ÷ N`,
      substitution: `${termList(vals, unit, dp)} = ${withUnit(m, unit, dp)}`,
      result: withUnit(m, unit, dp),
      check: check(m, stored, dp != null ? dp : 2),
    };
  }

  // Snapshots with at least one traffic-coloured pixel. The others are missing data: no figure includes them.
  const withData = d => d.frames.filter(f => !f.noData && f.trafficPx !== 0);
  const no = note => ({ available: false, scope: 'this selection', note });
  const NEED_ROADS = 'This needs the road network, and the snapshots matched to it.';

  // The figures of the charts and tables by hour and by day: the mean over the snapshots of an hour or a day.
  const GROUP = {
    'hourly.meanCongKm': { key: 'congKm', stored: 'meanCongKm', dp: 2, unit: 'km', of: 'congested road lengths', what: 'congested road length' },
    'kpi.meanCi': { key: 'ci', stored: 'meanCi', dp: 2, unit: '', of: 'congestion indices', what: 'congestion index' },
    'kpi.slowShare': { key: 'slowShare', stored: 'meanSlowShare', dp: 4, unit: '', share: true, of: 'congested shares', what: 'congested share of the coloured pixels' },
    'kpi.meanSpots': { key: 'spots', stored: 'meanSpots', dp: 1, unit: '', of: 'numbers of spots', what: 'number of congestion spots' },
  };
  GROUP['daily.meanCongKm'] = GROUP['hourly.meanCongKm'];
  const NO_COLOUR = 'No snapshot of this selection shows a traffic colour.';
  const groupName = by => (by === 'hour' ? hourLabel : dmy), clock = x => `${x.hhmm.slice(0, 2)}:${x.hhmm.slice(-2)}`;
  // The snapshots with a value of each hour or day: [{ k, v: [snapshot], m: mean, max }], highest mean first.
  function groups(d, by, key) {
    const g = new Map();
    for (const x of withData(d)) if (isNum(x[key])) { const k = by === 'hour' ? +x.hhmm.slice(0, 2) : x.date; if (!g.has(k)) g.set(k, []); g.get(k).push(x); }
    return [...g].map(([k, v]) => ({ k, v, m: sum(v.map(x => x[key])) / v.length, max: v.reduce((a, b) => (b[key] > a[key] ? b : a)) })).sort((a, b) => b.m - a.m);
  }
  function groupMean(d, by, g) {
    const hour = by === 'hour', name = groupName(by), rows = groups(d, by, g.key), show = v => (g.share ? pct(v) : withUnit(v, g.unit, g.dp)), one = hour ? 'an hour' : 'a day'; if (!rows.length) return no(g.key === 'congKm' ? NEED_ROADS : NO_COLOUR);
    const top = rows[0], row = hour ? (d.hourly || []).find(x => x.hour === top.k) : (d.daily || []).find(x => x.date === top.k), stored = row ? row[g.stored] : null;
    return {
      available: true, scope: `the ${rows.length} ${by}${rows.length === 1 ? '' : 's'} with snapshots that have traffic data`,
      inputs: rows.slice(0, 6).map(r => ({ label: name(r.k), value: `${show(r.m)} on average (${r.v.length} snapshot${r.v.length === 1 ? '' : 's'}${hour ? '' : `, highest ${show(r.max[g.key])} at ${clock(r.max)}`})` })).concat(rows.length > 6 ? [{ label: `The other ${rows.length - 6} ${by}s`, value: 'see the table of this chart' }] : []),
      formula: `value of ${one} = ${g.of} of its snapshots added up ÷ number of its snapshots`,
      steps: [`Written out for the ${by} with the highest mean: ${name(top.k)}.`],
      substitution: `${termList(top.v.map(x => x[g.key]), g.unit, g.dp)} = ${g.share ? `${nf(top.m, 4)} = ` : ''}${show(top.m)}`, result: `${show(top.m)} ${hour ? 'at' : 'on'} ${name(top.k)}`,
      check: g.share ? (isNum(stored) ? { stored: pct(stored), computed: pct(top.m), match: Math.abs(top.m - stored) < 0.0006 } : null) : check(top.m, stored, g.dp),
      note: `Snapshots without traffic colour are left out. ${hour ? 'An hour' : 'A day'} without snapshots has no value; it is not zero.`,
    };
  }
  function groupSentence(d, by, g) {
    const r = groups(d, by, g.key), name = groupName(by), show = v => (g.share ? pct(v) : withUnit(v, g.unit, g.dp)), a = r[0], z = r[r.length - 1]; if (!a) return null;
    return r.length === 1 ? `All snapshots with traffic data are from ${name(a.k)}: the mean ${g.what} is ${show(a.m)}.` : show(a.m) === show(z.m) ? `The mean ${g.what} is the same in all ${r.length} ${by}s with snapshots: ${show(a.m)}.` : `Of the ${r.length} ${by}s with snapshots, the mean ${g.what} was highest ${by === 'hour' ? 'at' : 'on'} ${name(a.k)} (${show(a.m)}) and lowest ${by === 'hour' ? 'at' : 'on'} ${name(z.k)} (${show(z.m)}).`;
  }
  // Snapshots of each hour or day, and the days behind them.
  function groupCount(d, by, days) {
    const g = groups(d, by, 'trafficPx').sort((a, b) => (a.k < b.k ? -1 : 1)), name = groupName(by), n = x => (days ? new Set(x.v.map(y => y.date)).size : x.v.length); if (!g.length) return no(NO_COLOUR);
    const top = g.reduce((a, b) => (n(b) > n(a) ? b : a)), row = by === 'hour' ? (d.hourly || []).find(x => x.hour === top.k) : (d.daily || []).find(x => x.date === top.k), stored = row ? (days ? row.days : row.frames) : null, unit = v => `${v} ${days ? 'day' : 'snapshot'}${v === 1 ? '' : 's'}`;
    return {
      available: true, scope: `the ${g.length} ${by}${g.length === 1 ? '' : 's'} with snapshots that have traffic data`, inputs: g.slice(0, 12).map(x => ({ label: name(x.k), value: unit(n(x)) })).concat(g.length > 12 ? [{ label: `The other ${g.length - 12} ${by}s`, value: 'see the table' }] : []),
      formula: days ? `days of an hour = number of different dates among its snapshots` : `snapshots of ${by === 'hour' ? 'an hour' : 'a day'} = number of its snapshots that show a traffic colour`, steps: [`Written out for ${name(top.k)}.`],
      substitution: days ? [...new Set(top.v.map(y => y.date))].slice(0, 12).map(dmy).join(', ') + (n(top) > 12 ? ' …' : '') : top.v.length <= 12 ? top.v.map(x => (by === 'hour' ? `${dmy(x.date)} ${clock(x)}` : clock(x))).join(', ') : `${top.v.length} snapshots`, result: unit(n(top)), check: check(n(top), stored, 0),
    };
  }

  const BUILDERS = {
    'kpi.meanCongKm': d => meanOver(d, 'congKm', { unit: 'km', dp: 2, kpi: 'meanCongKm', what: 'congested road length' }),
    'kpi.meanCi': d => meanOver(d, 'ci', { dp: 2, kpi: 'meanCi', what: 'congestion index' }),
    'kpi.slowShare': d => {
      const b = meanOver(d, 'slowShare', { dp: 4, kpi: 'slowShare', what: 'congested share of traffic pixels' });
      const vals = d.frames.map(f => f.slowShare).filter(isNum);
      const m = vals.length ? sum(vals) / vals.length : null;
      b.formula = 'mean share = (sum of each snapshot\'s congested pixel share) ÷ N';
      b.substitution = `${termList(vals, '', 4)} = ${nf(m, 4)} = ${pct(m)}`;
      b.result = pct(m);
      return b;
    },
    'kpi.meanSpots': d => meanOver(d, 'spots', { dp: 1, kpi: 'meanSpots', what: 'number of congestion spots' }),
    'kpi.peakHour': d => {
      // Worked out again from the snapshots themselves, with the rule the key figure uses (an hour needs at least
      // 2 snapshots; any hour when the selection has fewer than 12), then compared with the stored figure.
      const by = new Map();
      for (const x of d.frames) if (isNum(x.congKm) && x.hhmm) { const h = +x.hhmm.slice(0, 2); const a = by.get(h) || []; a.push(+x.congKm); by.set(h, a); }
      const all = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([hour, v]) => ({ hour, frames: v.length, meanCongKm: sum(v) / v.length }));
      const min = d.peakMinFrames || (withData(d).length < 12 ? 1 : 2);
      const hrs = all.filter(h => h.frames >= min);
      if (!hrs.length) return { available: false, scope: 'this selection', note: all.length ? 'No hour has 2 snapshots yet, so no peak hour is given.' : 'The peak hour needs congested road lengths, which need the road network.' };
      const left = all.length - hrs.length;
      const top = hrs.reduce((a, b) => (b.meanCongKm > a.meanCongKm ? b : a), hrs[0]);
      if (!(top.meanCongKm > 0)) return { available: false, scope: 'this selection', note: 'No road was coloured slow or worse in this selection, so there is no peak hour.' };
      const stored = d.kpis && d.kpis.peakHour ? d.kpis.peakHour.value : null;
      return {
        available: true, scope: 'this selection',
        inputs: hrs.slice().sort((a, b) => b.meanCongKm - a.meanCongKm).slice(0, 5).map(h => ({ label: hourLabel(h.hour), value: `${nf(h.meanCongKm, 1)} km mean (${h.frames} snapshot${h.frames === 1 ? '' : 's'})` })),
        formula: 'peak hour = the hour of day with the highest mean congested length' + (min > 1 ? ' (hours with at least 2 snapshots)' : ' (every hour with a snapshot, because the selection has fewer than 12)'),
        substitution: `highest mean is ${nf(top.meanCongKm, 1)} km at ${hourLabel(top.hour)}`,
        result: hourLabel(top.hour),
        check: isNum(stored) ? { stored: hourLabel(stored), computed: hourLabel(top.hour), match: +stored === top.hour } : null,
        note: 'The peak hour can only be one of the hours in which snapshots were actually taken.' + (left ? ` ${left} hour${left === 1 ? '' : 's'} with a single snapshot ${left === 1 ? 'is' : 'are'} left out.` : ''),
      };
    },
    'congPctObserved': d => {
      const frames = d.frames.filter(f => isNum(f.congKm) && isNum(f.coveredKm) && f.coveredKm > 0);
      if (!frames.length) return { available: false, scope: 'this selection', note: 'The observed road length (roads that showed any traffic colour) is available once the road network has been fetched and snapshots matched.' };
      const cong = sum(frames.map(f => f.congKm)) / frames.length;
      const cov = sum(frames.map(f => f.coveredKm)) / frames.length;
      const p = cov ? cong / cov : null;
      return {
        available: true, scope: 'the snapshots in this selection (averaged)',
        inputs: [
          { label: 'Congested road length (mean per snapshot)', value: `${nf(cong, 2)} km` },
          { label: 'Observed road length — roads with any traffic colour (mean per snapshot)', value: `${nf(cov, 1)} km` },
        ],
        formula: 'congested share of observed roads = congested road length ÷ observed road length × 100',
        substitution: `(${nf(cong, 2)} ÷ ${nf(cov, 1)}) × 100 = ${pct(p)}`,
        result: pct(p),
        check: null,
        note: 'Roads that showed no traffic colour are missing data, not free-flowing roads, so they are left out of the observed length.',
      };
    },
    'area.wci': d => {
      const t = d.links && d.links.totals;
      if (!t || !isNum(t.wci)) return { available: false, scope: 'the study area', note: !t ? 'The area congestion index needs the road network.' : !t.wards ? 'The area congestion index needs ward boundaries. Import them on the Capture screen.' : 'No ward had enough observed road in the selected snapshots.' };
      const wardsIn = { label: 'Wards combined', value: String(t.wards) + (isNum(t.wardSnapshotsValid) ? ` · ${nf(t.wardSnapshotsValid, 0)} of ${nf(t.wardSnapshots, 0)} ward snapshots valid` : '') };
      return Object.assign(wci(t.sums, d.links.settings && d.links.settings.weights, t.wci, [wardsIn]), { scope: 'every ward of the study area, over the valid ward snapshots of the selection' });
    },
    'kpi.recurringLinks': d => {
      const t = d.links && d.links.totals;
      if (!t || !isNum(t.linksRecurring)) return { available: false, scope: 'the ranked links', note: 'Needs ranked links (each with enough valid observations).' };
      return {
        available: true, scope: 'the ranked road links',
        inputs: [
          { label: 'Ranked links', value: nf(t.linksRanked, 0) },
          { label: 'Of those, congested in at least half of their valid observations', value: nf(t.linksRecurring, 0) },
        ],
        formula: 'recurring links = number of ranked links whose congestion frequency ≥ 0.5',
        substitution: `${nf(t.linksRecurring, 0)} of ${nf(t.linksRanked, 0)} ranked links`,
        result: nf(t.linksRecurring, 0),
        check: null,
      };
    },
    'snapshots': d => {
      const all = d.frames.length, none = all - withData(d).length, n = all - none;
      return {
        available: true, scope: 'this selection',
        inputs: [{ label: 'Snapshots matching the current filter', value: String(all) }, { label: 'Of those, without any traffic colour (missing data)', value: String(none) }],
        formula: 'snapshots analysed = snapshots in the selection − snapshots without any traffic colour',
        substitution: `${all} − ${none} = ${n}`, result: String(n),
        check: d.kpis && d.kpis.snapshots ? check(n, d.kpis.snapshots.value, 0) : null,
      };
    },
    'dq.completeness': d => {
      const days = (d.daily || []).filter(x => isNum(x.planned) && x.planned > 0);
      if (!days.length) return { available: false, scope: 'this selection', note: 'No snapshot was planned in this selection, so there is nothing to compare the stored snapshots with. The plan comes from the captures of the project.' };
      const m = sum(days.map(x => x.onPlan / x.planned)) / days.length, line = x => `${x.onPlan} of ${x.planned} = ${pct(x.onPlan / x.planned)}`;
      return {
        available: true, scope: `the ${days.length} day${days.length === 1 ? '' : 's'} with snapshots and a plan`,
        inputs: days.slice(0, 14).map(x => ({ label: dmy(x.date), value: line(x) })).concat(days.length > 14 ? [{ label: 'More days', value: `${days.length - 14}, see the daily table` }] : []),
        formula: 'completeness = mean over the days of (planned snapshots that were taken ÷ planned snapshots)',
        substitution: days.length === 1 ? line(days[0]) : `(sum of ${days.length} daily shares = ${nf(sum(days.map(x => x.onPlan / x.planned)), 3)}) ÷ ${days.length} = ${pct(m)}`,
        result: pct(m), check: d.quality && isNum(d.quality.completeness) ? { stored: pct(d.quality.completeness), computed: pct(m), match: Math.abs(m - d.quality.completeness) < 0.0011 } : null,
        note: 'Days without any snapshot are not part of it. A planned snapshot that was missed, failed or skipped lowers the share.',
      };
    },
    // ---- charts and tables of the Dashboard, written out for their highest bar or first row
    'hourly.meanCongKm': d => groupMean(d, 'hour', GROUP['hourly.meanCongKm']),
    'daily.meanCongKm': d => groupMean(d, 'day', GROUP['daily.meanCongKm']),
    'col.days': d => groupCount(d, 'hour', true),
    'congKmh': d => {
      const i = d.meta && d.meta.intervalMin, g = groups(d, 'day', 'congKm').map(x => Object.assign(x, { t: sum(x.v.map(y => y.congKm)) })).sort((a, b) => b.t - a.t), a = g[0]; if (!a || !i) return no(NEED_ROADS);
      const v = a.t * i / 60, st = (d.daily || []).find(x => x.date === a.k);
      return { available: true, scope: `the ${g.length} day${g.length === 1 ? '' : 's'} with snapshots matched to roads`, inputs: g.slice(0, 6).map(x => ({ label: dmy(x.k), value: `${nf(x.t, 2)} km added up over ${x.v.length} snapshot${x.v.length === 1 ? '' : 's'}` })).concat([{ label: 'Time one snapshot stands for', value: `${nf(i, 0)} min (the usual gap between two snapshots)` }]), formula: 'km·h = congested road length of all snapshots of the day × (minutes between snapshots ÷ 60)', steps: [`Written out for the day with the highest value: ${dmy(a.k)}.`], substitution: `${nf(a.t, 2)} km × (${nf(i, 0)} ÷ 60) h = ${nf(v, 2)} km·h`, result: `${nf(v, 2)} km·h on ${dmy(a.k)}`, check: check(v, st && st.congKmh, 2), note: 'A missing snapshot adds nothing, so a day with gaps has a smaller sum. Compare only days with the same plan and few gaps.' };
    },
    'byClass.links': d => {
      const c = (d.byClass || []).filter(x => x.links > 0), n = sum(c.map(x => x.links)); if (!c.length) return no(NEED_ROADS);
      return { available: true, scope: 'the links that are not excluded', inputs: c.map(x => ({ label: `${x.functional} roads`, value: nf(x.links, 0) })), formula: 'observed links of a class = number of its links with at least one valid observation', substitution: `${c.map(x => nf(x.links, 0)).join(' + ')} = ${nf(n, 0)}`, result: `${nf(n, 0)} links in ${c.length} class${c.length === 1 ? '' : 'es'}`, check: null };
    },
    'byClass.length': d => {
      const c = (d.byClass || []).filter(x => x.analysedKm > 0), n = sum(c.map(x => x.analysedKm)); if (!c.length) return no(NEED_ROADS);
      return { available: true, scope: 'the links with at least one valid observation', inputs: c.map(x => ({ label: `${x.functional} roads`, value: `${nf(x.analysedKm, 2)} km on ${nf(x.links, 0)} link${x.links === 1 ? '' : 's'}` })), formula: 'observed length of a class = parts of its links that showed a traffic colour at least once, added up', substitution: `${c.map(x => nf(x.analysedKm, 2)).join(' + ')} = ${nf(n, 2)} km`, result: `${nf(n, 2)} km in ${c.length} class${c.length === 1 ? '' : 'es'}`, check: null };
    },
    'severityMix': d => {
      const g = new Map();
      for (const x of withData(d)) { const a = g.get(x.date) || [0, 0, 0]; a[0] += +x.slowPx || 0; a[1] += +x.heavyPx || 0; a[2] += +x.severePx || 0; g.set(x.date, a); }
      const rows = [...g].filter(([, a]) => sum(a) > 0).sort((a, b) => (a[0] < b[0] ? 1 : -1)); if (!rows.length) return no('No pixel was coloured slow, heavy or severe in this selection.');
      const [date, p] = rows[0], t = sum(p), st = (d.severity || []).find(x => x.date === date), mix = a => a.map((v, i) => `${['slow', 'heavy', 'severe'][i]} ${pct(v / sum(a))}`).join(', ');
      return {
        available: true, scope: `the ${rows.length} day${rows.length === 1 ? '' : 's'} with congested pixels`,
        inputs: rows.slice(0, 6).map(([k, a]) => ({ label: dmy(k), value: mix(a) })), formula: 'share of a colour = its pixels on that day ÷ slow, heavy and severe pixels of that day',
        steps: [`Written out for ${dmy(date)}: slow ${nf(p[0], 0)}, heavy ${nf(p[1], 0)}, severe ${nf(p[2], 0)} pixels, ${nf(t, 0)} together.`],
        substitution: p.map((v, i) => `${['slow', 'heavy', 'severe'][i]} ${nf(v, 0)} ÷ ${nf(t, 0)} = ${pct(v / t)}`).join('; '), result: mix(p),
        check: st ? { stored: mix([st.slow, st.heavy, st.severe]), computed: mix(p), match: st.slow === p[0] && st.heavy === p[1] && st.severe === p[2] } : null, note: 'Free-flowing pixels are not part of it: the chart shows how bad the congestion was, not how much of the road was congested.',
      };
    },
    'ward.wci': d => {
      const w = (d.wards || []).find(x => isNum(x.wci)); if (!w) return no('No ward has an index in this selection.');
      const b = wci(w.sums, d.links && d.links.settings && d.links.settings.weights, w.wci); return Object.assign(b, { scope: `${w.name}, the ward at the top of the list, over its ${nf(w.valid, 0)} valid snapshot${w.valid === 1 ? '' : 's'}` });
    },
    'byClass.meanCong': d => {
      const c = (d.byClass || []).filter(x => isNum(x.meanCong) && x.analysedKm > 0).sort((a, b) => a.small - b.small || b.meanCong - a.meanCong)[0]; if (!c) return no(NEED_ROADS);
      return {
        available: true, scope: `${c.functional} roads, the class with the highest share`, inputs: [{ label: 'Links of this class with a valid observation', value: nf(c.links, 0) }, { label: 'Their observed length', value: `${nf(c.analysedKm, 2)} km` }, { label: 'Mean congested share of each link × its length, added up', value: `${nf(c.weightedKm, 2)} km` }],
        formula: 'share = Σ (mean congested share of a link × its observed length) ÷ Σ observed length', substitution: `${nf(c.weightedKm, 2)} ÷ ${nf(c.analysedKm, 2)} = ${pct(c.analysedKm ? c.weightedKm / c.analysedKm : null)}`, result: pct(c.meanCong),
        check: isNum(c.weightedKm) ? { stored: pct(c.meanCong), computed: pct(c.weightedKm / c.analysedKm), match: Math.abs(c.weightedKm / c.analysedKm - c.meanCong) < 0.006 } : null, note: 'Long links count more than short ones. Classes with less than 1 km or fewer than 5 links are marked as a small sample.',
      };
    },
    'link.freq': d => {
      const l = (d.topLinks || [])[0]; if (!l || !isNum(l.cong)) return no('No link has enough valid observations to be ranked.');
      return { available: true, scope: `${l.name} (${l.id}), the link at the top of the list`, inputs: [{ label: 'Valid snapshots in which it was congested', value: nf(l.cong, 0) }, { label: 'Valid snapshots', value: nf(l.valid, 0) }], formula: 'frequency = congested valid snapshots ÷ valid snapshots', substitution: `${nf(l.cong, 0)} ÷ ${nf(l.valid, 0)} = ${pct(l.cong / l.valid)}`, result: pct(l.cong / l.valid), check: { stored: pct(l.freq), computed: pct(l.cong / l.valid), match: Math.abs(l.cong / l.valid - l.freq) < 0.0006 } };
    },
    'corridor.kmh': d => {
      const c = (d.corridors || [])[0], i = d.meta && d.meta.intervalMin; if (!c || !isNum(c.congKmSum) || !i) return no('No mapped road was congested in this selection.');
      const v = c.congKmSum * i / 60;
      return { available: true, scope: `${c.name}, the road at the top of the list`, inputs: [{ label: 'Congested length of all snapshots added up', value: `${nf(c.congKmSum, 2)} km` }, { label: 'Time one snapshot stands for', value: `${nf(i, 0)} min (the usual gap between two snapshots)` }], formula: 'km·h = congested length of all snapshots × (minutes between snapshots ÷ 60)', substitution: `${nf(c.congKmSum, 2)} km × (${nf(i, 0)} ÷ 60) h = ${nf(v, 2)} km·h`, result: `${nf(v, 2)} km·h`, check: check(v, c.kmh, 2), note: 'A missing snapshot adds nothing, so gaps make the sum smaller.' };
    },
    // ---- tiles of the Data screen
    'coveredKm': d => { const b = meanOver(d, 'coveredKm', { unit: 'km', dp: 1, what: 'road length with traffic colour' }); return b.available ? b : no(NEED_ROADS); },
    'dq.matchCoverage': d => roadSeen(d, (seen, area) => ({ formula: 'coverage = road length that showed a colour at least once ÷ mapped road length', substitution: `${nf(seen, 1)} ÷ ${nf(area, 1)} = ${pct(seen / area)}`, result: pct(seen / area) })),
    'dq.unobservedKm': d => roadSeen(d, (seen, area) => ({ formula: 'unobserved = mapped road length − road length that showed a colour at least once', substitution: `${nf(area, 1)} − ${nf(seen, 1)} = ${nf(Math.max(0, area - seen), 1)} km`, result: `${nf(Math.max(0, area - seen), 1)} km` })),
    'dq.obsMissing': d => {
      const q = d.quality || {}; if (!isNum(q.missingObs)) return no('This needs the road network.'); const n = q.missingObs + (q.staleObs || 0);
      return { available: true, scope: 'this selection', inputs: [{ label: 'Snapshots not matched to the roads yet', value: nf(q.missingObs, 0) }, { label: 'Snapshots matched to an older road network', value: nf(q.staleObs || 0, 0) }], formula: 'without road data = not matched yet + matched to an older network', substitution: `${nf(q.missingObs, 0)} + ${nf(q.staleObs || 0, 0)} = ${nf(n, 0)}`, result: nf(n, 0), check: null, note: 'They are left out of the ward and link figures until they have been matched.' };
    },
    'dq.noData': d => { const all = d.frames.length, n = all - withData(d).length; return { available: true, scope: 'this selection', inputs: [{ label: 'Snapshots in the selection', value: String(all) }, { label: 'With at least one coloured pixel', value: String(all - n) }], formula: 'without traffic colour = all snapshots − snapshots with a coloured pixel', substitution: `${all} − ${all - n} = ${n}`, result: String(n), check: d.quality && isNum(d.quality.noData) ? check(n, d.quality.noData, 0) : null }; },
    'col.missingTiles': d => {
      const v = d.frames.filter(x => x.missingTiles > 0), t = sum(v.map(x => x.missingTiles));
      return { available: true, scope: 'this selection', inputs: v.length ? v.slice(0, 8).map(x => ({ label: `${dmy(x.date)} ${x.hhmm.slice(0, 2)}:${x.hhmm.slice(-2)}`, value: `${x.missingTiles} tile${x.missingTiles === 1 ? '' : 's'}` })).concat(v.length > 8 ? [{ label: 'More snapshots', value: String(v.length - 8) }] : []) : [{ label: 'Snapshots with a missing tile', value: 'none' }], formula: 'number of snapshots in which at least one map tile could not be downloaded', substitution: `${v.length} snapshot${v.length === 1 ? '' : 's'}, ${t} tile${t === 1 ? '' : 's'} together`, result: String(v.length), check: d.quality && isNum(d.quality.framesWithMissingTiles) ? check(v.length, d.quality.framesWithMissingTiles, 0) : null, note: 'The area of a missing tile has no colour in that snapshot. It is missing data, not clear road.' };
    },
  };
  function roadSeen(d, f) {
    const t = d.links && d.links.totals; if (!t || !(t.linkAreaKm > 0)) return no(NEED_ROADS);
    return Object.assign({ available: true, scope: 'all snapshots of this selection together', inputs: [{ label: 'Mapped road length in the study area', value: `${nf(t.linkAreaKm, 1)} km` }, { label: 'Of that, with a traffic colour in at least one snapshot', value: `${nf(t.linkSeenKm, 1)} km` }], check: null, note: 'Traffic maps leave many small roads uncoloured. Nothing is known about them; they are not counted as clear.' }, f(t.linkSeenKm, t.linkAreaKm));
  }
  BUILDERS['col.snapshots'] = BUILDERS['snapshots'];

  // Map a dashboard KPI key (dashboard.build kpis{}) to a registry metric id.
  const KPI_METRIC = {
    snapshots: 'col.snapshots', meanCongKm: 'kpi.meanCongKm', slowShare: 'kpi.slowShare', meanCi: 'kpi.meanCi',
    peakHour: 'kpi.peakHour', wci: 'area.wci', recurringLinks: 'kpi.recurringLinks', meanSpots: 'kpi.meanSpots',
  };
  // Map a dashboard chart/table id to the registry metric id it plots.
  const CHART_METRIC = {
    time: 'kpi.meanCongKm', hourly: 'hourly.meanCongKm', daily: 'daily.meanCongKm', severity: 'severityMix',
    wards: 'ward.wci', classes: 'byClass.meanCong', links: 'link.freq', corridors: 'corridor.kmh',
  };

  // breakdown(metricId, d): the calculation for one metric in the dashboard context, or null if nothing applies.
  function breakdown(metricId, d) {
    if (!metricId || !d || !d.frames) return null;
    // d.by: a column of the table by hour or by day.
    if (d.by && GROUP[metricId]) return Object.assign(groupMean(d, d.by, GROUP[metricId]), { id: metricId });
    if (d.by && metricId === 'col.snapshots') return Object.assign(groupCount(d, d.by), { id: metricId });
    const b = BUILDERS[metricId];
    if (!b) return { id: metricId, available: false, scope: 'this selection' };
    const out = b(d) || { available: false };
    out.id = metricId;
    return out;
  }

  // A one-sentence plain-language reading of a metric's current value (brief §4). No good/bad judgement.
  function valueSentence(metricId, d) {
    const n = d && d.frames ? withData(d).length : 0;
    if (!n) return null;
    const k = d.kpis || {};
    if (d.by && GROUP[metricId]) return groupSentence(d, d.by, GROUP[metricId]);
    if (d.by && metricId === 'col.snapshots') { const g = groups(d, d.by, 'trafficPx'), c = g.map(x => x.v.length), a = Math.min(...c), z = Math.max(...c), one = d.by === 'hour' ? 'hour' : 'day'; return g.length ? `${n} snapshot${n === 1 ? '' : 's'} with traffic data in ${g.length} ${one}${g.length === 1 ? '' : 's'}${g.length > 1 ? (a === z ? `, ${a} in each` : `, between ${a} and ${z} in each`) : ''}.` : null; }
    switch (metricId) {
      case 'hourly.meanCongKm': return groupSentence(d, 'hour', GROUP[metricId]);
      case 'daily.meanCongKm': return groupSentence(d, 'day', GROUP[metricId]);
      case 'congKmh': { const b = breakdown('congKmh', d); return b.available ? `The day with the most congestion over time gave ${b.result}.` : null; }
      case 'byClass.links': case 'byClass.length': { const b = breakdown(metricId, d); return b.available ? `Together: ${b.result}.` : null; }
      case 'col.days': { const b = breakdown('col.days', d); return b.available ? `The hour with the most days has snapshots from ${b.result}.` : null; }
      case 'kpi.meanCongKm': case 'congKm':
        return isNum(k.meanCongKm && k.meanCongKm.value) ? (n === 1 ? `In the one snapshot of this selection, about ${nf(k.meanCongKm.value, 2)} km of road was coloured slow or worse.` : `Across the ${n} snapshots in this selection, about ${nf(k.meanCongKm.value, 2)} km of road was coloured slow or worse at any one time, on average.`) : null;
      case 'kpi.meanCi': case 'ci':
        return isNum(k.meanCi && k.meanCi.value) ? `The average congestion index over this selection is ${nf(k.meanCi.value, 2)} on a 0–3 scale, where 0 means all traffic pixels were free-flowing and 3 means all were severe.` : null;
      case 'kpi.slowShare': case 'slowShare':
        return isNum(k.slowShare && k.slowShare.value) ? `On average, ${pct(k.slowShare.value)} of the coloured road pixels in a snapshot were slow, heavy or severe.` : null;
      case 'congPctObserved': {
        const bd = breakdown('congPctObserved', d);
        return bd && bd.available ? `On average, ${bd.result} of the observed road length (roads that showed a traffic colour) was congested during this selection.` : null;
      }
      case 'kpi.peakHour': {
        const v = k.peakHour && k.peakHour.value;
        const hours = new Set(withData(d).filter(x => x.hhmm).map(x => String(x.hhmm).slice(0, 2)));
        if (isNum(v) && hours.size === 1) return `Only ${hourLabel(v)} has snapshots, so this is not yet a peak hour: nothing can be compared with it.`;
        return isNum(v) ? `Of the hours with snapshots, the mean congested road length was highest at ${hourLabel(v)}.` : null;
      }
      case 'dq.completeness': {
        const c = d.quality && d.quality.completeness, days = (d.daily || []).filter(x => isNum(x.planned));
        return isNum(c) && days.length ? `${sum(days.map(x => x.onPlan))} of ${sum(days.map(x => x.planned))} planned snapshots were taken on the ${days.length === 1 ? 'day' : `${days.length} days`} with snapshots.` : null;
      }
      case 'area.wci': {
        const t = d.links && d.links.totals;
        return t && isNum(t.wci) ? `The study-area congestion index for this selection is ${nf(t.wci, 1)} out of 100 — a severity-weighted share of the observed road length.` : null;
      }
      case 'coveredKm': { const b = breakdown('coveredKm', d); return b.available ? `On average, ${b.result} of road showed a traffic colour in a snapshot. The road figures describe these roads only.` : null; }
      case 'dq.matchCoverage': case 'dq.unobservedKm': {
        const t = d.links && d.links.totals;
        return t && t.linkAreaKm > 0 ? `${nf(t.linkSeenKm, 1)} of ${nf(t.linkAreaKm, 1)} km of mapped road showed a colour at least once. About the other ${nf(Math.max(0, t.linkAreaKm - t.linkSeenKm), 1)} km nothing is known.` : null;
      }
      case 'col.snapshots': return `${n} snapshot${n === 1 ? '' : 's'} of this selection show${n === 1 ? 's' : ''} traffic colours and ${n === 1 ? 'is' : 'are'} used.`;
      case 'kpi.meanSpots': return isNum(k.meanSpots && k.meanSpots.value) ? `On average, ${nf(k.meanSpots.value, 1)} congested places were found in a snapshot.` : null;
      case 'kpi.recurringLinks': { const t = d.links && d.links.totals; return t && t.linksRanked ? `${nf(t.linksRecurring, 0)} of ${nf(t.linksRanked, 0)} ranked links were congested in at least half of their valid snapshots.` : null; }
      default: return null;
    }
  }

  return { breakdown, valueSentence, wci, KPI_METRIC, CHART_METRIC, _fmt: { nf, pct, dmy, hourLabel } };
});
