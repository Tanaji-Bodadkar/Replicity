'use strict';
// Travel times outside their own screen: the Dashboard report (modules/traveltimes/lib/ttreport.js), the sheet of the Excel workbook
// and the folder of the project package. Every figure must be the one of the analysis (modules/traveltimes/lib/ttanalysis.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../../../app/core/lib/projects');
const X = require('../../../app/modules/traveltimes/lib/ttexplain');
const DB = require('../../../app/modules/dashboard/lib/dashboard');
const DS = require('../../../app/modules/exports/lib/dataset');
const TR = require('../../../app/modules/traveltimes/lib/ttreport');
const EXP = require('../../../app/modules/exports/lib');
const IPC = require('../../../app/modules/traveltimes/main');
const report = require('../../../app/modules/dashboard/lib/report');
const { readTable } = require('../../../app/core/lib/tableread');
const { ZipFile } = require('../../../app/core/lib/zip');
const { build } = require('../../support/sample-project');
const { context } = require('../../support/source');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-ttr-')), F = X.F;
let s, svc, ctx;
test.before(() => {
  s = build(root, { days: 4 });
  // The service as main.js registers it, without the window: its worker thread does the work.
  ctx = context({ logger: { warn: m => { throw new Error(m); } } }); svc = IPC.register(ctx);
});
test.after(() => { ctx.fire('quit'); fs.rmSync(root, { recursive: true, force: true }); });
const dash = (id, f = {}) => DB.build(DS.build(id, f, { lite: true }), null, {});
const text = h => h.replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

test('the selection of the Dashboard and of the export window becomes a travel-time selection', () => {
  assert.deepEqual(IPC.asQuery({ dateFrom: '2026-12-21', dateTo: '2026-12-22', from: '1700', to: '2100', dows: [1], classes: ['Local'] }), { dates: null, dateFrom: '2026-12-21', dateTo: '2026-12-22', from: '17:00', to: '21:00', dows: [1], routes: [], ids: [] });
  assert.deepEqual(IPC.asQuery({ dates: ['2026-12-21'], timeFrom: '08:00', timeTo: '11:00' }), { dates: ['2026-12-21'], dateFrom: null, dateTo: null, from: '08:00', to: '11:00', dows: [], routes: [], ids: [] });
  assert.equal(IPC.filterText(IPC.asQuery({ dates: ['2026-12-21'], timeFrom: '08:00', timeTo: '11:00' })), '21/12/2026 · 08:00–11:00'); assert.equal(IPC.filterText(IPC.asQuery({})), 'all dates');
});

