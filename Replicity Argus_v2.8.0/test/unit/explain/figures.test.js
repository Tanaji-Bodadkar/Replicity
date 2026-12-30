'use strict';
// "How was this calculated?" of the older screens: results worked out by hand, missing data that must not become a zero,
// and a stored figure that does not follow from its inputs must be reported as different.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../../../app/modules/explain/lib/figures');
const A = require('../../../app/modules/hotspots/lib/analysis');

const settings = { wardMinCoverage: 0.5, wardCongShare: 0.3, linkMinCoverage: 0.5, linkCongShare: 0.3, minValidObs: 5, weights: [0, 0, 0.33, 0.66, 1] };
const frame = (stats, more) => Object.assign({ date: '2026-12-14', hhmm: '1830', stats, spots: [], links: [] }, more);
const b = (id, x) => F.breakdown(id, x);

test('a snapshot without any traffic colour has no figures, only a reason', () => {
  const x = { fig: 'snapshot', f: frame({ trafficPx: 0 }), sections: null };
  for (const id of ['ci', 'slowShare', 'congKm', 'heavyKm', 'coveredKm']) { const r = b(id, x); assert.equal(r.available, false, id); assert.match(r.note, /missing data/, id); }
  assert.equal(F.valueSentence('congKm', x), null); assert.equal(F.roadShare(x.f), null);
  // Without the road network the pixel figures still exist, the road lengths do not.
  const y = { fig: 'snapshot', f: frame({ trafficPx: 100, freePx: 60, slowPx: 20, heavyPx: 15, severePx: 5, ci: 0.65, slowShare: 0.4 }), sections: null };
  assert.equal(b('ci', y).result, '0.65'); assert.equal(b('ci', y).check.match, true); assert.equal(b('slowShare', y).result, '40.0%');
  assert.match(b('congKm', y).note, /road network/);
});

test('most congested roads: a named road is added up over its ways, unnamed ways stay apart', () => {
  const l = (rid, name, congM, o) => Object.assign({ rid, name, congM, hw: 'secondary' }, o);
  assert.deepEqual(F.roadRanking([l(1, 'Mill Road', 300), l(2, '', 500), l(3, 'Mill Road', 400), l(4, '', 200, { hw: 'living_street' }), l(5, '', 100, { ref: 'NH 52' })]).map(r => `${r.label} ${r.v}`), ['Mill Road 700', 'Unnamed secondary 500', 'Unnamed living street 200', 'NH 52 100']);
  assert.deepEqual(F.roadRanking(undefined), []);
});
test('road lengths of a snapshot: sections × 20 m, and a stored value that does not follow is reported', () => {
  const f = frame({ trafficPx: 10, freePx: 5, slowPx: 3, heavyPx: 1, severePx: 1 }, { linkSummary: { congKm: 1.5, heavyKm: 0.5, coveredKm: 7.6 }, links: [{ name: 'Jalna Road', congM: 900 }, { name: 'Station Road', congM: 600 }] });
  const x = { fig: 'snapshot', f, sections: { free: 305, slow: 50, heavy: 15, severe: 10 } }, r = b('congKm', x);
  assert.equal(r.result, '1.50 km'); assert.match(r.substitution, /75 × 20 m = 1,500 m/); assert.equal(r.check.match, true); assert.match(r.note, /Jalna Road \(900 m\)/);
  assert.equal(b('congPctObserved', x).result, '19.74%'); assert.equal(b('coveredKm', x).check.match, true);
  f.linkSummary.congKm = 1.8; assert.equal(b('congKm', x).check.match, false);
});

