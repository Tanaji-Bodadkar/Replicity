'use strict';
// Analysis of travel times (modules/traveltimes/lib/ttanalysis.js), the exports (modules/traveltimes/lib/ttexport.js) and the worker (modules/traveltimes/lib/ttworker.js), against
// figures worked out by hand and, when ARGUS_TT_REPORT points to it, against the user's own report of recorded readings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const TA = require('../../../app/modules/traveltimes/lib/ttanalysis');
const TT = require('../../../app/modules/traveltimes/lib/ttmath');
const ST = require('../../../app/modules/traveltimes/lib/ttstore');
const SPS = require('../../../app/modules/subpaths/lib/subpaths');
const X = require('../../../app/modules/traveltimes/lib/ttexport');
const { client } = require('../../../app/core/lib/analytics');

const TZ = 'Asia/Kolkata', T = s => Date.parse(s + '+05:30'), near = (a, b, e = 1e-9) => assert.ok(a != null && Math.abs(a - b) < e, `${a} is not ${b}`);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'argus-tta-'));
const pt = (lat, lon) => ({ lat, lon });
const sp = (n, x = {}) => Object.assign({ id: 'SP000' + n, ref: 'R' + n, route: 'Main', name: 'S' + n, from: 'A' + n, to: 'A' + (n + 1), start: pt(19.88, 75.30 + n / 100), end: pt(19.88, 75.31 + n / 100), via: [], refLengthM: 1000 }, x);
const row = (it, slot, durS, typS, x = {}) => Object.assign({ v: 1, id: it.id, ref: it.ref, def: ST.defKey(it), job: 'C0001', slot, round: slot, req: slot + 400, res: slot + 900, status: durS == null ? 'Timeout' : 'OK', tries: 1, dur: durS, typ: typS, dist: durS == null ? null : 1000, snapS: 1, snapE: 1, geom: null, src: 'mapbox' }, x);
const defsOf = items => Object.fromEntries(items.map(i => [ST.defKey(i), ST.defOf(i)]));
const run = (items, rows, x = {}) => TA.analyse(Object.assign({ rows, defs: defsOf(items), items, tz: TZ, q: {} }, x));

