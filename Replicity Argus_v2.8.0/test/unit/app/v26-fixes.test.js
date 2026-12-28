'use strict';
// Version 2.6.0: the study-area check, and the figures and explanations corrected in this version.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const AC = require('../../../app/core/lib/areacheck');
const DB = require('../../../app/modules/dashboard/lib/dashboard');
const EX = require('../../../app/modules/explain/lib/explain');
const IN = require('../../../app/modules/explain/lib/interpret');
const MAN = require('../../../app/modules/manual/lib/manualdoc');
const LA = require('../../../app/modules/links/lib/linkanalytics');
const DCH = require('../../../app/modules/dashboard/lib/dashcharts');

const SAMBHAJI = { s: 19.835, w: 75.255, n: 19.935, e: 75.425 };
const LUCKNOW = { s: 26.79, w: 80.88, n: 26.93, e: 81.05 };

// ---------------- study area ----------------
test('area check: a project named after another city than the one it covers is reported with the distance', () => {
  const r = AC.check({ name: 'Lucknow', city: '', bbox: SAMBHAJI });
  assert.equal(r.kind, 'far');
  assert.equal(r.city, 'Lucknow');
  assert.equal(r.areaCity, 'Chh. Sambhajinagar');
  assert.ok(r.km > 900 && r.km < 1000, `${r.km} km`);
  assert.deepEqual(r.cityBbox, LUCKNOW);
  assert.match(r.text, /^The study area is not near the city in the project name: it covers Chh\. Sambhajinagar, about 9\d0 km from Lucknow\.$/);
  // The name decides; a city field left at the old default does not hide the problem.
  assert.equal(AC.check({ name: 'Delhi evening peak', city: 'Chhatrapati Sambhajinagar, Maharashtra', bbox: SAMBHAJI }).city, 'Delhi');
});

test('area check: projects that cover the city they name raise nothing', () => {
  for (const p of [
    { name: 'Lucknow', city: '', bbox: LUCKNOW },
    { name: 'Chh. Sambhajinagar', city: 'Chhatrapati Sambhajinagar, Maharashtra', bbox: SAMBHAJI },
    { name: 'Aurangabad CBD', city: '', bbox: SAMBHAJI },                                   // former name of the city
    { name: 'E2E study', city: 'Chhatrapati Sambhajinagar', bbox: SAMBHAJI },               // the city field names it
    { name: 'Mumbai–Pune Expressway', city: '', bbox: { s: 18.7, w: 73.2, n: 18.9, e: 73.5 } }, // near one of the two
    { name: 'Punekar Road survey', city: '', bbox: { s: 26.8, w: 80.9, n: 26.9, e: 81 } },  // whole words only
    { name: 'Kanpur', city: '', bbox: { s: 26.4, w: 80.25, n: 26.5, e: 80.4 } },            // a city Argus has no box for
  ]) assert.equal(AC.check(p), null, p.name);
  assert.equal(AC.check(null), null);
  assert.equal(AC.check({ name: 'Lucknow' }), null, 'no box, nothing to compare');
});

test('area check: an untouched ready-made box under an unrelated name is pointed out, without naming a city', () => {
  const r = AC.check({ name: 'Kanpur', city: '', bbox: SAMBHAJI });
  assert.equal(r.kind, 'preset');
  assert.equal(r.city, null);
  assert.match(r.text, /ready-made box for Chh\. Sambhajinagar.*“Kanpur”/);
});

test('area check: "The area is right" holds until the name or the area changes', () => {
  const p = { name: 'Lucknow', city: '', bbox: SAMBHAJI };
  p.areaOk = AC.check(p).key;
  assert.equal(AC.check(p), null);
  assert.equal(AC.check(Object.assign({}, p, { name: 'Delhi' })).city, 'Delhi');
  assert.ok(AC.check(Object.assign({}, p, { bbox: { s: 12.9, w: 77.5, n: 13, e: 77.6 } })));
});

test('project summaries carry the warning for the home screen', () => {
  const P = require('../../../app/core/lib/projects');
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(), 'argus-area-'));
  P.setRoot(root);
  P.create({ name: 'Lucknow', bbox: SAMBHAJI });
  P.create({ name: 'Nagpur', bbox: { s: 21.09, w: 79.01, n: 21.2, e: 79.14 } });
  const by = Object.fromEntries(P.summaries().map(s => [s.name, s.areaIssue]));
  assert.match(by.Lucknow, /not near the city/);
  assert.equal(by.Nagpur, null);
  fs.rmSync(root, { recursive: true, force: true });
});