test('recurrence of a stretch: from the snapshots of the day, and nothing without data', () => {
  const bins = new Map([[7, new Map([[3, 4], [4, 4], [5, 3], [9, 1]])], [8, new Map([[0, 1]])]]);
  const r = { n: 4, bins, meta: new Map([[7, { name: 'Jalna Road', hw: 'trunk' }], [8, { name: '', hw: 'tertiary' }]]) }, s = A.stretches(r, 0.05);
  assert.deepEqual(s.map(y => [y.rid, y.a, y.b, y.sum, y.sections, y.share]), [[7, 60, 120, 11, 3, 0.917], [7, 180, 200, 1, 1, 0.25], [8, 0, 20, 1, 1, 0.25]]);
  const x = { fig: 'recurrence', r: { n: 4, stretches: s } }, c = b('recurring.share', x);
  assert.equal(c.result, '91.7%'); assert.match(c.substitution, /11 ÷ \(3 × 4\)/); assert.equal(c.check.match, true); assert.match(c.note, /unnamed road 25%/);
  assert.equal(A.stretches(r, 0.5).length, 1);
  assert.match(b('recurring.share', { fig: 'recurrence', r: null }).note, /Tick the layer/); assert.match(b('recurring.share', { fig: 'recurrence', r: { n: 0, stretches: [] } }).note, /No snapshot of this day has traffic data/);
});

test('area through the day: cells without data are no data, cells without congestion are zero', () => {
  const cells = [{ hhmm: '0800', w: null, noData: true }, { hhmm: '1200', w: 0, slow: 0, heavy: 0, severe: 0 }, { hhmm: '1800', w: 170, slow: 80, heavy: 30, severe: 10 }];
  const r = b('spot.strip', { fig: 'strip', cells }); assert.match(r.substitution, /170/); assert.equal(r.check.match, true); assert.match(r.scope, /2 snapshots/);
  assert.match(b('spot.strip', { fig: 'strip', cells: cells.slice(0, 1) }).note, /No snapshot of this day has a traffic colour/);
  assert.match(b('spot.strip', { fig: 'strip', cells: cells.slice(0, 2) }).note, /No congested pixel/);
});

test('junction severity: the weights of its spots, and why it is missing for junctions outside the table', () => {
  const r = { frames: [{ date: '2026-12-14', hhmm: '0800' }, { date: '2026-12-14', hhmm: '1800' }, { date: '2026-12-15', hhmm: '0800', usable: false }] };
  const j = { label: 'Kranti Chowk', frames: 2, recurrence: 1, weight: 410, hits: [[0, 120, 1], [1, 290, 2]], peak: { date: '2026-12-14', hhmm: '1800', weight: 200 } }, x = { fig: 'junction', r, j };
  const c = b('junction.weight', x); assert.equal(c.result, '410'); assert.equal(c.check.match, true); assert.match(c.steps.join(' '), /3 spots in 2 snapshots/); assert.match(c.steps.join(' '), /\(200\) was seen at 14\/12\/2026 18:00/);
  assert.equal(b('junction.recurrence', x).result, '2 · 100.0%', 'the snapshot without data is not in the denominator');
  assert.match(b('junction.weight', { fig: 'junction', r, j: Object.assign({}, j, { hits: undefined }) }).note, /40 junctions of the table/);
});

