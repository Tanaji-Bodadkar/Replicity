'use strict';
// Traffic data validation (modules/validation/lib/validation.js) on synthetic fixtures: timestamps and time zones, the time difference
// rule, reference-data permissions, class mapping, matching to links (distance, direction), the Argus class read from
// observations, Not Verifiable / Invalid states, reviewer overrides, metrics, acceptance, sampling and the audit trail.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const V = require('../../../app/modules/validation/lib/validation');
const geo = require('../../../app/core/lib/geo');

const MIN = 60000;

test('timestamps: offsets, local wall-clock time in the dataset time zone, epochs, impossible dates', () => {
  const ist = Date.UTC(2026, 11, 16, 8, 40); // 14:10 in India (UTC+05:30)
  assert.deepEqual(V.parseTime('2026-12-16T14:10:00+05:30', 'UTC'), { ms: ist, how: 'offset' });
  assert.deepEqual(V.parseTime('2026-12-16T08:40:00Z', 'Asia/Kolkata'), { ms: ist, how: 'offset' });
  assert.deepEqual(V.parseTime('2026-12-16 14:10', 'Asia/Kolkata'), { ms: ist, how: 'local' });
  assert.deepEqual(V.parseTime('16/12/2026 14:10:00', 'Asia/Kolkata'), { ms: ist, how: 'local' });
  // The same wall-clock time in another zone is another instant.
  assert.equal(V.parseTime('2026-12-16 14:10', 'Europe/London').ms, Date.UTC(2026, 11, 16, 14, 10));
  // Daylight saving: London is UTC+1 after 29/03/2026 01:00 UTC; New York UTC−4 after 08/03/2026.
  assert.equal(V.parseTime('2026-03-29 03:30', 'Europe/London').ms, Date.UTC(2026, 2, 29, 2, 30));
  assert.equal(V.parseTime('2026-03-08 12:00', 'America/New_York').ms, Date.UTC(2026, 2, 8, 16, 0));
  assert.equal(V.parseTime('2026-03-07 12:00', 'America/New_York').ms, Date.UTC(2026, 2, 7, 17, 0));
  assert.deepEqual(V.parseTime('1797400000', 'UTC'), { ms: 1797400000000, how: 'epoch' });
  assert.deepEqual(V.parseTime(1797400000123, 'UTC'), { ms: 1797400000123, how: 'epoch' });
  assert.equal(V.parseTime('31/02/2026 10:00', 'Asia/Kolkata'), null, '31 February does not exist');
  assert.equal(V.parseTime('2026-12-16 14:10', 'Not/AZone'), null, 'a local time needs a valid zone');
  assert.equal(V.parseTime('yesterday', 'UTC'), null);
  assert.equal(V.tzOffsetMin(Date.UTC(2026, 6, 1), 'Asia/Kolkata'), 330);
  assert.equal(V.periodOf('0915', V.parsePeaks('08:00-11:00, 17:00-20:00')), 'peak');
  assert.equal(V.periodOf('1100', V.parsePeaks('08:00-11:00, 17:00-20:00')), 'off-peak');
});

