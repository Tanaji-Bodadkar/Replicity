'use strict';
// V3 explainability: the calculation explorer (modules/explain/lib/explain.js) reproduces the figure the backend stored, and the
// interpretation (modules/explain/lib/interpret.js) only ever states what the payload contains, with no good/bad judgement and no
// invented cause. Built on the same dashboard payload (modules/dashboard/lib/dashboard.build) the screen shows.
const test = require('node:test');
const assert = require('node:assert/strict');
const DB = require('../../../app/modules/dashboard/lib/dashboard');
const EX = require('../../../app/modules/explain/lib/explain');
const IN = require('../../../app/modules/explain/lib/interpret');
const R = require('../../../app/modules/explain/lib/metrics/registry');

// A dataset.build()-like result with coveredKm on every frame; two days, four snapshots a day.
function fakeDataset() {
  const frames = [];
  for (const date of ['2026-12-14', '2026-12-15']) {
    for (const [hhmm, km, ci, sh, sp] of [['0800', 4, 0.5, 0.3, 2], ['0830', 6, 0.7, 0.4, 3], ['0900', 2, 0.2, 0.1, 1], ['1800', 8, 0.9, 0.5, 4]]) {
      frames.push({ date, hhmm, congKm: km, heavyKm: 1, coveredKm: 100, ci, slowShare: sh, spots: sp, slowPx: 60, heavyPx: 30, severePx: 10, trafficPx: 1000, missingTiles: 0 });
    }
  }
  const byH = new Map();
  for (const fr of frames) { const h = +fr.hhmm.slice(0, 2); (byH.get(h) || byH.set(h, []).get(h)).push(fr); }
  const m = a => a.reduce((x, y) => x + y, 0) / a.length;
  const hourly = [...byH.entries()].sort((a, b) => a[0] - b[0]).map(([hour, fs]) => ({ hour, frames: fs.length, days: new Set(fs.map(f => f.date)).size, meanCongKm: m(fs.map(f => f.congKm)), meanCi: m(fs.map(f => f.ci)), meanSlowShare: m(fs.map(f => f.slowShare)), meanSpots: m(fs.map(f => f.spots)) }));
  return {
    meta: { project: { id: 'p', name: 'Test', city: 'X' }, filterText: 'all', generatedAt: '2026-12-17T00:00:00Z', generatedLocal: '2026-12-17T05:30:00+05:30', version: '0.3.0', simulated: false, intervalMin: 30, days: 2, firstFrame: '2026-12-14T08:00:00+05:30', lastFrame: '2026-12-15T18:00:00+05:30', usesCongKm: true, hasOsm: true, studyArea: { areaKm2: 8, masked: true }, sources: [], dataTypes: [], notes: [] },
    frames, hourly,
    daily: ['2026-12-14', '2026-12-15'].map(date => ({ date, weekday: date === '2026-12-14' ? 'Monday' : 'Tuesday', frames: 4, completeness: 1, meanCongKm: 5, maxCongKm: 8, peakTime: '18:00', peakCongKm: 8, meanCi: 0.575, congKmh: 10 })),
    corridors: [{ name: 'MG Road', ref: '', classLabel: 'Primary road', kmh: 3.5, recurrence: 0.5, days: 2, peakDate: '2026-12-14', peakTime: '18:00' }],
  };
}
function fakeLinks() {
  return {
    totals: { used: 8, wci: 23.4, wards: 2, linksRanked: 3, linksRecurring: 2, missingObs: 1, staleObs: 0, pctCongested: 0.3 },
    wards: [{ ward_id: 'W1', name: 'One', rank: 1, wci: 40.2, pctCongested: 0.5, valid: 8, snapshots: 8 }, { ward_id: 'W2', name: 'Two', rank: 2, wci: 10.5, pctCongested: 0.2, valid: 8, snapshots: 8 }],
    links: [{ id: 'LK1', name: 'A Road', functional: 'Arterial', length: 400, ranked: true, valid: 8, freq: 0.75, congHours: 3, meanCong: 0.6, analysedM: 4000, conf: 'high', ward: 'W1' }],
    settings: { minValidObs: 3 }, network: { generation: 1 },
  };
}
const payload = () => DB.build(fakeDataset(), fakeLinks());

