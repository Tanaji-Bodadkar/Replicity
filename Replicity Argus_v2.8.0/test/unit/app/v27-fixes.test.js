'use strict';
// Regression tests for defects of 2.6.0 and earlier that were repaired in 2.7.0.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const APP = path.join(__dirname, '..', '..', '..', 'app');
const SCH = require('../../../app/core/lib/schedule');

test('the log never holds an API key or access token', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-log-')), logger = require('../../../app/core/lib/logger');
  try {
    logger.init(dir);
    logger.warn('GET https://api.mapbox.com/x?access_token=pk.eyJ1Ijoiabc.DEFghi_123&a=1 failed', new Error('sk.abcdefghijk.lmnop and ?key=TOMTOMKEY123 and sk-ant-api03-secretsecret'), 'x-goog-api-key: ' + 'AIza' + 'SyGoogleKey12345' + ' or ' + 'AQ.' + 'Ab8GoogleAuth12345');
    const t = fs.readFileSync(logger.file(), 'utf8');
    for (const s of ['eyJ1Ijoiabc', 'DEFghi_123', 'abcdefghijk', 'TOMTOMKEY123', 'secretsecret', 'GoogleKey12345', 'GoogleAuth12345']) assert.ok(!t.includes(s), s);
    assert.match(t, /access_token=…&a=1/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('the log tells which version runs: that of the last start, also when the log was changed since', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-log-')), logger = require('../../../app/core/lib/logger'), line = v => `2026-12-26T08:40:36.678Z [info] Replicity Argus ${v} starting on Ubuntu 24.04.5 LTS (x64, wayland); Electron 33.4.11\n`, other = '2026-12-26T09:00:00.000Z [info] Capture C0002 of x: completed.\n';
  try {
    assert.equal(logger.lastStart(dir), null); assert.equal(logger.lastStart(path.join(dir, 'none')), null);
    fs.writeFileSync(path.join(dir, 'argus.log'), line('0.2.0') + other + line('2.7.0') + other); assert.equal(logger.lastStart(dir), '2.7.0');
    fs.renameSync(path.join(dir, 'argus.log'), path.join(dir, 'argus.log.1')); fs.writeFileSync(path.join(dir, 'argus.log'), other); fs.writeFileSync(path.join(dir, 'argus.log.2'), line('2.6.0'));
    assert.equal(logger.lastStart(dir), '2.7.0', 'the start is in the file before this one');
    // What the program writes at its start is what is looked for.
    assert.match(fs.readFileSync(path.join(APP, 'core', 'main', 'index.js'), 'utf8'), /logger\.info\(`Replicity Argus \$\{VERSION\} starting on /);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('requests that carry a key or read live traffic bypass the web cache', () => {
  for (const f of ['main.js', 'modules/trafficmap/lib/capture.js']) for (const line of fs.readFileSync(path.join(APP, f), 'utf8').split('\n')) if (/net\.fetch\(url/.test(line)) assert.match(line, /cache: 'no-store'/, `${f}: ${line.trim().slice(0, 90)}`);
});
test('time zones have one present-day name; a renamed zone is the same zone', () => {
  assert.equal(SCH.tzName('Asia/Calcutta'), 'Asia/Kolkata'); assert.ok(SCH.sameTz('Asia/Calcutta', 'Asia/Kolkata')); assert.ok(!SCH.sameTz('Asia/Kolkata', 'Asia/Dhaka'));
  const z = SCH.zones('Asia/Calcutta');
  assert.ok(z.includes('Asia/Kolkata') && !z.includes('Asia/Calcutta') && z.includes('UTC')); assert.equal(new Set(z).size, z.length); assert.ok(z.every(SCH.validTz));
  assert.equal(SCH.todayIn('Asia/Calcutta', 0), SCH.todayIn('Asia/Kolkata', 0));
});

// ---------------- snapshots without traffic data ----------------
const FS = require('../../../app/core/lib/frameset');
const P = require('../../../app/core/lib/projects');
const DS = require('../../../app/modules/exports/lib/dataset');
const AN = require('../../../app/modules/hotspots/lib/analysis');
const DB = require('../../../app/modules/dashboard/lib/dashboard');
const EX = require('../../../app/modules/explain/lib/explain');
const PL = require('../../../app/core/lib/planned');
const CJ = require('../../../app/core/lib/capturejob');

function onDisk(fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-frames-'));
  try { P.setRoot(root); return fn(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
}
const TZ = 'Asia/Kolkata', AREA = { s: 19.86, w: 75.30, n: 19.90, e: 75.35 };
const JUNCTION = { id: 7, label: 'Mill Corner', shape: 'Crossroads', control: 'Signal', dist: 20, lat: 19.88, lon: 75.32 };
// cong: metres congested on Station Road; null = not matched to the roads yet; 'blank' = no traffic colour at all.
function snapshot(p, date, hhmm, cong) {
  const blank = cong === 'blank', m = blank || cong == null ? 0 : cong, dir = P.framePath(p.id, date, hhmm);
  const takenAt = new Date(SCH.instant(date, +hhmm.slice(0, 2) * 60 + +hhmm.slice(2), TZ)).toISOString();
  const slow = Math.round(m / 2), stats = blank ? { trafficPx: 0, freePx: 0, slowPx: 0, heavyPx: 0, severePx: 0, ci: 0, slowShare: 0 } : { trafficPx: 1000, freePx: 1000 - slow, slowPx: slow, heavyPx: 0, severePx: 0, ci: slow / 1000, slowShare: slow / 1000 };
  const links = cong == null ? null : m ? [{ rid: 1, name: 'Station Road', ref: '', hw: 'primary', rank: 5, congM: m, heavyM: 0, severeM: 0, maxClass: 2, stretches: [] }] : [];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'frame.json'), JSON.stringify({ date, hhmm, takenAt, provider: 'mock', zoom: 15, stats, links, linkSummary: links && { congKm: m / 1000, heavyKm: 0, coveredKm: blank ? 0 : 12 },
    spots: m ? [{ lat: 19.88, lon: 75.32, index: 1, level: 'Moderate', weight: 4, slowPx: slow, heavyPx: 0, severePx: 0, junction: JUNCTION, roads: ['Station Road'] }] : [] }));
}
const make = (o = {}) => P.create(Object.assign({ name: 'Gaps', bbox: AREA, timezone: TZ, provider: 'mock' }, o));

test('a snapshot without any traffic colour is missing data in every figure, not zero congestion', () => onDisk(() => {
  const p = make();
  for (const [t, c] of [['0800', 2000], ['0830', 'blank'], ['0900', 'blank'], ['1000', 0], ['1030', 1000]]) snapshot(p, '2026-12-14', t, c);
  const d = DS.build(p.id, {}, {});
  assert.equal(d.meta.frames, 5); assert.equal(d.meta.noData, 2); assert.match(d.meta.lastFrame, /10:30/);
  const c = d.corridors[0];
  assert.equal(c.recurrence, 0.667, 'in 2 of the 3 snapshots with data'); assert.deepEqual(c.series, [2000, null, null, 0, 1000]);
  assert.equal(d.hotspots[0].frequency, 0.667); assert.equal(d.junctions[0].recurrence, 0.667);
  assert.deepEqual(d.hourly.map(h => [h.hour, h.frames, h.noData, h.meanCongKm]), [[8, 1, 1, 2], [9, 0, 1, null], [10, 2, 0, 0.5]]);
  assert.deepEqual([d.daily[0].frames, d.daily[0].noData, d.daily[0].meanCongKm, d.daily[0].peakTime, d.daily[0].peakCongKm], [3, 2, 1, '08:00', 2]);
  const am = d.peaks.find(x => /AM/.test(x.period)), peak = d.peaks.find(x => x.kind === 'Derived from the data');
  assert.deepEqual([am.frames, am.meanCongKm], [3, 1]); assert.deepEqual([peak.from, peak.meanCongKm], ['08:00', 2]);
  // The Dashboard shows the same, and its explanations arrive at the same values.
  const b = DB.build(d, null, {});
  assert.equal(b.kpis.snapshots.value, 3); assert.equal(b.kpis.meanCongKm.value, 1); assert.equal(b.kpis.slowShare.value, 0.5); assert.equal(b.kpis.meanSpots.value, 0.7);
  for (const id of ['snapshots', 'kpi.meanCongKm', 'kpi.meanCi', 'kpi.slowShare', 'kpi.meanSpots', 'kpi.peakHour']) assert.equal(EX.breakdown(id, b).check.match, true, id);
  // Hotspots, the day list of Ask Argus and the exports read the same files.
  const h = AN.hotspots(p.id, {});
  assert.equal(h.used, 3); assert.equal(h.corridors[0].recurrence, 0.667); assert.deepEqual(h.corridors[0].series, [2000, null, null, 0, 1000]); assert.equal(h.junctions[0].recurrence, 0.667);
  const day = FS.days(p.id)[0];
  assert.deepEqual([day.frames, day.noData, day.meanKm, day.peak.hhmm, day.peak.v], [5, 2, 1, '0800', 2]);
}));

test('a snapshot that is not matched to roads yet is not a snapshot without congestion', () => onDisk(() => {
  const p = make();
  for (const [t, c] of [['0800', 1500], ['0830', null], ['0900', null]]) snapshot(p, '2026-12-14', t, c);
  const d = DS.build(p.id, {}, {});
  assert.equal(d.corridors[0].recurrence, 1, '1 of 1 matched snapshot'); assert.deepEqual(d.corridors[0].series, [1500, null, null]);
  const peak = d.peaks.find(x => x.kind === 'Derived from the data');
  assert.ok(!peak || peak.meanCongKm === 1.5, 'the observed peak hour is not lowered by them');
  assert.equal(AN.hotspots(p.id, {}).used, 1);
  // The peak of a day never compares a length in km with an index.
  assert.deepEqual([FS.days(p.id)[0].peak.hhmm, FS.days(p.id)[0].peak.v], ['0800', 1.5]);
}));

// ---------------- completeness ----------------
const at = (date, min) => SCH.instant(date, min, TZ);
function history(p, lines, jobs) {
  const dir = path.join(P.dir(p.id), 'capture'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify({ version: 1, seq: 2, jobs: jobs || [{ id: 'C0001', source: 'tiles', name: 'Evening', mode: 'later', timezone: TZ, start: at('2026-12-14', 1080), intervalMin: 10, end: { kind: 'duration', minutes: 60 } }] }));
  fs.writeFileSync(path.join(dir, 'history.jsonl'), lines.map(l => JSON.stringify(Object.assign({ job: 'C0001' }, l))).join('\n') + '\n');
}

test('completeness compares with the rounds that were planned, not with the present daily schedule', () => onDisk(() => {
  const p = make(), D = '2026-12-14';                             // the project still carries the default schedule 08:00–20:00
  // One hour, every 10 minutes: 7 rounds. Two in a row were missed (one line), one failed, one was repeated.
  history(p, [{ t: at(D, 1080), st: 'ok' }, { t: at(D, 1090), to: at(D, 1100), n: 2, st: 'missed', why: 'asleep' }, { t: at(D, 1110), st: 'failed' }, { t: at(D, 1120), st: 'failed' }, { t: at(D, 1120), st: 'ok', retry: 1 }, { t: at(D, 1130), st: 'ok' }, { t: at(D, 1140), st: 'ok' }]);
  for (const t of ['1800', '1840', '1850', '1900']) snapshot(p, D, t, 500);
  snapshot(p, D, '1207', 500);                                    // by hand, not part of the plan
  const x = DS.build(p.id, {}, {}).daily[0];
  assert.deepEqual([x.planned, x.onPlan, x.completeness], [7, 4, 0.571]);
  // Inside a time window only the rounds in the window count.
  const w = DS.build(p.id, { timeFrom: '18:00', timeTo: '18:30' }, {}).daily[0];
  assert.deepEqual([w.planned, w.onPlan, w.completeness], [4, 1, 0.25]);
  const b = DB.build(DS.build(p.id, {}, {}), null, {}), e = EX.breakdown('dq.completeness', b);
  assert.equal(e.check.match, true); assert.match(e.substitution, /4 of 7/);
  assert.match(EX.valueSentence('dq.completeness', b), /^4 of 7 planned snapshots were taken on the day with snapshots\.$/);
}));

test('completeness: the daily schedule of earlier versions still counts, and no plan means unknown, not 100 %', () => onDisk(() => {
  const old = make({ schedule: { intervalMin: 30, start: '08:00', end: '10:00', fromDate: '2026-12-14', toDate: '2026-12-14', enabled: false } });
  for (const t of ['0800', '0830', '0900', '1000']) snapshot(old, '2026-12-14', t, 500);
  const o = DS.build(old.id, {}, {}).daily[0];
  assert.deepEqual([o.planned, o.onPlan, o.completeness], [5, 4, 0.8]);
  const none = make({ name: 'By hand' });
  snapshot(none, '2026-12-14', '1207', 500);
  const n = DS.build(none.id, {}, {});
  assert.deepEqual([n.daily[0].planned, n.daily[0].completeness], [null, null]); assert.deepEqual(n.meta.captures, []);
  const b = DB.build(n, null, {});
  assert.equal(b.quality.completeness, null); assert.equal(EX.breakdown('dq.completeness', b).available, false);
  // The day of the change: the old schedule before the first round of the new capture, the history from then on.
  history(old, [{ t: at('2026-12-14', 570), st: 'ok' }, { t: at('2026-12-14', 580), st: 'ok' }]);
  assert.deepEqual([...PL.plan(P.load(old.id), P.dir(old.id)).day('2026-12-14').slots].sort(), ['0800', '0830', '0900', '0930', '0940']);
  assert.equal(PL.plan(P.load(old.id), P.dir(old.id)).day('2026-12-15'), null, 'a day after the change without a round was not planned');
  // Travel-time captures say nothing about snapshots.
  history(none, [{ t: at('2026-12-14', 570), st: 'ok' }], [{ id: 'C0001', source: 'mapbox', mode: 'now', start: at('2026-12-14', 570), intervalMin: 10 }]);
  assert.equal(PL.plan(P.load(none.id), P.dir(none.id)).day('2026-12-14'), null);
}));

test('the times of a capture in words, for exports and Ask Argus', () => {
  assert.equal(CJ.timesText({ source: 'tiles', mode: 'later', timezone: TZ, start: at('2026-12-14', 1080), intervalMin: 10, end: { kind: 'duration', minutes: 60 } }), '14/12/2026 18:00 to 14/12/2026 19:00, every 10 min');
  assert.match(CJ.timesText({ source: 'tiles', mode: 'recurring', timezone: TZ, plan: { dateRanges: [{ id: 'd', from: '2026-12-14', to: '2026-12-18', days: [1, 2, 3, 4, 5] }], windows: [{ id: 'w', start: '08:00', end: '11:00', intervalMin: 15 }] } }), /^08:00–11:00 every 15 min; .*from 14\/12\/2026 to 18\/12\/2026$/);
});

test('a junction is known by its place: the numbers of two road-network downloads are never mixed', () => onDisk(() => {
  const p = make(), D = '2026-12-14';
  for (const t of ['0800', '0830', '0900']) snapshot(p, D, t, 1000);
  // The last snapshot was matched to a new download of the roads: Mill Corner has another number, its old number means another junction.
  const f = path.join(P.framePath(p.id, D, '0900'), 'frame.json'), fr = JSON.parse(fs.readFileSync(f, 'utf8')), s = fr.spots[0];
  fr.spots = [Object.assign({}, s, { junction: Object.assign({}, JUNCTION, { id: 12 }) }), Object.assign({}, s, { index: 2, lat: 19.885, lon: 75.33, junction: Object.assign({}, JUNCTION, { label: 'Other Corner', lat: 19.885, lon: 75.33 }) })];
  fs.writeFileSync(f, JSON.stringify(fr)); AN.clearCaches && AN.clearCaches();
  const want = [['Mill Corner', 3], ['Other Corner', 1]], sorted = l => l.map(j => [j.label, j.framesCongested == null ? j.frames : j.framesCongested]).sort();
  assert.deepEqual(sorted(AN.hotspots(p.id, {}).junctions), want);
  assert.deepEqual(sorted(DS.build(p.id, {}).junctions), want);
}));
test('Excel workbook: the worst snapshot is chosen by one measure, and the summary names every sheet', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-wb-')), out = path.join(root, 'w.xlsx');
  try {
    P.setRoot(path.join(root, 'projects')); const p = make(), D = '2026-12-14';
    for (const [t, m] of [['0800', 1000], ['0830', 3000], ['0900', 'blank']]) snapshot(p, D, t, m);
    // 08:00 has the higher index but the shorter congested length; the length decides, never a mix of both.
    const f = path.join(P.framePath(p.id, D, '0800'), 'frame.json'), fr = JSON.parse(fs.readFileSync(f, 'utf8')); fr.stats.ci = 2.9; fs.writeFileSync(f, JSON.stringify(fr));
    const { run } = require('../../../app/modules/exports/lib'), { readTable } = require('../../../app/core/lib/tableread');
    await run(p.id, { format: 'xlsx', filters: {}, options: { charts: true } }, out);
    const wb = readTable(fs.readFileSync(out), 'w.xlsx'), sum = wb.sheets[0].rows, row = l => sum.find(r => r[0] === l);
    assert.match(String(row('Most congested snapshot')[1]), /08:30.*3 km congested/);
    const bare = s => String(s).replace(/^(\d+|[AB]) /, '').trim(), listed = new Set(sum.map(r => bare(r[0])));
    for (const s of wb.sheets.slice(1)) assert.ok(listed.has(bare(s.name)), `the summary names the sheet "${s.name}"`);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('a complete project archive holds no lock of a running capture, no cache and no half-written file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-arch-')), out = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-out-'));
  try {
    P.setRoot(root); const p = make(), pdir = P.dir(p.id); snapshot(p, '2026-12-14', '0800', 1000);
    const put = rel => { const f = path.join(pdir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{}'); };
    const no = ['capture.lock', 'capture/mapbox.lock', 'capture/jobs.json.tmp', 'cache/thumbs/a.jpg', 'frames/2026-12-14/0815.partial/frame.json'], yes = ['project.json', 'capture/jobs.json', 'capture/history.jsonl', 'traveltimes/defs.json', 'frames/2026-12-14/0800/frame.json'];
    for (const f of [...no, ...yes.slice(1, 4)]) put(f);
    const { run } = require('../../../app/modules/exports/lib'), { ZipFile } = require('../../../app/core/lib/zip');
    await run(p.id, { format: 'project', filters: {}, options: { container: 'zip', includeRaw: true } }, path.join(out, 'a.zip'));
    await run(p.id, { format: 'project', filters: {}, options: { container: 'folder', includeRaw: true } }, path.join(out, 'a'));
    const z = new ZipFile(path.join(out, 'a.zip')), names = new Set((z.entries || []).map(e => e.name)); if (z.close) z.close();
    for (const f of yes) { assert.ok(names.has('project/' + f), 'ZIP: ' + f); assert.ok(fs.existsSync(path.join(out, 'a', 'project', f)), 'folder: ' + f); }
    for (const f of no) { assert.ok(!names.has('project/' + f), 'ZIP: ' + f); assert.ok(!fs.existsSync(path.join(out, 'a', 'project', f)), 'folder: ' + f); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true }); }
});
test('a road whose record is incomplete is counted and left out, not a reason to lose the whole network', () => {
  const { processAll } = require('../../../app/modules/roads/lib/osm'), pt = (lat, lon) => ({ lat, lon }), none = { elements: [] };
  const way = (id, nodes, geometry) => ({ type: 'way', id, nodes, geometry, tags: { highway: 'primary', name: `Road ${id}` } });
  const good = way(1, [1, 2], [pt(19.87, 75.31), pt(19.88, 75.32)]), net = processAll({ bbox: AREA }, { elements: [good, way(2, undefined, [pt(19.87, 75.31), pt(19.88, 75.33)]), way(3, [1, 2, 3], [pt(19.87, 75.31), null, pt(19.88, 75.33)])] }, none, none);
  assert.deepEqual(net.roads.map(r => r.id), [1]); assert.equal(net.incomplete, 2);
  assert.equal(processAll({ bbox: AREA }, { elements: [good] }, none, none).incomplete, undefined);
});
test('the ZIP for users leaves out the folder of the collector script, the screenshots and study data, and finds access tokens', () => {
  const { collect, REAL_KEY } = require('../../../scripts/make-zip'), root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-zip-'));
  try {
    for (const f of ['README.md', 'app/main.js', 'app/.env', 'Mapbox_Script/.env', 'Mapbox_Script/script.py', 'tomtom Screenshots/1.png', 'lucknow/a.xlsx', 'dist/old.zip', 'node_modules/x/index.js', 'docs/lucknow/note.md']) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), 'x'); }
    assert.deepEqual(collect(root), ['README.md', 'app/main.js', 'docs/lucknow/note.md']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  const token = ['pk', 'eyJ1IjoiZXhhbXBsZSIsImEiOiJjbTAwMDAwMDAwMDAwIn0', 'AbCdEfGhIjKlMnOpQrStUv'].join('.');
  assert.ok(REAL_KEY.test(`MAPBOX_ACCESS_TOKEN=${token}`)); assert.ok(!REAL_KEY.test('pk.test.valid and pk.…')); assert.ok(REAL_KEY.test('sk-ant-' + 'api03-' + 'a'.repeat(80))); assert.ok(REAL_KEY.test('AI' + 'za' + 'b'.repeat(35)));
});
test('a project that is deleted during its map download stays deleted', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-gone-')), nap = () => new Promise(r => setTimeout(r, 40));
  try {
    P.setRoot(root); const p = make(), pdir = P.dir(p.id); let done;
    const jobs = new (require('../../../app/modules/roads/lib/contextjobs').ContextJobs)({ fetchLandcover: async () => ({}), fetchOsm: (x, s, { signal }) => new Promise((res, rej) => { done = res; signal.addEventListener('abort', () => rej(new Error('Cancelled'))); }) });
    jobs.ensure(p.id, 'test', { force: true }); await nap(); await jobs.stop(p.id);
    assert.equal(jobs.jobs.size, 0, 'deleted in Argus: the download is over before the folder is moved');
    jobs.ensure(p.id, 'test', { force: true }); await nap(); fs.rmSync(pdir, { recursive: true, force: true });
    done({ roads: [], junctions: [], landuse: [], pois: [] }); await nap();
    assert.equal(fs.existsSync(pdir), false, 'deleted outside Argus: the finished download does not create the folder again');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
