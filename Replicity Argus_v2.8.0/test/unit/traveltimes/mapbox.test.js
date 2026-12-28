'use strict';
// The Mapbox client by itself (modules/traveltimes/lib/mapbox.js): an answer in the form the real service gives, and the reason that is
// kept when the request limit is used up between two tries. mapbox-script.test.js compares it with the Python script.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const MB = require('../../../app/modules/traveltimes/lib/mapbox');
const TT = require('../../../app/modules/traveltimes/lib/ttmath');
const mock = require('../../support/mock-mapbox');

const near = (a, b, e = 1e-9) => assert.ok(a != null && Math.abs(a - b) < e, `${a} is not ${b}`);
const def = { id: 'SP0001', start: { lat: 20, lon: 75 }, end: { lat: 20.01, lon: 75.01 }, via: [] };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

// The fields that api.mapbox.com returned on 25 December 2026 for a road in India, also those that Argus does not use.
// Places and values are made up. Every congestion level was "unknown", while the travel times differed from the typical ones.
const LINE = [[75.0001, 20], [75.004, 20.003], [75.0075, 20.0075], [75.01, 20.0099]];
const zone = { offset: '+05:30', identifier: 'Asia/Kolkata', abbreviation: 'IST' };
const leg = x => Object.assign({ steps: [], summary: 'Test Road', distance: 1563.405, duration: 214.045, weight: 229.631, duration_typical: 229.631, weight_typical: 229.631, admins: [{ iso_3166_1: 'IN', iso_3166_1_alpha3: 'IND' }],
  annotation: { distance: [520.1, 521.9, 521.4], congestion: ['unknown', 'unknown', 'unknown'], congestion_numeric: [null, null, null] }, via_waypoints: [],
  notifications: [{ geometry_index_start: 1, geometry_index_end: 2, type: 'alert', subtype: 'tunnel', refresh_type: 'static', details: { message: 'Tunnel' } }] }, x);
const answer = legs => ({ code: 'Ok', uuid: 'test',
  waypoints: [LINE[0], LINE[3]].map(location => ({ location, name: 'Test Road', distance: 0.293, time_zone: zone })),
  routes: [{ geometry: { type: 'LineString', coordinates: LINE }, distance: 1563.405, duration: 214.045, weight: 229.631, weight_name: 'auto', duration_typical: 229.631, weight_typical: 229.631, legs }] });

test('an answer in the form of the real service is read exactly; unknown congestion is stored as unknown, not as free', async () => {
  let asked = null;
  const env = { token: 'pk.test.valid', fetch: async u => { asked = new URL(u); return json(answer([leg()])); }, limiter: new MB.RateLimiter(300) };
  const r = await MB.fetchSubpath(def, env);
  assert.deepEqual([r.status, r.tries, r.fatal, r.dur, r.typ, r.dist], ['OK', 1, null, 214.045, 229.631, 1563.405]);
  assert.deepEqual(r.geometry, LINE); near(r.snapS, TT.haversineM(20, 75, 20, 75.0001)); near(r.snapE, TT.haversineM(20.01, 75.01, 20.0099, 75.01));
  assert.deepEqual(r.cong, { totalM: 1563.4, knownM: 0, m: { low: 0, moderate: 0, heavy: 0, severe: 0, unknown: 1563.4 }, mean: null, seg: 'u3' });
  assert.equal(TT.congestionShares(r.cong), null);
  assert.equal(asked.pathname, '/directions/v5/mapbox/driving-traffic/75.000000,20.000000;75.010000,20.010000'); assert.equal(asked.searchParams.get('annotations'), 'distance,congestion,congestion_numeric');
  // Via points: one leg per part of the way, its levels one after the other.
  const parts = [leg({ annotation: { distance: [520.1], congestion: ['unknown'], congestion_numeric: [null] } }), leg({ annotation: { distance: [521.9, 521.4], congestion: ['low', 'heavy'], congestion_numeric: [5, 70] } })];
  const v = MB.parseAnswer(answer(parts), def);
  assert.equal(v.cong.seg, 'u1,l1,h1'); assert.deepEqual([v.cong.totalM, v.cong.knownM, v.cong.m.low, v.cong.m.heavy], [1563.4, 1043.3, 521.9, 521.4]);
});