test('tables of a ward: hours, road classes, land use and spots follow from their inputs', () => {
  const w = {
    ward_id: 'W1', name: 'Ward 1', valid: 3, snapshots: 4, meanShare: 0.4, pctCongested: 0.42, spots: 6, spotsPerSnapshot: 1.5,
    hourly: [{ h: 8, share: 0.3, n: 1 }, { h: 18, share: 0.45, n: 2 }], sums: { slowKm: 5, heavyKm: 2, severeKm: 1, observedKm: 19, congested: 2 },
    byClass: [{ cls: 'Arterial', roadKm: 5, observedKm: 4, pctCongested: 0.5, sumObservedKm: 12, sumCongestedKm: 6 }, { cls: 'Local', roadKm: 9, observedKm: 2.333, pctCongested: 0.286, sumObservedKm: 7, sumCongestedKm: 2 }],
    byLanduse: [{ landuse: 'retail', label: 'Retail', km: 0.5, meanCong: 0.28 }],
  };
  const links = [{ id: 'L1', name: 'A', ward: 'W1', ranked: true, landuse: 'retail', length: 200, meanCong: 0.4 }, { id: 'L2', name: 'B', ward: 'W1', ranked: true, landuse: 'retail', length: 300, meanCong: 0.2 }, { id: 'L3', name: 'C', ward: 'W2', ranked: true, landuse: 'retail', length: 900, meanCong: 0.9 }, { id: 'L4', name: 'D', ward: 'W1', ranked: false, landuse: 'retail', length: 900, meanCong: 0.9 }];
  const x = { fig: 'ward', r: { settings, totals: { withColour: 4 }, links, wards: [w] }, w };
  const t = b('ward.byTime', x); assert.match(t.result, /^40\.0% on average/); assert.equal(t.check.match, true); assert.match(t.steps.join(' '), /1 \+ 2 = 3/);
  const c = b('ward.byClass', x); assert.equal(c.result, 'Arterial: 50.0%'); assert.equal(c.check.match, true); assert.match(c.steps[0], /8\.00 km, the same as for the whole ward \(8\.00 km\)/);
  const l = b('ward.byLanduse', x); assert.equal(l.result, '28.0%', 'only ranked links of this ward'); assert.equal(l.check.match, true); assert.match(l.substitution, /140 ÷ 500/);
  const s = b('ward.spots', x); assert.equal(s.result, '1.50 spots per snapshot'); assert.equal(s.check.match, true);
  // Class lengths that do not add up to the ward are reported.
  w.sums.slowKm = 7; assert.equal(b('ward.byClass', x).check.match, false);
  for (const id of F.IDS.ward) { const n = b(id, { fig: 'ward', r: Object.assign({}, x.r, { wards: [] }), w: { ward_id: 'W9', name: 'Ward 9', valid: 0, snapshots: 4, wci: null, sums: null, byClass: [], hourly: [], roadKm: 0, spots: 0, spotsPerSnapshot: 0 } }); if (!['ward.valid', 'ward.spots', 'area.wci'].includes(id)) assert.equal(n.available, false, `${id} without valid snapshots`); }
});

test('road link: ambiguity and direction', () => {
  const l = { id: 'L00001', name: 'Jalna Road', length: 200, amb: 0.2, match: 'medium', dir: 'forward', valid: 0 }, x = { fig: 'link', r: { settings, totals: {} }, l };
  const c = b('link.amb', x); assert.equal(c.result, '20.0%: matching medium'); assert.match(c.substitution, /40 ÷ 200/); assert.equal(c.check.match, true);
  assert.match(F.valueSentence('link.dir', x), /one-way, so the reading belongs to that direction/); assert.match(F.valueSentence('link.dir', { fig: 'link', r: x.r, l: Object.assign({}, l, { dir: 'both' }) }), /both directions share one reading/);
  assert.equal(b('link.freq', x).available, false); assert.equal(F.valueSentence('link.freq', x), null);
});

test('subpath: joining distances, one-way share and the part congested most often', () => {
  const m = 1 / 111195; // about one metre of latitude in degrees
  const def = { id: 'SP0001', ref: 'N1', start: { lat: 19.88, lon: 75.34 }, end: { lat: 19.89, lon: 75.34 } };
  const route = { ok: true, lengthM: 1000, snapStartM: 12, snapEndM: 0, snapRadius: 50, onewayShare: 0.75, geom: [[19.88 + 12 * m, 75.34], [19.89, 75.34]], pieces: [{ a: 0, b: 500, oneway: true }, { a: 0, b: 250, oneway: false }, { a: 100, b: 350, oneway: true }] };
  const s = { id: 'SP0001', route, profile: [[0, 200, 25], [200, 260, 75], [260, 900, 0], [900, 1000, -1]], series: [], summary: { valid: 8, worstPart: { from: 200, to: 260, share: 75, congested: 6, observed: 8 } } };
  const x = { fig: 'subpath', r: { items: [s], linkSettings: settings }, s, def };
  const j = b('sp.snap', x); assert.equal(j.result, '12.0 m from A, 0.0 m from B'); assert.equal(j.check.match, true); assert.match(j.steps[0], /within 50 m/);
  route.snapStartM = 30; assert.equal(b('sp.snap', x).check.match, false);
  const o = b('sp.oneway', x); assert.equal(o.result, '75.0%'); assert.match(o.substitution, /750 ÷ 1,000/); assert.equal(o.check.match, true);
  const p = b('sp.profile', x); assert.match(p.substitution, /6 ÷ 8 = 75\.0%/); assert.equal(p.check.match, true); assert.match(p.steps.join(' '), /60 m of 900 m that showed a colour/); assert.match(p.steps.join(' '), /100 m never showed a colour: missing data/);
  s.summary.worstPart = undefined; assert.match(b('sp.profile', x).note, /No part of this route was congested/);
  // One road: its pieces are added up; one piece: end − start on that road, not "1,000 = 1,000".
  route.names = [{ name: 'Mill Road', m: 1000 }]; assert.equal(b('sp.routeLength', x).substitution, '500 + 250 + 250 m = 1,000 m'); assert.equal(b('sp.routeLength', x).check.match, true);
  route.pieces = [{ a: 120.5, b: 1120.5 }]; assert.equal(b('sp.routeLength', x).substitution, '1,120.5 − 120.5 m = 1,000 m'); assert.equal(b('sp.routeLength', x).check.match, true);
  route.names = [{ name: 'Mill Road', m: 700 }, { name: 'Station Road', m: 300 }]; assert.equal(b('sp.routeLength', x).substitution, '700 + 300 m = 1,000 m');
});