test('reference files: CSV (quotes, delimiters, BOM), GeoJSON, column guess and class mapping', () => {
  const c = V.parseCSV('﻿time;lat;lon;class\r\n2026-12-16 14:10;22.95;76.05;"heavy; queue"\r\n2026-12-16 14:12;22.96;76.06;free\r\n');
  assert.deepEqual(c.columns, ['time', 'lat', 'lon', 'class']);
  assert.equal(c.rows.length, 2);
  assert.equal(c.rows[0].class, 'heavy; queue');
  const q = V.parseCSV('a,b\n"x ""quoted"", y",2\n');
  assert.equal(q.rows[0].a, 'x "quoted", y');
  const g = V.parseGeoJSON(JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [76.05, 22.95] }, properties: { t: '2026-12-16T14:10:00+05:30', level: 'slow' } },
    { type: 'Feature', geometry: { type: 'LineString', coordinates: [[76.05, 22.95], [76.06, 22.95]] }, properties: { t: '2026-12-16T14:10:00+05:30', level: 'red' } }] }));
  assert.deepEqual(g.rows[0].__point, [22.95, 76.05]);
  assert.equal(g.rows[1].__line.length, 2);
  assert.throws(() => V.parseGeoJSON('{nope'), /not valid GeoJSON/);
  const m = V.guessMapping(['Timestamp', 'Latitude', 'Longitude', 'Congestion', 'heading']);
  assert.equal(m.time, 'Timestamp'); assert.equal(m.lat, 'Latitude'); assert.equal(m.lon, 'Longitude'); assert.equal(m.value, 'Congestion'); assert.equal(m.heading, 'heading');
  // A travel time is a value, never the time of the observation, wherever its column stands.
  for (const [cols, time, value] of [[['travel_time', 'timestamp'], 'timestamp', 'travel_time'], [['Travel time (min)', 'Observation time'], 'Observation time', ''], [['journey_time', 'freeflow_time', 'lat'], '', ''], [['start time', 'time'], 'time', '']]) {
    const g2 = V.guessMapping(cols); assert.equal(g2.time, time, cols.join()); assert.equal(g2.value, value, cols.join());
  }

  const cmap = V.classMapOf({ jammed: 4, amber: 0 });
  const cls = (raw, meta, row = {}) => V.classify(raw, row, meta, cmap);
  assert.equal(cls('Green', { valueKind: 'class' }).cls, 1);
  assert.equal(cls('jammed', { valueKind: 'class' }).cls, 4);
  assert.equal(cls('amber', { valueKind: 'class' }).cls, null, 'the user removed amber from the mapping');
  assert.match(cls('purple', { valueKind: 'class' }).why, /not in the class mapping/);
  assert.equal(cls('0.8', { valueKind: 'speed_ratio' }).cls, 1);
  assert.equal(cls('0.6', { valueKind: 'speed_ratio' }).cls, 2);
  assert.equal(cls('0.3', { valueKind: 'speed_ratio' }).cls, 3);
  assert.equal(cls('0.1', { valueKind: 'speed_ratio' }).cls, 4);
  assert.equal(cls('0.6', { valueKind: 'speed_ratio', thresholds: [0.9, 0.7, 0.5] }).cls, 3);
  // A speed needs a free-flow speed to become a class; it is never guessed.
  const noFf = cls('20', { valueKind: 'speed', units: 'km/h' });
  assert.equal(noFf.cls, null); assert.match(noFf.why, /free-flow/);
  assert.equal(cls('20', { valueKind: 'speed', units: 'km/h', map: { freeflow: 'ff' } }, { ff: '50' }).cls, 3);
  assert.equal(cls('20', { valueKind: 'speed', units: 'km/h', freeflowKmh: 25 }).cls, 1);
  assert.equal(cls('10', { valueKind: 'speed', units: 'mph', freeflowKmh: 50 }).cls, 3); // 16.1 km/h of 50
  assert.equal(cls('60', { valueKind: 'travel_time', units: 's', freeflowKmh: 40, map: { length: 'len' } }, { len: '500' }).cls, 1); // 30 km/h
  assert.match(cls('60', { valueKind: 'travel_time', units: 's', freeflowKmh: 40, map: {} }).why, /segment length/);
  assert.match(cls('abc', { valueKind: 'speed_ratio' }).why, /not a number/);
  // Decimal commas are read in every numeric column, not only in the value.
  assert.equal(cls('20,0', { valueKind: 'speed', units: 'km/h', map: { freeflow: 'ff' } }, { ff: '50,5' }).cls, 3);
  assert.equal(cls('60', { valueKind: 'travel_time', units: 's', freeflowKmh: 40, map: { length: 'len' } }, { len: '500,0' }).cls, 1);
  const comma = V.buildRecords(V.parseCSV('t;lat;lon;v\n2026-12-16 14:10;22,95;76,05;slow\n'), { map: { time: 't', lat: 'lat', lon: 'lon', value: 'v' }, valueKind: 'class', timezone: 'Asia/Kolkata' });
  const rec = (comma.records || comma)[0]; assert.ok(Math.abs(rec.lat - 22.95) < 1e-9 && Math.abs(rec.lon - 76.05) < 1e-9, JSON.stringify(rec));
});

