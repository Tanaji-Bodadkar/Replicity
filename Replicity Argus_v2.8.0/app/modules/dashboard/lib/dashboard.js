'use strict';
// Dashboard payload: one object built from the export dataset (per-snapshot figures, hourly and daily summaries,
// corridors) and the ward / link analysis, for the Dashboard screen and the HTML / PDF report alike, so a figure
// is computed once and reads the same everywhere. Every key figure carries its data type (Observed, Derived,
// Estimated; see dataset.dataTypes) and its definition.
const r = (v, d = 3) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

// d: dataset.build() result; la: linkAnalysisFor() result (or { none } / null); q: the screen query.
// Road-class figures need at least this much observed road behind them (see docs/methodology-dashboard.md).
const CLASS_MIN_KM = 1, CLASS_MIN_LINKS = 5;

function build(d, la, q = {}) {
  const fr = d.frames;
  // Snapshots without a single traffic-coloured pixel hold no observation: they are listed, and left out of every figure.
  const seen = fr.filter(x => x.trafficPx !== 0), blank = fr.length - seen.length;
  const N = seen.length;
  const hasLinks = !!(la && !la.none && la.totals);
  const frames = fr.map(x => ({
    date: x.date, hhmm: x.hhmm, ...(x.trafficPx === 0 ? { noData: true, congKm: null, heavyKm: null, coveredKm: null, ci: null, slowShare: null, spots: null }
      : { congKm: x.congKm, heavyKm: x.heavyKm, coveredKm: x.coveredKm != null ? x.coveredKm : null, ci: x.ci, slowShare: x.slowShare, spots: x.spots }),
    slowPx: x.slowPx || 0, heavyPx: x.heavyPx || 0, severePx: x.severePx || 0, trafficPx: x.trafficPx != null ? x.trafficPx : null, missingTiles: x.missingTiles || 0, simulated: x.simulated || undefined,
  }));
  const useKm = !!d.meta.usesCongKm;
  const val = x => (useKm ? x.congKm : null);
  const withKm = seen.filter(x => val(x) != null), worst = withKm.length ? withKm.reduce((a, b) => (b.congKm > a.congKm ? b : a)) : null;
  // Peak hour: hour with the highest mean congested length (hours with ≥ 2 snapshots, any hour when there are few).
  const peakMinFrames = N < 12 ? 1 : 2;
  const hrs = d.hourly.filter(h => h.frames >= peakMinFrames && h.meanCongKm != null);
  const ph = useKm && hrs.length ? hrs.reduce((a, b) => (b.meanCongKm > a.meanCongKm ? b : a), hrs[0]) : null;
  // Severity mix per day, from pixels (share of congested pixels that are slow / heavy / severe).
  const byDay = new Map();
  for (const x of frames) { const a = byDay.get(x.date) || [0, 0, 0]; a[0] += x.slowPx; a[1] += x.heavyPx; a[2] += x.severePx; byDay.set(x.date, a); }
  const sev = [...byDay.entries()].map(([date, p]) => ({ date, slow: p[0], heavy: p[1], severe: p[2] }));
  const t = hasLinks ? la.totals : null;
  // With no ranked link the count is unknown, not zero: a link needs this many valid observations to be ranked.
  const minObs = (la && la.settings && la.settings.minValidObs) || 3;
  // No snapshot of the selection has a single traffic-coloured pixel: nothing was observed, so there is no figure (not 0).
  const blind = blank > 0 && !N, blindSub = 'no traffic data in the selection';
  // Why a figure has no value. A missing road network is not an absence of congestion: never report it as one.
  const noKm = blind ? blindSub : !N ? 'no snapshots in the selection' : d.meta.hasOsm ? 'snapshots not matched to roads yet' : 'needs the road network';
  const hasPeak = !!(ph && ph.meanCongKm > 0);
  const peakSub = hasPeak ? `${r(ph.meanCongKm, 1)} km congested on average` : !N || !useKm || blind ? noKm : !hrs.length ? 'no hour has 2 snapshots yet' : 'no congestion in the selection';
  const wciSub = !t ? 'needs the road network' : t.wci != null ? `0–100 · ${t.wards} ward${t.wards === 1 ? '' : 's'}` : !t.wards ? 'needs ward boundaries' : 'no valid ward snapshot in the selection';
  const kpis = {
    snapshots: { label: 'Snapshots analysed', value: N, type: 'Observed', sub: `${d.meta.days} day${d.meta.days === 1 ? '' : 's'} · every ${d.meta.intervalMin || '–'} min${blank ? ` · ${blank} more without traffic data` : ''}`, def: 'Traffic snapshots in the selection that show traffic colours. Snapshots without any traffic colour are missing data and are left out of every figure.' },
    meanCongKm: { label: 'Congested road length', value: r(mean(withKm.map(val)), 2), unit: 'km', type: 'Derived', sub: worst ? `mean per snapshot · max ${r(worst.congKm, 1)} km` : noKm, def: 'Road length coloured slow or worse, map-matched to OpenStreetMap (within 22 m); mean per snapshot.', better: 'down' },
    slowShare: { label: 'Congested share of traffic pixels', value: r(mean(seen.map(x => x.slowShare).filter(v => v != null)), 4), type: 'Observed', fmt: 'pct', sub: blind ? blindSub : 'slow, heavy or severe', def: 'Share of the coloured road pixels coloured slow, heavy or severe; mean per snapshot.', better: 'down' },
    meanCi: { label: 'Congestion index', value: r(mean(seen.map(x => x.ci).filter(v => v != null)), 3), dp: 2, type: 'Derived', sub: blind ? blindSub : 'mean per snapshot, 0–3', def: '(slow + 2 × heavy + 3 × severe pixels) ÷ all traffic pixels; mean per snapshot.', better: 'down' },
    peakHour: { label: 'Peak hour', value: hasPeak ? ph.hour : null, type: 'Estimated', fmt: 'hour', sub: peakSub, def: 'Hour of day with the highest mean congested length (hours with at least 2 snapshots; any hour when the selection has fewer than 12); limited by when snapshots were taken.' },
    meanSpots: { label: 'Congestion spots', value: r(mean(seen.map(x => x.spots).filter(v => v != null)), 1), dp: 1, type: 'Derived', sub: blind ? blindSub : 'mean per snapshot', def: 'Clusters of congested pixels detected in a snapshot; mean per snapshot.', better: 'down' },
    wci: { label: 'Area congestion index (WCI)', value: t ? t.wci : null, dp: 1, type: 'Derived', sub: wciSub, def: '100 × severity-weighted share of the observed road length (free 0, slow 0.4, heavy 0.75, severe 1) over valid snapshots.', better: 'down' },
    recurringLinks: { label: 'Recurring congested links', value: t && t.used && t.linksRanked ? t.linksRecurring : null, type: 'Derived', sub: !t ? 'needs the road network' : !t.used ? 'no snapshots for link analysis' : t.linksRanked ? `of ${t.linksRanked.toLocaleString('en-IN')} ranked links` : `no link has ${minObs} valid observations yet`, def: 'Ranked links (≥ minimum valid observations) congested in at least half of their valid observations.', better: 'down' },
  };
  const wards = hasLinks && la.wards ? la.wards.slice().sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9)).map(w => ({ ward_id: w.ward_id, name: w.name, rank: w.rank || null, wci: w.wci, sums: w.sums || null, pctCongested: w.pctCongested, frequency: w.frequency, coverage: w.coverage, valid: w.valid, snapshots: w.snapshots, peakHour: w.peakHour, congestedKm: w.congestedKm })) : null;
  const ranked = hasLinks ? la.links.filter(l => l.ranked) : [];
  const topLinks = ranked.slice().sort((a, b) => b.freq - a.freq || b.congHours - a.congHours || b.length - a.length).slice(0, 10)
    .map(l => ({ id: l.id, name: l.name || l.ref || `Unnamed ${String(l.functional || 'road').toLowerCase()} road`, ref: l.ref, functional: l.functional, length: l.length, freq: l.freq, meanCong: l.meanCong, valid: l.valid, cong: l.cong, conf: l.conf, ward: l.ward }));
  // Congested share by road class: length-weighted mean congested share of links with valid observations.
  const cls = new Map();
  if (hasLinks) for (const l of la.links) {
    if (!l.valid || l.excluded || !l.analysedM) continue;
    const a = cls.get(l.functional) || { functional: l.functional, km: 0, w: 0, n: 0 };
    a.km += l.analysedM / 1000; a.w += l.meanCong * l.analysedM / 1000; a.n++;
    cls.set(l.functional, a);
  }
  const ORDER = ['Arterial (highway)', 'Arterial', 'Sub-arterial', 'Collector', 'Local'];
  // A class observed on very little road (a couple of short links) is kept in the table but marked a small sample,
  // and not drawn as a bar next to classes observed over many kilometres.
  const byClass = [...cls.values()].map(c => ({ functional: c.functional, links: c.n, analysedKm: r(c.km, 2), meanCong: c.km ? r(c.w / c.km, 3) : null, weightedKm: r(c.w, 3), small: c.km < CLASS_MIN_KM || c.n < CLASS_MIN_LINKS })).sort((a, b) => ORDER.indexOf(a.functional) - ORDER.indexOf(b.functional));
  return {
    meta: {
      project: d.meta.project, filterText: d.meta.filterText,
      generatedAt: d.meta.generatedAt, generatedLocal: d.meta.generatedLocal, version: d.meta.version, simulated: d.meta.simulated, intervalMin: d.meta.intervalMin, days: d.meta.days,
      firstFrame: d.meta.firstFrame, lastFrame: d.meta.lastFrame, usesCongKm: useKm, hasOsm: d.meta.hasOsm, studyArea: { areaKm2: d.meta.studyArea.areaKm2, masked: d.meta.studyArea.masked },
      sources: d.meta.sources, dataTypes: d.meta.dataTypes, notes: d.meta.notes, units: d.meta.units,
    },
    kpis, frames, worst: worst ? { date: worst.date, hhmm: worst.hhmm, congKm: worst.congKm } : null,
    // frames: snapshots with traffic data, the number behind the means; noData: snapshots left out.
    hourly: d.hourly.map(h => ({ hour: h.hour, frames: h.frames, noData: h.noData || 0, days: h.days, meanCongKm: h.meanCongKm, meanCi: h.meanCi, meanSlowShare: h.meanSlowShare, meanSpots: h.meanSpots })),
    daily: d.daily.map(x => ({ date: x.date, weekday: x.weekday, frames: x.frames, noData: x.noData || 0, planned: x.planned, onPlan: x.onPlan, completeness: x.completeness, meanCongKm: x.meanCongKm, maxCongKm: x.maxCongKm, peakTime: x.peakTime, peakCongKm: x.peakCongKm, meanCi: x.meanCi, congKmh: x.congKmh })),
    severity: sev,
    corridors: d.corridors.slice(0, 10).map(c => ({ name: c.name, ref: c.ref, classLabel: c.classLabel, kmh: c.kmh, congKmSum: c.series ? r(c.series.reduce((a, v) => a + (v || 0), 0) / 1000, 3) : null, recurrence: c.recurrence, days: c.days, peakDate: c.peakDate, peakTime: c.peakTime })),
    wards, topLinks, byClass,
    peakMinFrames,
    links: hasLinks ? { totals: t, settings: la.settings, network: la.network } : null,
    quality: {
      snapshots: fr.length, noData: blank, days: d.meta.days, intervalMin: d.meta.intervalMin, completeness: r(mean(d.daily.map(x => x.completeness).filter(v => v != null)), 3),
      missingTiles: frames.reduce((a, x) => a + x.missingTiles, 0), framesWithMissingTiles: frames.filter(x => x.missingTiles > 0).length,
      missingObs: t ? t.missingObs : null, staleObs: t ? t.staleObs : null, simulated: frames.filter(x => x.simulated).length,
    },
  };
}

module.exports = { build };