test('study area: size without its hole, middle, box, resolution and the picture are worked out from the outline', () => {
  const AOI = require('../../../app/core/lib/aoi'), sq = (la, lo, d) => [[lo, la], [lo + d, la], [lo + d, la + d], [lo, la + d], [lo, la]];
  const g = { type: 'Polygon', coordinates: [sq(19.8, 75.3, 0.04), sq(19.81, 75.31, 0.01)] }, x = { fig: 'area', g };
  const a = b('sa.area', x), out = AOI.ringArea(g.coordinates[0]), hole = AOI.ringArea(g.coordinates[1]);
  assert.equal(a.check.match, true); assert.ok(Math.abs(parseFloat(a.result) - (out - hole) / 1e6) < 0.01, a.result); assert.match(a.formula, /− area of the holes/);
  assert.equal(b('sa.perimeter', x).check.match, true); assert.match(b('sa.bbox', x).result, /^N 19\.840000°, S 19\.800000°, E 75\.340000°, W 75\.300000°$/);
  const one = b('sa.area', { fig: 'area', g: { type: 'Polygon', coordinates: [g.coordinates[0]] } }), [, f, e] = /^([\d.]+) × 10\^−(\d+) × 6371007² m² ÷ 2 = /.exec(one.substitution.replace(/(\d),(?=\d)/g, '$1')); assert.equal(one.check.match, true); assert.ok(Math.abs(f * 10 ** -e * 6371007.18 ** 2 / 2 - out) / out < 1e-4, 'the written numbers give the area');
  const c = b('sa.centroid', { fig: 'area', g: { type: 'Polygon', coordinates: [g.coordinates[0]] } }); assert.match(c.result, /19\.82000°, 75\.32000°/); assert.notEqual(c.check && c.check.match, false);
  const m = b('sa.centroid', { fig: 'area', g: { type: 'MultiPolygon', coordinates: [[sq(19.8, 75.3, 0.02)], [sq(19.8, 75.4, 0.02)]] } }); assert.match(m.result, /19\.81000°, 75\.36000°/, 'two equal areas: the middle lies between them'); assert.match(m.steps.join(' '), /averaged/);
  // 156,543 m per pixel at the equator at zoom 0: at 60° and zoom 15 it is 156543.03 × 0.5 ÷ 2^15.
  const r = b('sa.resolution', { fig: 'area', geo: { bounds: { n: 60.01, s: 59.99, e: 1, w: 0 }, zoom: 15, mpp: 156543.03392 * 0.5 / 2 ** 15 } }); assert.match(r.result, /^2\.39/); assert.equal(r.check.match, true);
  const est = { nx: 7, ny: 5, tiles: 35, zoom: 15, insideShare: 0.5 }; assert.equal(b('sa.tiles', { fig: 'area', est }).result, '35'); assert.equal(b('sa.tiles', { fig: 'area', est }).check.match, true); assert.match(b('sa.insideShare', { fig: 'area', est }).result, /^50/); assert.match(b('sa.storagePerCapture', { fig: 'area', est }).result, /about 1\.6 MB/);
  // With the tiles for display: 35 × 0.045 + 77 × 0.02 = 3.115 MB, 5 + 112 ÷ 8 × 0.35 = 9.9 s. They have their own figure and never hide in that of the analysed ones.
  const more = Object.assign({ viewTiles: 77, viewLevels: [{ z: 15, x0: 1, y0: 1, nx: 7, ny: 6 }, { z: 14, x0: 1, y0: 1, nx: 7, ny: 5 }] }, est), v = b('sa.viewTiles', { fig: 'area', est: more });
  assert.equal(v.result, '77'); assert.equal(v.substitution, '42 + 35 = 77'); assert.equal(v.check.match, true); assert.equal(b('sa.viewTiles', { fig: 'area', est: Object.assign({}, more, { viewTiles: 78 }) }).check.match, false); assert.match(b('sa.viewTiles', { fig: 'area', est }).note, /switched off/);
  assert.equal(b('sa.tiles', { fig: 'area', est: more }).result, '35'); assert.match(b('sa.storagePerCapture', { fig: 'area', est: more }).result, /about 3\.1 MB/); assert.match(b('sa.storagePerCapture', { fig: 'area', est: more }).substitution, /35 × 0\.045 MB \+ 77 × 0\.02 MB/);
  assert.match(b('sa.secondsPerCapture', { fig: 'area', est: more }).substitution, /^5 \+ 112 ÷ 8 × 0\.35 = 9\.9 s$/); assert.match(b('sa.secondsPerCapture', { fig: 'area', est }).substitution, /^5 \+ 35 ÷ 8 × 0\.35 = 6\.5 s$/);
  for (const id of ['sa.area', 'sa.perimeter', 'sa.bbox', 'sa.centroid', 'sa.tiles', 'sa.viewTiles', 'sa.storagePerCapture']) assert.match(b(id, { fig: 'area' }).note, /study area first/, id);
  assert.match(b('sa.resolution', { fig: 'area' }).note, /not stored/);
});