test('permissions: licence required, Google data refused without a Google licence, same-source label', () => {
  const base = { label: 'Field survey', source: 'City traffic cell', licence: 'Own data, collected for this study', permits: { analysis: true }, timezone: 'Asia/Kolkata', valueKind: 'class' };
  assert.equal(V.checkMeta(base, { provider: 'google' }).ok, true);
  assert.equal(V.checkMeta(base, { provider: 'google' }).sameSource, false);
  const noLic = V.checkMeta({ ...base, licence: '' }, { provider: 'google' });
  assert.equal(noLic.ok, false); assert.ok(noLic.errors.some(e => /licence/.test(e)));
  assert.equal(V.checkMeta({ ...base, permits: { analysis: false } }, {}).ok, false);
  assert.equal(V.checkMeta({ ...base, timezone: 'Mars/Base' }, {}).ok, false);
  const g = V.checkMeta({ ...base, source: 'Google Roads Management Insights export' }, { provider: 'google' });
  assert.equal(g.ok, false);
  assert.ok(g.errors.some(e => /Google licence or written agreement/.test(e)));
  const gl = V.checkMeta({ ...base, source: 'Google Roads Management Insights export', googleLicence: 'RMI agreement 2026-114, clause 4: validation permitted' }, { provider: 'google' });
  assert.equal(gl.ok, true);
  assert.equal(gl.sameSource, true, 'Google data on a Google-captured project is the same source');
  assert.ok(gl.notes.some(n => /Source Consistency Check/.test(n)));
  assert.equal(V.checkMeta({ ...base, source: 'TomTom Traffic Stats (licensed)' }, { provider: 'google' }).sameSource, false);
  assert.equal(V.checkMeta({ ...base, source: 'TomTom Traffic Stats (licensed)' }, { provider: 'tomtom' }).sameSource, true);
  assert.equal(V.checkMeta({ ...base, sameSource: true }, { provider: 'google' }).sameSource, true, 'declared by the user');
  assert.ok(V.checkMeta(base, {}).notes.some(n => /Redistribution is not declared/.test(n)));
});

// ---- synthetic network: L1 two-way, 1000 m east-west (free 0–500 m, heavy 500–1000 m); L2 one-way northbound, 600 m,
// never observed. Ward W1 covers L1.
const LAT0 = 22.95, LON0 = 76.05;
const L = geo.makeLocal(LAT0, LON0);
const at = (x, y) => { const g = L.inv(x, y); return [g.lat, g.lon]; };
function network() {
  const d = {
    links: [
      { id: 'L1', name: 'Station Road', dir: 'both', functional: 'arterial', length: 1000, inArea: 1000, geom: [at(0, 0), at(500, 0), at(1000, 0)], pieces: [{ w: 0, wid: 100, a: 0, b: 1000 }] },
      { id: 'L2', name: 'Mill Lane', dir: 'forward', functional: 'local', length: 600, inArea: 600, geom: [at(300, 100), at(300, 700)], pieces: [{ w: 1, wid: 200, a: 0, b: 600 }] },
    ],
    ways: [{ wid: 100, len: 1000, iv: [[0, 1000, 0, 0, 1]] }, { wid: 200, len: 600, iv: [[0, 600, 1, -1, 1]] }],
    wards: [{ ward_id: 'W1', name: 'Ward 1' }],
  };
  return d;
}
const T0 = Date.UTC(2026, 11, 16, 8, 40); // 14:10 IST
function context(overrides) {
  const d = network();
  const bins = new Uint8Array(50); bins.fill(1, 0, 25); bins.fill(3, 25, 50);
  const ways = new Map([[100, bins], [200, new Uint8Array(30)]]);
  const snaps = V.timeline([
    { key: '2026-12-16 1410', ms: T0 },
    { key: '2026-12-16 1440', ms: T0 + 30 * MIN, excluded: true },
    { key: '2026-12-16 1510', ms: T0 + 60 * MIN, problem: 'repeat of an earlier capture' },
    { key: '2026-12-16 1610', ms: T0 + 120 * MIN, problem: 'repeat of an earlier capture', review: 'valid' },
  ]);
  return { d, ix: V.linkIndex(d.links, L), net: '2026-12-16T05:00:00Z', settings: V.cleanSettings({}), peaks: V.parsePeaks(V.DEFAULTS.peaks), snaps,
    obsOf: () => ({ header: { net: '2026-12-16T05:00:00Z', bin: 20 }, ways }), overrides: new Map(overrides || []) };
}
const rec = (i, x, y, min, raw, extra = {}) => { const [lat, lon] = at(x, y); return { i, ms: T0 + min * MIN, how: 'offset', lat, lon, line: null, linkId: null, heading: null, raw, cls: V.classify(raw, {}, { valueKind: 'class' }, V.classMapOf()).cls, why: V.classify(raw, {}, { valueKind: 'class' }, V.classMapOf()).why || null, ...extra }; };

