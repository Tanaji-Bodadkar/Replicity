'use strict';
// Travel-time store (modules/traveltimes/lib/ttstore.js) and arithmetic (modules/traveltimes/lib/ttmath.js): append-only day files, definitions, duplicates,
// interrupted writes, import and export of the collector script's files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const TT = require('../../../app/modules/traveltimes/lib/ttmath');
const ST = require('../../../app/modules/traveltimes/lib/ttstore');
const SPS = require('../../../app/modules/subpaths/lib/subpaths');
const { toCsv } = require('../../../app/core/lib/csv');
const { readTable } = require('../../../app/core/lib/tableread');

const TZ = 'Asia/Kolkata';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'argus-tts-'));
const item = (n, x = {}) => Object.assign({ id: 'SP000' + n, ref: String(100 + n), route: 'R1', name: `A to B ${n}`, from: 'A', to: 'B', start: { lat: 19.87 + n / 100, lon: 75.31 }, end: { lat: 19.88 + n / 100, lon: 75.33 }, via: [], refLengthM: 2500 }, x);
const T = s => Date.parse(s + '+05:30');
const ok = (slot, x = {}) => Object.assign({ status: 'OK', dur: 300, typ: 240, dist: 2500, req: slot + 900, res: slot + 1500, tries: 1, snapS: 1.234, snapE: 2.345, geometry: [[75.31, 19.88], [75.33, 19.89]] }, x);
const put = (dir, slot, list, meta = {}) => { const w = new ST.RoundWriter(dir, list.map(l => l[0]), Object.assign({ slot, round: slot + 500, tz: TZ, job: 'C0001', src: 'mapbox', profile: 'driving-traffic' }, meta)); for (const [it, r] of list) w.add(it, r); w.close(); return w; };