test('plan of a capture: both ends count, windows and dates multiply, and a plan without an end has no total', () => {
  const CJ = require('../../../app/core/lib/capturejob'), SCH = require('../../../app/core/lib/schedule'), now = { mode: 'now', timezone: 'Asia/Kolkata', intervalMin: 10, end: { kind: 'duration', minutes: 60 } };
  const t = b('sch.total', { fig: 'plan', job: now, est: { rounds: 7 } }); assert.equal(t.result, '7 rounds'); assert.match(t.substitution, /⌊60 ÷ 10⌋ \+ 1 = 7/); assert.equal(t.check.match, true);
  assert.equal(b('sch.total', { fig: 'plan', job: now, est: { rounds: 6 } }).check.match, false, 'a count that leaves out one end is reported');
  assert.match(b('sch.total', { fig: 'plan', job: now, est: { rounds: null, perHour: 6 } }).note, /no end.*6\.0 rounds per hour/);
  const w = { id: 'w', name: 'Evening', start: '17:00', end: '20:00', intervalMin: 15, enabled: true }, one = b('sch.perWindow', { fig: 'plan', w }); assert.match(one.result, /^13 rounds/); assert.equal(one.substitution, '⌊180 min ÷ 15 min⌋ + 1 = 13'); assert.equal(SCH.windowCount(w), 13);
  const job = { mode: 'recurring', timezone: 'Asia/Kolkata', plan: { dateRanges: [{ id: 'd', name: 'Week', from: '2027-01-04', to: '2027-01-10', days: SCH.EVERY_DAY, excluded: [{ date: '2027-01-06' }], enabled: true }], windows: [w] } }, est = { rounds: 78, days: 6, perDay: { typical: 13 } };
  const p = b('sch.total', { fig: 'plan', job, est }); assert.equal(p.check.match, true); assert.match(p.result, /^78/); assert.equal(p.substitution, '13 × 6 = 78'); const d = b('sch.days', { fig: 'plan', job, est }); assert.match(d.result, /^6/); assert.equal(d.substitution, '7 chosen − 1 excluded = 6'); assert.match(JSON.stringify(d.inputs), /1 excluded/);
  assert.match(b('sch.storage', { fig: 'plan', job, est, ctx: { tiles: 100 } }).result, /about 351 MB/); assert.match(b('sch.storage', { fig: 'plan', job, est, ctx: { tiles: 100, viewTiles: 150 } }).result, /about 585 MB/, '78 × (4.5 + 3) MB'); assert.match(b('sch.storage', { fig: 'plan', job, est, ctx: {} }).note, /Only snapshots/);
  // Sessions, requests and time per round, against the estimate the wizard shows.
  const w2 = { id: 'v', name: 'Morning', start: '08:00', end: '10:00', intervalMin: 30, enabled: true }, touch = { id: 'u', name: 'Late', start: '20:00', end: '21:00', intervalMin: 30, enabled: true };
  const plan = windows => CJ.normalize({ source: 'mapbox', mode: 'recurring', timezone: 'Asia/Kolkata', intervalMin: 15, end: { kind: 'duration', minutes: 0 }, subpaths: ['SP0001', 'SP0002', 'SP0003', 'SP0004'], plan: { dateRanges: job.plan.dateRanges, windows } }), of = (id, j) => b(id, { fig: 'plan', job: j, est: CJ.estimate(j, { subpaths: 4, ratePerMin: 280 }), ctx: { ratePerMin: 280 } });
  const one1 = of('sch.sessions', plan([w])); assert.equal(one1.substitution, '1 time window × 6 days = 6'); assert.equal(one1.check.match, true);
  assert.equal(of('sch.sessions', plan([w, w2])).result, '12 sessions'); assert.equal(of('sch.sessions', plan([w, w2])).check.match, true);
  assert.match(of('sch.sessions', plan([w, touch])).substitution, /6 \+ 6 − 6 joined = 6/, 'windows that touch are one session');
  const q = of('sch.requests', plan([w])); assert.equal(q.substitution, '78 × 4 = 312'); assert.equal(q.check.match, true); const rt = of('sch.roundTime', plan([w])); assert.match(rt.substitution, /4 ÷ 280 × 60 s = 0\.9 s/); assert.equal(rt.check.match, true); assert.equal(rt.result, 'about 1.0 s');
  const open = CJ.normalize({ source: 'mapbox', mode: 'now', timezone: 'Asia/Kolkata', intervalMin: 10, end: { kind: 'manual' }, start: Date.now(), subpaths: ['SP0001', 'SP0002'] }), or = of('sch.requests', open); assert.match(or.result, /per day$/); assert.equal(or.check.match, true); assert.match(of('sch.sessions', open).result, /^1 session$/);
  assert.match(b('sch.requests', { fig: 'plan', job: Object.assign({}, now, { source: 'tiles' }), est: { rounds: 7, perRound: 30 } }).note, /Only a capture of travel times/);
});