test('class limits of a speed ratio: the defaults when none are given; swapped, empty or impossible limits are refused', () => {
  const base = { label: 'Survey', source: 'City', licence: 'Internal', permits: { analysis: true }, timezone: 'Asia/Kolkata', valueKind: 'speed_ratio' }, of = thresholds => V.checkMeta(Object.assign({}, base, thresholds === undefined ? {} : { thresholds }), {});
  assert.equal(of().ok, true, JSON.stringify(of().errors)); assert.equal(of([0.75, 0.5, 0.25]).ok, true); assert.equal(of([0.9, 0.6, 0.3]).ok, true);
  for (const bad of [[0.4, 0.5, 0.25], [0.75, 0.5, 0.5], [0.75, 0.5], [0.75, 0, 0.25], [NaN, 0.5, 0.25], [1.5, 0.5, 0.25], ['', 0.5, 0.25]]) { const r = of(bad); assert.equal(r.ok, false, JSON.stringify(bad)); assert.match(r.errors.join(' '), /each lower than the one before/); }
  assert.equal(V.checkMeta(Object.assign({}, base, { valueKind: 'class', thresholds: [0.1, 0.5, 0.9] }), {}).ok, true, 'classes need no limits');
});

test('comparisons: time difference, invalid snapshots, distance, direction, observations, ties and overrides', () => {
  const recs = [
    rec(0, 200, 0, 3, 'free'), // matched
    rec(1, 800, 8, -2, 'severe'), // Argus heavy: mismatch, 8 m from the road
    rec(2, 800, 0, 14, 'heavy'), // nearest snapshot 14 min away (14:40 is 16 min away)
    rec(3, 800, 0, 31, 'heavy'), // the 14:40 snapshot is marked invalid
    rec(4, 800, 0, 61, 'heavy'), // the 15:10 snapshot repeats an earlier capture
    rec(5, 500, 60, 0, 'heavy'), // 60 m from any road
    rec(6, 300, 300, 0, 'heavy', { heading: 180 }), // southbound on the northbound one-way road
    rec(7, 300, 300, 0, 'heavy', { heading: 5 }), // on the one-way road, which Argus never observed
    rec(8, 490, 0, 0, 'free'), // window 460–520 m: 40 m free, 20 m heavy → free
    rec(9, 500, 0, 0, 'heavy'), // window 470–530 m: 30 m each → the more severe class
    { ...rec(10, 0, 0, 0, 'heavy'), lat: null, lon: null, linkId: 'L1' }, // whole link: 500 m each → heavy
    rec(11, 200, 0, 0, 'purple'), // not classifiable
    { ...rec(12, 200, 0, 0, 'free'), ms: null, bad: 'time "soon" could not be read' },
    rec(13, 800, 0, 121, 'heavy'), // the 16:10 repeat was checked and marked valid by a person: usable
    { ...rec(14, 0, 0, 0, 'free'), lat: null, lon: null, linkId: 'L9' },
  ];
  const ref = { meta: { id: 'RF001' }, records: recs };
  const items = V.compareRef(ref, context());
  const by = i => items[i];
  assert.equal(by(0).status, 'matched'); assert.equal(by(0).argusCls, 1); assert.equal(by(0).linkId, 'L1'); assert.equal(by(0).ward, 'Ward 1'); assert.equal(by(0).dtMin, -3);
  assert.equal(by(0).dirUnresolved, true, 'a two-way road carries one colour for both directions');
  assert.equal(by(1).status, 'mismatch'); assert.equal(by(1).argusCls, 3); assert.equal(by(1).refCls, 4); assert.equal(by(1).dist, 8);
  assert.equal(by(2).status, 'not_verifiable'); assert.match(by(2).reason, /no snapshot within ±10 min \(nearest 14 min\)/); assert.equal(by(2).dtMin, -14);
  assert.equal(by(3).status, 'invalid'); assert.match(by(3).reason, /marked invalid/);
  assert.equal(by(4).status, 'invalid'); assert.match(by(4).reason, /capture problems \(repeat of an earlier capture\)/);
  assert.equal(by(5).status, 'not_verifiable'); assert.match(by(5).reason, /no road link within 25 m \(nearest 60 m\)/); assert.equal(by(5).unmatched, true);
  assert.equal(by(6).status, 'not_verifiable'); assert.match(by(6).reason, /one-way in the other direction/);
  assert.equal(by(7).status, 'not_verifiable'); assert.match(by(7).reason, /observed no traffic colour/); assert.equal(by(7).linkId, 'L2'); assert.equal(by(7).dirUnresolved, false);
  assert.equal(by(8).argusCls, 1); assert.equal(by(8).status, 'matched');
  assert.equal(by(9).argusCls, 3, 'a tie goes to the more severe class');
  assert.equal(by(10).argusCls, 3); assert.equal(by(10).method, 'id'); assert.equal(by(10).dist, null);
  assert.equal(by(11).status, 'not_verifiable'); assert.match(by(11).reason, /not in the class mapping/);
  assert.equal(by(12).status, 'invalid'); assert.match(by(12).reason, /could not be read/);
  assert.equal(by(13).status, 'matched'); assert.equal(by(13).key, '2026-12-16 1610', 'a snapshot with a capture problem is used once a person marked it valid');
  assert.equal(by(14).status, 'not_verifiable'); assert.match(by(14).reason, /not in the current road network/);
  // Never an agreement without an observation.
  assert.ok(items.every(x => x.status !== 'matched' || (x.argusCls >= 1 && x.argusCls === x.refCls)));

  // Reviewer corrections: the link of item 5 corrected to L1; item 1 set Invalid with a note; item 11 class corrected.
  const ov = context([['RF001:5', { linkId: 'L1' }], ['RF001:1', { status: 'invalid', note: 'survey point is on the service road' }], ['RF001:11', { refCls: 1 }]]);
  const items2 = V.compareRef(ref, ov);
  assert.equal(items2[5].method, 'corrected'); assert.equal(items2[5].linkId, 'L1'); assert.equal(items2[5].dist, 60); assert.equal(items2[5].status, 'matched');
  assert.equal(items2[1].status, 'invalid'); assert.equal(items2[1].reason, 'survey point is on the service road'); assert.equal(items2[1].auto.status, 'mismatch', 'the automatic result is kept');
  assert.equal(items2[11].refCls, 1); assert.equal(items2[11].status, 'matched');

  // An older road network: observations cannot be placed.
  const stale = context(); stale.obsOf = () => ({ header: { net: '2026-01-01T00:00:00Z', bin: 20 }, ways: new Map() });
  assert.match(V.compareRef({ meta: { id: 'RF001' }, records: [recs[0]] }, stale)[0].reason, /older road network/);
  // Too little observed around the point.
  const thin = context(); const tb = new Uint8Array(50); tb[10] = 2; thin.obsOf = () => ({ header: { net: thin.net, bin: 20 }, ways: new Map([[100, tb]]) });
  const x = V.compareRef({ meta: { id: 'RF001' }, records: [rec(0, 260, 0, 0, 'slow', { })] }, { ...thin, settings: V.cleanSettings({ radiusM: 100 }) })[0];
  assert.equal(x.status, 'not_verifiable'); assert.match(x.reason, /observed only 20 m of the 200 m/);
});

