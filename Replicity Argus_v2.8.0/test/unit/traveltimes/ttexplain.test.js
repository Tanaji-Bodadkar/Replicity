'use strict';
// The texts, formulas and step-by-step calculations of the Travel times screen (modules/traveltimes/lib/ttexplain.js), the automatic
// comparison, the charts added for it (core/lib/charts.js) and the descriptions of the settings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const TA = require('../../../app/modules/traveltimes/lib/ttanalysis');
const ST = require('../../../app/modules/traveltimes/lib/ttstore');
const X = require('../../../app/modules/traveltimes/lib/ttexplain');
const CH = require('../../../app/core/lib/charts');
const R = require('../../../app/modules/explain/lib/metrics/registry');
const SCH = require('../../../app/core/lib/schedule');
const { build } = require('../../support/sample-project');

const TZ = 'Asia/Kolkata', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-ttx-'));
let s, inp;
test.before(() => {
  s = build(dir, { days: 4 });
  const book = JSON.parse(fs.readFileSync(path.join(s.pdir, 'capture', 'jobs.json'))), history = fs.readFileSync(path.join(s.pdir, 'capture', 'history.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  inp = { rows: ST.readings(s.pdir, {}).rows, defs: ST.readDefs(s.pdir), items: s.items, tz: TZ, q: {}, settings: {}, jobs: book.jobs, history, geoms: ST.readGeoms(s.pdir), low: null };
});
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const run = (q = {}, x = {}) => TA.analyse(Object.assign({}, inp, { q }, x));

test('every step-by-step calculation ends with the figure on the screen: selection, subpath and trip', () => {
  for (const q of [{}, { from: '17:00', to: '21:00' }, { dateFrom: s.to, dateTo: s.to }, { ids: ['SP0003'] }]) {
    const r = run(q);
    for (const k of X.KPIS) {
      const b = X.breakdown(k.id, { r }), v = k.v(r.totals);
      assert.equal(b.available, true, `${k.id}: ${b.note}`); assert.equal(b.check.match, true, k.id);
      assert.ok(` ${b.result} `.includes(v), `${k.id}: the card shows ${v}, the calculation ends with ${b.result}`);
      assert.ok(b.formula && b.substitution && b.inputs.length && b.steps.length, k.id);
    }
    for (const item of r.items) {
      const c = { r, item, series: TA.series(Object.assign({}, inp, { q }), item.id) };
      for (const id of X.METRICS) { const b = X.breakdown(id, c); if (b.available && b.check) assert.equal(b.check.match, true, `${id} of ${item.id}: ${b.check.stored} against ${b.check.computed}`); else assert.ok(b.available || b.note, `${id} says why it has no calculation`); }
    }
    for (const trip of r.routes.flatMap(x => x.trips)) { const b = X.breakdown('tt.trip', { r, trip }); if (b.available) assert.equal(b.check.match, true, 'trip'); }
  }
});

test('readings without a length: length and speeds are worked out from the others, and this is said', () => {
  const rows = inp.rows.map((r, i) => (r.id === 'SP0001' && i % 3 === 0 ? Object.assign({}, r, { dist: null }) : r)), x = Object.assign({}, inp, { rows }), r = TA.analyse(x), item = r.items.find(i => i.id === 'SP0001'), c = { r, item, series: TA.series(x, 'SP0001') };
  const gone = rows.filter(y => y.id === 'SP0001' && y.status === 'OK' && y.dist == null).length; assert.ok(gone > 3); assert.equal(item.sums.n - item.sums.nDist, gone);
  for (const id of ['tt.distance', 'tt.speed', 'tt.flowSpeed']) { const b = X.breakdown(id, c); assert.equal(b.available, true, id); assert.equal(b.check.match, true, id); assert.match([].concat(b.note || []).join(' '), new RegExp(`${gone} readings without a length are left out here`), id); }
  assert.equal(X.breakdown('tt.range', c).available, true); assert.equal(X.breakdown('tt.travelTime', c).check.match, true);
  // None has a length: a reason instead of a figure.
  const y = Object.assign({}, inp, { rows: inp.rows.map(q => Object.assign({}, q, { dist: null })), q: { ids: ['SP0001'] } }), n = TA.analyse(y), d = { r: n, item: n.items[0], series: TA.series(y, 'SP0001') };
  for (const id of ['tt.distance', 'tt.speed', 'tt.flowSpeed']) { const b = X.breakdown(id, d); assert.equal(b.available, false, id); assert.match(b.note, /have no length/, id); }
});

test('no text contains undefined, NaN or an empty number', () => {
  for (const q of [{}, { ids: ['SP0001'] }, { dateFrom: s.from, dateTo: s.from, from: '01:00', to: '01:20' }]) {
    const r = run(q, { auto: true }), t = [...X.summary(r).flatMap(f => [f.text, f.evidence || '']), ...['hours', 'days', 'heat', 'rounds', 'map', 'routes'].map(k => X.chartNote(k, r) || '')];
    for (const id of X.METRICS) for (const c of [{ r }, { r, item: r.items[0], series: TA.series(Object.assign({}, inp, { q }), r.items[0].id) }]) { const b = X.breakdown(id, c); t.push(X.valueSentence(id, c) || '', b.note || '', ...(b.available ? [b.formula, b.substitution, b.result, b.scope || '', ...b.steps, ...b.inputs.flatMap(i => [i.label, i.value])] : [])); }
    for (const x of t) assert.doesNotMatch(String(x), /undefined|NaN|null|Infinity|\[object/, String(x));
  }
});

test('findings name the values and dates of the selection, and say when there is too little data', () => {
  const r = run({ from: '17:00', to: '21:00' }), l = X.summary(r), all = l.map(f => f.text).join(' ');
  assert.match(all, new RegExp(X.F.min(r.totals.travel))); assert.match(all, new RegExp(X.F.int(r.totals.n) + ' valid readings'));
  assert.match(all, /test server and are not real traffic/); assert.match(all, /Typical is not free flow/);
  for (const f of l) if (f.metric) assert.ok(R.get(f.metric), `${f.metric} is explained in the registry`);
  // The largest and the smallest delay are two times of day, also when the shortest trip took equally long at both.
  const same = run({}); assert.notEqual(same.totals.worst.tod, same.totals.best.tod); for (const h of same.hours) h.min = 3; same.totals.worst.min = same.totals.best.min = 3;
  assert.match(X.summary(same).map(f => f.text).join(' '), new RegExp(`The largest delay was at ${same.totals.worst.label}.*The smallest was at ${same.totals.best.label}`));
  // Two readings per subpath: nothing is called consistently slow, and no time of day is the worst.
  const few = run({ dateFrom: s.from, dateTo: s.from, from: '18:00', to: '18:20' }), t = X.summary(few).map(f => f.text).join(' ');
  assert.equal(few.totals.judged, 0); assert.doesNotMatch(t, /consistently slow:|No subpath was consistently slow/);
});

test('unknown congestion levels are called that, and not a sign of missing live traffic', () => {
  const none = { totalM: 1000, knownM: 0, m: { low: 0, moderate: 0, heavy: 0, severe: 0, unknown: 1000 }, mean: null }, all = x => { const r = TA.analyse(Object.assign({}, inp, { rows: inp.rows.map(x) })); return [X.summary(r).filter(f => f.kind === 'limitation').map(f => f.text).join(' '), r]; };
  const LIVE = /may be without live traffic/, LEVEL = /Mapbox gave no congestion level with any of these readings, so the congested length stays empty\. Travel times and delays are not affected\./;
  const [t, r] = all(o => (o.status === 'OK' ? Object.assign({}, o, { cong: none }) : o));
  assert.match(t, LEVEL); assert.doesNotMatch(t, LIVE); assert.equal(X.KPIS.find(k => k.key === 'congShare').v(r.totals), '–'); assert.equal(r.quality.noLevels, r.totals.n);
  // Known levels: neither sentence. Not asked for (switched off, or imported): no statement about Mapbox.
  const [k] = all(o => o); assert.doesNotMatch(k, LEVEL); assert.doesNotMatch(k, LIVE);
  assert.doesNotMatch(all(o => (o.status === 'OK' ? Object.assign({}, o, { cong: null }) : o))[0], LEVEL);
  // The same travel time as the typical one, or no typical time: counted, with the reason.
  const ok = inp.rows.filter(o => o.status === 'OK').slice(0, 2), [e] = all(o => (o === ok[0] ? Object.assign({}, o, { dur: o.typ }) : o === ok[1] ? Object.assign({}, o, { typ: null }) : o));
  assert.match(e, /2 readings may be without live traffic: Mapbox gave no typical time for them, or a travel time equal to the typical one\./);
});

test('the comparison made by itself: a chosen period against the days before it, otherwise the last two days', () => {
  assert.deepEqual(TA.autoPeriod({ dateFrom: '2026-12-10', dateTo: '2026-12-12' }), { dateFrom: '2026-12-07', dateTo: '2026-12-09' });
  assert.deepEqual(TA.autoPeriod({ dateFrom: '2026-12-10' }, '2026-12-11'), { dateFrom: '2026-12-08', dateTo: '2026-12-09' }, 'an open end runs to the last day with readings');
  assert.equal(TA.autoPeriod({ dateTo: '2026-12-12' }), null); assert.equal(TA.autoPeriod({ dateFrom: '2026-12-13' }, '2026-12-12'), null); assert.equal(TA.autoPeriod(null), null);
  const day = run({ dateFrom: s.to, dateTo: s.to }, { auto: true }), none = run({}, { auto: true });
  assert.equal(day.auto.b.dateTo, SCH.addDays(s.to, -1)); assert.ok(day.auto.compare.pairs > 100);
  assert.deepEqual([none.auto.a.dateFrom, none.auto.b.dateFrom], [s.to, SCH.addDays(s.to, -1)]);
  const f = X.summary(none).find(x => x.kind === 'change'); assert.ok(f.text.includes(SCH.toDMY(s.to)) && f.text.includes(SCH.toDMY(SCH.addDays(s.to, -1))), f.text);
  assert.equal(X.summary(run()).some(x => x.kind === 'change'), false, 'without a comparison nothing is said about a change');
  // A difference below the digits shown is no difference: never "0.00 min longer".
  const said = (travel, travelPct) => { Object.assign(none.auto.compare.diff, { travel, travelPct }); return X.summary(none).find(x => x.kind === 'change').text; };
  assert.match(said(0.004, 0.1), / were the same as on /); assert.match(said(-3, -0.04), / were the same as on /); assert.match(said(0.006, 0.1), / were 0\.01 min \(0\.1%\) longer than on /); assert.match(said(-0.4, -2), / were 0\.40 min \(2\.0%\) shorter than on /);
});

test('incomplete rounds are marked, and the note of the chart does not name one as the worst', () => {
  const r = run(), part = r.slots.filter(x => !x.whole);
  assert.ok(part.length > 0 && part.every(x => x.n < x.due)); assert.ok(r.slots.filter(x => x.whole).every(x => x.n === x.due));
  assert.match(X.chartNote('rounds', r), new RegExp(`${part.length} incomplete rounds`));
});

test('charts: labels are escaped, values below zero have their own side, days without values stay empty', () => {
  const evil = '<img src=x onerror=alert(1)>&"', heat = CH.heat([{ label: evil, on: false, none: () => ['No reading', evil], cells: [{ color: '#E8752B', tip: [evil] }, null], mean: { color: '#E8752B', text: evil, tip: [evil] } }], { cols: [evil, 'b'], w: 600, row: 20, label: evil });
  assert.doesNotMatch(heat.svg, /<img/); assert.match(heat.svg, /&lt;img/);
  const day = Date.UTC(2026, 11, 21), l = CH.timeSeries([{ name: evil, color: '#257DE0', points: [{ t: day, y: -5, tip: ['a'] }, { t: day + 6e5, y: 12, tip: ['b'] }] }], { w: 600, h: 200, label: evil });
  assert.doesNotMatch(l.svg, /<img/); assert.match(l.svg, />0</, 'the axis shows zero'); assert.match(l.svg, />−|>-/, 'and values below it');
  const c = CH.columns([{ label: 'a', value: 10, tip: ['x'] }, { label: 'b', value: -10, tip: ['x'] }, { label: 'c', value: null, tip: ['x'] }], { w: 600, h: 200, label: 'x' });
  assert.equal(c.geo.items.length, 3, 'every day can be pointed at'); assert.equal((c.svg.match(/fill="#257DE0"/g) || []).length, 2, 'a missing value has no column');
});

test('the period in words: single chosen days are named, not everything between them', () => {
  const r = q => ({ meta: { q, tz: 'Asia/Kolkata', first: Date.UTC(2026, 11, 18, 4), last: Date.UTC(2026, 11, 23, 4) } });
  assert.equal(X.period(r({})), 'from 18/12/2026 to 23/12/2026'); assert.equal(X.period(r({ dates: ['2026-12-23'] })), 'on 23/12/2026');
  assert.equal(X.period(r({ dates: ['2026-12-23', '2026-12-18', '2026-12-20'], from: '08:00', to: '11:00' })), 'on 18/12/2026, 20/12/2026 and 23/12/2026, between 08:00 and 11:00');
  assert.equal(X.period(r({ dates: ['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'] })), 'on 6 chosen days between 18/12/2026 and 23/12/2026');
  assert.equal(X.period({ meta: { q: {}, tz: 'UTC', first: null, last: null } }), 'no readings');
  const say = subpaths => X.valueSentence('tt.travelTime', { r: { totals: { subpaths, travel: 3.36, n: 9 } } });
  assert.equal(say(1), 'A trip over the subpath took 3.36 min on average.'); assert.equal(say(4), 'A trip over one of the 4 subpaths took 3.36 min on average.');
});
test('the described defaults and ranges of the settings are those of the code', () => {
  const num = t => (String(t).replace(/(\d),(?=(?:\d{2},)*\d{3}(?!\d))/g, '$1').match(/\d+(\.\d+)?/g) || []).map(Number), P = id => { const e = R.get('param.' + id); assert.ok(e && e.param, id); return e.param; };
  const MB = require('../../../app/modules/traveltimes/lib/mapbox'), LA = require('../../../app/modules/links/lib/linkanalytics'), SP = require('../../../app/modules/subpaths/lib/subpaths'), CJ = require('../../../app/core/lib/capturejob');
  const is = (id, def, lo, hi) => { assert.deepEqual(num(P(id).def).slice(0, 1), [def], `${id}: default`); if (lo != null) assert.deepEqual(num(P(id).range).slice(0, 2), [lo, hi], `${id}: range`); };
  // Mapbox requests: a value outside the range becomes the nearest limit.
  const lim = k => [MB.cleanOptions({ [k]: 0.001 })[k], MB.cleanOptions({ [k]: 1e12 })[k]];
  for (const k of ['ratePerMin', 'maxAttempts', 'requestLimit']) is(k, MB.DEFAULTS[k], ...lim(k));
  // Limits of the travel-time analysis.
  const tl = k => [TA.cleanSettings({ [k]: -5 })[k], TA.cleanSettings({ [k]: 1e12 })[k]];
  for (const k of ['slowPct', 'consistentPct', 'minReadings', 'refMin', 'p95Min']) is(k, TA.DEFAULTS[k], ...tl(k));
  assert.equal(P('refHours').def, `${TA.DEFAULTS.refFrom} to ${TA.DEFAULTS.refTo}`);
  is('captureInterval', CJ.INTERVAL_DEFAULT);
  const ok = m => CJ.validate({ source: 'mapbox', mode: 'now', timezone: TZ, intervalMin: m, end: { kind: 'duration', minutes: 0 }, subpaths: null }, { subpaths: 1, hasToken: true }).errors.some(e => e.field === 'intervalMin'), [lo, hi] = num(P('captureInterval').range);
  assert.deepEqual([ok(lo - 1), ok(lo), ok(hi), ok(hi + 1)], [true, false, false, true]);
  // Road links, wards, subpaths.
  for (const k of ['linkMinCoverage', 'linkCongShare', 'wardMinCoverage', 'wardCongShare']) is(k, LA.DEFAULTS[k] * 100, 0, 100);
  is('minValidObs', LA.DEFAULTS.minValidObs, 1, 1000); assert.deepEqual(num(P('wciWeights').def), [LA.DEFAULTS.weights[2], LA.DEFAULTS.weights[3], LA.DEFAULTS.weights[4]]); assert.match(P('roadWeights').def, /^off/); assert.equal(LA.DEFAULTS.roadWeights, null);
  is('snapRadius', SP.DEFAULT_SETTINGS.snapRadius, SP.settingsOf({ snapRadius: 1 }).snapRadius, SP.settingsOf({ snapRadius: 1e6 }).snapRadius);
  assert.match(P('routePrefer').def, /main/); assert.equal(SP.DEFAULT_SETTINGS.prefer, 'main');
  // A setting that is a choice has no larger or smaller; its effect says what the choice changes.
  for (const e of R.list().filter(x => x.param)) for (const k of ['mapboxToken', 'routePrefer', 'provider', 'labels', 'timezone', 'mbCongestion', 'valPeaks'].includes(e.id.slice(6)) ? ['def', 'range', 'effect'] : ['def', 'range', 'up', 'down', 'effect']) assert.ok(e.param[k], `${e.id}: ${k}`);
});