test('surroundings of a place: distances and shares from the counted points, and the reason where they are missing', () => {
  const lat = 19.88, lon = 75.34, k = Math.PI / 180 * 6378137, p = { lat, lon, radius: 300, junctions: [{ label: 'Kranti Chowk', dist: 130, lat: lat + 50 / k, lon: lon + 120 / (k * Math.cos(lat * Math.PI / 180)) }], landuse: [{ label: 'Residential', n: 450, pct: 45 }, { label: 'Retail', n: 550, pct: 55 }], landcover: [], pois: { counts: { school: 2, shop: 9 }, total: 11 }, signals: [{ title: 'School hours', weight: 3, strength: 'Strong' }] };
  const x = { fig: 'place', p, names: { school: 'Schools' } };
  const j = b('ctx.junctions', x); assert.equal(j.check.match, true); assert.match(j.substitution, /√\(120² \+ 50²\)/); const l = b('ctx.landuse', x); assert.equal(l.check.match, true); assert.match(l.substitution, /450 ÷ 1,000/);
  const o = b('ctx.places', x); assert.equal(o.result, '11 places'); assert.equal(o.check.match, true); assert.equal(b('ctx.signals', x).check.match, true);
  assert.match(b('ctx.landcover', x).note, /land-cover data/); p.landuse[0].n = undefined; assert.match(b('ctx.landuse', x).note, /not kept/); p.pois.total = 12; assert.equal(b('ctx.places', x).check.match, false);
});

