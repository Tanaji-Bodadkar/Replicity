'use strict';
// Dashboard: SVG chart builders, shared figures and number formats, the payload built from the export dataset and
// the ward / link analysis (missing data stays missing), the report document, and the weekday / road-class filters.
const test = require('node:test');
const assert = require('node:assert/strict');
const CH = require('../../../app/core/lib/charts');
const DC = require('../../../app/modules/dashboard/lib/dashcharts');
const DB = require('../../../app/modules/dashboard/lib/dashboard');
const report = require('../../../app/modules/dashboard/lib/report');
const dataset = require('../../../app/modules/exports/lib/dataset');

// A dataset.build()-like result: two days, four snapshots a day.
function fakeDataset(o = {}) {
  const frames = [];
  for (const date of ['2026-12-14', '2026-12-15']) {
    for (const [hhmm, km, ci, sh, sp] of [['0800', 4, 0.5, 0.3, 2], ['0830', 6, 0.7, 0.4, 3], ['0900', 2, 0.2, 0.1, 1], ['1800', 8, 0.9, 0.5, 4]]) {
      frames.push({ date, hhmm, congKm: o.noKm ? null : km, heavyKm: 1, ci, slowShare: sh, spots: sp, slowPx: 60, heavyPx: 30, severePx: 10, trafficPx: 1000, missingTiles: 0, simulated: !!o.simulated });
    }
  }
  const byH = new Map();
  for (const f of frames) { const h = +f.hhmm.slice(0, 2); const a = byH.get(h) || []; a.push(f); byH.set(h, a); }
  const m = a => a.reduce((x, y) => x + y, 0) / a.length;
  const hourly = [...byH.entries()].sort((a, b) => a[0] - b[0]).map(([hour, fs]) => ({ hour, frames: fs.length, days: new Set(fs.map(f => f.date)).size, meanCongKm: o.noKm ? null : m(fs.map(f => f.congKm)), meanCi: m(fs.map(f => f.ci)), meanSlowShare: m(fs.map(f => f.slowShare)), meanSpots: m(fs.map(f => f.spots)) }));
  return {
    meta: { project: { id: 'p', name: o.name || 'Test <city>', city: 'X' }, filterText: 'dates 2026-12-14 to 2026-12-15 · all times', generatedAt: '2026-12-17T00:00:00Z', generatedLocal: '2026-12-17T05:30:00+05:30', version: '0.3.0', simulated: !!o.simulated, intervalMin: 30, days: 2, firstFrame: '2026-12-14T08:00:00+05:30', lastFrame: '2026-12-15T18:00:00+05:30', usesCongKm: !o.noKm, hasOsm: !o.noKm, studyArea: { areaKm2: 8, masked: true }, sources: ['OpenStreetMap contributors (ODbL), fetched 2026-12-16.'], dataTypes: [{ type: 'Observed', meaning: 'Recorded' }, { type: 'Derived', meaning: 'Computed' }, { type: 'Estimated', meaning: 'Approx' }], notes: ['Map colours are not speeds.'] },
    frames, hourly,
    daily: ['2026-12-14', '2026-12-15'].map(date => ({ date, weekday: date === '2026-12-14' ? 'Monday' : 'Tuesday', frames: 4, completeness: 0.5, meanCongKm: o.noKm ? null : 5, maxCongKm: o.noKm ? null : 8, peakTime: '18:00', peakCongKm: 8, meanCi: 0.575, congKmh: 10 })),
    corridors: [{ name: 'MG Road', ref: '', classLabel: 'Primary road', kmh: 3.5, recurrence: 0.5, days: 2, peakDate: '2026-12-14', peakTime: '18:00' }],
  };
}
function fakeLinks() {
  const links = [
    { id: 'LK000001', name: 'A Road', functional: 'Arterial', length: 400, ranked: true, valid: 8, freq: 0.75, congHours: 3, meanCong: 0.6, analysedM: 400, conf: 'high', ward: 'W1' },
    { id: 'LK000002', name: '', ref: 'NH52', functional: 'Arterial', length: 600, ranked: true, valid: 8, freq: 0.75, congHours: 4, meanCong: 0.4, analysedM: 600, conf: 'medium', ward: 'W1' },
    { id: 'LK000003', name: '', functional: 'Local', length: 100, ranked: true, valid: 8, freq: 0.1, congHours: 0.5, meanCong: 0.1, analysedM: 100, conf: 'low', ward: 'W2' },
    { id: 'LK000004', name: 'Excluded', functional: 'Local', length: 300, ranked: false, valid: 8, freq: 1, congHours: 9, meanCong: 1, analysedM: 300, conf: 'excluded', excluded: true, ward: 'W2' },
    { id: 'LK000005', name: 'Never seen', functional: 'Collector', length: 200, ranked: false, valid: 0, freq: null, congHours: 0, meanCong: null, analysedM: 0, conf: 'low', ward: 'W2' },
  ];
  return {
    totals: { used: 8, wci: 23.4, wards: 2, linksRanked: 3, linksRecurring: 2, missingObs: 1, staleObs: 0, pctCongested: 0.3 },
    wards: [{ ward_id: 'W2', name: 'Two', rank: 2, wci: 10.5, valid: 8, snapshots: 8 }, { ward_id: 'W1', name: 'One', rank: 1, wci: 40.2, valid: 8, snapshots: 8 }, { ward_id: 'W3', name: 'No data', rank: null, wci: null, valid: 0, snapshots: 8 }],
    links, settings: { minValidObs: 3 }, network: { generation: 1 },
  };
}

