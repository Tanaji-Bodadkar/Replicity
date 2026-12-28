'use strict';
// Dashboard figures, shared by the Dashboard screen (renderer: window.ArgusDash) and the HTML / PDF report
// (main: require): number and date formats, key-figure text and change, and every chart built from the dashboard
// payload (modules/dashboard/lib/dashboard.js) with its tooltip text. One definition, so the screen and the report read the same.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../../core/lib/charts'));
  else root.ArgusDash = factory(root.ArgusCharts);
}(typeof self !== 'undefined' ? self : this, function (CH) {
  const dmy = d => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '–');
  const hm = s => (s ? (s.includes(':') ? s.slice(0, 5) : `${s.slice(0, 2)}:${s.slice(2, 4)}`) : '–');
  // Local ISO timestamp ('2026-12-14T08:30:00+05:30') → 'DD/MM/YYYY HH:MM' (the clock time as written).
  const dmyhm = ts => (ts ? `${dmy(ts.slice(0, 10))} ${ts.slice(11, 16)}` : '–');
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dowOf = d => DOW[new Date(d + 'T12:00:00Z').getUTCDay()];
  // One formatter for each number of decimals: making a new one for every figure takes most of the time of a large screen.
  const nfs = [], fixed = (v, d) => (nfs[d] || (nfs[d] = new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }))).format(v);
  const nf = (v, d = 1) => (v == null || !Number.isFinite(+v) ? '–' : fixed(+v, d));
  const pct = (v, d) => (v == null ? '–' : `${(v * 100).toFixed(d != null ? d : v < 0.1 ? 1 : 0)}%`);
  const hourLabel = h => (h == null ? '–' : `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59`);

  // One key figure as text: value with unit (fmt from the payload).
  function kpiText(k) {
    if (!k || k.value == null) return '–';
    if (k.fmt === 'pct') return pct(k.value);
    if (k.fmt === 'hour') return hourLabel(k.value);
    const v = k.value;
    // dp: decimals fixed by the figure (index values); otherwise by size.
    const s = k.dp != null ? nf(v, k.dp) : Number.isInteger(v) ? v.toLocaleString('en-IN') : nf(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
    return k.unit ? `${s} ${k.unit}` : s;
  }
  // Change from B to A for a key figure: { text, cls } (cls: better / worse / same / '' when there is no direction).
  function delta(a, b) {
    if (!a || !b || a.value == null || b.value == null || a.fmt === 'hour') return null;
    const d = a.value - b.value;
    if (Math.abs(d) < 1e-9) return { text: 'no change', cls: 'same' };
    const rel = b.value ? ` (${d > 0 ? '+' : '−'}${Math.abs(100 * d / b.value).toFixed(Math.abs(100 * d / b.value) < 10 ? 1 : 0)}%)` : '';
    const abs = a.fmt === 'pct' ? `${(Math.abs(d) * 100).toFixed(1)} pts` : a.dp != null ? nf(Math.abs(d), a.dp) : Number.isInteger(a.value) && Number.isInteger(b.value) ? Math.abs(d).toLocaleString('en-IN') : nf(Math.abs(d), Math.abs(d) >= 10 ? 1 : 2);
    const dir = a.better === 'down' ? (d < 0 ? 'better' : 'worse') : a.better === 'up' ? (d > 0 ? 'better' : 'worse') : '';
    return { text: `${d > 0 ? '+' : '−'}${abs}${a.unit && a.fmt !== 'pct' ? ' ' + a.unit : ''}${rel}`, cls: dir };
  }

  const KPI_ORDER = ['meanCongKm', 'slowShare', 'meanCi', 'peakHour', 'wci', 'recurringLinks', 'meanSpots', 'snapshots'];
  // Short lengths keep two decimals (0.07 km), so a small sample never reads as 0.
  const kmText = km => (km == null ? '–' : `${km < 1 ? km.toFixed(2) : nf(km, 1)} km`);
  const TYPE_NOTE = { Observed: 'Recorded directly', Derived: 'Computed from observed data by a documented rule', Estimated: 'Approximation with known uncertainty' };

  // Chart figures shared with the screen. Returns { svg, geo } per chart, or null when there is nothing to draw.
  function figures(d, cmp, o = {}) {
    const w = o.w || 700, half = o.half || Math.round(w * 0.49), pick = !!o.pick;
    const C = CH.C, out = {};
    const km = !!d.meta.usesCongKm;
    // keys: the data behind each chart item (snapshot, day, ward), for drill-down on the screen.
    // Snapshots without any traffic colour are missing data: they leave a gap in the line, not a zero.
    const shown = d.frames.filter(f => f.trafficPx !== 0);
    if (shown.length) {
      // Without the road network there is no congested length: the congestion index (pixels) is plotted instead.
      const mean = km ? d.kpis.meanCongKm.value : d.kpis.meanCi.value;
      const fr = shown.sort((a, b) => (a.date + a.hhmm < b.date + b.hhmm ? -1 : 1));
      out.time = CH.timeSeries([{ name: km ? 'Congested road length' : 'Congestion index', color: C.s1, points: fr.map(f => ({ t: CH.tOf(f.date, f.hhmm), y: (km ? f.congKm : f.ci) || 0,
        tip: [km ? `${nf(f.congKm, 1)} km congested` : `Congestion index ${nf(f.ci, 2)}`, `${dowOf(f.date)} ${dmy(f.date)} ${hm(f.hhmm)}`, km ? `Congestion index ${nf(f.ci, 2)} · ${f.spots} spot${f.spots === 1 ? '' : 's'}` : `${pct(f.slowShare)} of traffic pixels congested · ${f.spots} spot${f.spots === 1 ? '' : 's'}`] })) }],
      { w, h: o.timeH || 230, label: km ? 'Congested road length per snapshot (km)' : 'Congestion index per snapshot (0–3)', yFmt: km ? null : v => +v.toFixed(2), ref: mean != null ? { y: mean, label: km ? `Mean ${nf(mean, 1)} km` : `Mean ${nf(mean, 2)}` } : null, pick });
      out.time.keys = fr.map(f => [f.date, f.hhmm]);
    }
    const hv = arr => { const v = Array(24).fill(null); for (const h of arr) v[h.hour] = km ? h.meanCongKm : h.meanCi; return v; };
    if (d.hourly.length) {
      const a = hv(d.hourly), b = cmp ? hv(cmp.hourly) : null;
      const byH = arr => Object.fromEntries(arr.map(h => [h.hour, h]));
      const ha = byH(d.hourly), hb = cmp ? byH(cmp.hourly) : {};
      const unit = km ? ' km' : '';
      const tips = Array.from({ length: 24 }, (_, h) => {
        if (!ha[h] && !hb[h]) return null;
        const t = [];
        if (cmp) {
          t.push(`A ${ha[h] ? nf(a[h], km ? 1 : 2) + unit : 'no snapshots'} · B ${hb[h] ? nf(b[h], km ? 1 : 2) + unit : 'no snapshots'}`, hourLabel(h));
        } else t.push(a[h] == null ? 'No traffic data' : `${nf(a[h], km ? 1 : 2)}${unit} mean`, `${hourLabel(h)} · ${ha[h].frames} snapshot${ha[h].frames === 1 ? '' : 's'} on ${ha[h].days} day${ha[h].days === 1 ? '' : 's'}`);
        return t;
      });
      const series = [{ name: cmp ? 'Period A' : 'Mean', color: C.s1, values: a }];
      if (cmp) series.push({ name: 'Period B', color: C.s2, values: b });
      out.hourly = CH.hourProfile(series, { w: cmp ? w : half, h: 210, label: km ? 'Mean congested road length by hour of day (km)' : 'Mean congestion index by hour of day', tips, pick: pick && !cmp });
    }
    if (d.daily.some(x => (km ? x.meanCongKm : x.meanCi) != null)) {
      out.daily = CH.columns(d.daily.map(x => ({ date: x.date, label: dmy(x.date).slice(0, 5), sub: x.weekday ? String(x.weekday).slice(0, 3) : dowOf(x.date), value: km ? x.meanCongKm : x.meanCi,
        tip: [(km ? x.meanCongKm : x.meanCi) == null ? 'No traffic data' : km ? `${nf(x.meanCongKm, 1)} km mean` : `index ${nf(x.meanCi, 2)} mean`, `${dowOf(x.date)} ${dmy(x.date)} · ${x.frames} snapshot${x.frames === 1 ? '' : 's'}`, x.peakTime && km ? `Peak ${hm(x.peakTime)}: ${nf(x.peakCongKm, 1)} km` : ''] })),
      { w: cmp ? w : half, h: 210, sub: true, label: km ? 'Mean congested road length by day (km)' : 'Mean congestion index by day', pick });
      out.daily.keys = d.daily.map(x => x.date);
    }
    // Severity mix: per day up to 14 days, otherwise per weekday.
    let rows = d.severity;
    if (rows.length > 14) {
      const agg = new Map();
      for (const x of rows) { const k = new Date(x.date + 'T12:00:00Z').getUTCDay(); const a = agg.get(k) || { label: DOW[k], slow: 0, heavy: 0, severe: 0 }; a.slow += x.slow; a.heavy += x.heavy; a.severe += x.severe; agg.set(k, a); }
      rows = [1, 2, 3, 4, 5, 6, 0].filter(k => agg.has(k)).map(k => agg.get(k));
    } else rows = rows.map(x => ({ label: `${dowOf(x.date)} ${dmy(x.date).slice(0, 5)}`, slow: x.slow, heavy: x.heavy, severe: x.severe }));
    if (rows.length) {
      out.severity = CH.stack(rows.map(x => {
        const t = x.slow + x.heavy + x.severe;
        const p = v => (t ? `${Math.round(100 * v / t)}%` : '–');
        return { label: x.label, parts: [x.slow, x.heavy, x.severe], tips: [[`${p(x.slow)} slow`, x.label], [`${p(x.heavy)} heavy`, x.label], [`${p(x.severe)} severe or stopped`, x.label]], tip: t ? [`Slow ${p(x.slow)} · heavy ${p(x.heavy)} · severe ${p(x.severe)}`, x.label] : [x.label, 'No congested pixels'] };
      }), { w, names: ['Slow', 'Heavy', 'Severe or stopped'], colors: [C.slow, C.heavy, C.severe], label: 'Severity mix of congested pixels', labelW: 92 });
    }
    if (d.wards && d.wards.length) {
      const top = d.wards.filter(x => x.wci != null).slice(0, 10);
      if (top.length) out.wards = CH.hbars(top.map(x => ({ id: x.ward_id, label: x.name || x.ward_id, value: x.wci, tip: [`WCI ${nf(x.wci, 1)}`, `${x.name || x.ward_id} · rank ${x.rank || '–'}`, `${pct(x.pctCongested)} of observed length congested · ${x.valid} valid snapshot${x.valid === 1 ? '' : 's'}`] })),
        { w: half, label: 'Wards with the highest congestion index (WCI, 0–100)', valueFmt: v => nf(v, 1), max: 100, labelW: 130, pick });
      if (out.wards) out.wards.keys = top.map(x => x.ward_id);
    }
    if (d.byClass && d.byClass.length) {
      out.classes = CH.hbars(d.byClass.map(x => ({ label: x.functional, value: x.meanCong != null ? +(x.meanCong * 100).toFixed(1) : null,
        na: x.small ? `small sample: ${kmText(x.analysedKm)} on ${x.links} link${x.links === 1 ? '' : 's'}` : null,
        tip: [`${pct(x.meanCong, 1)} mean congested share`, `${x.functional} roads · ${kmText(x.analysedKm)} observed on ${nf(x.links, 0)} link${x.links === 1 ? '' : 's'}`].concat(x.small ? ['Small sample: not drawn'] : []) })),
        { w: half, label: 'Mean congested share of observed link length by road class (%)', valueFmt: v => v.toFixed(1) + '%', labelW: 130 });
    }
    return out;
  }

  return { dmy, hm, dmyhm, DOW, dowOf, nf, pct, hourLabel, kmText, kpiText, delta, KPI_ORDER, TYPE_NOTE, figures };
}));