test('roads drawn alongside: parallel carriageways share pixels at the snapshot zoom; crossings and continuations do not', () => {
  const ctx = context();
  // L3: the westbound carriageway 12 m north of L1, from 200 m to 800 m; L4 crosses L1 at 600 m; L5 continues L1 eastwards.
  ctx.d.links.push(
    { id: 'L3', name: 'Station Road (westbound)', dir: 'forward', functional: 'arterial', length: 600, inArea: 600, geom: [at(800, 12), at(200, 12)], pieces: [{ w: 2, wid: 300, a: 0, b: 600 }] },
    { id: 'L4', name: 'Canal Road', dir: 'both', functional: 'collector', length: 100, inArea: 100, geom: [at(600, -50), at(600, 50)], pieces: [{ w: 3, wid: 400, a: 0, b: 100 }] },
    { id: 'L5', name: 'Station Road', dir: 'both', functional: 'arterial', length: 300, inArea: 300, geom: [at(1000, 0), at(1300, 0)], pieces: [{ w: 4, wid: 500, a: 0, b: 300 }] });
  ctx.d.ways.push({ wid: 300, len: 600, iv: [[0, 600, 2, 0, 1]] }, { wid: 400, len: 100, iv: [[0, 100, 3, 0, 1]] }, { wid: 500, len: 300, iv: [[0, 300, 4, 0, 1]] });
  ctx.ix = V.linkIndex(ctx.d.links, L);
  const q = V.pointAt(ctx.ix, 0, 250);
  assert.ok(Math.abs(q.x - 250) < 0.5 && Math.abs(q.y) < 0.5);
  const nb = V.alongside(ctx.ix, 0, 500, 27);
  assert.equal(ctx.d.links[nb.li].id, 'L3'); assert.ok(Math.abs(nb.d - 12) < 0.5, String(nb.d));
  assert.equal(V.alongside(ctx.ix, 0, 500, 10), null, 'farther than the overlap distance');
  assert.equal(V.alongside(ctx.ix, 0, 600, 8), null, 'a crossing road is not alongside');
  assert.equal(V.alongside(ctx.ix, 0, 805, 27), null, 'only the end of L3 is near: not alongside');
  assert.equal(V.alongside(ctx.ix, 0, 990, 27), null, 'a continuation is not alongside');
  // Zoom 15 here: 6 px is about 26 m, so the 12 m carriageway shares pixels; at zoom 17 (6.5 m) it does not.
  ctx.snaps = V.timeline([{ key: '2026-12-16 1410', ms: T0, zoom: 15 }]);
  const out = V.compareRef({ meta: { id: 'RF009' }, records: [rec(0, 500, 0, 0, 'free'), rec(1, 100, 0, 0, 'free')] }, ctx);
  assert.equal(out[0].spacing, 'Beside another road'); assert.equal(out[0].nextRoad.id, 'L3'); assert.equal(out[0].nextRoad.zoom, 15);
  assert.equal(out[1].spacing, 'No road alongside'); assert.equal(out[1].nextRoad, undefined);
  assert.equal(out[1].status, 'matched');
  ctx.snaps = V.timeline([{ key: '2026-12-16 1410', ms: T0, zoom: 17 }]);
  const o2 = V.compareRef({ meta: { id: 'RF009' }, records: [rec(0, 500, 0, 0, 'free')] }, ctx);
  assert.equal(o2[0].spacing, 'No road alongside');
  // Snapshots without a known zoom are not assessed, and the stratum is left out of the metrics.
  ctx.snaps = V.timeline([{ key: '2026-12-16 1410', ms: T0 }]);
  const o3 = V.compareRef({ meta: { id: 'RF009' }, records: [rec(0, 520, 0, 0, 'heavy')] }, ctx);
  assert.equal(o3[0].spacing, undefined);
  assert.equal(V.metrics(o3, ctx.settings).strata.spacing, undefined);
  const m = V.metrics(out, ctx.settings);
  assert.deepEqual(m.strata.spacing.map(g => g.key).sort(), ['Beside another road', 'No road alongside']);
});