test('charts: labels are escaped; time series puts days side by side and breaks at gaps', () => {
  const t = (d, h) => CH.tOf(d, h);
  const ts = CH.timeSeries([{ name: 'A', color: '#257DE0', points: [
    { t: t('2026-12-14', '0800'), y: 1, tip: ['1 km'] }, { t: t('2026-12-14', '0830'), y: 2 }, { t: t('2026-12-14', '0900'), y: 3 },
    { t: t('2026-12-14', '1800'), y: 4 }, { t: t('2026-12-15', '0800'), y: 5 }, { t: t('2026-12-15', '0830'), y: 6 },
  ] }], { w: 600, h: 200, label: 'Load <script>alert(1)</script>' });
  assert.ok(!ts.svg.includes('<script>'), 'the label is escaped');
  assert.ok(ts.svg.includes('&lt;script&gt;'));
  const xs = ts.geo.series[0].pts.map(p => p.x);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1], 'x grows with time');
  // The night between the two days takes no more width than one day's own span.
  assert.ok(xs[4] - xs[3] < xs[3] - xs[0], 'the night is not drawn to scale');
  // 08:00 → 09:00 → (gap to 18:00) → next day: three line pieces and one lone point (18:00).
  const pieces = (ts.svg.match(/stroke-width="2" stroke-linejoin/g) || []).length;
  assert.equal(pieces, 2, 'a line for 08:00–09:00 on each day');
  assert.ok(/<circle cx="[\d.]+" cy="[\d.]+" r="4"/.test(ts.svg), '18:00 alone is a dot, not joined across the gap');
  assert.deepEqual(ts.geo.series[0].pts[0].tip, ['1 km']);
  const empty = CH.timeSeries([{ name: 'A', color: '#000', points: [] }], {});
  assert.equal(empty.geo, null);
});
test('charts: the time axis of a day that reaches midnight ends with 24:00, inside the drawing', () => {
  for (const times of [['2330', '2350'], ['2347', '2348'], ['0000', '0030', '2330']]) {
    const ts = CH.timeSeries([{ name: 'A', color: '#257DE0', points: times.map((x, i) => ({ t: CH.tOf('2026-12-14', x), y: i + 1 })) }], { w: 600, h: 200 });
    assert.ok(!/NaN|undefined/.test(ts.svg), times.join(' ')); assert.match(ts.svg, />24:00</);
    assert.ok([...ts.svg.matchAll(/ x[12]?="(-?[\d.]+)"/g)].every(m => +m[1] >= 0 && +m[1] <= 600));
  }
});

