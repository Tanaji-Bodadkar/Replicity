'use strict';
// Capture model (core/lib/capturejob.js): rounds, sessions, next round, counts, overlap, status, validation, wording.
const test = require('node:test');
const assert = require('node:assert/strict');
const CJ = require('../../../app/core/lib/capturejob');
const { nextSlot } = require('../../../app/modules/trafficmap/lib/capture');

const TZ = 'Asia/Kolkata';
const T = s => Date.parse(s + ':00+05:30');
const burst = x => CJ.normalize(Object.assign({ id: 'C1', source: 'mapbox', mode: 'later', timezone: TZ, start: T('2026-12-21T18:30'), intervalMin: 10, end: { kind: 'duration', minutes: 60 }, state: 'active' }, x));
const rec = (x, range) => CJ.normalize(Object.assign({ id: 'C2', source: 'mapbox', mode: 'recurring', timezone: TZ, state: 'active',
  plan: { dateRanges: [Object.assign({ id: 'dr1', from: '2026-12-21', to: '2026-12-31', days: [1, 2, 3, 4, 5], excluded: [{ date: '2026-12-25' }] }, range)], windows: [{ id: 'tw1', start: '08:00', end: '09:00', intervalMin: 15 }, { id: 'tw2', start: '18:30', end: '19:30', intervalMin: 10 }] } }, x));
const hm = t => new Date(t + 330 * 60000).toISOString().slice(11, 16);