test('observation geometry: link chainage to way intervals (reversed pieces) and dominant class', () => {
  const link = { pieces: [{ w: 0, wid: 1, a: 100, b: 300 }, { w: 1, wid: 2, a: 0, b: 100, rev: true }] };
  assert.deepEqual(V.wayIntervals(link, 300, 150, 250), [{ wid: 1, w: 0, a: 250, b: 300 }, { wid: 2, w: 1, a: 50, b: 100 }]);
  assert.deepEqual(V.wayIntervals(link, 600, 300, 500), [{ wid: 1, w: 0, a: 250, b: 300 }, { wid: 2, w: 1, a: 50, b: 100 }], 'geometry twice as long as the chainage is scaled');
  const ways = new Map([[1, Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2])], [2, Uint8Array.from([4, 4, 4, 4, 4])]]);
  const o = V.observe(ways, [{ wid: 1, a: 250, b: 300 }, { wid: 2, a: 50, b: 100 }]);
  assert.deepEqual(o.len, [10, 0, 40, 0, 50]);
  assert.equal(o.cls, 4); assert.equal(o.observed, 90); assert.equal(o.share, 0.9);
});

test('metrics: confusion matrix, precision / recall / F1, kappa, congestion, strata and acceptance', () => {
  const mk = (refCls, argusCls, extra = {}) => ({ status: refCls === argusCls ? 'matched' : 'mismatch', refCls, argusCls, linkId: extra.linkId || 'L1', dist: 5, dtMin: 2, method: 'nearest', ward: 'W', functional: 'arterial', dir: 'two-way', period: 'peak', ...extra });
  const items = [mk(1, 1), mk(1, 1), mk(1, 2), mk(2, 2), mk(2, 3), mk(3, 3), mk(3, 3), mk(4, 3, { linkId: 'L2', ward: 'X' }), { status: 'not_verifiable', reason: 'no road link within 25 m (nearest 60 m)', unmatched: true }, { status: 'invalid', reason: 'the snapshot at that time is marked invalid' }];
  const m = V.metrics(items, { minSample: 5, minAgreement: 0.6, minPerStratum: 3 });
  assert.equal(m.n, 8); assert.equal(m.total, 10);
  assert.deepEqual(m.confusion, [[2, 1, 0, 0], [0, 1, 1, 0], [0, 0, 2, 0], [0, 0, 1, 0]]);
  assert.equal(m.agreement, 0.625);
  const free = m.perClass[0], slow = m.perClass[1], heavy = m.perClass[2], severe = m.perClass[3];
  assert.deepEqual([free.precision, free.recall, free.f1], [1, 0.667, 0.8]);
  assert.deepEqual([slow.precision, slow.recall, slow.f1], [0.5, 0.5, 0.5]);
  assert.deepEqual([heavy.precision, heavy.recall, heavy.f1], [0.5, 1, 0.667]);
  assert.deepEqual([severe.precision, severe.recall, severe.support], [null, 0, 1]);
  // kappa: po 0.625, pe = (3·2 + 2·2 + 2·4 + 1·0) / 64 = 0.28125 → 0.478
  assert.equal(m.kappa, 0.478);
  assert.deepEqual(m.congested, { tp: 5, fp: 1, fn: 0, tn: 2, precision: 0.833, recall: 1, f1: 0.909, agreement: 0.875 });
  assert.equal(m.links, 2); assert.equal(m.unmatched, 1);
  assert.equal(m.byStatus.not_verifiable, 1); assert.equal(m.byStatus.invalid, 1);
  assert.ok(m.reasons.some(r => /no road link within 25 m/.test(r.reason)));
  assert.deepEqual(m.spatial, { n: 8, mean: 5, median: 5, p95: 5, max: 5 });
  assert.equal(m.strata.ward.find(g => g.key === 'X').thin, true);
  assert.equal(m.strata.ward.find(g => g.key === 'W').thin, false);
  assert.equal(m.numeric.mae, null); assert.match(m.numeric.why, /hold no speeds/);
  assert.equal(m.verdict.outcome, 'pass');
  assert.equal(V.metrics(items, { minSample: 5, minAgreement: 0.7 }).verdict.outcome, 'fail');
  assert.equal(V.metrics(items, { minSample: 30 }).verdict.outcome, 'insufficient');
  assert.match(V.metrics(items, { minSample: 30 }).verdict.text, /8 comparisons, at least 30 needed/);
  // No data: no verdict, and never a pass.
  const none = V.metrics([{ status: 'not_verifiable', reason: 'no snapshots' }], {});
  assert.equal(none.verdict.outcome, 'none'); assert.equal(none.agreement, null); assert.equal(none.kappa, null);
  assert.equal(V.metrics([], {}).verdict.outcome, 'none');
});

