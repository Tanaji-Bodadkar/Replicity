'use strict';
// Dashboard report: one self-contained HTML document (inline CSS and SVG charts, no external files) built from the
// dashboard payload (modules/dashboard/lib/dashboard.js). The same document is printed to PDF in a hidden window (main.js). In the
// HTML file a small inline script adds chart tooltips; the PDF is static, and every chart has a data table in the
// appendix, so no value depends on hovering. All text from the project is HTML-escaped.
const fs = require('fs');
const path = require('path');
const CH = require('../../../core/lib/charts');

const DC = require('./dashcharts');
const soft = require('../../../core/lib/soft');
// The travel-time parts of the report; nothing of them when that module cannot be loaded.
const TR = soft(() => require('../../traveltimes/lib/ttreport'), { has: () => false, figures: () => ({}), section: () => '', quality: () => '', methods: () => [], dataTypes: () => [], limits: () => [], source: () => null, appendix: () => '' });
const esc = CH.esc;
const { dmy, hm, dmyhm, dowOf, nf, pct, hourLabel, kpiText, delta, KPI_ORDER, TYPE_NOTE } = DC;
// ISO dates inside generated text (selection, sources) shown as DD/MM/YYYY.
const isoToDmy = s => String(s == null ? '' : s).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1');

const CSS = `
:root{--ink:#13202D;--ink2:#566779;--ink3:#8595A6;--line:#E1E6ED;--line2:#EEF1F5;--acc:#257DE0;--navy:#12263A}
*{box-sizing:border-box}
body{margin:0;background:#F3F5F8;color:var(--ink);font:13px/1.5 Inter,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.page{max-width:780px;margin:24px auto;background:#fff;padding:36px 40px;border-radius:10px;box-shadow:0 1px 2px rgba(18,38,58,.06),0 2px 10px rgba(18,38,58,.05)}
.brand{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--ink3);font-weight:600}
h1{font-size:24px;line-height:1.25;margin:6px 0 4px}
h2{font-size:16px;margin:28px 0 10px;padding-top:14px;border-top:1px solid var(--line)}
h3{font-size:13px;margin:0 0 2px}
p{margin:6px 0}
.sub{color:var(--ink2)}
.faint{color:var(--ink3)}
table{border-collapse:collapse;width:100%;font-size:12px}
th,td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--line2);vertical-align:top}
th{color:var(--ink2);font-weight:600;font-size:11px;background:#F8FAFC}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.kv td:first-child{color:var(--ink2);width:150px;white-space:nowrap}
.kv td{border:none;padding:2px 0}
.warn{margin:12px 0;padding:10px 12px;border-radius:7px;background:#FDECEA;color:#8C1C1C;border:1px solid #F5C2BC;font-weight:600}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.kpi{border:1px solid var(--line);border-radius:8px;padding:10px 12px;break-inside:avoid}
.kpi .l{font-size:11.5px;color:var(--ink2);min-height:2.8em}
.kpi .v{font-size:20px;font-weight:600;margin:2px 0 1px;white-space:nowrap}
.kpi .s{font-size:11px;color:var(--ink3)}
.kpi .d{font-size:11px;margin-top:3px;color:var(--ink2)}
.kpi .d.better::before{content:"▼ ";font-size:9px}
.kpi .d.worse::before{content:"▲ ";font-size:9px}
.t{display:inline-block;font-size:9.5px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;border-radius:4px;padding:1px 5px;margin-top:5px;border:1px solid}
.t.Observed{color:#1A5DAB;border-color:#B9D3F2;background:#EEF5FD}
.t.Derived{color:#5B4A00;border-color:#EBD9A0;background:#FBF6E6}
.t.Estimated{color:#7A3E12;border-color:#F0C9A8;background:#FDF1E7}
figure{margin:14px 0 6px;break-inside:avoid}
figcaption{font-size:12px;color:var(--ink2);margin-bottom:6px}
figcaption b{color:var(--ink)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.two figure{margin-top:8px}
.legend{display:flex;gap:16px;font-size:11.5px;color:var(--ink2);margin:2px 0 4px}
.legend i{display:inline-block;width:12px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
ul{margin:6px 0;padding-left:20px}
li{margin:3px 0}
.foot{margin-top:28px;font-size:11px;color:var(--ink3);border-top:1px solid var(--line);padding-top:10px}
.cmp td.n:last-child{white-space:nowrap}
.better{color:#0B6B3A}.worse{color:#B3261E}
@media print{
  @page{size:A4;margin:13mm 12mm 15mm}
  body{background:#fff;font-size:11.5px}
  .page{max-width:none;margin:0;padding:0;box-shadow:none;border-radius:0}
  h2{break-after:avoid}
  thead{display:table-header-group}
  tr{break-inside:avoid}
  .appendix{break-before:page}
  .blk{break-inside:avoid}
  h3{break-after:avoid}
}
@media screen and (max-width:720px){.kpis{grid-template-columns:repeat(2,1fr)}.two{grid-template-columns:1fr}.page{padding:20px}}
`;