// ---------------- peak hour ----------------
const frame = (date, hhmm, congKm) => ({ date, time: hhmm.slice(0, 2) + ':' + hhmm.slice(2), hhmm, weekday: 'Mon', congKm, coveredKm: 50, ci: 0.5, slowShare: 0.2, spots: 3, slowPx: 10, heavyPx: 5, severePx: 1, tilesMissing: 0, simulated: false });
function dataset(frames, o = {}) {
  const hours = [...new Set(frames.map(f => +f.hhmm.slice(0, 2)))].sort((a, b) => a - b);
  const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  return Object.assign({
    meta: { project: { id: 'p', name: 'T', city: '' }, filterText: 'all', generatedAt: 'x', generatedLocal: 'x', version: '2.6.0', simulated: false, intervalMin: 30, days: 1, usesCongKm: true, hasOsm: true, studyArea: { areaKm2: 8 }, sources: [], dataTypes: [], notes: [] },
    // As in dataset.build: hours and days rest on the snapshots with traffic data.
    frames, hourly: hours.map(h => { const all = frames.filter(f => +f.hhmm.slice(0, 2) === h), fs_ = all.filter(f => f.trafficPx !== 0), some = fs_.length > 0; return { hour: h, frames: fs_.length, noData: all.length - fs_.length, days: 1, meanCongKm: mean(fs_.map(f => f.congKm)), meanCi: some ? 0.5 : null, meanSlowShare: some ? 0.2 : null, meanSpots: some ? 3 : null }; }),
    daily: [{ date: frames[0] ? frames[0].date : '2026-12-14', weekday: 'Mon', frames: frames.filter(f => f.trafficPx !== 0).length, noData: frames.filter(f => f.trafficPx === 0).length, planned: frames.length, onPlan: frames.length, completeness: 1, meanCongKm: mean(frames.filter(f => f.trafficPx !== 0).map(f => f.congKm)), maxCongKm: 1, peakTime: null, peakCongKm: null, meanCi: 0.5, congKmh: 1 }],
    corridors: [], junctions: [], hotspots: [],
  }, o);
}

test('peak hour: with 12 or more snapshots an hour seen once cannot be the peak, and the explanation uses the same rule', () => {
  const fr = [];
  for (let h = 8; h < 14; h++) { fr.push(frame('2026-12-14', `${String(h).padStart(2, '0')}00`, h === 9 ? 6 : 2)); fr.push(frame('2026-12-14', `${String(h).padStart(2, '0')}30`, h === 9 ? 6 : 2)); }
  fr.push(frame('2026-12-14', '1800', 40));   // a single very congested snapshot
  const d = DB.build(dataset(fr), null, {});
  assert.equal(d.peakMinFrames, 2);
  assert.equal(d.kpis.peakHour.value, 9);
  const note = IN.chartNote('hourly', d);
  assert.match(note, /18:00–18:59/);
  assert.match(note, /rests on a single snapshot, so the Peak hour figure leaves it out/);
  const bd = EX.breakdown('kpi.peakHour', d);
  assert.ok(bd, 'the calculation is available');
  assert.equal(bd.check && bd.check.match, true, JSON.stringify(bd.check));
  // A stored value that does not follow from the data is not confirmed.
  const bad = JSON.parse(JSON.stringify(d)); bad.kpis.peakHour.value = 11;
  assert.equal(EX.breakdown('kpi.peakHour', bad).check.match, false);
});

test('missing figures say why, and never blame the road network when it is there', () => {
  const none = DB.build(dataset([], { hourly: [], daily: [] }), null, {});
  assert.equal(none.kpis.peakHour.value, null);
  const nokm = DB.build(dataset([frame('2026-12-14', '0800', null), frame('2026-12-14', '0830', null)], { meta: Object.assign(dataset([frame('2026-12-14', '0800', 1)]).meta, { usesCongKm: false, hasOsm: false }) }), null, {});
  assert.match(nokm.kpis.peakHour.sub, /road network/);
  const matched = DB.build(dataset([frame('2026-12-14', '0800', null), frame('2026-12-14', '0830', null)], { meta: Object.assign(dataset([frame('2026-12-14', '0800', 1)]).meta, { usesCongKm: false, hasOsm: true }) }), null, {});
  assert.doesNotMatch(matched.kpis.peakHour.sub, /needs the road network/);
});