test('review sample: stratified, deterministic for a seed, reviewer reading against Argus', () => {
  const cands = [];
  for (let i = 0; i < 400; i++) cands.push({ key: `2026-12-16 ${String(800 + (i % 12) * 100).padStart(4, '0')}`, li: i % 37, s0: 0, s1: 200, level: [0, 1, 1, 1, 2, 3, 4][i % 7], functional: ['arterial', 'local', 'collector'][i % 3], dir: i % 5 ? 'two-way' : 'one-way', period: i % 4 ? 'off-peak' : 'peak', ward: `W${i % 9}` });
  const a = V.drawSample(cands, 60, 1234), b = V.drawSample(cands, 60, 1234), c = V.drawSample(cands, 60, 99);
  assert.equal(a.length, 60);
  assert.deepEqual(a.map(x => [x.key, x.li, x.level]), b.map(x => [x.key, x.li, x.level]), 'same seed, same sample');
  assert.notDeepEqual(a.map(x => [x.key, x.li]), c.map(x => [x.key, x.li]));
  assert.equal(a[0].id, 'S001');
  // Every road class × period × class group present among the candidates is represented.
  const groups = new Set(cands.map(x => `${x.functional}|${x.period}|${x.level}`));
  const got = new Set(a.map(x => `${x.functional}|${x.period}|${x.level}`));
  assert.ok(groups.size <= 60);
  for (const g of groups) assert.ok(got.has(g), `stratum ${g} represented`);
  assert.ok(new Set(a.map(x => x.ward)).size >= 8, 'wards spread');
  assert.ok(a.some(x => x.level === 0), 'stretches without colour are reviewed too (missing detections)');

  const it = { argusCls: 3 };
  assert.equal(V.sampleStatus(it, null).status, 'pending');
  assert.equal(V.sampleStatus(it, { seen: 3, issues: [] }).status, 'matched');
  assert.equal(V.sampleStatus(it, { seen: 3, issues: ['false_detection'] }).status, 'matched', 'a partial false detection with the right class still agrees on class');
  const wrong = V.sampleStatus(it, { seen: 3, issues: ['wrong_carriageway'] });
  assert.equal(wrong.status, 'mismatch'); assert.match(wrong.reason, /wrong carriageway/);
  const miss = V.sampleStatus({ argusCls: 0 }, { seen: 2, issues: ['missing_segment'] });
  assert.equal(miss.status, 'mismatch'); assert.match(miss.reason, /reviewer sees slow, Argus no colour; missing segment/);
  assert.equal(V.sampleStatus(it, { status: 'not_verifiable', note: 'tile blurred' }).reason, 'tile blurred');
  const sm = V.metrics([{ ...it, seen: 3, status: 'matched' }, { argusCls: 0, seen: 2, status: 'mismatch' }, { argusCls: 1, seen: null, status: 'pending' }], {}, { classes: [0, 1, 2, 3, 4], refOf: x => x.seen });
  assert.equal(sm.n, 2); assert.equal(sm.byStatus.pending, 1); assert.equal(sm.confusion[2][0], 1, 'reviewer slow, Argus no colour');
});