test('every KPI the dashboard shows maps to a metric that exists in the registry', () => {
  for (const [kpi, id] of Object.entries(EX.KPI_METRIC)) assert.ok(R.get(id), `KPI ${kpi} → ${id} missing from registry`);
  for (const [chart, id] of Object.entries(EX.CHART_METRIC)) assert.ok(R.get(id), `chart ${chart} → ${id} missing from registry`);
});

test('calculation explorer reproduces the stored mean congested length', () => {
  const d = payload();
  const b = EX.breakdown('kpi.meanCongKm', d);
  assert.ok(b.available);
  // (4+6+2+8+4+6+2+8)/8 = 5
  assert.equal(b.result, '5.00 km');
  assert.ok(b.check && b.check.match, 'computed value matches the figure the backend stored');
  assert.equal(b.check.stored, '5.00');
});

test('calculation explorer reproduces the stored congestion index and spot count', () => {
  const d = payload();
  const ci = EX.breakdown('kpi.meanCi', d);
  assert.ok(ci.check.match, 'CI mean matches stored');
  const sp = EX.breakdown('kpi.meanSpots', d);
  assert.ok(sp.check.match, 'spot mean matches stored');
  assert.equal(sp.result, '2.5');
});

test('congested share of observed length: the brief\'s worked example (30.96 km / 157 km = 19.7%)', () => {
  const d = { frames: [{ date: '2026-12-18', hhmm: '1300', congKm: 30.96, coveredKm: 157 }], kpis: {}, meta: { usesCongKm: true } };
  const b = EX.breakdown('congPctObserved', d);
  assert.ok(b.available);
  assert.equal(b.result, '19.7%');
  assert.match(b.substitution, /30\.96/);
  assert.match(b.substitution, /157/);
  const s = EX.valueSentence('congPctObserved', d);
  assert.match(s, /19\.7%/);
  assert.match(s, /observed road length/);
});

test('peak hour is one of the hours that actually has snapshots', () => {
  const d = payload();
  const b = EX.breakdown('kpi.peakHour', d);
  assert.ok(b.available);
  assert.equal(b.result, '18:00–18:59'); // 1800 snapshots have the highest mean (8 km)
  assert.match(b.note, /snapshots were actually taken/);
});

test('an unknown metric returns a not-available breakdown, never a fabricated one', () => {
  const b = EX.breakdown('does.not.exist', payload());
  assert.equal(b.available, false);
});

test('interpretation: findings are drawn from the payload and carry evidence', () => {
  const s = IN.summary(payload());
  assert.ok(s.length >= 4);
  for (const x of s) { assert.ok(x.text && x.text.length); assert.ok('evidence' in x); }
  // The flagship limitation is always present and never treats missing colour as free flow.
  const lim = s.filter(x => x.kind === 'limitation');
  assert.ok(lim.some(x => /never counted as free flow/.test(x.text)));
  // No value is labelled good/bad/high/low.
  for (const x of s) assert.doesNotMatch(x.text, /\b(good|bad|poor|excellent|severe congestion problem|too high|too low)\b/i);
});

test('interpretation names the worst day, peak hour, top ward and recurring links', () => {
  const s = IN.summary(payload());
  const text = s.map(x => x.text).join(' ');
  assert.match(text, /18:00–18:59/);          // peak hour
  assert.match(text, /One/);                    // top ward (name 'One')
  assert.match(text, /ranked road link/);       // recurring links statement
});

test('interpretation handles an empty selection and a project without the road network', () => {
  const empty = IN.summary({ frames: [], kpis: {}, meta: { usesCongKm: false } });
  assert.equal(empty.length, 1);
  assert.match(empty[0].text, /no snapshots/i);
  const ds = fakeDataset();
  const noOsm = DB.build(Object.assign(ds, { meta: Object.assign(ds.meta, { usesCongKm: false, hasOsm: false }) }), null);
  const s = IN.summary(noOsm);
  assert.ok(s.some(x => x.kind === 'limitation' && /road network/.test(x.text)));
});

test('chart notes describe each chart from its data, or return null when there is nothing to say', () => {
  const d = payload();
  assert.match(IN.chartNote('time', d), /highest point/);
  assert.match(IN.chartNote('hourly', d), /18:00–18:59/);
  assert.match(IN.chartNote('daily', d), /most congested day/);
  assert.match(IN.chartNote('severity', d), /congested pixels/);
  assert.match(IN.chartNote('wards', d), /One/);
  assert.equal(IN.chartNote('time', { frames: [], meta: {} }), null);
});