// ---------------- ward congestion index and road coverage ----------------
// One 1 000 m link in one ward; bins of 20 m. Snapshot A: 600 m free, 200 m slow, 200 m heavy. Snapshot B: 400 m free.
function analysis(opts = {}) {
  const G = require('../../../app/core/lib/geo');
  const O = require('../../../app/core/lib/obs');
  return { G, O, opts };
}
test('area WCI is worked out again from the lengths, not compared with itself', () => {
  const { G } = analysis();
  assert.ok(G);
  const t = { wci: 24.0, wards: 1, wardSnapshotsValid: 2, wardSnapshots: 2, used: 2, sums: { observedKm: 1.4, freeKm: 1, slowKm: 0.2, heavyKm: 0.2, severeKm: 0, weightedObservedKm: 1.4, weightedSeverityKm: 0, roadWeighted: false } };
  const w = LA.DEFAULTS ? LA.DEFAULTS.weights : { 2: 0.33, 3: 0.67, 4: 1 };
  const expect = Math.round(1000 * (w[2] * 0.2 + w[3] * 0.2) / 1.4) / 10;
  const base = { frames: [1, 2], meta: { usesCongKm: true, days: 1 }, kpis: { wci: { value: expect } }, links: { totals: Object.assign({}, t, { wci: expect }), settings: { weights: w } }, quality: {}, wards: [{ ward_id: 'W1', wci: expect }] };
  const good = EX.breakdown('area.wci', base);
  assert.equal(good.check.match, true, JSON.stringify(good.check));
  const wrong = JSON.parse(JSON.stringify(base));
  wrong.links.totals.wci = expect + 5; wrong.kpis.wci.value = expect + 5;
  assert.equal(EX.breakdown('area.wci', wrong).check.match, false, 'a wrong stored figure is caught');
  const old = JSON.parse(JSON.stringify(base)); delete old.links.totals.sums;
  const b = EX.breakdown('area.wci', old);
  assert.ok(!b.check || b.check.match !== true, 'without the lengths nothing is confirmed');
});

// ---------------- wording ----------------
test('completeness is said to cover the days that have snapshots', () => {
  const d = DB.build(dataset([frame('2026-12-14', '0800', 2), frame('2026-12-14', '0830', 3)]), null, {});
  d.quality.completeness = 0.97;
  const t = IN.summary(d).map(x => x.text).join('\n');
  assert.match(t, /On the days with snapshots, about 97% of the planned snapshots were taken/);
  assert.doesNotMatch(t, /\.\.|; \./);
});