test('Dashboard report: key figures, table and charts are those of the analysis; the selection applies', async () => {
  for (const q of [{}, { dateFrom: s.to, dateTo: s.to }, { from: '1700', to: '2100' }]) {
    const r = await svc.selection(s.id, q), html = report.html(dash(s.id), { travel: r }), t = text(html);
    assert.equal(r.totals.n, [...s.expected.keys()].filter(k => { const p = require('../../../app/core/lib/schedule').localParts(+k.split('|')[1], 'Asia/Kolkata'); return (!q.dateFrom || p.date === q.dateFrom) && (!q.from || (p.min >= 1020 && p.min <= 1260)); }).length, 'the readings of the selection');
    for (const k of X.KPIS) { const m = html.match(new RegExp(`data-kpi="tt-${k.key}"[\\s\\S]*?<div class="v">(.*?)</div><div class="s">(.*?)</div>`)); assert.equal(text(m[1]).trim(), k.v(r.totals), k.key); assert.equal(text(m[2]).trim(), k.sub(r.totals), k.key); }
    for (const i of r.items) assert.ok(t.includes([X.label(i), F.int(i.n), F.min(i.travel), F.min(i.typical), F.dmin(i.delay), F.dpct(i.delayPct), F.kmh(i.speed), F.share(i.coverage)].join(' ')), X.label(i));
    for (const h of r.hours) assert.ok(t.includes(`${h.label} ${F.int(h.n)} ${F.min(h.travel)}`), h.label);
    for (const c of ['ttHours', 'ttItems']) assert.match(html, new RegExp(`data-chart="${c}"`)); assert.match(html, /argus-geo/);
    // The points stand at their time of day: in order, evenly, and over the whole width of the chart.
    const pts = TR.figures(r, 700).ttHours.geo.series[0].pts, h = r.hours.filter(x => x.n), k = (pts[pts.length - 1].x - pts[0].x) / (h[h.length - 1].tod - h[0].tod);
    assert.equal(pts.length, h.length); assert.ok(pts[pts.length - 1].x - pts[0].x > 400, 'the chart uses its width');
    pts.forEach((p, i) => assert.ok(Math.abs(p.x - pts[0].x - k * (h[i].tod - h[0].tod)) < 0.5, h[i].label));
    assert.match(t, /come from a test server and are not real traffic/); assert.match(t, /Typical is not free flow/); assert.match(t, /Mapbox Directions API, profile driving-traffic \(© Mapbox\)/);
    assert.match(t, /From Mapbox Travel time, typical time, distance and congestion level of each reading/); assert.doesNotMatch(t, /OpenStreetMap|snapshots every|Congestion index|WorldCover/, 'nothing about the traffic map in a report without it');
    assert.match(t, /This report holds only the travel times/); assert.doesNotMatch(t, /there are no figures to report/);
    assert.doesNotMatch(t, /undefined|NaN|\bnull\b|\[object/);
  }
});
test('Dashboard report without travel times: no empty section, and no wrong statement about travel times', async () => {
  const p = P.create({ name: 'No readings', bbox: { s: 19.86, w: 75.30, n: 19.90, e: 75.35 }, provider: 'mock' });
  assert.equal(await svc.selection(p.id, {}), null); assert.equal(await svc.files(p.id, {}, path.join(root, 'never')), null); assert.equal(fs.existsSync(path.join(root, 'never')), false);
  const t = text(report.html(dash(p.id), { travel: null }));
  assert.doesNotMatch(t, /Travel-time readings|Travel times are independent|Argus does not produce/); assert.match(t, /Argus derives none from them/); assert.match(t, /there are no figures to report/);
  assert.match(text(report.html(dash(p.id), { travelError: 'worker <stopped>' })), /could not be analysed and are missing here: worker <stopped>/);
});
test('Dashboard report of two periods: the matched pairs of the comparison, with a note on what they are', async () => {
  const r = await svc.selection(s.id, { dateFrom: s.to, dateTo: s.to }, { dateFrom: s.from, dateTo: s.from }), c = r.compare, t = text(report.html(dash(s.id), { travel: r }));
  assert.ok(c.pairs > 0); assert.ok(t.includes(`readings in both periods (${F.int(c.pairs)} matched pairs)`));
  assert.ok(t.includes(`Travel time ${F.min(c.a.travel)} ${F.min(c.b.travel)} ${F.dmin(c.diff.travel)} (${F.dpct(c.diff.travelPct)})`)); assert.ok(t.includes(`Speed ${F.kmh(c.a.speed)} ${F.kmh(c.b.speed)} ${F.dkmh(c.diff.speed)}`));
  const none = await svc.selection(s.id, { from: '0700', to: '0800' }, { dateFrom: '2020-01-01', dateTo: '2020-01-02' }); if (none) assert.match(text(report.html(dash(s.id), { travel: none })), /cannot be compared/);
});
test('only failed requests: said in words, no figure and no chart', () => {
  const r = { meta: { rounds: 1, sources: { mapbox: 4 }, tz: 'UTC', q: {}, first: 0, last: 0, settings: {} }, totals: { n: 0, failed: 4, expected: 4, coverage: 0 }, items: [], hours: [], days: [] };
  const h = TR.section(r, { fig: () => 'CHART' }); assert.match(h, /No request of this selection brought a travel time \(4 failed requests\)/); assert.doesNotMatch(h, /CHART|class="kpi"/); assert.deepEqual(TR.figures(r, 700), {}); assert.equal(TR.appendix(r), '');
});
test('names from the project are escaped', async () => {
  const r = await svc.selection(s.id, {}); r.items[0].name = '<img src=x onerror=alert(1)>'; r.items[0].route = '<b>R</b>';
  const h = report.html(dash(s.id), { travel: r }); assert.ok(!h.includes('<img src=x') && !h.includes('<b>R</b>')); assert.ok(h.includes('&lt;img src=x onerror=alert(1)&gt;'));
});
test('Excel workbook: one row per subpath with the values of the analysis; listed in the summary and the data dictionary', async () => {
  const f = path.join(root, 'w.xlsx'), hooks = { travelTimes: { selection: q => svc.selection(s.id, q), files: (q, d) => svc.files(s.id, q, d) } };
  await EXP.run(s.id, { format: 'xlsx', filters: { dates: [s.to] }, options: { charts: true } }, f, null, hooks);
  const r = await svc.selection(s.id, { dates: [s.to] }), wb = readTable(fs.readFileSync(f), 'w.xlsx'), sh = wb.sheets.find(x => x.name === 'Travel Times');
  const head = sh.rows[3], at = l => head.indexOf(l); assert.ok(at('Average travel time (min)') > 0, head.join('|'));
  assert.equal(sh.rows.length - 4, r.items.length);
  r.items.forEach((i, k) => {
    const row = sh.rows[4 + k], same = (l, v) => (v == null ? assert.ok(row[at(l)] == null || row[at(l)] === '', l) : assert.ok(Math.abs(+row[at(l)] - v) < 1e-9, `${l}: ${row[at(l)]} against ${v}`));
    assert.equal(row[at('Subpath ID')], i.id); same('Average travel time (min)', i.travel); same('Average typical time (min)', i.typical); same('Average delay (min)', i.delay); same('Average speed (km/h)', i.speed); same('Valid readings', i.n); same('Your reference length (m)', i.refLengthM); same('Coverage (valid ÷ expected)', i.coverage);
  });
  const all = wb.sheets.map(x => x.rows.map(y => y.join(' ')).join('\n')), sum = all[wb.sheets.findIndex(x => x.name === 'Project Summary')], dict = all[wb.sheets.findIndex(x => x.name === 'Data Dictionary')];
  assert.match(sum, /From Mapbox Travel time, typical time, distance/); assert.match(sum, /Travel Times Subpaths with travel time/); assert.match(sum, /Mapbox Directions API/); assert.match(sum, /severity and area do not apply/); assert.match(dict, /Travel Times Average delay \(min\)/);
  // Without readings in the selection there is no empty sheet, and the summary says so.
  await EXP.run(s.id, { format: 'xlsx', filters: { dates: ['2020-01-01'] }, options: {} }, f, null, hooks);
  const w2 = readTable(fs.readFileSync(f), 'w.xlsx'); assert.equal(w2.sheets.find(x => x.name === 'Travel Times'), undefined); assert.match(w2.sheets[0].rows.map(y => y.join(' ')).join('\n'), /has travel times, but none in this selection/);
});
test('project package: a folder with every reading of the selection, as ZIP and as folder; no temporary files stay', async () => {
  const hooks = { travelTimes: { selection: q => svc.selection(s.id, q), files: (q, d) => svc.files(s.id, q, d) } }, r = await svc.selection(s.id, { dates: [s.to] }), before = fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('argus-traveltimes-')).length;
  const names = ['readings.csv', 'subpaths.csv', 'times_of_day.csv', 'routes.geojson', 'columns.csv', 'metadata.json'];
  await EXP.run(s.id, { format: 'project', filters: { dates: [s.to] }, options: { container: 'zip' } }, path.join(root, 'p.zip'), null, hooks);
  await EXP.run(s.id, { format: 'project', filters: { dates: [s.to] }, options: { container: 'folder' } }, path.join(root, 'p'), null, hooks);
  const z = new ZipFile(path.join(root, 'p.zip')), get = n => z.readEntry ? z.readEntry(z.entries.find(e => e.name === n)) : null, inZip = z.entries.map(e => e.name);
  for (const n of names) { assert.ok(inZip.includes('traveltimes/' + n), n); assert.ok(fs.existsSync(path.join(root, 'p', 'traveltimes', n)), n); }
  const csv = fs.readFileSync(path.join(root, 'p', 'traveltimes', 'readings.csv'), 'utf8').trim().split('\r\n'); assert.equal(csv.length - 1, r.totals.n + r.totals.failed);
  const meta = JSON.parse(fs.readFileSync(path.join(root, 'p', 'traveltimes', 'metadata.json'))); assert.equal(meta.totals.travel, r.totals.travel); assert.equal(meta.sources.simulated, csv.length - 1); assert.ok(meta.filters.length > 5);
  assert.match(fs.readFileSync(path.join(root, 'p', 'README.txt'), 'utf8'), /traveltimes\/ +Travel times from Mapbox/); assert.ok(inZip.includes('README.txt')); if (z.close) z.close(); void get;
  assert.equal(fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('argus-traveltimes-')).length, before);
});