test('means, delay, speeds and shares follow from the readings; a failed reading is never a zero', () => {
  const a = sp(1);
  const r = run([a], [row(a, T('2026-12-21T09:00'), 120, 60), row(a, T('2026-12-21T09:10'), 60, 60), row(a, T('2026-12-21T09:20'), 240, 120), row(a, T('2026-12-21T09:30'), null, null)]);
  const i = r.items[0];
  assert.deepEqual([i.n, i.failed, i.expected], [3, 1, 4]); near(i.coverage, 0.75);
  near(i.travel, (2 + 1 + 4) / 3); near(i.typical, (1 + 1 + 2) / 3); near(i.delay, (1 + 0 + 2) / 3); near(i.delayPct, 100 * 3 / 4); near(i.ratio, 7 / 4);
  near(i.speed, (30 + 60 + 15) / 3); near(i.flowSpeed, 3 / (7 / 60)); near(i.median, 2); assert.deepEqual([i.min, i.max], [1, 4]);
  near(i.slowShare, 2 / 3); assert.equal(i.enough, false); assert.equal(i.consistent, false);
  assert.equal(i.p95, null); assert.equal(i.tti, null); assert.equal(i.pti, null); near(i.slowerShare, 2 / 3);
  assert.deepEqual(r.quality.failedWhy, [['Timeout', 1]]); near(r.totals.travel, i.travel);
  assert.equal(r.slots.find(s => s.hhmm === '09:30').travel, null); assert.equal(r.slots.length, 4);
});
test('without a typical time there is no delay, not a delay of zero', () => {
  const a = sp(1), r = run([a], [row(a, T('2026-12-21T09:00'), 120, null), row(a, T('2026-12-21T09:10'), 120, 60)]);
  assert.deepEqual([r.totals.n, r.totals.nTyp, r.totals.noTypical], [2, 1, 1]); near(r.totals.delay, 1); near(r.totals.delayPct, 100); near(r.totals.travel, 2);
  assert.equal(run([a], [row(a, T('2026-12-21T09:00'), 120, null)]).totals.delay, null);
});
test('possibly without live traffic: a travel time equal to the typical one, or no typical time; unknown congestion levels are no sign of it', () => {
  const a = sp(1), at = h => T('2026-12-21T' + h), cong = known => ({ cong: { totalM: 1000, knownM: known, m: { low: known, moderate: 0, heavy: 0, severe: 0, unknown: 1000 - known }, mean: known ? 10 : null } });
  const q = (...rows) => { const r = run([a], rows); return [r.quality.noTraffic, r.items[0].noTraffic, r.quality.noLevels, r.quality.asked]; };
  // As Mapbox answers in India: no level known, but travel times that differ from the typical ones.
  assert.deepEqual(q(row(a, at('09:00'), 514.045, 569.631, cong(0)), row(a, at('09:10'), 680.83, 574.646, cong(0))), [0, 0, 2, 2]);
  assert.deepEqual(q(row(a, at('09:00'), 569.631, 569.631, cong(0)), row(a, at('09:10'), 120, null, cong(900)), row(a, at('09:20'), 120, 100, cong(900)), row(a, at('09:30'), 120, 100), row(a, at('09:40'), null, null)), [2, 2, 2, 3]);
});
test('a reading without a length (an imported file can lack it) has a travel time, and no part in speed and length', () => {
  const a = sp(1), b = sp(2), at = h => T('2026-12-21T' + h), NO = { dist: null };
  const r = run([a], [row(a, at('09:00'), 120, 60), row(a, at('09:10'), 60, 60, NO), row(a, at('09:20'), 240, 120)]), i = r.items[0];
  assert.equal(i.n, 3); near(i.travel, 7 / 3); near(i.delay, (1 + 0 + 2) / 3);
  near(i.speed, (30 + 15) / 2); near(i.flowSpeed, 2 / (6 / 60)); near(i.distM, 1000);
  near(r.totals.speed, i.speed); near(r.totals.flowSpeed, i.flowSpeed);
  // No length at all: no speed, not a speed of zero.
  const n = run([a], [row(a, at('09:00'), 120, 60, NO)]).items[0]; assert.deepEqual([n.speed, n.flowSpeed, n.distM], [null, null, null]); near(n.travel, 2);
  // A trip over two subpaths has a length only when every part has one.
  const trip = x => run([a, b], [row(a, at('09:00'), 120, 60), row(b, at('09:00'), 60, 60, x)]).routes[0].trips[0];
  near(trip({}).travel, 3); near(trip({}).distM, 2000); near(trip(NO).travel, 3); assert.equal(trip(NO).distM, null); assert.equal(trip(NO).speed, null);
});
test('filters: dates, times over midnight, weekdays, routes; removed subpaths keep their readings', () => {
  const a = sp(1), b = sp(2, { route: 'Other' }), rows = [];
  for (const d of ['20', '21', '22']) for (const h of ['00:30', '08:00', '23:30']) rows.push(row(a, T(`2026-12-${d}T${h}`), 60, 60), row(b, T(`2026-12-${d}T${h}`), 120, 60));
  const n = q => run([a, b], rows, { q }).totals.n;
  assert.deepEqual([n({}), n({ dateFrom: '2026-12-21', dateTo: '2026-12-21' }), n({ from: '23:00', to: '01:00' }), n({ from: '08:00', to: '08:00' }), n({ dows: [0] }), n({ routes: ['Other'] }), n({ ids: ['SP0001'] })], [18, 6, 12, 6, 6, 9, 9]);
  const gone = TA.analyse({ rows, defs: defsOf([a, b]), items: [a], tz: TZ, q: {} });
  assert.equal(gone.items.find(i => i.id === 'SP0002').removed, true); assert.equal(gone.items.length, 2);
});
test('often slower: only with enough readings, at the chosen limits; the length is not counted for the others', () => {
  const a = sp(1), b = sp(2, { refLengthM: 3000 }), c = sp(3), rows = [];
  for (let k = 0; k < 12; k++) { rows.push(row(a, T('2026-12-21T09:00') + k * 6e5, k < 7 ? 80 : 60, 60)); rows.push(row(b, T('2026-12-21T09:00') + k * 6e5, 60, 60)); }
  for (let k = 0; k < 4; k++) rows.push(row(c, T('2026-12-21T09:00') + k * 6e5, 200, 60));
  const r = run([a, b, c], rows);
  assert.deepEqual(r.items.map(i => [i.ref, i.enough, i.consistent]), [['R1', true, true], ['R2', true, false], ['R3', false, false]]);
  assert.deepEqual([r.totals.judged, r.totals.judgedM, r.totals.consistent, r.totals.consistentM], [2, 4000, 1, 1000]);
  assert.equal(run([a, b, c], rows, { settings: { consistentPct: 60 } }).totals.consistent, 0);
  assert.equal(run([a, b, c], rows, { settings: { minReadings: 4 } }).totals.consistent, 2);
});
test('low-traffic reference, Travel Time Index and planning time index need enough readings', () => {
  const a = sp(1), rows = [];
  for (let k = 0; k < 6; k++) rows.push(row(a, T('2026-12-21T01:00') + k * 6e5, 50 + k * 4, 60)); // 50 … 70 s, median 60 s
  for (let k = 0; k < 20; k++) rows.push(row(a, T('2026-12-21T09:00') + k * 6e5, 90, 60));
  const q = { from: '09:00', to: '20:00' }, i = run([a], rows, { q }).items[0];
  near(i.refTime, 1); assert.equal(i.refN, 6); near(i.tti, 1.5); near(i.pti, 1.5); near(i.buffer, 0);
  assert.equal(run([a], rows, { q, settings: { refMin: 7 } }).items[0].tti, null);
  assert.equal(run([a], rows, { q, settings: { p95Min: 21 } }).items[0].pti, null);
  const moved = Object.assign({}, a, { end: pt(19.89, 75.32) }), later = [...rows, row(moved, T('2026-12-22T09:00'), 90, 60)];
  assert.equal(TA.analyse({ rows: later, defs: defsOf([a, moved]), items: [moved], tz: TZ, q: { dateFrom: '2026-12-22' } }).items[0].refN, 0, 'readings of the earlier coordinates are not a reference for the new ones');
});
test('missed rounds lower the coverage of the subpaths they would have covered', () => {
  const a = sp(1), b = sp(2), job = { id: 'C0001', source: 'mapbox', subpaths: ['SP0001'] };
  const rows = [row(a, T('2026-12-21T09:00'), 60, 60), row(b, T('2026-12-21T09:00'), 60, 60)];
  const r = run([a, b], rows, { jobs: [job], history: [{ job: 'C0001', t: T('2026-12-21T09:10'), st: 'missed', why: 'Argus was not running' }, { job: 'C0009', t: T('2026-12-21T09:10'), st: 'missed' }] });
  assert.deepEqual(r.items.map(i => i.expected), [2, 1]); near(r.totals.coverage, 2 / 3); assert.deepEqual(r.quality.missedWhy, [['Argus was not running', 1]]);
});
test('trips: only consecutive subpaths, only complete rounds, no double counting where lines overlap', () => {
  const a = sp(1), b = sp(2), back = sp(3, { start: a.end, end: a.start, from: 'A2', to: 'A1' });
  const g1 = [[75.31, 19.88], [75.32, 19.88]], g2 = [[75.32, 19.88], [75.33, 19.88]], g3 = [[75.32, 19.88], [75.31, 19.88]];
  const geoms = new Map([['g1', g1], ['g2', g2], ['g3', g3], ['g4', [[75.315, 19.88], [75.33, 19.88]]]]);
  const t1 = T('2026-12-21T09:00'), t2 = T('2026-12-21T09:10');
  const rows = [row(a, t1, 60, 60, { geom: 'g1' }), row(b, t1, 120, 60, { geom: 'g2' }), row(back, t1, 60, 60, { geom: 'g3' }), row(a, t2, 60, 60, { geom: 'g1' }), row(b, t2, null, null)];
  let R = run([a, b, back], rows, { geoms }).routes[0];
  const trip = R.trips.find(t => t.ids.join() === 'SP0001,SP0002');
  assert.ok(trip, JSON.stringify(R.trips)); assert.deepEqual([trip.n, trip.partial], [1, 1]); near(trip.travel, 3); near(trip.typical, 2); near(trip.delay, 1); near(trip.speed, 40);
  assert.deepEqual(R.overlaps, [], 'the opposite direction is not an overlap');
  R = run([a, b, back], rows.map(r => (r.geom === 'g2' ? Object.assign({}, r, { geom: 'g4' }) : r)), { geoms }).routes[0];
  assert.deepEqual(R.overlaps.map(o => [o.a, o.b]), [['SP0001', 'SP0002']]); near(R.overlaps[0].m, 523, 25);
  assert.ok(R.trips.find(t => t.ids.includes('SP0002')).overlap, 'no total for overlapping subpaths');
});
test('periods are compared only where both have readings of the same subpath at the same time of day', () => {
  const a = sp(1), D = (d, h, s) => row(a, T(`2026-12-${d}T${h}`), s, 60);
  const c = run([a], [D('21', '09:00', 120), D('21', '18:00', 600), D('20', '09:00', 60), D('20', '12:00', 900)], { q: { dateFrom: '2026-12-21', dateTo: '2026-12-21' }, compareQ: { dateFrom: '2026-12-20', dateTo: '2026-12-20' } }).compare;
  assert.equal(c.pairs, 1); near(c.a.travel, 2); near(c.b.travel, 1); near(c.diff.travel, 1); near(c.diff.travelPct, 100); near(c.diff.delay, 1); near(c.items[0].diff.travel, 1);
  assert.equal(run([a], [D('21', '09:00', 120)], { compareQ: { dateFrom: '2026-12-01', dateTo: '2026-12-01' } }).compare.diff.travel, null);
});
test('the worker reads the stored files, and the exports repeat the figures of the screen', async () => {
  const dir = tmp(), w = client(path.join(__dirname, '..', '..', '..', 'app', 'modules', 'traveltimes', 'lib', 'ttworker.js'), { name: 'Travel-time worker' });
  try {
    const store = SPS.load(dir), a = SPS.addItem(store, { ref: 'N1', route: 'Main', from: 'A', to: 'B', start: pt(19.88, 75.31), end: pt(19.88, 75.32), refLengthM: 1000 }, { kind: 'manual' });
    for (const [t, dur] of [['2026-12-21T01:00', 60], ['2026-12-21T09:00', 90], ['2026-12-22T09:00', 150]]) { const s = T(t), rw = new ST.RoundWriter(dir, [a], { slot: s, round: s, tz: TZ, job: 'C0001', src: 'mapbox', profile: 'driving-traffic' }); rw.add(a, { status: 'OK', dur, typ: 60, dist: 1000, req: s, res: s, geometry: [[75.31, 19.88], [75.32, 19.88]] }); rw.close(); }
    const base = { pdir: dir, pid: 'demo', project: 'Demo', app: 'test', tz: TZ, items: store.items, q: { from: '09:00', to: '09:00' }, settings: { refMin: 1 } };
    const r = await w.call('analyse', base), i = r.items[0];
    assert.equal(i.n, 2); near(i.travel, 2); near(i.refTime, 1); near(i.tti, 2); assert.equal(i.refN, 1);
    near((await w.call('analyse', Object.assign({}, base, { q: { dateFrom: '2026-12-22', dateTo: '2026-12-22' } }))).items[0].tti, 2.5, 1e-9);
    const text = async (kind, o) => { const f = path.join(dir, 'export.txt'); await w.call('export', Object.assign({}, base, { kind, target: f }, o)); return fs.readFileSync(f, 'utf8'); };
    const csv = await text('summary-csv'), lines = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/), head = lines[0].split(',');
    assert.equal(lines.length, 2); assert.equal(+lines[1].split(',')[head.indexOf('mean_travel_time_min')], 2); assert.equal(+lines[1].split(',')[head.indexOf('travel_time_index')], 2);
    const raw = (await text('readings-csv')).trim().split(/\r?\n/);
    assert.equal(raw.length, 3); assert.ok(raw[1].includes('2026-12-21T09:00:00+05:30') && raw[1].startsWith('demo,Main,SP0001,N1,') || raw[1].includes('demo,Main,SP0001,N1,'), raw[1]);
    const rec = await w.call('records', Object.assign({}, base, { limit: 1 })); assert.deepEqual([rec.total, rec.rows.length, rec.rows[0].file], [2, 1, 'traveltimes/obs/2026-12-22.jsonl']);
    const z = path.join(dir, 'p.zip'); await w.call('export', Object.assign({}, base, { kind: 'package', target: z }));
    const { ZipFile } = require('../../../app/core/lib/zip'), zf = new ZipFile(z); try { assert.deepEqual(zf.entries.map(e => e.name).sort(), ['columns.csv', 'metadata.json', 'readings.csv', 'routes.geojson', 'subpaths.csv', 'times_of_day.csv']); } finally { zf.close(); }
    assert.equal((await w.call('series', Object.assign({}, base, { id: a.id }))).length, 2);
    await assert.rejects(w.call('nonsense', {}), /Unknown operation/);
    await assert.rejects(text('readings-csv', { q: { dateFrom: '2030-01-01' } }), /no travel-time readings/);
    const linktt = (await text('collector-csv')).trim().split(/\r?\n/); assert.equal(linktt.length, 3); assert.ok(linktt[0].startsWith('subpath_id,route,subpath,'));
    for (const c of [...X.READINGS, ...X.SUMMARY]) assert.ok(c[3], c[0] + ' has a meaning');
  } finally { w.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
test('a selection too large for the memory is reported in plain words, and the next request works again', async () => {
  const dir = tmp(), f = path.join(dir, 'w.js'); fs.writeFileSync(f, `const { parentPort } = require('worker_threads'); parentPort.on('message', m => { if (m.op === 'fill') { const a = []; for (;;) a.push(new Array(5000).fill(Math.random())); } parentPort.postMessage({ id: m.id, ok: true, data: 'here' }); });`);
  const w = client(f, { memoryMb: 24 });
  try { await assert.rejects(w.call('fill'), /more data than Argus can keep in memory.*Choose fewer days/); assert.equal(await w.call('x'), 'here'); } finally { w.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
// The report made with the collector script: its three matched days and its 11-round day, recorded from Mapbox.
test('the figures of the user\'s own report are reproduced', { skip: !process.env.ARGUS_TT_REPORT && 'set ARGUS_TT_REPORT to the HTML report' }, () => {
  const html = fs.readFileSync(process.env.ARGUS_TT_REPORT, 'utf8'), dir = tmp();
  const grab = n => { const i = html.indexOf(`const ${n}=`) + `const ${n}=`.length; let d = 0, j = i; for (; j < html.length; j++) { if (html[j] === '[') d++; else if (html[j] === ']' && --d === 0) break; } return JSON.parse(html.slice(i, j + 1)); };
  const days = grab('days'), all = grab('full17').concat(days[1], days[2]), keys = [...new Set(all.flatMap(r => Object.keys(r)))];
  const csv = [keys, ...all.map(r => keys.map(k => (r[k] == null ? '' : r[k])))].map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const store = SPS.load(dir), mean = (a, k) => a.reduce((s, r) => s + Number(r[k]), 0) / a.length;
  ST.importLinkTT(dir, [{ name: 'report.csv', csv: Buffer.from(csv), geojson: null }], { tz: TZ, subpaths: store });
  const { rows } = ST.readings(dir), defs = ST.readDefs(dir);
  ['2026-12-17', '2026-12-18', '2026-12-19'].forEach((d, i) => {
    const t = TA.analyse({ rows, defs, items: store.items, tz: TZ, q: { dateFrom: d, dateTo: d, from: '18:30', to: '19:30' } }).totals;
    assert.equal(t.n, 56); near(t.travel, mean(days[i], 'travel_time'), 0.0051); near(t.typical, mean(days[i], 'historic'), 0.0051); near(t.delay, mean(days[i], 'delay_vs_typical_min'), 0.0051); near(t.speed, mean(days[i], 'average_speed_kmh'), 0.02);
  });
  fs.rmSync(dir, { recursive: true, force: true });
});