test('snapshots without any traffic colour are reported as missing data; a selection of only such snapshots has no averages', () => {
  const px = (t, n) => Object.assign(frame('2026-12-14', t, n ? 2 : 0), { trafficPx: n }, n ? {} : { ci: 0, slowShare: 0, spots: 0 });
  assert.doesNotMatch(IN.summary(DB.build(dataset([px('0800', 500), px('0830', 400)]), null, {})).map(x => x.text).join('\n'), /no traffic colour at all/);
  // One of two (since 2.7.0): it is left out of the averages instead of counting as zero, and the number is reported.
  const d = DB.build(dataset([px('0800', 500), px('0830', 0)]), null, {});
  assert.equal(d.kpis.meanCi.value, 0.5); assert.equal(d.kpis.slowShare.value, 0.2); assert.equal(d.kpis.meanCongKm.value, 2); assert.equal(d.kpis.meanSpots.value, 3);
  assert.equal(d.kpis.snapshots.value, 1); assert.match(d.kpis.snapshots.sub, /1 more without traffic data/); assert.equal(d.quality.noData, 1);
  assert.deepEqual(d.frames.map(f => [f.congKm, f.ci, f.spots, !!f.noData]), [[2, 0.5, 3, false], [null, null, null, true]]);
  for (const id of ['kpi.meanCi', 'kpi.meanCongKm', 'kpi.slowShare', 'kpi.meanSpots', 'snapshots']) assert.equal(EX.breakdown(id, d).check.match, true, id);
  // All of them: nothing was observed, so there is no figure.
  const none = DB.build(dataset([px('0800', 0), px('0830', 0)]), null, {});
  for (const k of ['meanCi', 'slowShare', 'meanCongKm', 'meanSpots', 'peakHour']) { assert.equal(none.kpis[k].value, null, k); assert.equal(none.kpis[k].sub, 'no traffic data in the selection', k); }
  assert.equal(none.worst, null);
  const RP = require('../../../app/modules/dashboard/lib/report');
  assert.match(RP.html(d, {}), /1 of the 2 snapshots shows no traffic colour at all/);
  assert.deepEqual([none.hourly[0].meanCi, none.daily[0].meanCongKm, none.daily[0].frames, none.daily[0].noData], [null, null, 0, 2]);
  const noFig = DCH.figures(none, null, {});
  assert.ok(!noFig.time && !noFig.daily && !(noFig.hourly && noFig.hourly.geo), 'nothing is drawn');
  // One blank hour beside an observed one: the line leaves it out and the hour has no mean.
  const part = DB.build(dataset([px('0800', 500), px('0900', 0), px('1000', 500)]), null, {});
  assert.deepEqual(part.hourly.map(h => h.meanCongKm), [2, null, 2]);
  assert.deepEqual(DCH.figures(part, null, {}).time.keys.map(k => k[1]), ['0800', '1000']);
  assert.match(IN.summary(none).map(x => x.text).join('\n'), /^No traffic colour was seen in any snapshot of this selection.*missing data, not free flow\.$/);
  const l = IN.summary(d).find(x => /no traffic colour at all/.test(x.text));
  assert.equal(l.kind, 'limitation');
  assert.match(l.text, /^1 of the 2 snapshots shows no traffic colour at all\. That is missing data, not free flow, so it is left out of every figure/);
  assert.equal(l.evidence, '08:30 on 14/12/2026.');
});

test('one snapshot, or one hour, is not called a peak', () => {
  const of = (...t) => DB.build(dataset(t.map((x, i) => frame('2026-12-14', x, 2 + i))), null, {});
  const text = d => IN.summary(d).map(x => x.text).join('\n');
  const one = of('2157');
  assert.match(text(one), /In the one snapshot of this selection, about 2\.00 km/);
  assert.match(text(one), /This is one moment: 21:57 on 14\/12\/2026 \(Monday\)\. More snapshots are needed/);
  assert.doesNotMatch(text(one), /was highest|on average/);
  assert.equal(one.kpis.peakHour.value, 21, 'the figure is unchanged');
  assert.match(EX.valueSentence('kpi.peakHour', one), /^Only 21:00–21:59 has snapshots, so this is not yet a peak hour/);
  const hour = of('0800', '0830');
  assert.match(text(hour), /All snapshots are from 08:00–08:59, so this selection cannot show which hour is the peak\./);
  assert.match(text(hour), /Congestion was highest in a single snapshot at 08:30/);
  const two = of('0800', '0930');
  assert.match(text(two), /By hour of day, the mean congested road length was highest at 09:00–09:59\./);
  assert.match(EX.valueSentence('kpi.peakHour', two), /^Of the hours with snapshots/);
});

test('recurrence is stated only when links are ranked', () => {
  const say = (rec, ranked) => IN.summary(Object.assign(DB.build(dataset([frame('2026-12-14', '0800', 2), frame('2026-12-14', '0930', 3)]), null, {}), { links: { totals: { linksRecurring: rec, linksRanked: ranked } } })).map(x => x.text).join('\n');
  assert.doesNotMatch(say(0, 0), /ranked road link/);
  assert.match(say(0, 12), /^None of the 12 ranked road links was congested in half or more/m);
  assert.match(say(1, 1), /^1 of the 1 ranked road link was congested in at least half of its valid observations/m);
  assert.match(say(652, 2797), /^652 of the 2,797 ranked road links were congested in at least half of their valid observations: congestion there recurs/m);
});

test('severity note says "most" only when one class holds more than half', () => {
  const d = DB.build(dataset([frame('2026-12-14', '0800', 2), frame('2026-12-14', '0830', 3)]), null, {});
  d.severity = [{ date: '2026-12-14', slow: 40, heavy: 35, severe: 25 }];
  assert.match(IN.chartNote('severity', d), /the largest part was slow \(40%\)/);
  d.severity = [{ date: '2026-12-14', slow: 60, heavy: 30, severe: 10 }];
  assert.match(IN.chartNote('severity', d), /most were slow \(60%\)/);
});

