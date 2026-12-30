'use strict';
// The capture service of the main process (modules/captures/lib/captures.js) with real project folders: a projects folder that is not there
// when Argus starts, one that comes back, and the messages of a folder that is out of reach. No round is due in these tests.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../../../app/core/lib/projects');
const { createCaptures } = require('../../../app/modules/captures/lib/captures');
const { trafficMapSource } = require('../../../app/modules/trafficmap/lib/capturesource');
const { mapboxSource } = require('../../../app/modules/traveltimes/lib/capturesource');
const sample = require('../../support/sample-project');

const nap = ms => new Promise(r => setTimeout(r, ms));
async function until(ok, what) { for (let i = 0; i < 200; i++) { if (ok()) return; await nap(20); } assert.fail('not reached: ' + what); }
// <base>/drive/Projects with one project that has two scheduled captures and a completed one.
function onDrive(fn) {
  return async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-drive-')), drive = path.join(base, 'drive'), root = path.join(drive, 'Projects');
    const w = { base, drive, root, back: [], problems: [], log: [], unplug: () => fs.renameSync(drive, drive + '-away'), plug: () => fs.renameSync(drive + '-away', drive) };
    const sources = [trafficMapSource({ P, capture: { PROVIDERS: {}, hasKey: () => true }, match: () => {}, send: () => {} }), mapboxSource({ P, getToken: () => 'pk.test', settings: () => ({}), fetch: () => { throw new Error('no request expected'); } })];
    w.make = () => (w.c = createCaptures({ P, sources: () => sources, send: () => {}, log: m => w.log.push(m), onStarted: () => {}, onChange: () => {}, onEnded: () => {},
      onProblem: e => w.problems.push(e), onBack: (ids, r) => w.back.push([ids, r]), lookMs: 25 }));
    try { fs.mkdirSync(root, { recursive: true }); w.s = sample.build(root, { days: 1, scheduled: true }); await fn(w); } finally {
      if (w.c) w.c.shutdown();
      P.setExternal({}); fs.rmSync(base, { recursive: true, force: true });
    }
  };
}

test('a projects folder that is not there is not created again, and nothing can be put into it', onDrive(async w => {
  w.unplug();
  assert.throws(() => P.setRoot(w.root, false), { code: 'ENOENT' });
  assert.equal(P.root(), w.root, 'the setting is kept: the drive may come back');
  assert.throws(() => P.needRoot(), e => e.message.includes(w.root) && /Connect its drive, or choose another folder in Settings/.test(e.message));
  assert.throws(() => P.create({ name: 'New study', bbox: { s: 19.8, w: 75.3, n: 19.9, e: 75.4 }, provider: 'mock', zoom: 15 }), /cannot be reached/);
  assert.deepEqual(P.list(), []);
  assert.equal(fs.existsSync(w.drive), false);
  // The default folder, or one named at the start, is created.
  P.setRoot(path.join(w.base, 'fresh', 'Projects')); assert.ok(fs.statSync(P.root()).isDirectory());
}));
test('captures go on when the projects folder is connected after the start', onDrive(async w => {
  w.unplug(); try { P.setRoot(w.root, false); } catch { /* not there */ }
  const c = w.make(); c.start();
  assert.deepEqual(c.status().active, []);
  await nap(120); assert.deepEqual([w.back.length, fs.existsSync(w.drive)], [0, false], 'looked for several times, nothing created');
  w.plug(); await until(() => w.back.length, 'the folder is found again');
  assert.deepEqual(w.back, [[[w.s.id], w.root]]);
  const act = c.status().active;
  assert.deepEqual(act.map(j => [j.id, j.status, j.held, j.projectName]), [['C0002', 'scheduled', false, 'Sample travel times'], ['C0003', 'scheduled', false, 'Sample travel times']]);
  assert.ok(c.status().next, 'the next round is planned');
  await nap(80); assert.equal(w.back.length, 1, 'found once, not looked for any more');
}));
test('a project of another folder is looked for in the same way', onDrive(async w => {
  // The projects folder itself is there; only the drive of one project opened from another place is missing.
  const home = path.join(w.base, 'home'), away = w.s.pdir;
  P.setRoot(home); P.setExternal({ [w.s.id]: away }); w.unplug();
  assert.deepEqual(P.list().map(p => [p.id, !!p.missing]), [[w.s.id, true]]);
  const c = w.make(); c.start(); await nap(60); assert.equal(w.back.length, 0);
  w.plug(); await until(() => w.back.length, 'the project is found again');
  assert.deepEqual(w.back, [[[w.s.id], null]]); assert.equal(c.status().active.length, 2);
}));
test('messages about a folder out of reach name the project, the reason and what happens now', onDrive(async w => {
  P.setRoot(w.root); const c = w.make(); c.start();
  assert.equal(c.nameOf(w.s.id), 'Sample travel times');
  w.unplug();
  // What the runner does when a round finds the folder missing and the short retries are used up.
  c.runner.hold(w.s.id, Object.assign(new Error('gone'), { code: 'ENOENT' })); assert.deepEqual(w.problems, [], 'noticed, not yet reported');
  c.runner.tell(w.s.id); c.runner.tell(w.s.id);
  assert.deepEqual(w.problems, [{ projectId: w.s.id, solved: false, message: `Sample travel times: the project folder could not be reached (${w.s.pdir}). Rounds are missed until this is solved; the captures then go on by themselves.` }], 'told once, with the name the project had');
  assert.throws(() => c.runner.create(w.s.id, { source: 'mapbox', mode: 'now', intervalMin: 5, end: { kind: 'manual' } }), /The project folder .* cannot be reached\. Connect its drive, or check whether it was moved or deleted/);
  // It is looked for every 10 s at most: that time is over here.
  w.plug(); c.runner.stuck.get(w.s.id).looked = 0; await c.runner.look(w.s.id);
  await until(() => w.problems.length === 2, 'the end of the problem is reported');
  assert.deepEqual([w.problems[1].solved, w.problems[1].message], [true, 'Sample travel times: the project folder can be written again. Captures go on.']);
  assert.equal(c.status().active.length, 2);
}));
