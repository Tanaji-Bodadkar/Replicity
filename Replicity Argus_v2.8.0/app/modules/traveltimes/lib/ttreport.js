'use strict';
/* Travel times in the Dashboard report and in the Excel workbook. Every figure is taken from the analysis that the Travel
   times screen shows (modules/traveltimes/lib/ttanalysis.js) and worded as there (modules/traveltimes/lib/ttexplain.js); nothing is worked out a second time.
   r: result of the analysis (r.compare is set when two periods are compared). */
const CH = require('../../../core/lib/charts');
const SCH = require('../../../core/lib/schedule');
const X = require('./ttexplain');
const soft = require('../../../core/lib/soft');
const REG = soft(() => require('../../explain/lib/metrics/registry'), { get: () => null });

const { F } = X, esc = CH.esc;
const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TRAVEL = '#257DE0', TYPICAL = '#566779';   // as on the screen
const TOP = 10, ROWS = 60;
const day = d => `${DN[SCH.weekday(d)]} ${SCH.toDMY(d)}`;
const n0 = v => F.int(v);
const pl = (n, w) => `${n0(n)} ${w}${n === 1 ? '' : 's'}`;
const has = r => !!(r && r.totals && r.meta.rounds > 0);

// Charts with tooltips, in the form report.js registers.
function figures(r, w) {
  const out = {};
  if (!has(r) || !r.totals.n) return out;
  const T0 = Date.UTC(2000, 0, 1), h = r.hours.filter(x => x.n > 0);
  if (h.length > 1) {
    const at = x => T0 + x.tod * 60000;
    out.ttHours = CH.timeSeries([
      { name: 'Travel time', color: TRAVEL, points: h.map(x => ({ t: at(x), y: x.travel, tip: [F.min(x.travel), x.label, x.typical == null ? 'no typical time' : `typical ${F.min(x.typical)}, ${F.dmin(x.delay)} (${F.dpct(x.delayPct)})`, pl(x.n, 'reading')] })) },
      { name: 'Typical time', color: TYPICAL, dash: true, points: h.filter(x => x.typical != null).map(x => ({ t: at(x), y: x.typical })) },
    ], { w, h: 220, label: 'Average travel time and typical time in minutes by time of day' });
  }
  const typ = r.items.filter(i => i.delayPct != null).sort((a, b) => b.delayPct - a.delayPct).slice(0, TOP);
  // Bars start at zero, so a subpath that was not slower than typical is given in words.
  if (typ.length > 1 && typ[0].delayPct > 0) out.ttItems = CH.hbars(typ.map(i => ({ label: X.label(i), value: i.delayPct > 0 ? i.delayPct : 0, na: i.delayPct > 0 ? null : `${F.dpct(i.delayPct)}: not slower than typical`, tip: [F.dpct(i.delayPct), X.label(i), `${F.min(i.travel)}, typical ${F.min(i.typical)}`, pl(i.nTyp, 'reading')] })), { w, valueFmt: F.dpct, labelW: 230, label: 'Average delay in percent of the typical time by subpath' });
  return out;
}
const th = (l, n) => `<th${n ? ' class="n"' : ''}>${esc(l)}</th>`;
const table = (heads, rows) => `<table><thead><tr>${heads.map(([l, n]) => th(l, n)).join('')}</tr></thead><tbody>${rows.map(c => `<tr>${c.map((v, i) => `<td${heads[i][1] ? ' class="n"' : ''}>${v == null || v === '' ? '–' : esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

// o: { fig(id, caption, type, extra) -> html, labels }
function section(r, o) {
  if (!has(r)) return '';
  const t = r.totals, h = ['<h2>Travel times</h2>'], src = r.meta.sources, sim = src.simulated;
  h.push(`<p class="sub">${esc(`Readings ${X.period(r)}.`)} Mapbox (Directions API, profile driving-traffic) gave the travel time, the typical time and the length of every reading. Averages, delays and speeds are calculated from them.${src.linktt ? ` ${pl(src.linktt, 'reading')} come from files of the Mapbox collector script.` : ''}</p>`);
  if (sim) h.push(`<div class="warn">${pl(sim, 'travel-time reading')} come from a test server and are not real traffic.</div>`);
  if (!t.n) { h.push(`<p>No request of this selection brought a travel time (${pl(t.failed, 'failed request')}).</p>`); return h.join('\n'); }
  h.push('<div class="kpis">' + X.KPIS.map(k => `<div class="kpi" data-kpi="tt-${k.key}"><div class="l">${esc(k.label)}</div><div class="v">${esc(k.v(t))}</div><div class="s">${esc(k.sub(t))}</div><span class="t Derived">Derived</span></div>`).join('') + '</div>');
  const said = X.summary(r).filter(x => x.kind !== 'limitation');
  if (said.length) h.push('<h3 style="margin-top:14px">What the readings show</h3><ul>' + said.map(x => `<li>${esc(x.text)}${x.evidence ? ` <span class="faint">(${esc(x.evidence)})</span>` : ''}</li>`).join('') + '</ul>');
  h.push(o.fig('ttHours', 'Average travel time by time of day (minutes)', 'Derived', `<span style="color:${TRAVEL}">━</span> travel time, <span style="color:${TYPICAL}">╌</span> typical time; mean of all subpaths`));
  const note = X.chartNote('hours', r); if (note) h.push(`<p class="faint">${esc(note)}</p>`);
  h.push(o.fig('ttItems', `Delay in percent of the typical time${r.items.length > TOP ? `, the ${TOP} subpaths with the largest delay` : ' by subpath'}`, 'Derived'));
  const c = r.compare;
  if (c) {
    h.push('<h3 style="margin-top:14px">Difference between the two periods</h3>');
    if (!c.pairs) h.push('<p>The two periods have no reading of the same subpath at the same time of day, so they cannot be compared.</p>');
    else h.push(`<p class="faint">Only subpaths and times of day with readings in both periods (${pl(c.pairs, 'matched pair')}), so these averages can differ from the key figures above.</p>` + table([['Average of the matched pairs'], ['A', 1], ['B', 1], ['A minus B', 1]], [
      ['Travel time', F.min(c.a.travel), F.min(c.b.travel), `${F.dmin(c.diff.travel)} (${F.dpct(c.diff.travelPct)})`], ['Delay', F.dmin(c.a.delay), F.dmin(c.b.delay), F.dmin(c.diff.delay)], ['Speed', F.kmh(c.a.speed), F.kmh(c.b.speed), F.dkmh(c.diff.speed)]]));
  }
  h.push('<h3 style="margin-top:14px">Subpaths</h3>' + table([['Route'], ['Subpath'], ['Readings', 1], ['Travel time', 1], ['Typical', 1], ['Delay', 1], ['Delay %', 1], ['Speed', 1], ['Coverage', 1]],
    r.items.slice(0, ROWS).map(i => [i.route, X.label(i), n0(i.n), F.min(i.travel), F.min(i.typical), F.dmin(i.delay), F.dpct(i.delayPct), F.kmh(i.speed), F.share(i.coverage)])));
  if (r.items.length > ROWS) h.push(`<p class="faint">The first ${ROWS} of ${n0(r.items.length)} subpaths. The travel-time export holds all of them.</p>`);
  return h.join('\n');
}
// Definitions for the methodology table: [label, formula or meaning].
const methods = r => (has(r) ? X.KPIS.map(k => { const m = REG.get(k.id); return [k.label, m ? `${m.simple} ${m.formula}`.trim() : '']; }) : []);
const limits = r => (has(r) && r.totals.n ? X.summary(r).filter(x => x.kind === 'limitation').map(x => x.text) : []);
// Kinds of values for the list of data types; alone: the report holds nothing but travel times.
const dataTypes = (r, alone) => (has(r) ? [{ type: 'From Mapbox', meaning: 'Travel time, typical time, distance and congestion level of each reading, as returned by the Directions API and stored unchanged. Mapbox estimates them from live and past traffic; they are not measured vehicle runs.' }]
  .concat(alone ? [{ type: 'Derived', meaning: 'Calculated by Argus from the Mapbox values, with the formula given above.' }] : []) : []);
const source = r => (has(r) ? `Travel times: Mapbox Directions API, profile driving-traffic (© Mapbox).${r.meta.sources.simulated ? ' SOME READINGS COME FROM A TEST SERVER.' : ''}` : '');
const quality = r => { const t = r.totals; return `${n0(t.n)} of ${pl(t.expected, 'expected reading')} are valid (${F.share(t.coverage)})${t.failed ? `; ${pl(t.failed, 'request')} failed` : ''}${t.missedRounds ? `; ${pl(t.missedRounds, 'round')} missed or skipped` : ''}. Missing readings are never replaced.`; };
function appendix(r) {
  if (!has(r) || !r.totals.n) return '';
  const cols = l => [[l], ['Readings', 1], ['Travel time', 1], ['Typical', 1], ['Delay', 1], ['Delay %', 1], ['Speed', 1]], row = (l, x) => [l, n0(x.n), F.min(x.travel), F.min(x.typical), F.dmin(x.delay), F.dpct(x.delayPct), F.kmh(x.speed)];
  return `<div class="blk"><h3 style="margin-top:14px">Travel times by time of day</h3>${table(cols('Time'), r.hours.map(x => row(x.label, x)))}</div><div class="blk"><h3 style="margin-top:14px">Travel times by day</h3>${table(cols('Day'), r.days.map(x => row(day(x.date), x)))}</div>`;
}
module.exports = { has, figures, section, methods, dataTypes, limits, source, quality, appendix };
