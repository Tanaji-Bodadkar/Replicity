'use strict';
// The index of stored snapshots (core/lib/frameindex.js): lists and rankings are answered from memory, so they have to follow
// every change of the files behind them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const FS = require('../../../app/core/lib/frameset');
const P = require('../../../app/core/lib/projects'), AN = require('../../../app/modules/hotspots/lib/analysis'), IX = require('../../../app/core/lib/frameindex');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-fi-'));
P.setRoot(root);
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const J = (lat, dist) => ({ id: 7, label: 'North Road junction', shape: 'T-junction', control: 'Signal', hierarchy: 'Primary × Secondary', dist, lat, lon: 75.5 });
const frame = (date, hhmm, congM, o = {}) => ({
  date, hhmm, takenAt: `${date}T06:00:00.000Z`, provider: 'google', zoom: 16, grid: { z: 16, x0: 1, y0: 2, nx: 3, ny: 4 }, width: 768, height: 1024, missingTiles: o.missing || 0,
  stats: { trafficPx: o.blank ? 0 : 5000, ci: 0.4, slowShare: 0.3 }, aoi: { masked: true }, captureMs: 900, analysedAt: 'x', matchedAt: 'y', linkSummary: { congKm: congM / 1000, heavyKm: 0, coveredKm: 3 },
  links: [
    { rid: 1, name: 'North Road', ref: 'SH1', hw: 'primary', rank: 5, congM, heavyM: 40, severeM: 0, maxClass: 3, stretches: [{ a: 0, b: 60, c: 2, geom: [[19.9, 75.1], [19.91, 75.11]] }, { a: 100, b: 100 + congM - 60, c: 3, geom: [[19.8, 75.2], [19.81, 75.21], [19.82, 75.22]] }] },
    { rid: 2, name: 'North Road', ref: 'SH1', hw: 'primary', rank: 5, congM: 20, heavyM: 0, severeM: 0, maxClass: 2, stretches: [{ a: 0, b: 20, c: 2, geom: [[19.7, 75.3], [19.71, 75.31]] }] },
  ],
  spots: [{ id: 1, weight: 90, level: 'Moderate', slowPx: 4, heavyPx: 1, severePx: 0, lat: 19.9, lon: 75.5, roads: ['North Road'], label: 'North Road', junction: J(19.9, 40) }, { id: 2, weight: 50, level: 'Heavy', lat: 19.95, lon: 75.5, junction: J(19.95, 151) }, { id: 3, weight: 10, level: 'Moderate', lat: 19.8, lon: 75.5 }],
});
const file = (id, date, hhmm) => path.join(P.framePath(id, date, hhmm), 'frame.json');
const store = (id, f) => { fs.mkdirSync(P.framePath(id, f.date, f.hhmm), { recursive: true }); P.writeJSON(file(id, f.date, f.hhmm), f); };
const project = name => P.create({ name, bbox: { s: 19.8, w: 75.2, n: 19.95, e: 75.6 }, timezone: 'Asia/Kolkata' }).id;

test('the list, the days and the rankings follow every change of the snapshots', () => {
  const id = project('Index'), d = '2026-12-01';
  store(id, frame(d, '0900', 200)); store(id, frame(d, '0910', 400));
  assert.deepEqual(P.frames(id).map(f => [f.hhmm, f.links.congKm, f.spots]), [['0900', 0.2, 3], ['0910', 0.4, 3]]);
  const top = () => { const r = AN.hotspots(id, {}); return r.corridors.map(c => [c.name, c.series, c.rids]); };
  assert.deepEqual(top(), [['North Road', [220, 420], [1, 2]]]);
  assert.deepEqual(AN.hotspots(id, {}).junctions.map(j => [j.label, j.frames, j.weight]), [['North Road junction', 2, 180]], 'the junction 151 m away does not count');
  const rows = P.frames(id); rows[0].excluded = true; rows.pop(); assert.equal(P.frames(id).length, 2); assert.equal(P.frames(id)[0].excluded, false);
  // Analysed again, one more, marked invalid, deleted.
  store(id, frame(d, '0900', 800)); store(id, frame(d, '0920', 100));
  assert.deepEqual(top(), [['North Road', [820, 420, 120], [1, 2]]]); assert.equal(FS.days(id)[0].peak.km, 0.8); assert.equal(AN.recurrence(id, {}).n, 3);
  P.setQa(id, [`${d} 0900`], 'invalid', 'test'); assert.deepEqual(top(), [['North Road', [420, 120], [1, 2]]]); assert.equal(P.frames(id)[0].reason, 'test');
  P.deleteFrame(id, d, '0920'); assert.deepEqual(top(), [['North Road', [420], [1, 2]]]);
  // A damaged file is left out; once it is repaired, the snapshot is back.
  const good = fs.readFileSync(file(id, d, '0910')); fs.writeFileSync(file(id, d, '0910'), '{ "date": '); assert.deepEqual(P.frames(id).map(f => f.hhmm), ['0900']);
  fs.writeFileSync(file(id, d, '0910'), good); assert.deepEqual(P.frames(id).map(f => f.hhmm), ['0900', '0910']);
});

test('the form without geometry holds everything else, whether it is kept in memory or not', () => {
  const id = project('Lite'), d = '2026-12-02'; store(id, frame(d, '1000', 300, { missing: 2 }));
  const full = P.frame(id, d, '1000'), want = JSON.parse(JSON.stringify(full)); for (const l of want.links) for (const s of l.stretches) delete s.geom;
  want.links[0].mid = [19.81, 75.21]; want.links[1].mid = [19.71, 75.31];   // the middle of the longest stretch
  const plain = x => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(P.frameLite(id, d, '1000')), want);
  try { IX.keepLite(5); assert.deepEqual(plain(P.frameLite(id, d, '1000')), want); assert.equal(P.frameLite(id, d, '1000'), P.frameLite(id, d, '1000')); store(id, frame(d, '1000', 500)); assert.equal(P.frameLite(id, d, '1000').links[0].congM, 500); } finally { IX.keepLite(0); }
  assert.equal(P.frameLite(id, d, '2300'), null); assert.equal(P.frameRoads(id, d, '2300'), null);
});

test('many new snapshots are read without holding up the program', async () => {
  const id = project('Warm'); for (let i = 0; i < 40; i++) store(id, frame('2026-12-03', String(1000 + i), 100 + i));
  let turns = 0, on = true; const tick = () => { turns++; if (on) setImmediate(tick); }; setImmediate(tick);
  const a = P.warm(id), b = P.warm(id); assert.equal(a, b, 'asked twice at the same time, read once'); await a; on = false;
  assert.ok(turns >= 40, `${turns} other turns`); assert.equal(P.frames(id).length, 40); await P.warm(id); await P.warm(project('Empty'));
});