test('one hour every ten minutes is seven rounds, as in the collector script', () => {
  const j = burst();
  assert.deepEqual(CJ.slots(j, 0, Infinity).map(s => hm(s.t)), ['18:30', '18:40', '18:50', '19:00', '19:10', '19:20', '19:30']);
  assert.equal(CJ.totals(j).rounds, 7);
  assert.equal(CJ.totals(burst({ end: { kind: 'duration', minutes: 0 } })).rounds, 1);
  assert.equal(CJ.totals(burst({ end: { kind: 'rounds', rounds: 5 } })).last, T('2026-12-21T19:10'));
  assert.equal(CJ.totals(burst({ end: { kind: 'until', at: T('2026-12-21T19:05') } })).last, T('2026-12-21T19:00'));
  const m = burst({ end: { kind: 'manual' } });
  assert.equal(CJ.totals(m).rounds, null); assert.equal(hm(CJ.nextSlot(m, T('2026-12-28T10:03')).t), '10:10');
  assert.equal(CJ.nextSlot(j, T('2026-12-21T19:30')), null); assert.equal(hm(CJ.nextSlot(j, T('2026-12-21T18:29')).t), '18:30');
});
test('recurring: sessions per window and day, excluded and unselected days left out', () => {
  const j = rec();
  const s = CJ.sessions(j, T('2026-12-21T00:00'), T('2026-12-31T23:59'));
  assert.equal(s.length, 16); // Mon–Fri twice, without Friday 25th: 8 days with 2 windows
  assert.deepEqual([hm(s[0].start), hm(s[0].end), s[0].rounds, s[0].key], ['08:00', '09:00', 5, '2026-12-21|tw1']);
  const t = CJ.totals(j, T('2026-12-20T00:00'));
  assert.deepEqual([t.rounds, t.sessions, t.days], [96, 16, 8]);
  assert.equal(CJ.nextSlot(j, T('2026-12-24T19:30')).t, T('2026-12-28T08:00'));
  assert.equal(CJ.nextSlot(j, T('2026-12-31T19:30')), null);
});
test('recurring without an end, and a start months ahead', () => {
  const j = rec({}, { openEnd: true, to: '', excluded: [] });
  assert.equal(j.plan.dateRanges[0].openEnd, true); assert.equal(CJ.totals(j).rounds, null);
  assert.equal(CJ.nextSlot(j, T('2029-06-01T07:00')).t, T('2029-06-01T08:00'));
  assert.equal(CJ.nextSlot(rec({}, { from: '2027-10-01', to: '2027-10-08' }), T('2026-12-24T12:00')).t, T('2027-10-01T08:00'));
});
test('windows that overlap form one session; a night window belongs to the day it starts', () => {
  const j = rec({ plan: { dateRanges: [{ id: 'dr1', from: '2026-12-21', to: '2026-12-22' }], windows: [{ id: 'a', start: '08:00', end: '10:00', intervalMin: 30 }, { id: 'b', start: '09:30', end: '11:00', intervalMin: 30 }, { id: 'n', start: '23:00', end: '01:00', intervalMin: 60 }] } });
  const s = CJ.sessions(j, T('2026-12-21T00:00'), T('2026-12-22T07:00'));
  assert.deepEqual(s.map(x => [x.key, hm(x.start), hm(x.end), x.rounds]), [['2026-12-21|a', '08:00', '11:00', 7], ['2026-12-21|n', '23:00', '01:00', 3]]);
  assert.equal(CJ.slots(j, T('2026-12-22T00:30'), T('2026-12-22T02:00'))[0].key, '2026-12-21|n');
});
test('a legacy daily schedule keeps its capture times', () => {
  const env = process.env.TZ;
  const sc = { intervalMin: 7, start: '08:05', end: '09:00', fromDate: '2026-12-22', toDate: null };
  const j = CJ.fromLegacy(sc, Intl.DateTimeFormat().resolvedOptions().timeZone, '2026-12-22');
  let a = new Date(2026, 11, 21, 12), b = a.getTime();
  for (let i = 0; i < 25; i++) { a = nextSlot(sc, a); const s = CJ.nextSlot(j, b); assert.equal(s.t, a.getTime()); b = s.t; }
  assert.equal(CJ.openEnded(j), true); assert.equal(env, process.env.TZ);
});
test('overlap: same source and a shared subpath only; touching rounds count', () => {
  const now = T('2026-12-20T00:00'), a = burst();
  assert.ok(CJ.overlap(a, rec(), now)); // 18:30–19:30 on Monday
  assert.equal(CJ.overlap(a, rec({ source: 'tiles' }), now), null);
  assert.equal(CJ.overlap(burst({ subpaths: ['SP1'] }), rec({ subpaths: ['SP2'] }), now), null);
  assert.ok(CJ.overlap(burst({ subpaths: ['SP1'] }), rec({ subpaths: null }), now));
  assert.equal(CJ.overlap(burst({ start: T('2026-12-21T10:00') }), rec(), now), null);
  assert.equal(CJ.overlap(burst({ start: T('2026-12-21T09:00') }), rec(), now).start, T('2026-12-21T09:00'));
  assert.ok(CJ.overlap(burst({ start: T('2026-12-22T10:00'), end: { kind: 'manual' } }), rec(), now));
});
test('status follows the stored state, the clock and the runner', () => {
  const j = burst();
  assert.equal(CJ.statusOf(j, T('2026-12-21T18:00')), 'scheduled'); assert.equal(CJ.statusOf(j, T('2026-12-21T18:35')), 'running');
  assert.equal(CJ.statusOf(j, T('2026-12-21T18:30'), { preparing: true }), 'initializing'); assert.equal(CJ.statusOf(Object.assign({}, j, { state: 'paused' })), 'paused'); assert.equal(CJ.statusOf(null), 'not_started');
  assert.equal(CJ.projectStatus(['completed', 'scheduled', 'running']), 'running'); assert.equal(CJ.projectStatus([]), 'not_started');
});
test('validation names the field and says what to do', () => {
  const now = T('2026-12-21T12:00'), ctx = { now, subpaths: 8, hasToken: true, ratePerMin: 280, requestLimit: 90000 };
  const fields = (x, c) => CJ.validate(x, Object.assign({}, ctx, c)).errors.map(e => e.field);
  assert.equal(CJ.validate(burst(), ctx).ok, true);
  assert.deepEqual(fields(burst({ start: T('2026-12-21T11:00') })), ['start']);
  assert.deepEqual(fields(burst({ start: null })), ['start']);
  assert.deepEqual(fields(burst(), { hasToken: false, subpaths: 0 }), ['token', 'subpaths']);
  assert.deepEqual(fields(burst({ intervalMin: 0 })), ['intervalMin']);
  assert.deepEqual(fields(burst({ end: { kind: 'until', at: T('2026-12-21T18:00') } })), ['end']);
  assert.deepEqual(fields(burst({ intervalMin: 1 }), { subpaths: 600 }), ['intervalMin']);
  assert.deepEqual(fields(burst(), { others: [rec()] }), ['overlap']);
  assert.deepEqual(fields(burst(), { others: [rec({ state: 'stopped' })] }), []);
  assert.deepEqual(fields(Object.assign(burst(), { id: 'C2' }), { others: [rec()] }), []); // a capture does not overlap with itself
  assert.deepEqual(fields(rec({}, { from: '2026-12-01', to: '2026-12-05' })), ['dateRanges']);
  assert.match(CJ.validate(burst(), Object.assign({}, ctx, { requestLimit: 50 })).warnings[0].message, /56 requests, more than its limit of 50/);
  assert.equal(CJ.validate({ source: 'mapbox', mode: 'now', timezone: TZ }, ctx).ok, true);
});
test('disk space of a capture of the traffic map: rounds × tiles, those for display included', () => {
  const j = CJ.normalize({ id: 'C3', source: 'tiles', mode: 'later', timezone: TZ, start: T('2026-12-21T18:30'), intervalMin: 10, end: { kind: 'duration', minutes: 60 } }), mb = ctx => CJ.estimate(j, ctx).diskMB;
  assert.ok(Math.abs(mb({ tiles: 100 }) - 7 * 4.5) < 1e-9, String(mb({ tiles: 100 }))); assert.ok(Math.abs(mb({ tiles: 100, viewTiles: 150 }) - 7 * 7.5) < 1e-9);
  assert.equal(CJ.estimate(j, { tiles: 100, viewTiles: 150 }).perRound, 100, 'the tiles that are analysed are counted by themselves'); assert.equal(mb({}), null);
});