test('charts: bars cap at 24 px, every mark keeps its tooltip, stacked parts at zero draw nothing', () => {
  const co = CH.columns([{ label: '14/12', value: 3, tip: 'a' }, { label: '15/12', value: 5, tip: 'b' }], { w: 600 });
  assert.equal(co.geo.items.length, 2);
  const widths = [...co.svg.matchAll(/<path d="M[\d.]+ [\d.]+v[-\d.]+a4 4 0 0 1 4 -4h([\d.]+)/g)].map(m => +m[1] + 8);
  assert.ok(widths.length === 2 && widths.every(w => w <= 24), 'bar width ' + widths);
  const hp = CH.hourProfile([{ name: 'A', color: '#1', values: Array.from({ length: 24 }, (_, h) => (h === 8 ? 2 : null)) }], { tips: Array.from({ length: 24 }, (_, h) => (h === 8 ? ['2 km'] : null)) });
  assert.equal(hp.geo.items.length, 24);
  assert.deepEqual(hp.geo.items[8].tip, ['2 km']);
  const hb = CH.hbars([{ label: 'A very long ward name that cannot fit in the label column at all', value: 30, tip: 'x' }], { w: 300 });
  assert.ok(hb.svg.includes('…'), 'long labels are shortened, not clipped');
  const sk = CH.stack([{ label: 'Mon', parts: [5, 0, 5], tips: ['s', 'h', 'v'] }], { names: ['Slow', 'Heavy', 'Severe'], colors: ['#1', '#2', '#3'] });
  assert.equal(sk.geo.items[0].segs.length, 2, 'the zero part has no segment');
  assert.deepEqual(sk.geo.items[0].segs.map(s => s.tip), ['s', 'v']);
});

test('figures: number formats, key-figure change and its direction', () => {
  assert.equal(DC.kpiText({ value: 0.4853, fmt: 'pct' }), '49%');
  assert.equal(DC.kpiText({ value: 8, fmt: 'hour' }), '08:00–08:59');
  assert.equal(DC.kpiText({ value: 4.4, dp: 1 }), '4.4');
  assert.equal(DC.kpiText({ value: 7.031, unit: 'km' }), '7.03 km');
  assert.equal(DC.kpiText({ value: 123456 }), '1,23,456', 'Indian digit grouping, as elsewhere in the app');
  assert.equal(DC.kpiText({ value: null }), '–');
  const km = v => ({ value: v, unit: 'km', better: 'down' });
  assert.deepEqual(DC.delta(km(9), km(10)), { text: '−1 km (−10%)', cls: 'better' });
  assert.deepEqual(DC.delta(km(9.5), km(10)), { text: '−0.50 km (−5.0%)', cls: 'better' });
  assert.equal(DC.delta({ value: 34.25, dp: 1, better: 'down' }, { value: 30, dp: 1 }).text, '+4.3 (+14%)', 'index values keep their decimals');
  assert.equal(DC.delta(km(11), km(10)).cls, 'worse');
  assert.equal(DC.delta(km(10), km(10)).text, 'no change');
  assert.equal(DC.delta({ value: 0.5, fmt: 'pct', better: 'down' }, { value: 0.4, fmt: 'pct' }).text, '+10.0 pts (+25%)');
  assert.equal(DC.delta({ value: 8, fmt: 'hour' }, { value: 9, fmt: 'hour' }), null, 'no change is computed between hours');
  assert.equal(DC.delta(km(3), { value: null }), null);
  assert.equal(DC.hourLabel(null), '–');
  assert.equal(DC.dmy('2026-12-07'), '07/12/2026');
});

test('payload: figures from the dataset and the analysis; missing stays missing', () => {
  const d = DB.build(fakeDataset(), fakeLinks(), {});
  assert.equal(d.kpis.snapshots.value, 8);
  assert.equal(d.kpis.meanCongKm.value, 5);
  assert.equal(d.kpis.slowShare.value, 0.325);
  assert.equal(d.kpis.peakHour.value, 18, 'the hour with the highest mean congested length');
  assert.equal(d.kpis.wci.value, 23.4);
  assert.equal(d.kpis.recurringLinks.value, 2);
  assert.equal(d.worst.hhmm, '1800');
  assert.deepEqual(d.wards.map(w => w.ward_id), ['W1', 'W2', 'W3'], 'ranked wards first, unranked last');
  assert.deepEqual(d.topLinks.map(l => l.id), ['LK000002', 'LK000001', 'LK000003'], 'by frequency, then congestion-hours; excluded and unranked links are left out');
  assert.equal(d.topLinks[0].name, 'NH52');
  // Road classes: length-weighted over links with valid observations; excluded and unobserved links are left out.
  const art = d.byClass.find(c => c.functional === 'Arterial'), loc = d.byClass.find(c => c.functional === 'Local');
  assert.equal(art.meanCong, +((0.6 * 0.4 + 0.4 * 0.6) / 1.0).toFixed(3));
  assert.equal(loc.analysedKm, 0.1, 'the excluded local link is not counted');
  assert.ok(!d.byClass.some(c => c.functional === 'Collector'), 'a link never observed adds nothing');
  // Little observed road behind a class (under 1 km or 5 links): kept, flagged, not drawn as a bar.
  assert.deepEqual(d.byClass.map(c => [c.functional, c.links, c.small]), [['Arterial', 2, true], ['Local', 1, true]]);
  const many = fakeLinks();
  for (let i = 0; i < 5; i++) many.links.push({ id: 'LK1' + i, functional: 'Collector', length: 300, ranked: true, valid: 8, freq: 0.2, congHours: 1, meanCong: 0.2, analysedM: 300, conf: 'high' });
  const col = DB.build(fakeDataset(), many, {}).byClass.find(c => c.functional === 'Collector');
  assert.deepEqual([col.links, col.analysedKm, col.small], [5, 1.5, false]);
  const fc = DC.figures(DB.build(fakeDataset(), many, {}), null, { w: 700 }).classes.svg;
  assert.ok(fc.includes('small sample: 0.10 km on 1 link'), 'the small class says why it has no bar');
  assert.equal((fc.match(/<path d=/g) || []).length, 1, 'only the Collector class gets a bar');
  assert.equal(d.quality.missingObs, 1);
  // Snapshots analysed but no link observed often enough to be ranked: the count is unknown, not zero.
  const few = fakeLinks(); few.totals.linksRanked = 0; few.totals.linksRecurring = 0;
  const fk = DB.build(fakeDataset(), few, {}).kpis.recurringLinks;
  assert.equal(fk.value, null);
  assert.equal(fk.sub, 'no link has 3 valid observations yet');
  assert.equal(d.severity.length, 2);
  // No road network: link figures are missing (not zero), and the congested length is not invented.
  const n = DB.build(fakeDataset({ noKm: true }), { none: 'osm' }, {});
  assert.equal(n.kpis.meanCongKm.value, null);
  assert.equal(n.kpis.peakHour.value, null);
  assert.equal(n.kpis.wci.value, null);
  assert.equal(n.kpis.recurringLinks.value, null);
  assert.equal(n.wards, null);
  assert.equal(n.links, null);
  assert.ok(n.kpis.meanCi.value > 0, 'pixel figures remain');
  // Hours with a single snapshot do not decide the peak when there are many snapshots.
  const ds = fakeDataset();
  for (let i = 0; i < 6; i++) ds.frames.push(Object.assign({}, ds.frames[0], { date: '2026-12-16', hhmm: '0' + (8 + (i % 2)) + '00' }));
  ds.hourly.push({ hour: 21, frames: 1, days: 1, meanCongKm: 50, meanCi: 1, meanSlowShare: 1, meanSpots: 1 });
  assert.notEqual(DB.build(ds, null, {}).kpis.peakHour.value, 21);
});

test('figures: drill-down keys and the fallback chart without a road network', () => {
  const d = DB.build(fakeDataset(), fakeLinks(), {});
  const f = DC.figures(d, null, { w: 700, pick: true });
  assert.equal(f.time.keys.length, 8);
  assert.deepEqual(f.time.keys[0], ['2026-12-14', '0800']);
  assert.deepEqual(f.daily.keys, ['2026-12-14', '2026-12-15']);
  assert.deepEqual(f.wards.keys, ['W1', 'W2'], 'wards without a WCI are not drawn');
  assert.ok(f.hourly && f.severity && f.classes);
  const cmp = DC.figures(d, d, { w: 700 });
  assert.ok(/Period B/.test(JSON.stringify(cmp.hourly.geo)) || cmp.hourly.svg.length > 0);
  const n = DB.build(fakeDataset({ noKm: true }), { none: 'osm' }, {});
  const fn = DC.figures(n, null, { w: 700 });
  assert.ok(fn.time && /Congestion index per snapshot/.test(fn.time.svg), 'congestion index over time instead of length');
  assert.equal(fn.wards, undefined);
});

test('report: one self-contained, escaped document with methodology, limitations and sources', () => {
  const d = DB.build(fakeDataset({ simulated: true, name: '<img src=x onerror=alert(1)>' }), fakeLinks(), {});
  const html = report.html(d, {});
  assert.ok(!html.includes('<img src=x'), 'project text is escaped');
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  for (const s of ['Key figures', 'Methodology', 'Limitations', 'Sources and licences', 'Appendix: chart data', 'simulated test snapshots', 'Estimated']) assert.ok(html.includes(s), s);
  assert.ok(html.includes('16/12/2026') && !html.includes('fetched 2026-12-16'), 'dates in DD/MM/YYYY');
  assert.ok(html.includes('dates 14/12/2026 to 15/12/2026'));
  assert.ok(/<script>/.test(html), 'the HTML file carries its tooltip script');
  assert.ok(!/<script/i.test(report.html(d, { print: true })), 'the printable document has none');
  const json = html.match(/<script type="application\/json" id="argus-geo">([\s\S]*?)<\/script>/)[1];
  assert.ok(!json.includes('<'), 'embedded JSON cannot close its script element');
  const cmp = report.html(d, { compare: d, labels: { a: 'A days', b: 'B days' } });
  assert.ok(cmp.includes('Compared with (B)') && cmp.includes('B days') && cmp.includes('WCI (B)'));
  const empty = DB.build(Object.assign(fakeDataset(), { frames: [], hourly: [], daily: [], corridors: [] }), fakeLinks(), {});
  const eh = report.html(empty, {});
  assert.ok(eh.includes('No snapshots match this selection') && !eh.includes('Appendix'), 'nothing to report, no empty appendix');
});

test('filters: weekdays and road classes are normalised and described', () => {
  const f = dataset.normFilters({ dows: [1, 2, 2, 9, 'x'], classes: ['Arterial', 5] });
  assert.deepEqual(f.dows, [1, 2]);
  assert.deepEqual(f.classes, ['Arterial']);
  assert.equal(dataset.normFilters({ dows: [0, 1, 2, 3, 4, 5, 6] }).dows, null, 'all seven days = no weekday filter');
  assert.equal(dataset.normFilters({}).dows, null);
  const t = dataset.describeFilters(f);
  assert.match(t, /weekdays Mon, Tue/);
  assert.match(t, /road classes Arterial \(ward and link figures only\)/);
});