test('storage: settings limits, reference datasets, removal keeps IDs unique, append-only reviews', () => {
  const pdir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-val-'));
  try {
    const st = V.writeSettings(pdir, { maxDtMin: 500, pointTolM: 'x', minAgreement: 0.9, peaks: 'rubbish' });
    assert.equal(st.maxDtMin, 120); assert.equal(st.pointTolM, 25); assert.equal(st.minAgreement, 0.9); assert.equal(st.peaks, V.DEFAULTS.peaks);
    assert.deepEqual(V.readSettings(pdir), st);
    assert.equal(V.writeSettings(pdir, { peaks: '7:30-10:00;18:00-21:00' }).peaks, '07:30-10:00, 18:00-21:00');

    const m1 = V.saveRef(pdir, { label: 'A', counts: { records: 1 } }, [{ i: 0 }], { buf: Buffer.from('time,lat\n'), ext: '.csv' });
    const m2 = V.saveRef(pdir, { label: 'B' }, [{ i: 0 }, { i: 1 }], null);
    assert.equal(m1.id, 'RF001'); assert.equal(m2.id, 'RF002');
    assert.ok(fs.existsSync(path.join(pdir, 'validation', 'references', 'RF001', 'source.csv')));
    assert.deepEqual(V.listRefs(pdir).map(m => m.label), ['A', 'B']);
    assert.equal(V.readRef(pdir, 'RF002').records.length, 2);
    const where = V.removeRef(pdir, 'RF001');
    assert.ok(fs.existsSync(where), 'removed data is kept, not deleted');
    assert.deepEqual(V.listRefs(pdir).map(m => m.id), ['RF002']);
    assert.equal(V.saveRef(pdir, { label: 'C' }, [], null).id, 'RF003', 'a removed ID is not reused');
    assert.throws(() => V.readRef(pdir, '../x'), /Unknown reference/);

    V.addReviews(pdir, [{ item: 'SM01-S001', action: 'review', seen: 2, issues: [], note: 'clear image' }], 'tester');
    const [e2] = V.addReviews(pdir, [{ item: 'SM01-S001', action: 'review', seen: 3, note: 'looked again' }], 'tester2');
    assert.deepEqual(e2.from, { seen: 2, note: 'clear image' });
    V.addReviews(pdir, [{ item: 'RF002:1', action: 'link', linkId: 'L7' }], 'tester');
    const log = V.readReviews(pdir);
    assert.deepEqual(log.entries.map(e => e.seq), [1, 2, 3]);
    const s = V.reviewState(log);
    assert.equal(s.get('SM01-S001').seen, 3); assert.equal(s.get('SM01-S001').by, 'tester2'); assert.deepEqual(s.get('SM01-S001').history, [1, 2]);
    V.addReviews(pdir, [{ item: 'SM01-S001', action: 'reset' }], 'tester');
    const s2 = V.reviewState(V.readReviews(pdir));
    assert.equal(s2.get('SM01-S001').seen, undefined, 'reset returns the item to pending');
    assert.equal(V.readReviews(pdir).entries.length, 4, 'nothing is removed from the log');
  } finally { fs.rmSync(pdir, { recursive: true, force: true }); }
});
