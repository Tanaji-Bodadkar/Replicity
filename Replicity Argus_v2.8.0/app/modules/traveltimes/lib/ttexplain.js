'use strict';
/* Explanations of the travel-time figures with the values on the screen: the key figures and their texts, "How was this
   calculated?" (inputs, formula, steps, result, check), the findings of a selection and the sentence under each chart.

   Every number comes from the analysis result (ttanalysis.js) or, for one subpath, from its stored readings; no formula
   is written a second time here except to check the figure shown. Differences are stated in numbers, never as good or
   bad. Pure: shared by the renderer (window.ArgusTravel), the exports and the tests (UMD).

   c (context): { r: analysis result, item: one row of r.items, trip: one trip of a route, series: readings of the item,
                  named: true when the sentence must name the subpath (column of a table),
                  group: { row, sums, name } one time of day, day, round or route, rec: { o, d, def } one stored reading } */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./ttmath'), require('../../../core/lib/schedule'));
  else root.ArgusTravel = factory(root.ArgusTT, root.ArgusSchedule);
})(typeof self !== 'undefined' ? self : this, function (TT, SCH) {
  const isN = v => v != null && Number.isFinite(+v);
  // One formatter for each number of decimals: making a new one for every figure takes most of the time of a large screen.
  const nfs = [], fixed = (v, d) => (nfs[d] || (nfs[d] = new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }))).format(v);
  // Indian-grouped number with fixed decimals. A value that rounds to zero has no sign.
  function nf(v, d = 2) {
    if (!isN(v)) return '–';
    const x = Math.abs(+v) < 0.5 * 10 ** -d ? 0 : +v;
    return fixed(x, d).replace('-', '−');
  }
  const sg = (v, d) => (!isN(v) ? '–' : (+v > 0 && Math.abs(v) >= 0.5 * 10 ** -d ? '+' : '') + nf(v, d));
  const F = {
    min: v => (isN(v) ? `${nf(v, 2)} min` : '–'), dmin: v => (isN(v) ? `${sg(v, 2)} min` : '–'), pct: v => (isN(v) ? `${nf(v, 1)}%` : '–'), dpct: v => (isN(v) ? `${sg(v, 1)}%` : '–'),
    share: v => (isN(v) ? `${nf(v * 100, 1)}%` : '–'), kmh: v => (isN(v) ? `${nf(v, 1)} km/h` : '–'), dkmh: v => (isN(v) ? `${sg(v, 1)} km/h` : '–'), km: m => (isN(m) ? `${nf(m / 1000, 2)} km` : '–'), x: v => nf(v, 2), int: v => nf(v, 0),
  };
  // Would the figures show the difference as 0.00 min or 0.0%? Then no sentence calls it longer or shorter.
  const noDiff = (min, pct) => Math.abs(min) < 0.005 || Math.abs(pct) < 0.05;
  const pl = (n, one, many) => `${F.int(n)} ${n === 1 ? one : many || one + 's'}`;
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const label = i => (i ? [i.ref || i.id, i.name || (i.from || i.to ? `${i.from} to ${i.to}` : '')].filter(Boolean).join(' ') : '');
  const at = (t, tz) => { const p = SCH.localParts(t, tz); return `${SCH.toDMY(p.date)} ${SCH.fmtHM(p.min)}`; };
  // The selection in words: days, times, weekdays.
  function period(r) {
    const q = r.meta.q || {}, a = r.meta.first == null ? null : SCH.localParts(r.meta.first, r.meta.tz).date, b = r.meta.last == null ? null : SCH.localParts(r.meta.last, r.meta.tz).date;
    const d1 = q.dateFrom || a, d2 = q.dateTo || b, l = [...(q.dates || [])].sort(), out = [d1 == null && !l.length ? 'no readings' : l.length > 1 ? (l.length < 6 ? `on ${l.slice(0, -1).map(SCH.toDMY).join(', ')} and ${SCH.toDMY(l[l.length - 1])}` : `on ${l.length} chosen days between ${SCH.toDMY(l[0])} and ${SCH.toDMY(l[l.length - 1])}`) : l.length || d1 === d2 ? `on ${SCH.toDMY(l[0] || d1)}` : `from ${SCH.toDMY(d1)} to ${SCH.toDMY(d2)}`];
    if (q.from || q.to) out.push(`between ${q.from || '00:00'} and ${q.to || '23:59'}`);
    if (q.dows && q.dows.length && q.dows.length < 7) out.push(`on ${q.dows.map(d => DAYS[d]).join(', ')}`);
    return out.join(', ');
  }
  const subject = c => (c.group ? { m: c.group.row, s: c.group.sums, name: c.group.name } : c.trip ? { m: c.trip, s: c.trip.sums, name: `the trip ${c.trip.from || c.trip.ids[0]} to ${c.trip.to || c.trip.ids[c.trip.ids.length - 1]}` } : c.item ? { m: c.item, s: c.item.sums, name: label(c.item) } : { m: c.r.totals, s: c.r.totals.sums, name: `all ${pl(c.r.totals.subpaths, 'subpath')} of this selection` });

  // ------------------------------------------------------------------ key figures
  // type: Mapbox | Calculated | Estimated. Averages of Mapbox values are calculated by Argus.
  const KPIS = [
    { key: 'travel', id: 'tt.travelTime', label: 'Average travel time', type: 'Calculated', v: m => F.min(m.travel), sub: m => `${pl(m.n, 'valid reading')}` },
    { key: 'typical', id: 'tt.typical', label: 'Typical travel time', type: 'Calculated', v: m => F.min(m.typical), sub: m => (m.nTyp ? 'average of Mapbox’s typical times' : 'no typical time in these readings') },
    { key: 'delay', id: 'tt.delay', label: 'Average delay', type: 'Calculated', v: m => F.dmin(m.delay), sub: () => 'against the typical time' },
    { key: 'delayPct', id: 'tt.delayPct', label: 'Delay in percent', type: 'Calculated', v: m => F.dpct(m.delayPct), sub: () => 'of the typical time' },
    { key: 'speed', id: 'tt.speed', label: 'Average speed', type: 'Calculated', v: m => F.kmh(m.speed), sub: () => 'mean of the readings' },
    { key: 'congShare', id: 'tt.congShare', label: 'Congested length', type: 'Calculated', v: m => F.share(m.congShare), sub: m => (isN(m.congKnown) ? `Mapbox knows ${F.share(m.congKnown)} of the length` : 'no congestion levels in these readings') },
    { key: 'consistent', id: 'tt.consistent', label: 'Consistently slow subpaths', type: 'Calculated', v: m => (m.judged ? `${F.int(m.consistent)} of ${F.int(m.judged)}` : '–'), sub: m => (m.judged ? `${F.km(m.consistentM)} of ${F.km(m.judgedM)}` : 'too few readings to judge') },
    { key: 'coverage', id: 'tt.coverage', label: 'Coverage', type: 'Calculated', v: m => F.share(m.coverage), sub: m => `${F.int(m.n)} of ${F.int(m.expected)} expected readings` },
  ];
  const CHART = { hours: 'tt.byTime', days: 'tt.byDay', heat: 'tt.heat', rounds: 'tt.overTime', routes: 'tt.routes', map: 'tt.map', table: 'tt.ranking', records: 'tt.records' };

  // ------------------------------------------------------------------ how a figure is calculated
  const near = (a, b) => isN(a) && isN(b) && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
  const check = (computed, stored, f) => (isN(computed) && isN(stored) ? { stored: f(stored), computed: f(computed), match: near(computed, stored) } : null);
  const none = note => ({ available: false, note });
  const inp = (l, value) => ({ label: l, value });
  // The latest valid reading of the subpath (or of the selection) as a worked example.
  function example(c) {
    const l = c.item ? [c.item] : c.trip || c.group ? [] : c.r.items, i = l.filter(x => x.latest).sort((a, b) => b.latest.slot - a.latest.slot)[0];
    return i ? { i, o: i.latest, d: TT.derive(i.latest, i.refLengthM), when: `${label(i)}, ${at(i.latest.slot, c.r.meta.tz)}` } : null;
  }
  const own = c => (c.trip ? 'Travel times of the subpaths of the trip, added up per round' : 'Mapbox field “duration” of each valid reading, seconds ÷ 60');
  // Only failed and missing readings are left out; nothing is filled in.
  const left = m => (m.failed ? ` ${pl(m.failed, 'failed reading')} ${m.failed === 1 ? 'is' : 'are'} left out, not counted as zero.` : '');
  const items = c => c.item ? [c.item] : c.r.items;
  const NO_LENGTH = 'These readings have no length, so there is neither an average length nor a speed.';
  const noLength = s => (s.nDist < s.n ? `${pl(s.n - s.nDist, 'reading')} without a length ${s.n - s.nDist === 1 ? 'is' : 'are'} left out here, not counted as 0 km.` : null);
  const needItem = f => c => (c.item ? f(c, c.item) : none('This figure belongs to one subpath. Select a subpath in the table or on the map to see its calculation.'));

  // Sums over stored readings of one subpath (rows of its series), as ttanalysis.sums makes them for a list.
  function sumsOf(list) {
    const s = { n: 0, nTyp: 0, nDist: 0, sumTravel: 0, sumTravelTyp: 0, sumTypical: 0, sumDelay: 0, sumSpeed: 0 };
    for (const x of list) {
      if (x.travelMin == null) continue;
      s.n++; s.sumTravel += x.travelMin; if (x.speedKmh != null) { s.nDist++; s.sumSpeed += x.speedKmh; }
      if (x.typicalMin != null) { s.nTyp++; s.sumTypical += x.typicalMin; s.sumTravelTyp += x.travelMin; s.sumDelay += x.delayMin; }
    }
    return s;
  }

  const B = {
    'tt.reading'(c) {
      const e = c.rec ? { o: c.rec.o, d: c.rec.d, when: `${label(c.rec.def)}, ${at(c.rec.o.slot, c.r.meta.tz)}` } : example(c);
      if (!e) return none('There is no valid reading in this selection.');
      const { o, d } = e; if (d.travelMin == null) return none(`This reading failed (${TT.statusText(o.status)}), so there is nothing to calculate.`);
      return { scope: c.rec ? e.when : `the latest reading, ${e.when}`, inputs: [inp('Travel time (duration)', `${nf(o.dur, 1)} s`), inp('Typical time (duration_typical)', o.typ == null ? 'not returned' : `${nf(o.typ, 1)} s`), inp('Length (distance)', o.dist == null ? 'not returned' : `${nf(o.dist, 0)} m`)],
        formula: 'travel time = duration ÷ 60; delay = travel time − typical time; delay in percent = delay ÷ typical time; speed = distance ÷ travel time',
        steps: [d.typicalMin == null ? 'Without a typical time there is no delay.' : `Typical time: ${nf(o.typ, 1)} s ÷ 60 = ${F.min(d.typicalMin)}`, d.delayMin == null ? null : `Delay: ${F.min(d.travelMin)} − ${F.min(d.typicalMin)} = ${F.dmin(d.delayMin)}; ÷ ${F.min(d.typicalMin)} = ${F.dpct(d.delayPct)}`, d.speedKmh == null ? null : `Speed: ${F.km(d.distM)} ÷ (${F.min(d.travelMin)} ÷ 60) = ${F.kmh(d.speedKmh)}`].filter(Boolean),
        substitution: `${nf(o.dur, 1)} s ÷ 60 = ${F.min(d.travelMin)}`, result: F.min(d.travelMin), check: check(o.dur / 60, d.travelMin, F.min) };
    },
    'tt.travelTime'(c) {
      const { m, s } = subject(c), e = example(c);
      if (!s.n) return none('There is no valid reading in this selection.');
      return { inputs: [inp('Travel time', own(c)), inp('Sum of the travel times', F.min(s.sumTravel)), inp('Valid readings (N)', F.int(s.n))], formula: 'average travel time = Σ travel time ÷ N',
        steps: e ? [`Example, ${e.when}: ${nf(e.o.dur, 1)} s ÷ 60 = ${F.min(e.d.travelMin)}`] : [], substitution: `${F.min(s.sumTravel)} ÷ ${F.int(s.n)} = ${F.min(m.travel)}`, result: F.min(m.travel), check: check(s.sumTravel / s.n, m.travel, F.min), note: `Each reading counts once.${left(m)}` };
    },
    'tt.typical'(c) {
      const { m, s } = subject(c), e = example(c);
      if (!s.nTyp) return none('Mapbox returned no typical time for these readings.');
      return { inputs: [inp('Typical time', c.trip ? 'Typical times of the subpaths of the trip, added up per round' : 'Mapbox field “duration_typical” of each valid reading, seconds ÷ 60'), inp('Sum of the typical times', F.min(s.sumTypical)), inp('Readings with a typical time (N)', F.int(s.nTyp))], formula: 'typical travel time = Σ typical time ÷ N',
        steps: e && e.d.typicalMin != null ? [`Example, ${e.when}: ${nf(e.o.typ, 1)} s ÷ 60 = ${F.min(e.d.typicalMin)}`] : [], substitution: `${F.min(s.sumTypical)} ÷ ${F.int(s.nTyp)} = ${F.min(m.typical)}`, result: F.min(m.typical), check: check(s.sumTypical / s.nTyp, m.typical, F.min), note: s.nTyp < s.n ? `${pl(s.n - s.nTyp, 'reading')} without a typical time ${s.n - s.nTyp === 1 ? 'is' : 'are'} left out here.` : null };
    },
    'tt.delay'(c) {
      const { m, s } = subject(c), e = example(c);
      if (!s.nTyp) return none('A delay needs Mapbox’s typical time, which these readings do not have.');
      return { inputs: [inp('Sum of travel times (readings with a typical time)', F.min(s.sumTravelTyp)), inp('Sum of typical times', F.min(s.sumTypical)), inp('Readings (N)', F.int(s.nTyp))], formula: 'average delay = Σ (travel time − typical time) ÷ N',
        steps: [e && e.d.delayMin != null ? `Example, ${e.when}: ${F.min(e.d.travelMin)} − ${F.min(e.d.typicalMin)} = ${F.dmin(e.d.delayMin)}` : null, `Total delay: ${F.min(s.sumTravelTyp)} − ${F.min(s.sumTypical)} = ${F.dmin(s.sumDelay)}`].filter(Boolean), substitution: `${F.dmin(s.sumDelay)} ÷ ${F.int(s.nTyp)} = ${F.dmin(m.delay)}`, result: F.dmin(m.delay), check: check((s.sumTravelTyp - s.sumTypical) / s.nTyp, m.delay, F.dmin), note: 'A negative delay means faster than typical. Faster readings reduce the average; they are not set to zero.' };
    },
    'tt.delayPct'(c) {
      const { m, s } = subject(c);
      if (!(s.sumTypical > 0)) return none('A delay needs Mapbox’s typical time, which these readings do not have.');
      return { inputs: [inp('Total delay', F.dmin(s.sumDelay)), inp('Total typical time', F.min(s.sumTypical))], formula: 'delay in percent = 100 × Σ delay ÷ Σ typical time', steps: [`Total delay of ${pl(s.nTyp, 'reading')}: ${F.min(s.sumTravelTyp)} − ${F.min(s.sumTypical)} = ${F.dmin(s.sumDelay)}`], substitution: `100 × ${F.dmin(s.sumDelay)} ÷ ${F.min(s.sumTypical)} = ${F.dpct(m.delayPct)}`, result: F.dpct(m.delayPct), check: check(100 * (s.sumTravelTyp - s.sumTypical) / s.sumTypical, m.delayPct, F.dpct), note: 'Calculated from the totals, so long subpaths weigh more than short ones. It is not the average of the percentages of the readings.' };
    },
    'tt.ratio'(c) {
      const { m, s } = subject(c);
      if (!(s.sumTypical > 0)) return none('The ratio needs Mapbox’s typical time, which these readings do not have.');
      return { inputs: [inp('Total travel time (readings with a typical time)', F.min(s.sumTravelTyp)), inp('Total typical time', F.min(s.sumTypical))], formula: 'ratio = Σ travel time ÷ Σ typical time', steps: [`Both totals come from the same ${pl(s.nTyp, 'reading')}`], substitution: `${F.min(s.sumTravelTyp)} ÷ ${F.min(s.sumTypical)} = ${F.x(m.ratio)}`, result: F.x(m.ratio), check: check(s.sumTravelTyp / s.sumTypical, m.ratio, F.x), note: 'This is not the Travel Time Index: the index compares with a free-flow time, this ratio with the typical time.' };
    },
    'tt.distance'(c) {
      const { m, s } = subject(c), e = example(c);
      if (!s.nDist) return none(NO_LENGTH);
      return { inputs: [inp('Length of the route', c.trip ? 'Lengths of the subpaths of the trip, added up per round' : 'Mapbox field “distance” of each valid reading, metres ÷ 1,000'), inp('Sum of the lengths', F.km(s.sumDistM)), inp('Readings with a length (N)', F.int(s.nDist))], formula: 'average length = Σ length ÷ N',
        steps: e && e.d.distM != null ? [`Example, ${e.when}: ${nf(e.o.dist, 0)} m ÷ 1,000 = ${F.km(e.d.distM)}`] : [], substitution: `${F.km(s.sumDistM)} ÷ ${F.int(s.nDist)} = ${F.km(m.distM)}`, result: F.km(m.distM), check: check(s.sumDistM / s.nDist, m.distM, F.km), note: noLength(s) };
    },
    'tt.speed'(c) {
      const { m, s } = subject(c), e = example(c);
      if (!s.nDist) return none(s.n ? NO_LENGTH : 'There is no valid reading in this selection.');
      return { inputs: [inp('Speed of each reading', 'distance returned by Mapbox ÷ travel time'), inp('Sum of the speeds', F.kmh(s.sumSpeed)), inp('Readings with a length (N)', F.int(s.nDist))], formula: 'average speed = Σ (distance ÷ travel time) ÷ N',
        steps: e && e.d.speedKmh != null ? [`Example, ${e.when}: ${F.km(e.d.distM)} ÷ (${F.min(e.d.travelMin)} ÷ 60) = ${F.kmh(e.d.speedKmh)}`] : [], substitution: `${F.kmh(s.sumSpeed)} ÷ ${F.int(s.nDist)} = ${F.kmh(m.speed)}`, result: F.kmh(m.speed), check: check(s.sumSpeed / s.nDist, m.speed, F.kmh), note: [m.flowSpeed == null ? null : `Total distance ÷ total travel time gives ${F.kmh(m.flowSpeed)}. That figure weighs long and slow readings more; the average counts each reading once.`, noLength(s)].filter(Boolean).join(' ') || null };
    },
    'tt.flowSpeed'(c) {
      const { m, s } = subject(c);
      if (!s.nDist) return none(s.n ? NO_LENGTH : 'There is no valid reading in this selection.');
      return { inputs: [inp('Total distance', F.km(s.sumDistM)), inp('Total travel time of the same readings', F.min(s.sumTravelDist)), inp('Readings with a length', F.int(s.nDist))], formula: 'speed over the whole distance = Σ distance ÷ Σ travel time', steps: [`Travel time in hours: ${F.min(s.sumTravelDist)} ÷ 60 = ${nf(s.sumTravelDist / 60, 2)} h`], substitution: `${F.km(s.sumDistM)} ÷ (${F.min(s.sumTravelDist)} ÷ 60) = ${F.kmh(m.flowSpeed)}`, result: F.kmh(m.flowSpeed), check: check(s.sumDistM / 1000 / (s.sumTravelDist / 60), m.flowSpeed, F.kmh), note: noLength(s) };
    },
    'tt.congShare'(c) {
      const { m, s } = subject(c);
      if (!(s.knownM > 0)) return none('These readings have no congestion levels along the route.');
      return { inputs: [inp('Length with moderate, heavy or severe congestion, all readings', F.km(s.congM)), inp('Length where Mapbox knows the congestion, all readings', F.km(s.knownM)), inp('Readings with congestion levels', F.int(s.nCong))], formula: 'congested length = Σ length (moderate + heavy + severe) ÷ Σ length with a known level',
        steps: [`Known part of the routes: ${F.km(s.knownM)} ÷ ${F.km(s.lenM)} = ${F.share(m.congKnown)}`], substitution: `${F.km(s.congM)} ÷ ${F.km(s.knownM)} = ${F.share(m.congShare)}`, result: F.share(m.congShare), check: check(s.congM / s.knownM, m.congShare, F.share), note: 'Lengths are added over all readings, so one road section counts once per reading. Length with an unknown level is left out and never counted as free.' };
    },
    'tt.coverage'(c) {
      const { m } = subject(c);
      if (!m.expected) return none('No reading was expected in this selection.');
      const f = m.failed || 0, ms = m.expected - m.n - f;
      return { inputs: [inp('Valid readings', F.int(m.n)), inp('Failed readings', F.int(f)), inp('Readings of missed or skipped rounds', F.int(ms))], formula: 'coverage = valid readings ÷ expected readings', steps: [`Expected: ${F.int(m.n)} + ${F.int(f)} + ${F.int(ms)} = ${F.int(m.expected)}`], substitution: `${F.int(m.n)} ÷ ${F.int(m.expected)} = ${F.share(m.coverage)}`, result: F.share(m.coverage), check: check(m.n / m.expected, m.coverage, F.share), note: 'Expected are the rounds the captures planned in this selection. Times for which nothing was planned do not count as missing.' };
    },
    'tt.consistent'(c) {
      const st = c.r.meta.settings, l = items(c).filter(i => i.enough), t = c.r.totals;
      if (!l.length) return none(`No subpath has the ${F.int(st.minReadings)} readings with a typical time that a judgement needs.`);
      const line = i => `${label(i)}: ${F.int(i.nSlow)} of ${F.int(i.nTyp)} readings = ${F.share(i.slowShare)}${i.consistent ? ', counts' : ''}`;
      const o = { inputs: [inp('A reading is slow from', `${st.slowPct}% over the typical time`), inp('A subpath counts from', `${st.consistentPct}% slow readings`), inp('Readings needed', `${F.int(st.minReadings)} with a typical time`)], formula: 'share of slow readings = readings at or above the limit ÷ readings with a typical time', steps: l.slice().sort((a, b) => b.slowShare - a.slowShare).slice(0, 12).map(line).concat(l.length > 12 ? [`… and ${l.length - 12} more subpaths, listed in the table`] : []) };
      if (c.item) return Object.assign(o, { substitution: `${F.share(c.item.slowShare)} ${c.item.consistent ? 'reaches' : 'is below'} ${st.consistentPct}%`, result: c.item.consistent ? 'consistently slow' : 'not consistently slow' });
      return Object.assign(o, { substitution: `${F.int(l.filter(i => i.consistent).length)} of ${F.int(l.length)} subpaths reach ${st.consistentPct}%: ${F.km(t.consistentM)} of ${F.km(t.judgedM)} = ${F.share(t.judgedM ? t.consistentM / t.judgedM : null)} of the length`, result: `${F.int(t.consistent)} of ${F.int(t.judged)}`, check: check(l.filter(i => i.consistent).length, t.consistent, F.int), note: 'Both limits are settings of this project, not a standard. Overlapping subpaths count with their full length each.' });
    },
    'tt.slowShare': needItem((c, i) => (i.nTyp ? { inputs: [inp('Slow readings', `${F.int(i.nSlow)} at least ${c.r.meta.settings.slowPct}% over the typical time`), inp('Readings with a typical time', F.int(i.nTyp))], formula: 'share of slow readings = slow readings ÷ readings with a typical time', steps: [], substitution: `${F.int(i.nSlow)} ÷ ${F.int(i.nTyp)} = ${F.share(i.slowShare)}`, result: F.share(i.slowShare), check: check(i.nSlow / i.nTyp, i.slowShare, F.share), note: i.enough ? null : `Fewer than ${F.int(c.r.meta.settings.minReadings)} readings: too few to judge this subpath.` } : none('Mapbox returned no typical time for this subpath.'))),
    'tt.median': needItem((c, i) => rank(c, i, 0.5, i.median, 'median')),
    'tt.range': needItem((c, i) => {
      if (!i.n) return none('There is no valid reading in this selection.');
      const l = c.series ? c.series.filter(x => x.travelMin != null) : null, by = (f, v) => l && l.find(x => Math.abs(x.travelMin - f) < 1e-9) && l.filter(x => Math.abs(x.travelMin - f) < 1e-9).map(x => `${SCH.toDMY(x.date)} ${x.hhmm}`).slice(0, 3).join(', '), lo = by(i.min), hi = by(i.max);
      return { inputs: [inp('Valid readings', F.int(i.n)), inp('Shortest reading', `${F.min(i.min)}${lo ? ` (${lo})` : ''}`), inp('Longest reading', `${F.min(i.max)}${hi ? ` (${hi})` : ''}`)], formula: 'shortest = smallest travel time, longest = largest travel time of the valid readings', steps: [], substitution: `Difference: ${F.min(i.max)} − ${F.min(i.min)} = ${F.min(i.max - i.min)}`, result: `${F.min(i.min)} and ${F.min(i.max)}`, check: l && l.length === i.n ? check(Math.max(...l.map(x => x.travelMin)) - Math.min(...l.map(x => x.travelMin)), i.max - i.min, F.min) : null };
    }),
    'tt.p95': needItem((c, i) => (i.p95 == null ? none(`The 95th percentile needs ${F.int(c.r.meta.settings.p95Min)} valid readings; this subpath has ${F.int(i.n)}.`) : rank(c, i, 0.95, i.p95, '95th percentile'))),
    'tt.sd': needItem((c, i) => {
      if (i.sd == null) return none('A spread needs at least two valid readings.');
      const v = values(c), q = v && v.reduce((a, x) => a + (x - i.travel) ** 2, 0);
      return { inputs: [inp('Average travel time (x̄)', F.min(i.travel)), inp('Valid readings (N)', F.int(i.n))], formula: 's = √( Σ (x − x̄)² ÷ (N − 1) )', steps: v ? [`Sum of the squared differences: ${nf(q, 2)} min²`] : [], substitution: v ? `√( ${nf(q, 2)} ÷ ${F.int(i.n - 1)} ) = ${F.min(i.sd)}` : `= ${F.min(i.sd)}`, result: F.min(i.sd), check: v ? check(Math.sqrt(q / (i.n - 1)), i.sd, F.min) : null };
    }),
    'tt.buffer': needItem((c, i) => (i.buffer == null ? none(`The buffer index needs the 95th percentile, which needs ${F.int(c.r.meta.settings.p95Min)} valid readings; this subpath has ${F.int(i.n)}.`) : { inputs: [inp('95th percentile', F.min(i.p95)), inp('Average travel time', F.min(i.travel))], formula: 'buffer index = (95th percentile − average) ÷ average', steps: [`Extra time to plan: ${F.min(i.p95)} − ${F.min(i.travel)} = ${F.min(i.p95 - i.travel)}`], substitution: `${F.min(i.p95 - i.travel)} ÷ ${F.min(i.travel)} = ${F.share(i.buffer)}`, result: F.share(i.buffer), check: check((i.p95 - i.travel) / i.travel, i.buffer, F.share) })),
    'tt.refTime': needItem((c, i) => { const st = c.r.meta.settings; return i.refTime == null ? none(`The low-traffic reference needs ${F.int(st.refMin)} valid readings between ${st.refFrom} and ${st.refTo}; this subpath has ${F.int(i.refN)}. Include these hours in a capture, or change the hours in the settings.`) : { inputs: [inp('Readings used', `${F.int(i.refN)} valid readings between ${st.refFrom} and ${st.refTo}, of every stored day`)], formula: 'reference time = median of the travel times in the low-traffic hours', steps: [], substitution: `median of ${pl(i.refN, 'travel time')} = ${F.min(i.refTime)}`, result: F.min(i.refTime), note: 'An estimate that stands in for a free-flow time, because Mapbox returns none. Traffic and signals at night are part of it.' }; }),
    'tt.tti': needItem((c, i) => (i.tti == null ? B['tt.refTime'](c).available === false ? B['tt.refTime'](c) : none('There is no valid reading in this selection.') : { inputs: [inp('Average travel time', F.min(i.travel)), inp('Low-traffic reference time (estimated)', F.min(i.refTime))], formula: 'Travel Time Index = average travel time ÷ reference time', steps: [`Reference time: median of ${pl(i.refN, 'valid reading')} between ${c.r.meta.settings.refFrom} and ${c.r.meta.settings.refTo}`], substitution: `${F.min(i.travel)} ÷ ${F.min(i.refTime)} = ${F.x(i.tti)}`, result: F.x(i.tti), check: check(i.travel / i.refTime, i.tti, F.x), note: `A trip took ${nf(i.tti, 2)} times as long as in the low-traffic hours. Estimated, because the reference is estimated.` })),
    'tt.pti': needItem((c, i) => (i.pti == null ? (i.refTime == null ? B['tt.refTime'](c) : B['tt.p95'](c)) : { inputs: [inp('95th percentile', F.min(i.p95)), inp('Low-traffic reference time (estimated)', F.min(i.refTime))], formula: 'planning time index = 95th percentile ÷ reference time', steps: [], substitution: `${F.min(i.p95)} ÷ ${F.min(i.refTime)} = ${F.x(i.pti)}`, result: F.x(i.pti), check: check(i.p95 / i.refTime, i.pti, F.x), note: 'Estimated, because the reference is estimated.' })),
    'tt.deviation': needItem((c, i) => {
      if (i.refLengthM == null) return none('This subpath has no reference length in your table, so there is nothing to compare with.');
      if (i.deviation == null) return none('There is no valid reading in this selection.');
      const e = example(c), ch = i.checks;
      return { inputs: [inp('Reference length (your table)', F.km(i.refLengthM)), inp('Length returned by Mapbox', `${F.km(i.distM)} on average over ${pl(i.sums.nDist, 'reading')}`)], formula: 'deviation = 100 × (Mapbox length − reference length) ÷ reference length, averaged over the readings', steps: e ? [`Example, ${e.when}: 100 × (${F.km(e.d.distM)} − ${F.km(i.refLengthM)}) ÷ ${F.km(i.refLengthM)} = ${F.dpct(e.d.deviationPct)}`] : [], substitution: `average of ${pl(i.n, 'deviation')} = ${F.dpct(i.deviation)}`, result: F.dpct(i.deviation), check: check(100 * (i.distM - i.refLengthM) / i.refLengthM, i.deviation, F.dpct), note: `Within 5%: ${F.int(ch.WITHIN_5_PERCENT)} · 5 to 10%: ${F.int(ch.REVIEW)} · over 10%: ${F.int(ch.MISMATCH)}. A matching length does not prove that the route is the same.` };
    }),
    'tt.mainRoute': needItem((c, i) => (i.mainRouteShare == null ? none('No route line is stored for these readings.') : { inputs: [inp('Different route lines returned', F.int(i.routesSeen)), inp('Readings on the most frequent line', F.share(i.mainRouteShare))], formula: 'share of the main route = readings with the most frequent line ÷ readings with a line', steps: [], substitution: `= ${F.share(i.mainRouteShare)}`, result: F.share(i.mainRouteShare), note: i.routesSeen > 1 ? 'Mapbox chose another route in some readings. Their times and lengths belong to that other route.' : 'Every reading followed the same route.' })),
    'tt.trip'(c) {
      const t = c.trip; if (!t) return none('Choose a trip in the table of routes.');
      if (t.overlap) return none(`The subpaths ${t.overlap.a} and ${t.overlap.b} share ${F.int(t.overlap.m)} m of road, so adding them would count this part twice.`);
      return Object.assign(B['tt.travelTime'](c), { note: `Only rounds with a valid reading of all ${F.int(t.ids.length)} subpaths are added up (${pl(t.n, 'round')}); ${pl(t.partial, 'incomplete round')} ${t.partial === 1 ? 'is' : 'are'} left out.` });
    },
    'tt.compare'(c) {
      const k = c.r.compare || (c.r.auto && c.r.auto.compare); if (!k) return none('Choose a comparison period first.');
      if (!k.pairs) return none('The two periods have no reading of the same subpath at the same time of day.');
      return { inputs: [inp('Matched pairs', `${F.int(k.pairs)} combinations of subpath and time of day with readings in both periods`), inp(`Average in A (${c.r.compare || !c.r.auto.a ? 'this selection' : dates(c.r.auto.a)})`, F.min(k.a.travel)), inp(`Average in B (${dates(k.q)})`, F.min(k.b.travel))], formula: 'difference = average of the pairs in A − average of the pairs in B', steps: [`Not used: ${F.int(k.pairsA - k.pairs)} combinations only in A, ${F.int(k.pairsB - k.pairs)} only in B`], substitution: `${F.min(k.a.travel)} − ${F.min(k.b.travel)} = ${F.dmin(k.diff.travel)}`, result: `${F.dmin(k.diff.travel)} (${F.dpct(k.diff.travelPct)})`, check: check(k.a.travel - k.b.travel, k.diff.travel, F.dmin), note: 'Several readings of a pair are averaged first, so that each pair counts once. The averages can differ from the key figures, which use every reading.' };
    },
  };
  // Charts and tables: written out for the row with the largest delay, from the sums the analysis keeps for it.
  const topOf = l => l.reduce((a, x) => (!x || !x.sums || !x.sums.n ? a : !a || (x.delayPct != null && (a.delayPct == null || x.delayPct > a.delayPct)) ? x : a), null);
  function chart(id, rows, name, one, note) {
    return c => {
      const l = rows(c.r), x = topOf(l); if (!x) return none('There is no valid reading in this selection.');
      const g = { r: c.r, group: { row: x, sums: x.sums } }, o = B[x.sums.nTyp ? id : 'tt.travelTime'](g), t = id === 'tt.travelTime' && x.sums.nTyp ? B['tt.typical'](g) : null;
      return Object.assign(o, { scope: `${name(x)}${l.length > 1 && x.delayPct != null ? `, the ${one} with the largest delay` : ''}`, steps: t ? [`Typical time in the same way: ${t.substitution}`] : o.steps, note });
    };
  }
  Object.assign(B, {
    'tt.byTime': chart('tt.travelTime', r => r.hours, h => h.label, 'time of day', 'Each point is calculated like this from the readings of its time of day. A time without a reading has no point.'),
    'tt.byDay': chart('tt.delayPct', r => r.days, d => SCH.toDMY(d.date), 'day', 'Each column is calculated like this from the readings of its day.'),
    'tt.overTime': chart('tt.travelTime', r => r.slots.filter(s => s.sums), s => `Round of ${SCH.toDMY(s.date)} ${s.hhmm}`, 'complete round', 'Each point is calculated like this from the readings of its round.'),
    'tt.routes': chart('tt.delayPct', r => r.routes, x => `Route ${x.route}`, 'route', 'Each route is calculated like this from all readings of its subpaths.'),
    'tt.heat'(c) {
      const k = c.r.heat.top; if (!k) return none('No field of this table has a reading with a typical time.');
      return Object.assign(B['tt.delayPct']({ r: c.r, group: { row: k, sums: k.sums } }), { scope: `${label(c.r.items.find(i => i.id === k.id))} at ${c.r.hours[k.bin].label}, the field with the largest delay`, note: 'Each field is calculated like this from the readings of one subpath at one time of day. A field without a reading stays empty.' });
    },
    'tt.ranking': () => none('Each column has its own explanation: use the ⓘ in its heading. The table is sorted by the column you click.'),
    'tt.map': () => none('The colour of a line is the class of the figure chosen above the map. The classes are in the legend, the value of each subpath is in the table; its calculation opens with the ⓘ beside the value.'),
    'tt.records': () => none('Nothing is calculated for this list: it shows the readings as they are stored. Click one to see how its travel time, delay and speed follow from the values of Mapbox.'),
  });
  const values = c => (c.series && c.item ? c.series.filter(x => x.travelMin != null).map(x => x.travelMin) : null);
  // A value from the sorted readings, with the neighbours it lies between when the readings are at hand.
  function rank(c, i, p, v, name) {
    const a = values(c), out = { inputs: [inp('Valid readings (N)', F.int(i.n)), inp('Shortest and longest', `${F.min(i.min)} and ${F.min(i.max)}`)], formula: `position h = (N − 1) × ${p}; value = x⌊h⌋ + (h − ⌊h⌋) × (x⌊h⌋₊₁ − x⌊h⌋), readings sorted by travel time`, steps: [], substitution: `${name} of ${pl(i.n, 'reading')} = ${F.min(v)}`, result: F.min(v) };
    if (!a || a.length !== i.n) return out;
    a.sort((x, y) => x - y);
    const h = (a.length - 1) * p, k = Math.floor(h), n = Math.min(a.length - 1, k + 1);
    out.steps.push(`h = (${F.int(i.n)} − 1) × ${p} = ${nf(h, 2)}: between reading ${F.int(k + 1)} (${F.min(a[k])}) and reading ${F.int(n + 1)} (${F.min(a[n])})`);
    out.substitution = `${nf(a[k], 2)} + ${nf(h - k, 2)} × (${nf(a[n], 2)} − ${nf(a[k], 2)}) = ${F.min(v)}`;
    out.check = check(a[k] + (h - k) * (a[n] - a[k]), v, F.min);
    return out;
  }
  function breakdown(id, c) {
    if (!c || !c.r || !B[id]) return null;
    const o = B[id](c);
    return o.available === false ? o : Object.assign({ available: true, scope: c.group ? c.group.name : `${subject(c).name}, ${period(c.r)}` }, o);
  }

  // ------------------------------------------------------------------ what a value means
  const slower = p => (Math.abs(p) < 0.05 ? 'as long as typical' : `${F.pct(Math.abs(p))} ${p > 0 ? 'longer' : 'shorter'} than typical`);
  const V = {
    'tt.travelTime': (c, m) => (c.item || c.trip ? `The trip took ${F.min(m.travel)} on average, between ${F.min(m.min)} and ${F.min(m.max)}.` : `A trip over ${c.r.totals.subpaths === 1 ? 'the subpath' : `one of the ${pl(c.r.totals.subpaths, 'subpath')}`} took ${F.min(m.travel)} on average.`),
    'tt.typical': (c, m) => (isN(m.typical) ? `Mapbox expects ${F.min(m.typical)} under typical conditions.` : null),
    'tt.delay': (c, m) => (isN(m.delay) ? (Math.abs(m.delay) < 0.005 ? 'The trips took as long as typical.' : `Each trip took ${F.min(Math.abs(m.delay))} ${m.delay > 0 ? 'longer' : 'less'} than typical on average.`) : null),
    'tt.delayPct': (c, m) => (isN(m.delayPct) ? `The trips took ${slower(m.delayPct)}.` : null),
    'tt.ratio': (c, m) => (isN(m.ratio) ? `The trips took ${F.x(m.ratio)} times the typical time.` : null),
    'tt.speed': (c, m) => (isN(m.speed) ? `The average of all readings is ${F.kmh(m.speed)}, stops included.` : null),
    'tt.flowSpeed': (c, m) => (isN(m.flowSpeed) ? `Over the whole distance the speed was ${F.kmh(m.flowSpeed)}.` : null),
    'tt.congShare': (c, m) => (isN(m.congShare) ? `${F.share(m.congShare)} of the length with a known level was moderately to severely congested.` : null),
    'tt.coverage': (c, m) => (isN(m.coverage) ? `${F.int(m.expected - m.n)} of ${F.int(m.expected)} expected readings are missing.` : null),
    'tt.consistent': (c, m) => (c.item ? null : m.judged ? `${m.consistent ? `${F.int(m.consistent)} of ${pl(m.judged, 'subpath')}` : 'No subpath'} ${m.consistent > 1 ? 'were' : 'was'} at least ${c.r.meta.settings.slowPct}% slower than typical in at least ${c.r.meta.settings.consistentPct}% of the readings.` : 'No subpath has enough readings yet.'),
    'tt.slowShare': (c, m) => (c.item && isN(m.slowShare) ? `${F.int(m.nSlow)} of ${F.int(m.nTyp)} readings were at least ${c.r.meta.settings.slowPct}% over the typical time.` : null),
    'tt.p95': (c, m) => (c.item && isN(m.p95) ? `95 of 100 readings took at most ${F.min(m.p95)}.` : null),
    'tt.distance': (c, m) => (isN(m.distM) ? `The route of Mapbox is ${F.km(m.distM)} long${c.item || c.trip ? '' : ' on average'}.` : null),
    'tt.range': (c, m) => (c.item && isN(m.min) ? `The fastest reading took ${F.min(m.min)}, the slowest ${F.min(m.max)}.` : null),
    'tt.median': (c, m) => (c.item && isN(m.median) ? `Half of the readings took at most ${F.min(m.median)}.` : null),
    'tt.buffer': (c, m) => (c.item && isN(m.buffer) ? `To arrive on time in 95 of 100 cases, plan ${F.share(m.buffer)} more than the average.` : null),
    'tt.tti': (c, m) => (c.item && isN(m.tti) ? `A trip took ${F.x(m.tti)} times as long as in the low-traffic hours (estimate).` : null),
    'tt.pti': (c, m) => (c.item && isN(m.pti) ? `To arrive on time in 95 of 100 cases, plan ${F.x(m.pti)} times the low-traffic time (estimate).` : null),
    'tt.refTime': (c, m) => (c.item && isN(m.refTime) ? `In the low-traffic hours half of the trips took at most ${F.min(m.refTime)}.` : null),
    'tt.deviation': (c, m) => (c.item && isN(m.deviation) ? `The routes of Mapbox are ${F.pct(Math.abs(m.deviation))} ${m.deviation >= 0 ? 'longer' : 'shorter'} than your reference length on average.` : null),
  };
  function valueSentence(id, c) { if (!c || !c.r) return null; if (!V[id]) { const k = Object.keys(CHART).find(x => CHART[x] === id); return k ? chartNote(k, c.r) : null; } const m = subject(c).m, s = m && (m.n || id === 'tt.coverage') ? V[id](c, m) : null; const of = c.group ? c.group.name : c.named ? label(c.item) : null; return s && of ? `${of}: ${s.replace(/^[A-Z](?!apbox)/, x => x.toLowerCase())}` : s; }

  // ------------------------------------------------------------------ findings of a selection
  // Rule-based; each finding has its evidence.
  function summary(r) {
    const t = r.totals, st = r.meta.settings, out = [], add = (kind, text, metric, evidence) => out.push({ kind, text, metric, evidence });
    if (!t.n) return out;
    const typ = r.items.filter(i => i.nTyp > 0);
    add('extent', `${period(r).replace(/^./, x => x.toUpperCase())}, Argus has ${pl(t.n, 'valid reading')} of ${pl(t.subpaths, 'subpath')} with ${F.km(t.lengthM)} of route in total.`, 'tt.coverage', `${pl(r.meta.rounds, 'round')} on ${pl(r.meta.days, 'day')}; coverage ${F.share(t.coverage)}`);
    if (t.nTyp) add('level', `A trip took ${F.min(t.travel)} on average. That is ${noDiff(t.delay, t.delayPct) ? '' : `${F.min(Math.abs(t.delay))} or `}${slower(t.delayPct)} (${F.min(t.typical)}).`, 'tt.delay', `${F.int(t.nTyp)} readings with a typical time`);
    else add('level', `A trip took ${F.min(t.travel)} on average. These readings have no typical time, so no delay can be given.`, 'tt.travelTime', `${F.int(t.n)} readings`);
    if (t.worst && t.best && t.worst.tod !== t.best.tod) add('when', `The largest delay was at ${t.worst.label}: ${F.dpct(t.worst.delayPct)} against the typical time. The smallest was at ${t.best.label}: ${F.dpct(t.best.delayPct)}.`, 'tt.byTime', `${F.int(t.worst.nTyp)} and ${F.int(t.best.nTyp)} readings`);
    if (typ.length > 1) {
      const w = typ.filter(i => i.enough).sort((a, b) => b.delayPct - a.delayPct)[0];
      if (w && w.delayPct > 0) add('where', `${label(w)} had the largest delay in percent: ${F.dpct(w.delayPct)}, which is ${F.dmin(w.delay)} per trip.`, 'tt.ranking', `${F.int(w.nTyp)} readings`);
      const pos = typ.filter(i => i.sums.sumDelay > 0), tot = pos.reduce((a, i) => a + i.sums.sumDelay, 0), top = pos.slice().sort((a, b) => b.sums.sumDelay - a.sums.sumDelay)[0];
      if (top && pos.length > 1) add('where', `${label(top)} contributed most to the delay: ${F.share(top.sums.sumDelay / tot)} of the time lost on all delayed subpaths.`, 'tt.ranking', `${F.min(top.sums.sumDelay)} of ${F.min(tot)} over all readings`);
    }
    if (t.judged) add('where', t.consistent ? `${F.int(t.consistent)} of ${pl(t.judged, 'subpath')} (${F.km(t.consistentM)} of ${F.km(t.judgedM)}) ${t.consistent === 1 ? 'was' : 'were'} consistently slow: at least ${st.slowPct}% over typical in at least ${st.consistentPct}% of the readings.` : `No subpath was consistently slow, that is at least ${st.slowPct}% over typical in at least ${st.consistentPct}% of the readings.`, 'tt.consistent', `${pl(t.judged, 'subpath')} with at least ${F.int(st.minReadings)} readings`);
    if (t.sums.knownM > 0) add('extent', `On average ${F.km(t.sums.congM / r.meta.rounds)} of ${F.km(t.sums.knownM / r.meta.rounds)} per round was moderately to severely congested: ${F.share(t.congShare)} of the length with a known level.`, 'tt.congShare', `${F.int(t.sums.nCong)} readings with congestion levels`);
    const x = r.compare || (r.auto && r.auto.compare), on = c => (c.dateFrom === c.dateTo ? `on ${dates(c)}` : `from ${dates(c)}`);
    if (x && x.pairs) {
      const d = x.diff, a = r.compare || !r.auto.a ? 'in this selection' : on(r.auto.a), b = r.compare ? `in the comparison period (${dates(x.q)})` : r.auto.a ? on(x.q) : `in the days before (${dates(x.q)})`;
      add('change', noDiff(d.travel, d.travelPct) ? `Travel times ${a} were the same as ${b}.` : `Travel times ${a} were ${F.min(Math.abs(d.travel))} (${F.pct(Math.abs(d.travelPct))}) ${d.travel > 0 ? 'longer' : 'shorter'} than ${b}.`, 'tt.compare', `${pl(x.pairs, 'matched pair')} of subpath and time of day`);
    }
    // Limits of the data.
    const lim = (text, metric, ev) => out.push({ kind: 'limitation', text, metric, evidence: ev });
    const few = r.items.filter(i => !i.enough);
    if (few.length) lim(`${pl(few.length, 'subpath')} ${few.length === 1 ? 'has' : 'have'} fewer than ${F.int(st.minReadings)} readings with a typical time and ${few.length === 1 ? 'is' : 'are'} not judged.`, 'tt.consistent');
    const miss = t.expected - t.n;
    if (miss > 0) lim(`${F.int(miss)} of ${F.int(t.expected)} expected readings are missing: ${F.int(t.failed)} failed, ${F.int(miss - t.failed)} belong to missed or skipped rounds. Averages use only the valid ones.`, 'tt.coverage', r.quality.failedWhy.slice(0, 3).map(([w, n]) => `${TT.statusText(w)}: ${F.int(n)}`).join(' · ') || null);
    if (r.quality.noTraffic) lim(`${pl(r.quality.noTraffic, 'reading')} may be without live traffic: Mapbox gave no typical time for them, or a travel time equal to the typical one.`, 'tt.reading');
    if (r.quality.asked && !t.sums.nCong) lim('Mapbox gave no congestion level with any of these readings, so the congested length stays empty. Travel times and delays are not affected.', 'tt.congShare');
    if (r.quality.severalRoutes.length) lim(`Mapbox changed the route of ${pl(r.quality.severalRoutes.length, 'subpath')} during this period, so their readings do not all describe the same road.`, 'tt.mainRoute');
    if (r.meta.sources.simulated) lim(`${pl(r.meta.sources.simulated, 'reading')} come from a test server and are not real traffic.`, null);
    lim('Typical is not free flow: everyday congestion is part of Mapbox’s typical time. A small delay does not mean an empty road.', 'tt.typical');
    return out;
  }
  const dates = q => (!q || !q.dateFrom ? 'all days' : q.dateFrom === q.dateTo ? SCH.toDMY(q.dateFrom) : `${SCH.toDMY(q.dateFrom)} to ${SCH.toDMY(q.dateTo)}`);

  // ------------------------------------------------------------------ the sentence under a chart
  const NOTE = {
    hours(r) {
      const l = r.hours.filter(h => h.nTyp); if (l.length < 2) return null;
      const w = l.reduce((a, b) => (b.delay > a.delay ? b : a)), up = l.filter(h => h.delayPct >= 0.05).length;
      const few = l.filter(h => h.subpaths < Math.max(...l.map(x => x.subpaths)));
      return `The gap between the two lines is widest at ${w.label}: ${F.min(w.travel)} against ${F.min(w.typical)} typical (${F.dmin(w.delay)}). Travel time was above typical at ${F.int(up)} of ${F.int(l.length)} times of day.${few.length ? ` At ${pl(few.length, 'time')} of day not all subpaths have readings: compare the two lines there, not their height with other times.` : ''}`;
    },
    days(r) {
      const l = r.days.filter(d => d.nTyp); if (l.length < 2) return l.length ? 'Only one day in this selection, so no change over days can be seen.' : null;
      const w = l.reduce((a, b) => (b.delayPct > a.delayPct ? b : a)), b = l.reduce((a, x) => (x.delayPct < a.delayPct ? x : a)), n = l.map(d => d.n), uneven = Math.min(...n) < 0.7 * Math.max(...n);
      return `${SCH.toDMY(w.date)} had the largest delay (${F.dpct(w.delayPct)}), ${SCH.toDMY(b.date)} the smallest (${F.dpct(b.delayPct)}).${uneven ? ` The days have between ${F.int(Math.min(...n))} and ${F.int(Math.max(...n))} readings, so they do not cover the same times.` : ''}`;
    },
    heat(r) {
      let top = null, n = 0, cells = 0;
      r.heat.rows.forEach(x => x.cells.forEach((v, k) => { cells++; if (!v || v.delayPct == null) return; n++; if (!top || v.delayPct > top.v.delayPct) top = { v, k, id: x.id }; }));
      if (!top) return null;
      return `The darkest field is ${label(r.items.find(i => i.id === top.id))} at ${r.hours[top.k] ? r.hours[top.k].label : r.heat.bins[top.k].label}: ${F.dpct(top.v.delayPct)} from ${pl(top.v.n, 'reading')}.${cells > n ? ` ${F.int(cells - n)} of ${F.int(cells)} fields have no reading and stay empty.` : ''}`;
    },
    rounds(r) {
      const l = r.slots.filter(s => s.whole), part = r.slots.length - l.length; if (l.length < 2) return null;
      const w = l.reduce((a, b) => (b.delayPct > a.delayPct ? b : a));
      return w.delayPct == null ? null : `The round with the largest delay was ${SCH.toDMY(w.date)} ${w.hhmm}: ${F.min(w.travel)} against ${F.min(w.typical)} typical (${F.dpct(w.delayPct)}).${part ? ` ${pl(part, 'incomplete round')} ${part === 1 ? 'is' : 'are'} not drawn, because an average over fewer subpaths would jump. The table lists ${part === 1 ? 'it' : 'them'}.` : ''}`;
    },
    map(r, o = {}) {
      const l = r.items.filter(i => i.nTyp); if (!l.length || (o.measure && o.measure !== 'delayPct')) return null;
      const k = l.filter(i => i.delayPct >= 10).length;
      return `${F.int(k)} of ${pl(l.length, 'subpath')} took at least 10% longer than typical on average.`;
    },
    routes(r) {
      const t = r.routes.flatMap(x => x.trips), ov = r.routes.reduce((s, x) => s + x.overlaps.length, 0);
      if (!r.routes.length) return null;
      return `${pl(r.routes.length, 'route')}, ${t.length ? `${pl(t.length, 'chain')} of subpaths that follow each other` : 'without subpaths that follow each other, so no total trip time is given'}.${ov ? ` ${pl(ov, 'pair')} of subpaths ${ov === 1 ? 'shares' : 'share'} a stretch of road; such subpaths are not added up.` : ''}`;
    },
  };
  function chartNote(id, r, o) { return r && r.totals.n && NOTE[id] ? NOTE[id](r, o) : null; }

  return { F, noDiff, KPIS, CHART, METRICS: Object.keys(B), label, period, dates, breakdown, valueSentence, sumsOf, summary, chartNote, nf, signed: sg };
});