// d: dashboard payload; o: { compare: payload B, labels: { a, b }, print: bool (PDF), generatedLocal, travel: analysis of the
// travel times of the same selection (ttanalysis.js) or null, travelError: why it is missing }
function html(d, o = {}) {
  const m = d.meta, cmp = o.compare || null, p = m.project || {};
  const W = 700;
  const tt = TR.has(o.travel) ? o.travel : null, any = d.frames.length > 0, map = any || !tt;   // map: the parts about the traffic map
  const ch = Object.assign(DC.figures(d, cmp, { w: W }), TR.figures(tt, W));
  const geos = {};
  const fig = (id, caption, type, extra) => {
    const c = ch[id];
    if (!c) return '';
    if (c.geo) geos[id] = c.geo;
    return `<figure data-chart="${id}"><figcaption><b>${esc(caption)}</b> <span class="t ${type}">${type}</span>${extra ? ' · ' + extra : ''}</figcaption>${c.svg}</figure>`;
  };
  const k = d.kpis, kb = cmp ? cmp.kpis : null;
  const L = o.labels || {};
  const h = [];
  h.push(`<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="generator" content="Replicity Argus ${esc(m.version || '')}">`);
  h.push(`<title>${esc(p.name || 'Project')} – traffic congestion report</title><style>${CSS}${CH.TIP_CSS}</style></head><body><main class="page">`);
  h.push(`<div class="brand">Replicity Argus · Traffic congestion report</div><h1>${esc(p.name || 'Project')}</h1>`);
  h.push(`<p class="sub">${esc([p.city, m.studyArea && m.studyArea.areaKm2 != null ? `study area ${nf(m.studyArea.areaKm2, 1)} km²` : '', map && m.intervalMin ? `snapshots every ${m.intervalMin} min` : '', map ? p.providerLabel : ''].filter(Boolean).join(' · '))}</p>`);
  h.push('<table class="kv">');
  h.push(`<tr><td>Selection${cmp ? ' (period A)' : ''}</td><td>${esc(L.a || isoToDmy(m.filterText))}</td></tr>`);
  if (cmp) h.push(`<tr><td>Compared with (B)</td><td>${esc(L.b || isoToDmy(cmp.meta.filterText))}</td></tr>`);
  h.push(`<tr><td>Snapshots</td><td>${d.frames.length ? `${d.frames.length.toLocaleString('en-IN')} from ${dmyhm(m.firstFrame)} to ${dmyhm(m.lastFrame)}` : 'none in the selection'}</td></tr>`);
  h.push(`<tr><td>Generated</td><td>${esc(dmyhm(o.generatedLocal || m.generatedLocal))} · Replicity Argus ${esc(m.version || '')}</td></tr></table>`);
  if (m.simulated) h.push('<div class="warn">This report contains simulated test snapshots (synthetic traffic). Do not use it for planning or decisions.</div>');
  if (!any) h.push(`<div class="warn">No snapshots match this selection${tt ? '. This report holds only the travel times' : ', so there are no figures to report'}.</div>`);
  if (o.travelError) h.push(`<div class="warn">The travel times of this selection could not be analysed and are missing here: ${esc(o.travelError)}</div>`);
  const blankN = d.frames.filter(f => f.trafficPx === 0).length;
  if (blankN) h.push(`<div class="warn">${blankN} of the ${d.frames.length} snapshots show${blankN === 1 ? 's' : ''} no traffic colour at all. That is missing data, not free flow.${blankN < d.frames.length ? ` ${blankN === 1 ? 'It is' : 'They are'} left out of every figure.` : ''}</div>`);

  // Key figures
  if (map) {
    h.push('<h2>Key figures</h2><div class="kpis">');
    for (const key of KPI_ORDER) {
      const a = k[key];
      if (!a) continue;
      const dl = kb ? delta(a, kb[key]) : null;
      h.push(`<div class="kpi"><div class="l">${esc(a.label)}</div><div class="v">${esc(kpiText(a))}</div><div class="s">${esc(a.sub || '')}</div>`);
      if (kb) h.push(`<div class="d ${dl ? dl.cls : ''}">B: ${esc(kpiText(kb[key]))}${dl ? ' · ' + esc(dl.text) : ''}</div>`);
      h.push(`<span class="t ${a.type}" title="${esc(TYPE_NOTE[a.type] || '')}">${a.type}</span></div>`);
    }
    h.push('</div>');
    if (cmp) h.push('<p class="faint">▼ lower than period B (less congestion), ▲ higher. Changes are differences between the two selections, not trends.</p>');
  }

  // Charts
  const km = m.usesCongKm;
  if (ch.time) h.push('<h2>Congestion over time</h2>' + (km ? fig('time', 'Congested road length per snapshot (km)', 'Derived', 'roads coloured slow or worse, map-matched to OpenStreetMap; days side by side; a gap means no snapshots')
    : fig('time', 'Congestion index per snapshot (0–3)', 'Derived', 'from traffic-map pixels; congested road length needs the OpenStreetMap road network; days side by side')));
  if (ch.hourly || ch.daily) {
    h.push('<h2>By hour and by day</h2>');
    const legend = cmp ? `<div class="legend"><span><i style="background:${CH.C.s1}"></i>Period A</span><span><i style="background:${CH.C.s2}"></i>Period B</span></div>` : '';
    const hf = fig('hourly', km ? 'Mean congested road length by hour of day (km)' : 'Mean congestion index by hour of day', km ? 'Derived' : 'Derived', 'hours without snapshots are empty') ;
    const df = fig('daily', km ? 'Mean congested road length by day (km)' : 'Mean congestion index by day', 'Derived');
    h.push(cmp ? legend + hf + df : `<div class="two">${hf}${df}</div>`);
  }
  if (ch.severity) h.push('<h2>Severity mix</h2>' + fig('severity', d.severity.length > 14 ? 'Severity mix of congested pixels by weekday' : 'Severity mix of congested pixels by day', 'Observed', 'share of slow, heavy and severe pixels among all congested pixels'));

  // Wards
  if (d.wards && any) {
    h.push('<h2>Wards</h2>');
    const t = d.links.totals;
    h.push(`<p class="sub">Area congestion index (WCI) ${t.wci != null ? nf(t.wci, 1) : '–'} over ${t.wards} ward${t.wards === 1 ? '' : 's'}; ${pct(t.pctCongested)} of the observed road length was congested in valid ward snapshots. Ward snapshots with too little observed road length are left out, never counted as free flow.</p>`);
    if (ch.wards || ch.classes) h.push(`<div class="two">${fig('wards', 'Highest ward congestion index (0–100)', 'Derived')}${fig('classes', 'Congested share by road class (%)', 'Derived')}</div>`);
    const bw = cmp && cmp.wards ? new Map(cmp.wards.map(x => [x.ward_id, x])) : null;
    h.push(`<table><thead><tr><th class="n">Rank</th><th>Ward</th><th class="n">WCI</th>${bw ? '<th class="n">WCI (B)</th>' : ''}<th class="n">% congested</th><th class="n">Frequency</th><th class="n">Coverage</th><th class="n">Valid snapshots</th><th class="n">Peak hour</th></tr></thead><tbody>`);
    for (const x of d.wards.slice(0, 25)) {
      const b = bw ? bw.get(x.ward_id) : null;
      h.push(`<tr><td class="n">${x.rank || '–'}</td><td>${esc(x.name || x.ward_id)}</td><td class="n">${nf(x.wci, 1)}</td>${bw ? `<td class="n">${b ? nf(b.wci, 1) : '–'}</td>` : ''}<td class="n">${pct(x.pctCongested)}</td><td class="n">${pct(x.frequency)}</td><td class="n">${pct(x.coverage)}</td><td class="n">${x.valid} / ${x.snapshots}</td><td class="n">${hourLabel(x.peakHour)}</td></tr>`);
    }
    h.push('</tbody></table>');
    if (d.wards.length > 25) h.push(`<p class="faint">Top 25 of ${d.wards.length} wards. The Excel workbook lists every ward.</p>`);
  }
  // Links
  if (d.topLinks && d.topLinks.length) {
    h.push('<h2>Most frequently congested links</h2>');
    h.push(`<p class="sub">Frequency = congested valid observations ÷ valid observations of the link. Ranked links only (at least ${d.links.settings ? d.links.settings.minValidObs : '–'} valid observations).</p>`);
    h.push('<table><thead><tr><th>Link</th><th>Road</th><th>Class</th><th class="n">Length</th><th class="n">Frequency</th><th class="n">Mean congested share</th><th class="n">Valid obs.</th><th>Confidence</th></tr></thead><tbody>');
    for (const x of d.topLinks) h.push(`<tr><td>${esc(x.id)}</td><td>${esc(x.name)}</td><td>${esc(x.functional || '')}</td><td class="n">${x.length >= 1000 ? nf(x.length / 1000, 2) + ' km' : Math.round(x.length) + ' m'}</td><td class="n">${pct(x.freq)}</td><td class="n">${pct(x.meanCong)}</td><td class="n">${x.valid}</td><td>${esc(x.conf || '')}</td></tr>`);
    h.push('</tbody></table>');
  }
  // Corridors
  if (d.corridors && d.corridors.length) {
    h.push('<h2>Corridors by congestion-hours</h2><p class="sub">Named roads, ranked by congested km × hours summed over the selected snapshots (Derived).</p>');
    h.push('<table><thead><tr><th class="n">#</th><th>Corridor</th><th>Class</th><th class="n">km·h</th><th class="n">Recurrence</th><th class="n">Days</th><th>Worst snapshot</th></tr></thead><tbody>');
    d.corridors.forEach((c, i) => h.push(`<tr><td class="n">${i + 1}</td><td>${esc(c.name || c.ref || 'Unnamed road')}${c.ref && c.name ? ` <span class="faint">${esc(c.ref)}</span>` : ''}</td><td>${esc(c.classLabel || '')}</td><td class="n">${nf(c.kmh, 2)}</td><td class="n">${pct(c.recurrence)}</td><td class="n">${c.days}</td><td>${c.peakDate ? `${dmy(c.peakDate)} ${esc(c.peakTime || '')}` : '–'}</td></tr>`));
    h.push('</tbody></table>');
  }
  // Travel times (Mapbox)
  if (tt) h.push(TR.section(tt, { fig }));
  // Data quality
  const q = d.quality;
  h.push('<h2>Data quality</h2><table class="kv">');
  h.push(`<tr><td>Snapshots</td><td>${q.snapshots.toLocaleString('en-IN')} on ${q.days} day${q.days === 1 ? '' : 's'}${q.completeness != null ? `; ${pct(q.completeness)} of the scheduled snapshots were captured (mean per day)` : ''}</td></tr>`);
  h.push(`<tr><td>Missing map tiles</td><td>${q.missingTiles ? `${q.missingTiles.toLocaleString('en-IN')} tile${q.missingTiles === 1 ? '' : 's'} in ${q.framesWithMissingTiles} snapshot${q.framesWithMissingTiles === 1 ? '' : 's'} (those areas are treated as not observed)` : 'none'}</td></tr>`);
  if (q.missingObs != null) h.push(`<tr><td>Ward and link analysis</td><td>${q.missingObs + q.staleObs ? `${q.missingObs + q.staleObs} snapshot${q.missingObs + q.staleObs === 1 ? '' : 's'} not prepared for link analysis and left out of the ward and link figures` : 'every selected snapshot included'}</td></tr>`);
  if (tt) h.push(`<tr><td>Travel-time readings</td><td>${esc(TR.quality(tt))}</td></tr>`);
  h.push(`<tr><td>Simulated snapshots</td><td>${q.simulated ? `<b class="worse">${q.simulated}</b> (test data)` : 'none'}</td></tr></table>`);
  // Validation (last run of the Validation screen): the three questions are reported separately.
  const v = d.validation;
  h.push('<h2>Validation</h2>');
  if (!v) h.push('<p>Validation has not been run for this project: capture quality, source consistency and independent accuracy have not been assessed, and nothing is claimed about the accuracy of these figures.</p>');
  else {
    const s = v.consistency.sample, ind = v.independent;
    const at = new Date(v.at), z = n => String(n).padStart(2, '0'); // a UTC timestamp, shown in local time
    h.push(`<p class="sub">Last checked ${z(at.getDate())}/${z(at.getMonth() + 1)}/${at.getFullYear()} ${z(at.getHours())}:${z(at.getMinutes())}.</p><table class="kv">`);
    h.push(`<tr><td>Capture quality</td><td>${v.capture.ok} of ${v.capture.total} snapshots without issues; ${v.capture.problem} with problems; ${v.capture.excluded} marked invalid and left out of the analysis. These checks say whether a snapshot is usable, not whether its traffic is right.</td></tr>`);
    h.push(`<tr><td>Source consistency</td><td>${s.items ? `${esc(s.text)}${s.pending ? ` (${s.pending} of ${s.items} sampled stretches still pending)` : ''}.` : 'No review sample.'}${v.consistency.refs.map(r => ` ${esc(r.label)} (same source as the capture): ${esc(r.text)}.`).join('')} Agreement here shows that Argus reads its source faithfully, not that the source is right.</td></tr>`);
    h.push(`<tr><td>Independent accuracy</td><td>${ind.refs.length ? ind.refs.map(r => `${esc(r.label)}: ${esc(r.text)}.`).join(' ') : 'No independent reference data: accuracy not assessed.'}</td></tr></table>`);
  }
  // Methodology
  h.push(`<h2>Methodology</h2><p>${map ? 'Argus records the colours of a traffic map at fixed times (snapshots) and measures them along the OpenStreetMap road network. ' : ''}${tt ? `${map ? 'Travel times are independent of the map: ' : ''}Argus asks the Mapbox Directions API for each subpath at fixed times and stores the answers unchanged. ` : ''}Each figure is labelled with its data type.</p>`);
  h.push('<table><thead><tr><th>Figure</th><th>Type</th><th>Definition</th></tr></thead><tbody>');
  if (map) for (const key of KPI_ORDER) { const a = k[key]; if (a) h.push(`<tr><td>${esc(a.label)}</td><td><span class="t ${a.type}">${a.type}</span></td><td>${esc(a.def)}</td></tr>`); }
  for (const [l, def] of TR.methods(tt)) h.push(`<tr><td>${esc(l)}</td><td><span class="t Derived">Derived</span></td><td>${esc(def)}</td></tr>`);
  h.push('</tbody></table>');
  h.push('<h3 style="margin-top:14px">Data types</h3><table><tbody>');
  for (const t of (map ? m.dataTypes || [] : []).concat(TR.dataTypes(tt, !map))) h.push(`<tr><td style="width:90px"><b>${esc(t.type)}</b></td><td>${esc(t.meaning)}</td></tr>`);
  h.push('</tbody></table>');
  // Limitations
  h.push('<h2>Limitations</h2><ul>');
  const lim = [...(map ? [
    ...(m.notes || []),
    `Snapshots are samples${m.intervalMin ? ` taken every ${m.intervalMin} minutes` : ''}; traffic between snapshots is not observed. Peak hours are estimated from the sampled times.`,
    'Congested lengths depend on matching map colours to OpenStreetMap roads; roads missing from OpenStreetMap or drawn far from the map colour are not counted.',
    'In ward and link figures, a road with no traffic colour in a snapshot counts as not observed, never as free-flowing.',
    'Road-class filters apply to the ward and link figures only; the other figures cover all roads.',
  ] : []), ...TR.limits(tt), 'Use the traffic data only as the provider\'s terms allow (see Sources and licences).'];
  if (m.simulated) lim.unshift('This report contains simulated test snapshots: the traffic figures are synthetic.');
  for (const l of lim) h.push(`<li>${esc(l)}</li>`);
  h.push('</ul>');
  // Sources
  h.push('<h2>Sources and licences</h2><ul>');
  for (const s of (map ? m.sources || [] : []).concat(TR.source(tt) || [])) h.push(`<li>${esc(isoToDmy(s))}</li>`);
  h.push('</ul>');
  // Appendix: data tables for every chart
  if (any || tt) h.push('<section class="appendix"><h2>Appendix: chart data</h2>');
  if (d.hourly.length) {
    const hb = cmp ? Object.fromEntries(cmp.hourly.map(x => [x.hour, x])) : null;
    h.push(`<div class="blk"><h3>By hour of day</h3><table><thead><tr><th>Hour</th><th class="n">Snapshots</th><th class="n">Days</th>${km ? '<th class="n">Mean congested km</th>' : ''}${hb && km ? '<th class="n">B: mean km</th>' : ''}<th class="n">Mean index</th><th class="n">Congested share</th><th class="n">Mean spots</th></tr></thead><tbody>`);
    for (const x of d.hourly) h.push(`<tr><td>${hourLabel(x.hour)}</td><td class="n">${x.frames}</td><td class="n">${x.days}</td>${km ? `<td class="n">${nf(x.meanCongKm, 2)}</td>` : ''}${hb && km ? `<td class="n">${hb[x.hour] ? nf(hb[x.hour].meanCongKm, 2) : '–'}</td>` : ''}<td class="n">${nf(x.meanCi, 2)}</td><td class="n">${pct(x.meanSlowShare, 1)}</td><td class="n">${nf(x.meanSpots, 1)}</td></tr>`);
    h.push('</tbody></table></div>');
  }
  if (d.daily.length) {
    h.push(`<div class="blk"><h3 style="margin-top:14px">By day</h3><table><thead><tr><th>Day</th><th class="n">Snapshots</th><th class="n">Captured</th>${km ? '<th class="n">Mean km</th><th class="n">Max km</th><th>Peak</th><th class="n">km·h</th>' : ''}<th class="n">Mean index</th></tr></thead><tbody>`);
    for (const x of d.daily) h.push(`<tr><td>${dowOf(x.date)} ${dmy(x.date)}</td><td class="n">${x.frames}</td><td class="n">${pct(x.completeness)}</td>${km ? `<td class="n">${nf(x.meanCongKm, 2)}</td><td class="n">${nf(x.maxCongKm, 2)}</td><td>${x.peakTime ? hm(x.peakTime) : '–'}</td><td class="n">${nf(x.congKmh, 2)}</td>` : ''}<td class="n">${nf(x.meanCi, 2)}</td></tr>`);
    h.push('</tbody></table></div>');
  }
  if (d.severity.length) {
    h.push('<div class="blk"><h3 style="margin-top:14px">Severity mix by day (share of congested pixels)</h3><table><thead><tr><th>Day</th><th class="n">Slow</th><th class="n">Heavy</th><th class="n">Severe or stopped</th></tr></thead><tbody>');
    for (const x of d.severity) { const t = x.slow + x.heavy + x.severe; h.push(`<tr><td>${dowOf(x.date)} ${dmy(x.date)}</td><td class="n">${t ? pct(x.slow / t) : '–'}</td><td class="n">${t ? pct(x.heavy / t) : '–'}</td><td class="n">${t ? pct(x.severe / t) : '–'}</td></tr>`); }
    h.push('</tbody></table></div>');
  }
  if (d.byClass && d.byClass.length) {
    h.push('<div class="blk"><h3 style="margin-top:14px">By road class</h3><table><thead><tr><th>Road class</th><th class="n">Observed links</th><th class="n">Analysed length</th><th class="n">Mean congested share</th><th>Note</th></tr></thead><tbody>');
    for (const x of d.byClass) h.push(`<tr><td>${esc(x.functional)}</td><td class="n">${nf(x.links, 0)}</td><td class="n">${esc(DC.kmText(x.analysedKm))}</td><td class="n">${pct(x.meanCong, 1)}</td><td>${x.small ? 'Small sample: under 1 km or 5 links observed; not drawn' : ''}</td></tr>`);
    h.push('</tbody></table></div>');
  }
  if (tt) h.push(TR.appendix(tt));
  if (any || tt) h.push('</section>');
  h.push(`<div class="foot">Replicity Argus ${esc(m.version || '')} · generated ${esc(dmyhm(o.generatedLocal || m.generatedLocal))}. Figures are computed from the project's ${[map ? 'snapshots' : '', tt ? 'travel-time readings' : ''].filter(Boolean).join(' and ')}; nothing in this report is modelled or estimated beyond the items marked Estimated. The colours of a traffic map hold no vehicle counts, speeds, travel times or origin–destination matrices, and Argus derives none from them.${tt ? ' Travel times and speeds come from Mapbox.' : ''}</div>`);
  h.push('</main>');
  if (!o.print && Object.keys(geos).length) {
    // Tooltips for the HTML file: the chart module and each chart's geometry, inline. JSON is made safe for <script>.
    const json = JSON.stringify(geos).replace(/</g, '\\u003c');
    const src = fs.readFileSync(require.resolve('../../../core/lib/charts'), 'utf8').replace(/<\/script/gi, '<\\/script');
    h.push(`<script>${src}</script><script type="application/json" id="argus-geo">${json}</script>`);
    h.push('<script>(function(){var g=JSON.parse(document.getElementById("argus-geo").textContent);document.querySelectorAll("figure[data-chart]").forEach(function(f){var s=f.querySelector("svg");if(s&&g[f.dataset.chart])ArgusCharts.hover(s,g[f.dataset.chart],{});});})();</script>');
  }
  h.push('</body></html>');
  return h.join('\n');
}

module.exports = { html };