test('arithmetic: one reading, missing values stay missing', () => {
  const d = TT.derive({ dur: 668.071, typ: 535.8, dist: 5663.405 }, 5670);
  assert.equal(TT.round(d.travelMin), 11.13); assert.equal(TT.round(d.speedKmh), 30.52); assert.equal(TT.round(d.delayMin), 2.2); assert.equal(d.check, 'WITHIN_5_PERCENT');
  assert.ok(Math.abs(d.delayPct - (d.ratio - 1) * 100) < 1e-12);
  const n = TT.derive({ dur: 600, typ: null, dist: 5000 }, null);
  assert.deepEqual([n.typicalMin, n.ratio, n.delayMin, n.delayPct, n.deviationPct, n.check], [null, null, null, null, null, 'NO_REFERENCE']);
  const f = TT.derive({ dur: null, typ: 300, dist: null }, 5000);
  assert.deepEqual([f.travelMin, f.speedKmh, f.delayMin, f.check], [null, null, null, 'NO_VALID_API_DISTANCE']);
  for (const [api, c] of [[105, 'WITHIN_5_PERCENT'], [105.01, 'REVIEW'], [90, 'REVIEW'], [89.99, 'MISMATCH']]) assert.equal(TT.validateDistance(100, api).check, c);
});
test('congestion: unknown length is kept apart, never counted as free', () => {
  const c = TT.congestionSummary({ distance: [100, 100, 100, 100], congestion: ['low', 'heavy', 'unknown', 'severe'], numeric: [10, 70, null, 100] });
  assert.deepEqual([c.totalM, c.knownM, c.m.unknown, c.mean], [400, 300, 100, 60]);
  const s = TT.congestionShares(c);
  assert.ok(Math.abs(s.congested - 2 / 3) < 1e-9 && Math.abs(s.known - 0.75) < 1e-9);
  assert.equal(TT.congestionShares(TT.congestionSummary({ distance: [50], congestion: ['unknown'] })), null);
  const lv = ['low', 'low', 'moderate', 'unknown', 'severe', 'severe', 'severe', 'heavy'];
  assert.deepEqual(TT.decodeLevels(TT.encodeLevels(lv)), lv);
});
test('percentiles and deviation', () => {
  assert.equal(TT.percentile([1, 2, 3, 4], 0.5), 2.5); assert.ok(Math.abs(TT.percentile([15, 20, 35, 40, 50], 0.4) - 29) < 1e-9); assert.equal(TT.percentile([], 0.5), null);
  assert.ok(Math.abs(TT.stdev([2, 4, 4, 4, 5, 5, 7, 9]) - 2.138089935) < 1e-9); assert.equal(TT.stdev([3]), null);
});
test('readings are appended per project-local day and read back unchanged', () => {
  const dir = tmp();
  try {
    const a = item(1), b = item(2), s1 = T('2026-12-21T23:50:00'), s2 = T('2026-12-22T00:00:00');
    put(dir, s1, [[a, ok(s1)], [b, { status: 'HTTP 422', dur: null, typ: null, dist: null, req: s1, res: s1 + 9, tries: 1 }]]);
    put(dir, s2, [[a, ok(s2, { dur: 301.123, typ: null })], [b, ok(s2)]]);
    assert.deepEqual(ST.days(dir), ['2026-12-21', '2026-12-22']);
    const r = ST.readings(dir);
    assert.equal(r.rows.length, 4); assert.equal(r.rows[2].dur, 301.123); assert.equal(r.rows[2].typ, null); assert.equal(r.rows[1].dur, null);
    assert.equal(fs.readFileSync(path.join(dir, 'traveltimes', 'geoms.jsonl'), 'utf8').trim().split('\n').length, 1); // the same route is stored once
    assert.deepEqual(ST.readGeoms(dir).get(r.rows[0].geom), [[75.31, 19.88], [75.33, 19.89]]);
    assert.equal(ST.readings(dir, { from: s2 }).rows.length, 2); assert.equal(ST.readings(dir, { ids: ['SP0002'] }).rows.length, 2);
    const st = ST.stats(dir);
    assert.deepEqual([st.readings, st.ok, st.failed, st.rounds, st.subpaths, st.first, st.last, st.lastOk], [4, 3, 1, 2, 2, s1, s2, s2]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('one reading per subpath and scheduled time; a cut-off line is closed and reported', () => {
  const dir = tmp();
  try {
    const a = item(1), s = T('2026-12-21T18:30:00');
    put(dir, s, [[a, { status: 'ConnectionError', dur: null, typ: null, dist: null, req: s, res: s, tries: 3 }]]);
    put(dir, s, [[a, ok(s, { dur: 310 })]]);  // the retry succeeded
    put(dir, s, [[a, ok(s, { dur: 999 })]]);  // the same time once more
    fs.appendFileSync(ST.dayFile(dir, '2026-12-21'), '{"v":1,"id":"SP0001","slo'); // power cut in the middle of a line
    let r = ST.readings(dir);
    assert.deepEqual([r.rows.length, r.rows[0].dur, r.duplicates, r.bad], [1, 310, 1, 0]);
    const s2 = s + 600000;
    put(dir, s2, [[a, ok(s2)]]);
    r = ST.readings(dir);
    assert.deepEqual([r.rows.length, r.rows[1].slot, r.bad], [2, s2, 1]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('days are put together in the order of time; a reading in the file of another day is not counted twice', () => {
  const dir = tmp();
  try {
    const a = item(1), b = item(2), d1 = T('2026-12-21T18:30:00'), d2 = T('2026-12-22T08:00:00'), key = r => r.rows.map(o => `${o.id}@${o.slot}`), line = d => fs.readFileSync(ST.dayFile(dir, d), 'utf8').split('\n').filter(Boolean);
    put(dir, d2, [[b, ok(d2)], [a, ok(d2)]]); put(dir, d1, [[b, ok(d1)], [a, ok(d1)]]);
    const want = [`SP0001@${d1}`, `SP0002@${d1}`, `SP0001@${d2}`, `SP0002@${d2}`];
    assert.deepEqual(key(ST.readings(dir)), want); assert.equal(ST.readings(dir).duplicates, 0);
    // The project's time zone was changed: a reading of the second day also stands in the file of the first.
    fs.appendFileSync(ST.dayFile(dir, '2026-12-21'), line('2026-12-22')[0] + '\n');
    const r = ST.readings(dir); assert.deepEqual(key(r), want); assert.equal(r.duplicates, 1);
    assert.deepEqual(key(ST.readings(dir, { ids: ['SP0002'] })), [want[1], want[3]]);
    // One scheduled time needs the files around it only.
    fs.writeFileSync(ST.dayFile(dir, '2026-11-01'), 'not a reading\n');
    assert.equal(ST.readings(dir).bad, 1); assert.equal(ST.readings(dir, { from: d1, to: d1, job: 'C0001' }).bad, 0); assert.deepEqual(key(ST.readings(dir, { from: d1, to: d1 })), want.slice(0, 2));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('changing a subpath later does not re-label its earlier readings', () => {
  const dir = tmp();
  try {
    const a = item(1), s = T('2026-12-21T18:30:00');
    put(dir, s, [[a, ok(s)]]);
    const moved = item(1, { end: { lat: 19.9, lon: 75.36 }, refLengthM: 4000 });
    put(dir, s + 600000, [[moved, ok(s + 600000, { dist: 4100 })]]);
    const defs = ST.readDefs(dir), rows = ST.readings(dir).rows;
    assert.notEqual(rows[0].def, rows[1].def);
    assert.equal(defs[rows[0].def].refLengthM, 2500); assert.equal(defs[rows[1].def].refLengthM, 4000);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('collector files: export, import into another project, second import adds nothing', () => {
  const dir = tmp(), dir2 = tmp();
  try {
    const a = item(1, { route: 'Route, with comma' }), b = item(2), s = T('2026-12-21T18:30:00');
    put(dir, s, [[a, ok(s, { dur: 668.071, typ: 535.8, dist: 2563.405 })], [b, { status: 'HTTP 500', dur: null, typ: null, dist: null, req: s, res: s + 1, tries: 3 }]]);
    const defs = ST.readDefs(dir), rows = ST.readings(dir).rows;
    const csv = toCsv(TT.LINKTT_COLUMNS, ST.linkttRows(defs, rows), { bom: false });
    const geo = JSON.stringify(ST.linkttGeojson(defs, rows, ST.readGeoms(dir)));
    assert.equal(ST.linkttName(s), 'LinkTT_2026-12-21_18-30-00');
    const store = SPS.load(dir2), f = [{ name: 'LinkTT_2026-12-21_18-30-00.csv', csv: Buffer.from(csv), geojson: geo }];
    const dry = ST.importLinkTT(dir2, f, { tz: TZ, subpaths: SPS.load(dir2), dry: true });
    assert.deepEqual([dry.added, dry.newSubpaths.length, ST.days(dir2).length], [2, 2, 0]);
    const r = ST.importLinkTT(dir2, f, { tz: TZ, subpaths: store });
    assert.deepEqual([r.added, r.duplicates, r.failedReadings, r.newSubpaths], [2, 0, 1, ['101', '102']]);
    const got = ST.readings(dir2).rows;
    assert.ok(Math.abs(got[0].dur - 668.071) < 1e-9); assert.equal(got[0].dist, 2563.405); assert.ok(Math.abs(got[0].typ - 535.8) < 0.03); assert.equal(TT.round(got[0].typ / 60), 8.93); assert.equal(got[0].src, 'linktt'); assert.equal(got[1].status, 'HTTP 500');
    assert.equal(SPS.load(dir2).items.length, 2);
    const again = ST.importLinkTT(dir2, f, { tz: TZ, subpaths: SPS.load(dir2) });
    assert.deepEqual([again.added, again.duplicates, again.failedReadings, again.newSubpaths.length], [0, 2, 0, 0], 'neither the valid nor the failed reading is stored twice');
    assert.equal(fs.readFileSync(path.join(dir2, 'traveltimes', 'obs', '2026-12-21.jsonl'), 'utf8').trim().split('\n').length, 2);
    assert.equal(ST.readings(dir2).rows.length, 2);
    // The same rows come out again.
    assert.deepEqual(ST.linkttRows(ST.readDefs(dir2), ST.readings(dir2).rows).map(x => [x.subpath_id, x.travel_time, x.historic, x.api_distance, x.distance_validation, x.scheduled_time_ist]), ST.linkttRows(defs, rows).map(x => [x.subpath_id, x.travel_time, x.historic, x.api_distance, x.distance_validation, x.scheduled_time_ist]));
    assert.throws(() => ST.parseLinkTT(Buffer.from('a,b\n1,2\n'), 'x.csv'), /not a result file of the Mapbox collector/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(dir2, { recursive: true, force: true }); }
});
test('recorded results of the script: import and export give the same table', { skip: process.env.ARGUS_LINKTT_DIR ? false : 'ARGUS_LINKTT_DIR is not set' }, () => {
  const src = process.env.ARGUS_LINKTT_DIR, dir = tmp();
  try {
    const files = fs.readdirSync(src).filter(f => /^LinkTT_\d.*\.csv$/.test(f)).map(f => ({ name: f, csv: fs.readFileSync(path.join(src, f)), geojson: fs.readFileSync(path.join(src, f.replace(/csv$/, 'geojson')), 'utf8') }));
    const r = ST.importLinkTT(dir, files, { tz: TZ, subpaths: SPS.load(dir) });
    assert.equal(r.errors.length, 0);
    const read = b => { const [h, ...rows] = readTable(b, 'x.csv').sheets[0].rows; return rows.map(x => Object.fromEntries(h.map((k, i) => [k, x[i] == null ? '' : String(x[i])]))); };
    const orig = read(fs.readFileSync(path.join(src, 'LinkTT_combined.csv')));
    const mine = read(Buffer.from(toCsv(TT.LINKTT_COLUMNS, ST.linkttRows(ST.readDefs(dir), ST.readings(dir).rows), { bom: false })));
    assert.equal(mine.length, orig.length);
    const key = x => x.scheduled_time_ist + x.subpath_id, by = new Map(mine.map(x => [key(x), x]));
    let near = 0;
    for (const o of orig) {
      const m = by.get(key(o));
      for (const k of TT.LINKTT_COLUMNS) {
        if (m[k] === o[k]) continue;
        // The typical time is only recorded with two decimals, so values calculated from it can differ in the last digit.
        assert.ok(['delay_vs_typical_min', 'current_to_typical_ratio', 'delay_vs_typical_pct'].includes(k), `${k}: ${m[k]} instead of ${o[k]}`);
        assert.ok(Math.abs(m[k] - o[k]) <= 0.0101, `${k}: ${m[k]} instead of ${o[k]}`); near++;
      }
    }
    console.log(`     ${orig.length} readings, ${near} of ${orig.length * 3} values calculated from the rounded typical time differ in the last digit`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