test('a line of another source: figures are weighted with the common length, links without observations stay out', () => {
  const rows = new Map([['L1', { id: 'L1', length: 200, valid: 8, freq: 0.5, meanCong: 0.4, index: 40, peakHour: 18 }], ['L2', { id: 'L2', length: 300, valid: 6, freq: 0.25, meanCong: 0.2, index: 20, peakHour: 9 }], ['L3', { id: 'L3', length: 100, valid: 0 }]]);
  const r = { to: [['L1', 0.3, 150], ['L2', 0.6, 300], ['L3', 0.1, 50]], length: 500, covered: 1, source: 'auto', freq: 1 / 3, meanCong: 0.2667, observed: 450, valid: 6 }, x = { fig: 'ext', r, rows };
  const f = b('ext.freq', x); assert.equal(f.check.match, true); assert.match(f.substitution, /÷ 450/); assert.equal(b('ext.meanCong', x).check.match, true);
  assert.match(b('ext.valid', x).result, /^6/); assert.match(b('ext.valid', x).steps[0], /9:00|09/); assert.match(b('ext.observed', x).result, /450 m/);
  assert.match(b('ext.freq', { fig: 'ext', r: Object.assign({}, r, { to: [['L3', 1, 100]] }), rows }).note, /No Argus link of this line has a valid observation/);
  assert.match(b('ext.match', { fig: 'ext', r: Object.assign({}, r, { source: 'manual' }), rows }).note, /set by hand/);
});

test('checks of a snapshot, the duration of a round, and reviewed stretches', () => {
  const s = { date: '2026-12-14', hhmm: '0830', status: 'warning', checks: [{ label: 'Traffic colours', status: 'pass' }, { label: 'Time', status: 'warn' }, { label: 'Size', status: 'info' }] };
  const q = b('dq.status', { fig: 'quality', s }); assert.equal(q.result, 'warning'); assert.notEqual(q.check && q.check.match, false); assert.match(b('dq.status', { fig: 'quality', c: { total: 12, ok: 9, warning: 2, problem: 1 } }).substitution, /12 − 2 − 1 = 9/);
  assert.match(b('dq.status', { fig: 'quality', c: { total: 0 } }).note, /no snapshot yet/);
  const at = Date.parse('2026-12-14T08:30:02+05:30'), d = b('col.duration', { fig: 'snapshot', round: { planned: '08:30:00', started: '08:30:02', ended: '08:30:47', at, end: at + 45000 } }); assert.equal(d.available, true); assert.match(d.result, /45/);
  const a = b('val.assign', { fig: 'validation', a: { n: 40, wrong: 3 }, issues: { wrong_road: 2, misaligned: 1 } }); assert.match(a.result, /3/); assert.match(b('val.assign', { fig: 'validation', a: { n: 0, wrong: 0 } }).note, /No stretch has been reviewed/);
});

test('subpath: detour factor and whether there are enough snapshots', () => {
  const m = 1 / 111195, def = { id: 'SP0001', ref: 'N1', start: { lat: 19.88, lon: 75.34 }, end: { lat: 19.88 + 1000 * m, lon: 75.34 } }, s = { id: 'SP0001', route: { ok: true, lengthM: 1500, straightM: 1000, detour: 1.5, geom: [], pieces: [] }, series: [], summary: { valid: 3, snapshots: 9, sufficiency: 'limited' } };
  const x = { fig: 'subpath', r: { items: [s], linkSettings: settings }, s, def }, d = b('sp.detour', x); assert.equal(d.available, true, d.note); assert.match(d.result, /1\.5/); assert.notEqual(d.check && d.check.match, false);
  const n = b('sp.sufficiency', x); assert.equal(n.available, true, n.note); assert.match(JSON.stringify(n), /limited|too few/);
});