// ---------------- manual ----------------
test('manual: the subjects of the earlier manual are still there', () => {
  const { chapters } = MAN.manual(), ids = chapters.flatMap(c => c.sections.map(x => x.id)), text = JSON.stringify(chapters);
  for (const id of ['purpose', 'start', 'how', 'colours', 'mapping', 'screens', 'network', 'spatial', 'dashboard', 'wardslinks', 'snapshots', 'validation', 'ask', 'filters', 'reading', 'export', 'keyboard', 'sources', 'limits', 'trouble', 'faq', 'references']) assert.ok(ids.includes(id), id);
  for (const s of ['not travel time, speed or delay', 'both directions of a subpath read the same colour', 'Keyboard']) assert.ok(text.includes(s), s);
  assert.ok(chapters.flatMap(c => c.sections).find(x => x.id === 'wardslinks').blocks.some(b => b.t === 'h3' && b.text === 'Subpaths'));
});

test('manual: every screen section the app links to resolves to a chapter of that name', () => {
  const asked = new Set();
  for (const f of require('../../support/source').uiFiles()) for (const m of fs.readFileSync(f, 'utf8').matchAll(/openManual\('([^']+)'\)/g)) asked.add(m[1]);
  assert.ok(asked.size > 0);
  const { chapters } = MAN.manual();
  for (const s of asked) assert.ok(MAN.locate(s, chapters), s);
});

// ---------------- road network download ----------------
test('the server that answered is asked first by the next query; the others stay available', async () => {
  const http = require('http');
  const hits = [];
  const srv = (name, reply) => new Promise(res => { const s = http.createServer((q, r) => { hits.push(name); q.resume(); q.on('end', () => reply(r)); }); s.listen(0, '127.0.0.1', () => res(s)); });
  const busy = r => { r.writeHead(503); r.end('busy'); };
  const ok = r => { r.writeHead(200, { 'content-type': 'application/json' }); r.end('{"elements":[]}'); };
  let aReply = busy, bReply = ok;
  const a = await srv('a', r => aReply(r)), b = await srv('b', r => bReply(r));
  const osm = require('../../../app/modules/roads/lib/osm');
  const keep = osm.MIRRORS.splice(0), gap = process.env.ARGUS_OVERPASS_GAP_MS, own = process.env.ARGUS_OVERPASS_URL;
  process.env.ARGUS_OVERPASS_GAP_MS = '0'; delete process.env.ARGUS_OVERPASS_URL;
  osm.MIRRORS.push(`http://127.0.0.1:${a.address().port}/`, `http://127.0.0.1:${b.address().port}/`);
  try {
    await osm.overpass('x'); assert.deepEqual(hits.splice(0), ['a', 'b']);
    await osm.overpass('x'); assert.deepEqual(hits.splice(0), ['b'], 'the busy server is not asked again');
    aReply = ok; bReply = busy;
    await osm.overpass('x'); assert.deepEqual(hits.splice(0), ['b', 'a'], 'the other server takes over when it fails');
  } finally {
    osm.MIRRORS.splice(0, 9, ...keep);
    if (gap == null) delete process.env.ARGUS_OVERPASS_GAP_MS; else process.env.ARGUS_OVERPASS_GAP_MS = gap;
    if (own != null) process.env.ARGUS_OVERPASS_URL = own;
    a.close(); b.close(); a.closeAllConnections(); b.closeAllConnections();
  }
});

// ---------------- packaging ----------------
test('versions agree, and index.html loads every shared module it uses', () => {
  const root = path.join(__dirname, '..', '..', '..');
  const v = f => JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')).version;
  assert.equal(v('app/package.json'), v('package.json'));
  assert.equal(v('app/package.json'), v('app/package-lock.json'));
  assert.equal(require('../../../app/core/lib/projects').APP_VERSION, v('app/package.json'));
  const html = fs.readFileSync(path.join(root, 'app/index.html'), 'utf8');
  for (const m of html.matchAll(/<script src="([^"]+)"/g)) assert.ok(m[1].startsWith('node_modules/') || fs.existsSync(path.join(root, 'app', m[1])), m[1]);
  assert.ok(html.indexOf('core/ui/ui.js') < html.indexOf('core/ui/loader.js'));   // the modules come after the core: core/ui/loader.js
});