test('a warning of missed rounds counts only the tiles that are needed: those for display give way', () => {
  const ctx = { now: T('2026-12-21T12:00'), tiles: 198, viewTiles: 318, captureSec: 60 }, warns = (over, c) => CJ.validate(over({ source: 'tiles' }), Object.assign({}, ctx, c)).warnings.map(w => w.message).filter(m => /missed/.test(m));
  const each = o => burst(Object.assign({ intervalMin: 1 }, o)), daily = o => rec(Object.assign({ plan: { dateRanges: [{ id: 'd', from: '2026-12-22', to: '2026-12-23' }], windows: [{ id: 'w', start: '08:00', end: '09:00', intervalMin: 1 }] } }, o));
  for (const over of [each, daily]) { assert.equal(warns(over, { needSec: 14 }).length, 0); assert.match(warns(over, { needSec: 55 })[0] || '', /takes about 55 s/); assert.match(warns(over)[0] || '', /takes about 60 s/); }
});

test('wording uses the real numbers and keeps the three spacings apart', () => {
  const ctx = { subpaths: 8, ratePerMin: 280, now: T('2026-12-20T12:00') };
  assert.equal(CJ.describe(burst(), ctx), 'Argus asks Mapbox for the travel time of 8 subpaths every 10 minutes, starting on 21/12/2026 18:30, until 21/12/2026 19:30. 7 rounds (first and last included), 56 requests.');
  assert.match(CJ.describe(rec(), ctx), /every Monday to Friday, from 21\/12\/2026 to 31\/12\/2026 except 1 excluded day, at 08:00–09:00 every 15 min, 18:30–19:30 every 10 min\. 96 rounds on 8 days, 768 requests\./);
  assert.match(CJ.describe(rec({}, { openEnd: true })), /until you stop it/);
  assert.deepEqual(CJ.spacings(burst(), ctx).map(s => s.value), ['10 min', '0.21 s', 'One session']);
});