test('a request limit that is used up between two tries does not hide why the first one failed', async () => {
  const run = async (fetch, limit, opts = {}) => { let n = 0; const r = await MB.fetchSubpath(def, { token: 'pk.test.valid', fetch, limiter: { wait: async () => {} }, waitFactor: 0, opts: Object.assign({ requestLimit: limit }, opts), budget: { take: () => (n >= limit ? false : (n++, true)) } }); return [r.status, r.tries, n, r.fatal]; };
  const silent = (u, o) => new Promise((res, rej) => o.signal.addEventListener('abort', () => rej(new Error('aborted')))), gone = async () => { throw new Error('no network'); }, busy = async () => json({}, 503);
  const used = l => `The request limit of this capture (${l}) is used up.`;
  assert.deepEqual(await run(silent, 1, { timeoutMs: 20 }), ['ReadTimeout', 1, 1, used(1)]);
  assert.deepEqual(await run(gone, 2), ['ConnectionError', 2, 2, used(2)]);
  assert.deepEqual(await run(busy, 1), ['HTTP 503', 1, 1, used(1)]);
  // Never asked: the limit itself is the reason. Enough requests left: the capture is not stopped.
  assert.deepEqual(await run(gone, 0), ['Request cap exhausted', 0, 0, used(0)]);
  assert.deepEqual(await run(gone, 3), ['ConnectionError', 3, 3, null]);
});

test('from the answer to the sentence: unknown congestion, no live traffic and no typical time are told apart', async () => {
  const { mapboxRound } = require('../../../app/modules/traveltimes/lib/ttcollect'), ST = require('../../../app/modules/traveltimes/lib/ttstore'), SPS = require('../../../app/modules/subpaths/lib/subpaths'), TA = require('../../../app/modules/traveltimes/lib/ttanalysis'), X = require('../../../app/modules/traveltimes/lib/ttexplain');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-mb-')), store = SPS.load(dir), SCEN = ['nolevels', 'nolevels', 'typicalonly', 'notypical'];
  const items = SCEN.map((s, i) => SPS.addItem(store, { ref: String(700 + i), route: 'R', name: s, start: { lat: +(20.01 + i / 100).toFixed(2), lon: 75.31 }, end: { lat: +(20.015 + i / 100).toFixed(3), lon: 75.33 }, refLengthM: 2300 }));
  SPS.save(dir, store);
  const server = await mock.start({ scenario: (c, n, pts) => SCEN[Math.round((pts[0][1] - 20.01) * 100)], factor: () => 1.3 }), slot = Date.parse('2026-12-21T09:00+05:30');
  try {
    const r = await mapboxRound({ projects: { dir: () => dir }, getToken: () => mock.VALID, fetch, base: server.url })({ project: { id: 'p1', timezone: 'Asia/Kolkata' }, job: { id: 'C0001', options: {} }, slot, started: slot, used: 0, onProgress: () => {} });
    assert.deepEqual([r.ok, r.failed, r.requests, r.error, r.fatal], [4, 0, 4, null, null]);
    const analysis = ids => TA.analyse({ rows: ST.readings(dir).rows, defs: ST.readDefs(dir), items, tz: 'Asia/Kolkata', q: { ids } }), all = analysis(null), text = a => X.summary(a).filter(f => f.kind === 'limitation').map(f => f.text).join(' ');
    assert.deepEqual([all.quality.noTraffic, all.quality.noLevels, all.quality.asked, all.totals.nTyp], [2, 3, 4, 3]);
    assert.deepEqual(all.items.map(i => i.noTraffic), [0, 0, 1, 1]); assert.match(text(all), /2 readings may be without live traffic/); assert.doesNotMatch(text(all), /gave no congestion level/);
    // Only the two subpaths that Mapbox answers as in India: a delay, no congested length, and the reason for it.
    const india = analysis(items.slice(0, 2).map(i => i.id));
    assert.ok(Math.abs(india.totals.delayPct - 30) < 0.01); assert.equal(india.totals.congShare, null); assert.equal(india.quality.noTraffic, 0);
    assert.match(text(india), /gave no congestion level with any of these readings/); assert.doesNotMatch(text(india), /live traffic/);
  } finally { await server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('every reason a failed reading can have is said in words, also those of the collector script', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '../../..', f), 'utf8'), own = [...read('app/modules/traveltimes/lib/mapbox.js').matchAll(/status = (?:timedOut \? )?'([^']+)'(?: : '([^']+)')?/g)].flatMap(m => m.slice(1).filter(Boolean)), script = [...read('docs/reference/mapbox_collector.py').matchAll(/"status"\]? ?[=:] f?"([^"{]+)"/g)].map(m => m[1]);
  assert.ok(own.includes('ReadTimeout') && own.includes('ConnectionError') && own.includes('Request cap exhausted') && script.includes('HTTP 429') && script.includes('Failed'), [own, script].join(' | '));
  for (const s of [...own, ...script, 'NoRoute', 'NoSegment', 'ConnectTimeout', 'ChunkedEncodingError', 'HTTP 400', 'HTTP 503']) if (s !== 'OK' && s !== 'HTTP ') assert.match(TT.statusText(s), /^[A-Z][a-z]+ [a-z]/, s);
  assert.equal(TT.statusText('HTTP 503'), 'Mapbox had a server problem (HTTP 503)'); assert.equal(TT.statusText('HTTP 400'), 'Mapbox answered with an error (HTTP 400)'); assert.equal(MB.statusText, TT.statusText);
  assert.equal(TT.statusText('SomethingNew'), 'SomethingNew', 'an unknown reason is shown as it is stored, never hidden');
});
