'use strict';
/* Result interpretation (ARG-019). Rule-based, plain-language readings of the dashboard payload
   (modules/dashboard/lib/dashboard.build output): the "Understanding your results" findings at the top of the Dashboard, and the
   one-line "What this chart tells you" note under each chart.

   Every statement is built only from figures already in the payload and carries the evidence behind it. It never
   invents a cause for congestion and never calls a value good, bad, high or low (no threshold or baseline is
   defined in Argus). Shared by the renderer (window.ArgusInterpret) and the tests (UMD). Pure: no I/O, no DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusInterpret = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const isNum = v => v != null && Number.isFinite(+v);
  // One formatter for each number of decimals: making a new one for every figure takes most of the time of a large screen.
  const nfs = [], fixed = (v, d) => (nfs[d] || (nfs[d] = new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }))).format(v);
  const nf = (v, d) => { if (!isNum(v)) return '–'; const dp = d != null ? d : Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2; return fixed(+v, dp); };
  const pct = (v, d = 0) => (isNum(v) ? (v * 100).toFixed(d) + '%' : '–');
  const dmy = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d || '–');
  const hhmm = s => (s ? (s.includes(':') ? s.slice(0, 5) : `${s.slice(0, 2)}:${s.slice(2, 4)}`) : '–');
  const hourLabel = h => (isNum(h) ? `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59` : '–');
  const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dowOf = d => DOW[new Date(d + 'T12:00:00Z').getUTCDay()];

  // One finding: { kind, metric?, text, evidence }. kind groups them for the UI and marks limitations.
  const f = (kind, text, evidence, metric) => ({ kind, text, evidence: evidence || '', metric: metric || null });

  // summary(d): the "Understanding your results" findings, most useful first, limitations last.
  function summary(d) {
    if (!d || !d.frames) return [];
    const out = [];
    const seen = d.frames.filter(x => !x.noData && x.trafficPx !== 0), n = seen.length;
    const km = !!(d.meta && d.meta.usesCongKm);
    if (!n && d.frames.length) {
      out.push(f('note', 'No traffic colour was seen in any snapshot of this selection, so nothing can be said about congestion. This is missing data, not free flow.', 'Open the Snapshots screen to see the captured images, or capture again.'));
      return out;
    }
    if (!n) {
      out.push(f('note', 'There are no snapshots in the current selection, so nothing can be summarised yet.', 'Widen the days, time window or weekdays in the filter bar, or capture more snapshots.'));
      return out;
    }

    // Overall extent of congestion in this selection.
    if (km && d.kpis.meanCongKm && isNum(d.kpis.meanCongKm.value)) {
      out.push(f('extent', n === 1 ? `In the one snapshot of this selection, about ${nf(d.kpis.meanCongKm.value)} km of road was coloured slow or worse.`
        : `Across the ${n} snapshots in this selection, about ${nf(d.kpis.meanCongKm.value)} km of road was coloured slow or worse at any one time, on average.`,
        `Mean congested road length over ${n} snapshot${n === 1 ? '' : 's'}.`, 'kpi.meanCongKm'));
    } else if (d.kpis.meanCi && isNum(d.kpis.meanCi.value)) {
      out.push(f('extent', `The average congestion index over this selection is ${nf(d.kpis.meanCi.value, 2)} on a 0–3 scale. Congested road length appears once the road network is downloaded.`,
        `Mean congestion index over ${n} snapshot${n === 1 ? '' : 's'}.`, 'kpi.meanCi'));
    }

    // When congestion was highest: worst single snapshot and peak hour.
    // One snapshot, or snapshots of a single hour, cannot show when congestion peaks: say so instead of naming a peak.
    const hoursSeen = new Set(seen.filter(x => x.hhmm).map(x => String(x.hhmm).slice(0, 2))).size;
    if (n === 1) {
      const x = seen[0];
      out.push(f('when', `This is one moment: ${hhmm(x.hhmm)} on ${dmy(x.date)} (${dowOf(x.date)}). More snapshots are needed to see when and where congestion returns.`,
        'The selection has a single snapshot.'));
    } else if (d.worst && isNum(d.worst.congKm)) {
      out.push(f('when', `Congestion was highest in a single snapshot at ${hhmm(d.worst.hhmm)} on ${dmy(d.worst.date)} (${dowOf(d.worst.date)}), with ${nf(d.worst.congKm, 1)} km congested.`,
        'Snapshot with the greatest congested road length in the selection.', 'kpi.meanCongKm'));
    }
    const ph = d.kpis.peakHour;
    if (n > 1 && hoursSeen === 1) {
      out.push(f('when', `All snapshots are from ${hourLabel(+String(seen[0].hhmm).slice(0, 2))}, so this selection cannot show which hour is the peak.`, 'Only one hour of the day has snapshots.', 'kpi.peakHour'));
    } else if (n > 1 && ph && isNum(ph.value)) {
      out.push(f('when', `By hour of day, the mean congested road length was highest at ${hourLabel(ph.value)}.`,
        (d.peakMinFrames === 1 ? 'Any hour with a snapshot counts here, because the selection has fewer than 12 snapshots.' : 'Hour with the highest mean congested length, among hours with at least 2 snapshots.'), 'kpi.peakHour'));
    }
    // Which day stood out.
    if (d.daily && d.daily.length > 1) {
      const vals = d.daily.filter(x => isNum(km ? x.meanCongKm : x.meanCi));
      if (vals.length > 1) {
        const key = km ? 'meanCongKm' : 'meanCi';
        const hi = vals.reduce((a, b) => (b[key] > a[key] ? b : a));
        const lo = vals.reduce((a, b) => (b[key] < a[key] ? b : a));
        out.push(f('when', `Day by day, ${dowOf(hi.date)} ${dmy(hi.date)} had the most congestion and ${dowOf(lo.date)} ${dmy(lo.date)} the least.`,
          km ? `Mean congested length ${nf(hi.meanCongKm, 1)} km vs ${nf(lo.meanCongKm, 1)} km.` : `Mean index ${nf(hi.meanCi, 2)} vs ${nf(lo.meanCi, 2)}.`, 'daily.meanCongKm'));
      }
    }

    // Where: worst ward, recurring links, worst road class. Only with the road network.
    if (d.links) {
      const wards = (d.wards || []).filter(w => isNum(w.wci));
      if (wards.length) {
        const top = wards.reduce((a, b) => (b.wci > a.wci ? b : a));
        out.push(f('where', `Of the ${wards.length} ward${wards.length === 1 ? '' : 's'} with enough data, ${top.name || top.ward_id} had the highest ward congestion index (${nf(top.wci, 1)} out of 100).`,
          `${pct(top.pctCongested)} of its observed road length congested over ${top.valid} valid snapshot${top.valid === 1 ? '' : 's'}.`, 'ward.wci'));
      }
      const t = d.links.totals;
      // No ranked link yet: nothing is known about recurrence, so nothing is said about it.
      if (t && isNum(t.linksRecurring) && t.linksRanked > 0) {
        out.push(f('where', t.linksRecurring > 0
          ? `${nf(t.linksRecurring, 0)} of the ${nf(t.linksRanked, 0)} ranked road link${t.linksRanked === 1 ? ' was' : 's were'} congested in at least half of ${t.linksRanked === 1 ? 'its' : 'their'} valid observations: congestion there recurs rather than being one-off.`
          : `None of the ${nf(t.linksRanked, 0)} ranked road link${t.linksRanked === 1 ? '' : 's'} was congested in half or more of its valid observations.`,
          'A ranked link needs enough valid observations; recurring means congestion frequency ≥ 0.5.', 'kpi.recurringLinks'));
      }
      if (d.topLinks && d.topLinks.length) {
        const l = d.topLinks[0];
        out.push(f('where', `The most frequently congested link was ${l.name}, congested in ${pct(l.freq)} of its valid observations.`,
          'Top of the "most frequently congested links" table.', 'link.freq'));
      }
      const cls = (d.byClass || []).filter(c => isNum(c.meanCong) && !c.small);
      if (cls.length) {
        const top = cls.reduce((a, b) => (b.meanCong > a.meanCong ? b : a));
        out.push(f('where', `Among road classes with enough observed length, ${String(top.functional).toLowerCase()} roads showed the greatest congested share (${pct(top.meanCong, 1)} of their observed length, on average).`,
          `Length-weighted over ${nf(top.analysedKm, 1)} km on ${top.links} link${top.links === 1 ? '' : 's'}.`, 'byClass.meanCong'));
      }
    }

    // What to look at next.
    const next = investigate(d);
    if (next.length) out.push(f('next', 'What to investigate next: ' + next.join('; ') + '.', 'Based on the figures above.'));

    // Limitations of the data behind these results.
    for (const lim of limitations(d)) out.push(lim);
    return out;
  }

  function investigate(d) {
    const tips = [];
    if (d.worst && isNum(d.worst.congKm)) tips.push(`open the ${hhmm(d.worst.hhmm)} snapshot of ${dmy(d.worst.date)} to see where the congestion was`);
    if (d.links && d.topLinks && d.topLinks.length) tips.push('inspect the most frequently congested links to see when and where they recur');
    if (d.links && (d.wards || []).some(w => isNum(w.wci))) tips.push('open the highest-ranked ward for its hourly and weekday profile');
    else if (!d.links) tips.push('download the road network to get ward, link and road-length results');
    return tips.slice(0, 3);
  }

  // Limitations drawn from the data quality fields: never presented as free-flow, never hidden.
  function limitations(d) {
    const out = [];
    const q = d.quality || {};
    const days = (d.meta && d.meta.days) || 0;
    if (!d.links) out.push(f('limitation', 'Ward, link and road-length figures are not available yet because the road network of this project is not downloaded.', 'Download it on the Capture screen, under Context data.'));
    if (days && days < 3) out.push(f('limitation', `This selection covers only ${days} day${days === 1 ? '' : 's'}. At least three weekdays and one weekend day are suggested before reading anything as a recurring pattern.`, 'Collection spans a short period.'));
    if (isNum(q.completeness) && q.completeness < 0.9995) out.push(f('limitation', `On the days with snapshots, about ${pct(q.completeness, q.completeness > 0.99 ? 1 : 0)} of the planned snapshots were taken, so some time slots are not represented.`, 'Mean of the daily shares. Days without any snapshot are not part of it.'));
    if (isNum(q.framesWithMissingTiles) && q.framesWithMissingTiles > 0) out.push(f('limitation', `${q.framesWithMissingTiles} snapshot${q.framesWithMissingTiles === 1 ? '' : 's'} had some map tiles missing at capture time; those areas are treated as no data, not as free-flowing.`, `${nf(q.missingTiles, 0)} missing tile${q.missingTiles === 1 ? '' : 's'} in total.`));
    const blank = (d.frames || []).filter(x => x.trafficPx === 0), one = blank.length === 1;
    if (blank.length) out.push(f('limitation', `${blank.length} of the ${d.frames.length} snapshots show${one ? 's' : ''} no traffic colour at all. That is missing data, not free flow, so ${one ? 'it is' : 'they are'} left out of every figure on this page.`,
      `${blank.slice(0, 4).map(x => `${hhmm(x.hhmm)} on ${dmy(x.date)}`).join(', ')}${blank.length > 4 ? ` and ${blank.length - 4} more` : ''}.`));
    if (isNum(q.simulated) && q.simulated > 0) out.push(f('limitation', `${q.simulated} snapshot${q.simulated === 1 ? '' : 's'} in this selection use simulated tiles (from the development simulator), not real traffic.`, 'Simulated snapshots are flagged in the payload.'));
    out.push(f('limitation', 'Map colours are categories drawn by the traffic provider, not measured speeds, volumes or travel times. Roads with no colour are missing data, never counted as free flow.', 'Applies to every figure on this page.'));
    return out;
  }

  // chartNote(id, d): the one-line "What this chart tells you" under a chart, from the data, or null.
  function chartNote(id, d) {
    if (!d || !d.frames || !d.frames.length) return null;
    const km = !!(d.meta && d.meta.usesCongKm);
    switch (id) {
      case 'time': {
        const fr = d.frames.slice().sort((a, b) => (a.date + a.hhmm < b.date + b.hhmm ? -1 : 1));
        const key = km ? 'congKm' : 'ci';
        const vals = fr.filter(x => isNum(x[key]) && x.trafficPx !== 0);
        if (vals.length < 2) return null;
        const hi = vals.reduce((a, b) => (b[key] > a[key] ? b : a));
        const unit = km ? `${nf(hi.congKm, 1)} km congested` : `index ${nf(hi.ci, 2)}`;
        return `Each point is one snapshot in time order (days shown side by side). The highest point was at ${hhmm(hi.hhmm)} on ${dmy(hi.date)} (${unit}).`;
      }
      case 'hourly': {
        const hrs = (d.hourly || []).filter(h => isNum(km ? h.meanCongKm : h.meanCi));
        if (!hrs.length) return null;
        const top = hrs.reduce((a, b) => ((km ? b.meanCongKm : b.meanCi) > (km ? a.meanCongKm : a.meanCi) ? b : a));
        const kpiHour = d.kpis && d.kpis.peakHour ? d.kpis.peakHour.value : null;
        const thin = top.frames === 1 ? (km && isNum(kpiHour) && +kpiHour !== top.hour ? ' It rests on a single snapshot, so the Peak hour figure leaves it out.' : ' It rests on a single snapshot.') : '';
        return `This averages every snapshot by its hour of day. The highest bar is ${hourLabel(top.hour)} (${km ? nf(top.meanCongKm, 1) + ' km mean' : 'mean index ' + nf(top.meanCi, 2)}).${thin} Hours with no snapshots are blank, not zero.`;
      }
      case 'daily': {
        const vals = (d.daily || []).filter(x => isNum(km ? x.meanCongKm : x.meanCi));
        if (vals.length < 2) return null;
        const key = km ? 'meanCongKm' : 'meanCi';
        const hi = vals.reduce((a, b) => (b[key] > a[key] ? b : a));
        return `One bar per day. ${dowOf(hi.date)} ${dmy(hi.date)} was the most congested day in the selection (${km ? nf(hi.meanCongKm, 1) + ' km mean' : 'mean index ' + nf(hi.meanCi, 2)}).`;
      }
      case 'severity': {
        const tot = (d.severity || []).reduce((a, x) => { a.slow += x.slow; a.heavy += x.heavy; a.severe += x.severe; return a; }, { slow: 0, heavy: 0, severe: 0 });
        const all = tot.slow + tot.heavy + tot.severe;
        if (!all) return 'No congested pixels in this selection, so there is no severity mix to show.';
        const parts = [['slow', tot.slow], ['heavy', tot.heavy], ['severe or stopped', tot.severe]].sort((a, b) => b[1] - a[1]);
        const share = parts[0][1] / all;
        return `Of all congested pixels in the selection, ${share > 0.5 ? 'most' : 'the largest part'} ${share > 0.5 ? 'were' : 'was'} ${parts[0][0]} (${pct(share)}). The colours split the congestion into how severe it was, not where it was.`;
      }
      case 'wards': {
        const wards = (d.wards || []).filter(w => isNum(w.wci));
        if (!wards.length) return null;
        const top = wards.reduce((a, b) => (b.wci > a.wci ? b : a));
        return `A longer bar means a larger severity-weighted share of the ward's observed road was congested (0–100). ${top.name || top.ward_id} is highest at ${nf(top.wci, 1)}.`;
      }
      case 'classes': {
        const cls = (d.byClass || []).filter(c => isNum(c.meanCong) && !c.small);
        if (!cls.length) return null;
        const top = cls.reduce((a, b) => (b.meanCong > a.meanCong ? b : a));
        return `Each bar is the average share of a road class that was congested. ${String(top.functional)} roads are highest at ${pct(top.meanCong, 1)}. A class seen on very little road is listed but not drawn.`;
      }
      case 'links': {
        const l = (d.topLinks || []).filter(x => isNum(x.freq)), top = l[0];
        if (!top) return null;
        const half = l.filter(x => x.freq >= 0.5).length;
        return `${top.name} (${top.id}) was congested most often: in ${pct(top.freq)} of its ${top.valid} valid snapshots. ${half === l.length ? 'All' : half || 'None'} of the ${l.length} links listed ${half === 1 ? 'was' : 'were'} congested in at least half of theirs. This says how often congestion came back, not how long it was.`;
      }
      case 'corridors': {
        const c = (d.corridors || []).filter(x => x.kmh > 0), top = c[0];
        if (!top) return null;
        const all = c.reduce((a, x) => a + x.kmh, 0);
        return c.length === 1 ? `${top.name} is the only named road with congestion in this selection (${nf(top.kmh, 2)} km·h).` : `${top.name} collected the most congestion: ${nf(top.kmh, 2)} km·h, ${pct(top.kmh / all)} of what the ${c.length} roads listed have together. Long roads collect more than short ones.`;
      }
      default: return null;
    }
  }

  return { summary, chartNote, _fmt: { nf, pct, dmy, hourLabel, dowOf } };
});
