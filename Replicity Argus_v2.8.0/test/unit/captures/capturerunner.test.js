'use strict';
// Capture runner (modules/captures/lib/capturerunner.js) on a virtual clock: immediate, later and recurring captures, pause, stop,
// restart, missed rounds, sleep, crash recovery, retries, failures, several projects, project folders that are out of
// reach, deleted or full; then one real round against the test server (modules/traveltimes/lib/ttcollect.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CaptureRunner } = require('../../../app/modules/captures/lib/capturerunner');
const { mapboxRound, storedRound } = require('../../../app/modules/traveltimes/lib/ttcollect');
const J = require('../../../app/core/lib/jsonfile');
const SPS = require('../../../app/modules/subpaths/lib/subpaths');
const ST = require('../../../app/modules/traveltimes/lib/ttstore');
const mock = require('../../support/mock-mapbox');

const TZ = 'Asia/Kolkata', MIN = 60000;
const T = s => Date.parse(s + (s.length === 16 ? ':00' : '') + '+05:30');
const hm = t => new Date(t + 330 * MIN).toISOString().slice(11, 16);

// A world with its own clock. exec: what a round does (sync result or function of the context); every round takes `sec`.
// The projects are real folders in <root>, which is a folder of its own ("drive") so that it can be taken away.
function world(o = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-run-')), root = path.join(base, 'drive');
  const w = { root, t: o.t || T('2026-12-21T18:12:20'), timers: new Map(), n: 0, rounds: [], logs: [], events: [], problems: [], sec: 5, offline: false, result: () => ({ ok: 8, failed: 0, requests: 8 }), ctx: { subpaths: 8, hasToken: true, ratePerMin: 280, requestLimit: 90000 } };
  const ids = o.ids || ['p1'];
  for (const id of ids) { fs.mkdirSync(path.join(root, id), { recursive: true }); fs.writeFileSync(path.join(root, id, 'project.json'), JSON.stringify({ id, name: id, timezone: TZ })); }
  const load = id => { try { return JSON.parse(fs.readFileSync(path.join(root, id, 'project.json'), 'utf8')); } catch { return null; } };
  const projects = { ids: () => ids, load, dir: id => path.join(root, id), log: (id, m) => w.logs.push(`${id} ${m}`) };
  const timers = { set: (fn, ms) => { const id = ++w.n; w.timers.set(id, { at: w.t + ms, fn }); return id; }, clear: id => w.timers.delete(id) };
  const exec = async c => { w.rounds.push({ pid: c.project.id, job: c.job.id, t: c.slot, at: w.t, retry: c.retry, only: c.only, room: c.room }); c.onProgress({ done: 0, total: 8 }); const sec = w.sec; await new Promise(res => { timers.set(res, sec * 1000); c.signal.addEventListener('abort', res); }); const r = w.result(c, w.rounds.length); if (r instanceof Error) throw r; return c.signal.aborted ? { ok: 3, failed: 0, requests: 3, aborted: true, error: 'Stopped' } : r; };
  w.make = () => { const r = new CaptureRunner({ projects, exec: { mapbox: exec, tiles: exec }, context: () => w.ctx, now: () => w.t, timers, sync: (p, jobs) => { w.synced = jobs.filter(j => j.source === 'tiles' && j.state === 'active').length; }, stored: o.stored, probe: async dir => fs.existsSync(path.join(dir, 'project.json')) }); r.on('ended', e => w.events.push(e)); r.on('problem', e => w.problems.push(e)); return r; };
  const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setImmediate(r)); };
  // Runs the clock to `until`, firing timers in order. asleep: the clock jumps and timers fire late, as after standby.
  w.to = async (until, asleep) => {
    await settle();
    if (asleep) { const d = until - w.t; w.t = until; for (const x of w.timers.values()) x.at += d; await settle(); return; }
    for (;;) { const nx = [...w.timers].sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]; if (!nx || nx[1].at > until) break; w.timers.delete(nx[0]); w.t = Math.max(w.t, nx[1].at); nx[1].fn(); await settle(); }
    w.t = until; await settle();
  };
  w.crash = () => { w.timers.clear(); };
  // The drive with all projects is unplugged and connected again.
  w.unplug = () => fs.renameSync(root, root + '-away'); w.plug = () => fs.renameSync(root + '-away', root);
  w.done = () => fs.rmSync(base, { recursive: true, force: true });
  return w;
}
const now = x => Object.assign({ source: 'mapbox', mode: 'now', intervalMin: 10, end: { kind: 'duration', minutes: 60 } }, x);
const later = x => Object.assign({ source: 'mapbox', mode: 'later', start: T('2026-12-21T18:30'), intervalMin: 10, end: { kind: 'duration', minutes: 60 } }, x);
const rec = x => Object.assign({ source: 'mapbox', mode: 'recurring', plan: { dateRanges: [{ id: 'd', from: '2026-12-21', to: '2026-12-23' }], windows: [{ id: 'w', start: '08:00', end: '09:00', intervalMin: 30 }] } }, x);
const times = w => w.rounds.map(r => hm(r.t));

test('start immediately: first round at once, one per interval, then completed', async () => {
  const w = world();
  try {
    const r = w.make(); r.start();
    const c = r.create('p1', now({ end: { kind: 'rounds', rounds: 3 } }));
    assert.equal(c.status, 'running');
    await w.to(w.t + 6000);
    assert.deepEqual(times(w), ['18:12']); assert.equal(r.list('p1')[0].status, 'running'); assert.equal(hm(r.list('p1')[0].next), '18:22');
    await w.to(T('2026-12-21T19:00'));
    const v = r.list('p1')[0];
    assert.deepEqual(times(w), ['18:12', '18:22', '18:32']); assert.equal(v.status, 'completed');
    assert.deepEqual([v.counts.rounds, v.counts.ok, v.counts.requests, v.counts.missed], [3, 24, 24, 0]); assert.equal(v.startedAt, T('2026-12-21T18:12:20')); assert.equal(hm(v.endedAt), '18:32');
    assert.equal(w.events[0].state, 'completed'); assert.match(w.logs.at(-1), /\[C0001\] Capture completed\. 3 rounds collected, 24 readings\./);
    const s = r.sessions('p1', 'C0001');
    assert.deepEqual([s.length, s[0].planned, s[0].rounds, s[0].ok], [1, 3, 3, 24]);
  } finally { w.done(); }
});
test('schedule for later: waits, collects all seven rounds of the hour on time', async () => {
  const w = world();
  try {
    const r = w.make(); r.start();
    assert.equal(r.create('p1', later()).status, 'scheduled');
    await w.to(T('2026-12-21T18:29:59')); assert.equal(w.rounds.length, 0);
    await w.to(T('2026-12-21T20:00'));
    assert.deepEqual(times(w), ['18:30', '18:40', '18:50', '19:00', '19:10', '19:20', '19:30']); assert.ok(w.rounds.every(x => x.at - x.t < 50));
    assert.equal(r.list('p1')[0].status, 'completed');
  } finally { w.done(); }
});
test('recurring: a session per day, scheduled in between', async () => {
  const w = world({ t: T('2026-12-21T07:00') });
  try {
    const r = w.make(); r.start(); r.create('p1', rec());
    await w.to(T('2026-12-21T08:10')); assert.equal(r.list('p1')[0].status, 'running');
    await w.to(T('2026-12-21T12:00')); assert.equal(r.list('p1')[0].status, 'scheduled'); assert.equal(r.list('p1')[0].next, T('2026-12-22T08:00'));
    await w.to(T('2026-12-24T00:00'));
    assert.equal(w.rounds.length, 9); assert.equal(r.sessions('p1').length, 3); assert.equal(r.list('p1')[0].status, 'completed');
  } finally { w.done(); }
});
test('pause, resume and stop: rounds in between are recorded as skipped, readings stay', async () => {
  const w = world();
  try {
    const r = w.make(); r.start(); const { id } = r.create('p1', now({ end: { kind: 'manual' } }));
    await w.to(T('2026-12-21T18:23')); assert.equal(r.pause('p1', id).status, 'paused');
    await w.to(T('2026-12-21T18:53')); assert.equal(w.rounds.length, 2);
    r.resume('p1', id); await w.to(T('2026-12-21T19:03'));
    assert.deepEqual(times(w), ['18:12', '18:22', '19:02']); assert.equal(r.list('p1')[0].counts.skipped, 3);
    await w.to(T('2026-12-21T19:12:02')); assert.equal(r.list('p1')[0].busy, true);
    assert.equal(r.stop('p1', id).status, 'stopped'); await w.to(T('2026-12-21T20:00'));
    const v = r.list('p1')[0];
    assert.equal(w.rounds.length, 4); assert.equal(v.counts.ok, 27); assert.equal(v.counts.partial, 1); // 3 of 8 were stored when it was stopped
    assert.throws(() => r.resume('p1', id), /Only a paused or failed/); assert.throws(() => r.update('p1', id, { intervalMin: 5 }), /has ended/);
    const again = r.restart('p1', id); assert.equal(again.id, 'C0002'); assert.equal(again.restartOf, id); r.stop('p1', 'C0002');
    assert.equal(r.remove('p1', id), true); assert.equal(r.list('p1').length, 1); assert.ok(r.history('p1').some(h => h.job === id));
  } finally { w.done(); }
});
test('Argus closed during a session: missed rounds are recorded, the session goes on, nothing is collected twice', async () => {
  const w = world();
  try {
    let r = w.make(); r.start(); r.create('p1', later()); await w.to(T('2026-12-21T18:41'));
    r.shutdown(); w.crash(); w.t = T('2026-12-21T19:05'); r = w.make(); r.start();
    await w.to(T('2026-12-21T20:00'));
    assert.deepEqual(times(w), ['18:30', '18:40', '19:10', '19:20', '19:30']);
    const v = r.list('p1')[0]; assert.equal(v.counts.missed, 2); assert.equal(v.status, 'completed');
    assert.deepEqual(r.history('p1').filter(h => h.st === 'missed').map(h => [hm(h.t), hm(h.to), h.n, h.why]), [['18:50', '19:00', 2, 'Argus was not running']]);
    assert.equal(r.sessions('p1')[0].planned, 7);
  } finally { w.done(); }
});
test('a crash in the middle of a round keeps what was stored', async () => {
  const w = world({ stored: p => ({ ok: p.id === 'p1' ? 5 : 0, failed: 0 }) });
  try {
    let r = w.make(); r.start(); r.create('p1', later()); await w.to(T('2026-12-21T18:30:02'));
    w.crash(); w.t = T('2026-12-21T18:33'); r = w.make(); r.start();
    const h = r.history('p1')[0]; assert.deepEqual([h.st, h.ok, h.err], ['interrupted', 5, 'Argus was closed during this round']);
    // Also when project.json cannot be read at that moment.
    await w.to(T('2026-12-21T18:40:02')); w.crash(); const f = path.join(w.root, 'p1', 'project.json'), good = fs.readFileSync(f); fs.writeFileSync(f, '{'); w.t = T('2026-12-21T18:43'); r = w.make(); r.start();
    assert.deepEqual(r.history('p1').map(x => [x.st, x.ok]), [['interrupted', 5], ['interrupted', 5]]); fs.writeFileSync(f, good);
    await w.to(T('2026-12-21T19:31')); assert.equal(r.list('p1')[0].counts.ok, 2 * 5 + 5 * 8);
  } finally { w.done(); }
});
test('standby: late timers never store an old round; the clock is checked again after waking up', async () => {
  const w = world();
  try {
    const r = w.make(); r.start(); r.create('p1', later()); await w.to(T('2026-12-21T18:31'));
    await w.to(T('2026-12-21T19:04'), true); await w.to(T('2026-12-21T20:00'));
    assert.deepEqual(times(w), ['18:30', '19:10', '19:20', '19:30']); assert.ok(w.rounds.every(x => x.at - x.t < MIN));
    assert.equal(r.history('p1').find(h => h.st === 'missed').why, 'The computer was asleep');
  } finally { w.done(); }
});
test('failed readings are asked once more, and replace the first try', async () => {
  const w = world();
  try {
    w.result = c => (c.retry ? { ok: 1, failed: 1, requests: 2, error: '1 failed' } : c.slot === T('2026-12-21T18:30') ? { ok: 6, failed: 2, requests: 12, error: '2 of 8 readings failed', retry: ['SP0003', 'SP0007'] } : { ok: 8, failed: 0, requests: 8 });
    const r = w.make(); r.start(); r.create('p1', later({ end: { kind: 'rounds', rounds: 2 } })); await w.to(T('2026-12-21T19:00'));
    assert.deepEqual(w.rounds.map(x => [hm(x.t), x.retry, x.only]), [['18:30', 0, null], ['18:30', 1, ['SP0003', 'SP0007']], ['18:40', 0, null]]);
    const c = r.list('p1')[0].counts; assert.deepEqual([c.rounds, c.partial, c.ok, c.failed, c.requests], [2, 1, 15, 1, 22]);
    assert.deepEqual(r.history('p1').map(h => [h.st, h.ok, h.failed]), [['partial', 7, 1], ['ok', 8, 0]]);
    // The last round of a capture is asked again too, before the capture is completed.
    w.result = c => (c.retry ? { ok: 8, failed: 0, requests: 8 } : { ok: 0, failed: 8, requests: 24, error: 'No connection to Mapbox', retry: ['SP0001'] });
    r.create('p1', now({ end: { kind: 'rounds', rounds: 1 } })); await w.to(w.t + 30000); assert.equal(r.list('p1')[0].status === 'completed', false); await w.to(w.t + 3 * MIN);
    assert.deepEqual([r.list('p1')[0].status, r.list('p1')[0].counts.failedRounds, r.list('p1')[0].counts.ok], ['completed', 0, 8]);
  } finally { w.done(); }
});
test('no network for a whole capture is a failure; a refused token stops at once; both can go on', async () => {
  const w = world();
  try {
    const r = w.make(); r.start();
    w.result = () => ({ ok: 0, failed: 8, requests: 24, error: 'No connection to Mapbox' });
    r.create('p1', now({ end: { kind: 'rounds', rounds: 2 } })); await w.to(T('2026-12-21T18:30'));
    assert.equal(r.list('p1')[0].status, 'failed'); assert.match(r.list('p1')[0].error.message, /No reading could be collected: No connection to Mapbox/);
    w.result = () => ({ ok: 0, failed: 1, requests: 1, fatal: 'Mapbox refused the access token (HTTP 401).' });
    const { id } = r.create('p1', later({ start: T('2026-12-21T18:40') })); await w.to(T('2026-12-21T18:55'));
    assert.equal(w.rounds.filter(x => x.job === id).length, 1); assert.equal(r.list('p1')[0].status, 'failed');
    w.result = () => ({ ok: 8, failed: 0, requests: 8 }); r.resume('p1', id); await w.to(T('2026-12-21T19:45'));
    assert.deepEqual([r.list('p1')[0].status, r.list('p1')[0].counts.ok, r.list('p1')[0].counts.skipped], ['completed', 40, 1]);
  } finally { w.done(); }
});
test('a capture without a single reading is a failure, also when every round was missed', async () => {
  const w = world();
  try {
    let r = w.make(); r.start(); r.create('p1', later()); r.shutdown(); w.crash();
    w.t = T('2026-12-21T21:00'); r = w.make(); r.start(); await w.to(w.t + MIN);
    const v = r.list('p1')[0];
    assert.deepEqual([v.status, v.counts.missed, v.error.message], ['failed', 7, 'No reading could be collected: every round was missed (Argus was not running).']);
  } finally { w.done(); }
});
test('a project folder that does not answer for a few seconds: the round is taken when it does', async () => {
  const w = world();
  try {
    const r = w.make(); r.start(); r.create('p1', later({ end: { kind: 'rounds', rounds: 2 } })); await w.to(T('2026-12-21T18:29:59'));
    w.unplug(); await w.to(T('2026-12-21T18:30:02')); assert.equal(w.rounds.length, 0); assert.equal(r.list('p1')[0].status, 'running');
    w.plug(); await w.to(T('2026-12-21T19:00'));
    assert.deepEqual(w.rounds.map(x => [hm(x.t), (x.at - x.t) / 1000]), [['18:30', 3.5], ['18:40', 0]]);
    assert.deepEqual([r.list('p1')[0].status, r.list('p1')[0].counts.missed, w.problems.length], ['completed', 0, 0]);
    // The last round of a capture waits for its folder too: the capture is not over before.
    r.create('p1', now({ end: { kind: 'rounds', rounds: 1 } })); await w.to(w.t + 6000);
    r.create('p1', later({ start: T('2026-12-21T19:10'), end: { kind: 'rounds', rounds: 1 } })); await w.to(T('2026-12-21T19:09:59'));
    w.unplug(); await w.to(T('2026-12-21T19:10:01')); w.plug(); await w.to(T('2026-12-21T19:11'));
    assert.deepEqual([r.list('p1')[0].status, r.list('p1')[0].counts.ok], ['completed', 8]);
  } finally { w.done(); }
});
test('a drive that is not connected: rounds are missed, the capture goes on by itself, and nothing is created in its place', async () => {
  const w = world({ ids: ['p1', 'p2'] });
  try {
    const r = w.make(); r.start(); r.create('p1', later()); await w.to(T('2026-12-21T18:35')); assert.equal(r.history('p1').length, 1);
    w.unplug(); await w.to(T('2026-12-21T18:55'));
    let v = r.list('p1')[0];
    assert.deepEqual([v.status, v.counts.missed, v.warning.message], ['running', 2, 'The project folder could not be reached. Rounds are missed until this is solved; the capture then goes on by itself.']);
    assert.equal(fs.existsSync(w.root), false, 'the folder must not be made again');
    // What was read and what waits is shown meanwhile; commands that need the folder say so and change nothing.
    assert.deepEqual(r.history('p1').map(h => [h.st, h.n]), [['ok', 8], ['missed', 2]]);
    assert.throws(() => r.create('p1', later({ start: T('2026-12-21T22:00') })), /The project folder .*p1 cannot be reached\. Connect its drive, or check whether it was moved or deleted/); assert.equal(r.list('p1').length, 1);
    assert.deepEqual(w.problems.map(p => [p.projectId, p.why, p.active, !!p.solved]), [['p1', 'The project folder could not be reached', true, false]], 'told once');
    w.plug(); await w.to(T('2026-12-21T18:56'));
    assert.match(r.list('p1')[0].warning.message, /^The project folder could not be reached from .*18:4.* to .*18:5.*\. 2 rounds missed in this time\.$/, 'solved: the card says how long it lasted, not that it still lasts');
    assert.equal(JSON.parse(fs.readFileSync(path.join(w.root, 'p1', 'capture', 'jobs.json'), 'utf8')).jobs[0].warning.message, r.list('p1')[0].warning.message);
    await w.to(T('2026-12-21T20:00'));
    assert.deepEqual(times(w), ['18:30', '19:00', '19:10', '19:20', '19:30']);
    v = r.list('p1')[0]; assert.deepEqual([v.status, v.counts.rounds, v.counts.missed, v.warning], ['completed', 5, 2, null]);
    assert.deepEqual(w.problems.slice(1).map(p => [p.solved, p.missed]), [[true, 2]]);
    const lines = fs.readFileSync(path.join(w.root, 'p1', 'capture', 'history.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l)), m = lines.filter(l => l.st === 'missed');
    assert.deepEqual(m.map(h => [hm(h.t), hm(h.to), h.n, h.why]), [['18:40', '18:50', 2, 'The project folder could not be reached']]);
    assert.ok(w.logs.some(l => /p1 The project folder could not be reached from .* 2 rounds missed in this time/.test(l)));
    // The same after a restart: everything was stored.
    r.shutdown(); w.crash(); const again = w.make(); again.start(); assert.equal(again.list('p1')[0].counts.missed, 2);
  } finally { w.done(); }
});
test('pause and stop work without the folder and are stored when it is back', async () => {
  const w = world();
  try {
    const r = w.make(); r.start(); const { id } = r.create('p1', later()); await w.to(T('2026-12-21T18:35'));
    w.unplug(); await w.to(T('2026-12-21T18:42')); assert.equal(r.stop('p1', id).status, 'stopped');
    assert.match(w.problems.at(-1).message, /is stopped, but this could not be saved yet \(The project folder could not be reached\)/);
    assert.equal(r.list('p1')[0].warning.message, 'The project folder could not be reached.', 'a stopped capture does not "go on by itself"');
    w.plug(); await w.to(T('2026-12-21T19:30')); assert.equal(w.rounds.length, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(w.root, 'p1', 'capture', 'jobs.json'), 'utf8')).jobs[0].state, 'stopped');
  } finally { w.done(); }
});
test('a project folder that was deleted or renamed ends its captures; other projects go on; the folder does not come back', async () => {
  const w = world({ ids: ['p1', 'p2'] });
  try {
    const r = w.make(); r.start(); for (const p of ['p1', 'p2']) r.create(p, later({ name: 'Evening ' + p })); await w.to(T('2026-12-21T18:35'));
    fs.rmSync(path.join(w.root, 'p1'), { recursive: true }); await w.to(T('2026-12-21T20:00'));
    assert.deepEqual(w.events.map(e => [e.projectId, e.state]), [['p1', 'failed'], ['p2', 'completed']]); assert.match(w.events[0].message, /p1 is no longer there\. It was deleted, moved or renamed/);
    assert.equal(w.rounds.filter(x => x.pid === 'p1').length, 1); assert.equal(w.rounds.filter(x => x.pid === 'p2').length, 7);
    assert.equal(fs.existsSync(path.join(w.root, 'p1')), false); assert.deepEqual([r.active().length, r.list('p1').length], [0, 0]);
  } finally { w.done(); }
});
test('a project.json that cannot be read: the reason is named, and the capture goes on when it is repaired', async () => {
  const w = world();
  try {
    const f = path.join(w.root, 'p1', 'project.json'), good = fs.readFileSync(f, 'utf8');
    const r = w.make(); r.start(); r.create('p1', later()); await w.to(T('2026-12-21T18:35'));
    fs.writeFileSync(f, good.slice(0, 10)); await w.to(T('2026-12-21T19:05'));
    assert.deepEqual(w.problems.map(p => p.why), ['The file project.json cannot be read'], 'told once, although the folder can be written');
    fs.writeFileSync(f, good); await w.to(T('2026-12-21T20:00'));
    assert.deepEqual(times(w), ['18:30', '19:10', '19:20', '19:30']); assert.equal(r.list('p1')[0].counts.missed, 3);
  } finally { w.done(); }
});
test('a full disk: nothing is requested that could not be stored, and the capture goes on when there is space', async () => {
  const w = world(), write = J.write;
  try {
    const r = w.make(); r.start(); r.create('p1', later()); await w.to(T('2026-12-21T18:35'));
    J.write = () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); };
    await w.to(T('2026-12-21T18:55')); assert.equal(w.rounds.length, 1); assert.match(r.list('p1')[0].warning.message, /^The disk is full\. Rounds are missed until/);
    assert.throws(() => r.create('p1', later({ start: T('2026-12-21T22:00') })), /The disk is full: .*p1\. Nothing was changed/); assert.equal(r.list('p1').length, 1);
    J.write = write; await w.to(T('2026-12-21T20:00'));
    assert.deepEqual([times(w).length, r.list('p1')[0].status, r.list('p1')[0].counts.missed], [5, 'completed', 2]); assert.deepEqual(w.problems.map(p => p.why), ['The disk is full', 'The disk is full']);
  } finally { J.write = write; w.done(); }
});
test('readings that could not be stored: once the capture goes on, twice in a row it stops; the requests are counted', async () => {
  const w = world(), full = () => Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC', tally: { requests: 6, ok: 4, failed: 0 } });
  try {
    const r = w.make(); r.start(); w.result = (c, n) => (n === 2 || n >= 4 ? full() : { ok: 8, failed: 0, requests: 8 });
    r.create('p1', later()); await w.to(T('2026-12-21T18:45'));
    let v = r.list('p1')[0]; assert.deepEqual([v.status, v.counts.ok, v.counts.partial, v.counts.requests], ['running', 12, 1, 14]); assert.equal(v.warning.message, 'The disk is full: not every reading of this round could be stored');
    await w.to(T('2026-12-21T20:00')); v = r.list('p1')[0];
    assert.deepEqual([times(w), v.status, v.counts.requests], [['18:30', '18:40', '18:50', '19:00', '19:10'], 'failed', 34]); assert.equal(v.error.message, 'The disk is full. The readings of two rounds in a row could not be stored.');
  } finally { w.done(); }
});
test('a drive pulled out in the middle of a round: what arrived before is kept, and the reason is given in words', async () => {
  const w = world();
  try {
    const r = w.make(); r.start(); w.result = (c, n) => (n === 1 ? Object.assign(new Error('EIO: i/o error, write'), { code: 'EIO', tally: { requests: 6, ok: 4, failed: 0 } }) : { ok: 8, failed: 0, requests: 8 });
    r.create('p1', later()); await w.to(T('2026-12-21T18:31'));
    const v = r.list('p1')[0]; assert.deepEqual([v.counts.ok, v.counts.partial, v.counts.requests, v.warning.message], [4, 1, 6, 'The project folder could not be reached: not every reading of this round could be stored']);
    await w.to(T('2026-12-21T20:00')); assert.deepEqual([r.list('p1')[0].status, r.list('p1')[0].counts.ok], ['completed', 52]);
  } finally { w.done(); }
});
test('little space on the disk: every round says so, the user is told once', async () => {
  const w = world(), low = mb => Object.assign(new Error(`Not enough free disk space (${mb} MB free, 50 MB needed). Nothing was requested from Mapbox.`), { code: 'LOWSPACE' });
  try {
    const r = w.make(); r.start(); w.result = (c, n) => (n >= 2 && n <= 4 ? low(40 - n) : { ok: 8, failed: 0, requests: 8 });
    r.create('p1', later({ name: 'Evening' })); await w.to(T('2026-12-21T19:05'));
    assert.deepEqual(w.problems.map(p => p.message), ['Evening: Not enough free disk space (38 MB free, 50 MB needed). Nothing was requested from Mapbox. The capture goes on when there is space.']);
    const v = r.list('p1')[0]; assert.deepEqual([v.status, v.counts.failedRounds, v.counts.requests], ['running', 3, 8]); assert.match(v.warning.message, /36 MB free/);
    await w.to(T('2026-12-21T20:00')); assert.deepEqual([r.list('p1')[0].status, r.list('p1')[0].counts.rounds, r.list('p1')[0].warning], ['completed', 4, null]);
  } finally { w.done(); }
});
test('the closing message of a capture without readings does not promise that it goes on', async () => {
  const w = world();
  try {
    const r = w.make(); r.start(); w.result = () => ({ ok: 0, failed: 8, requests: 8, error: '8 of 8 readings failed: no route' });
    r.create('p1', later({ end: { kind: 'rounds', rounds: 2 } })); await w.to(T('2026-12-21T18:35')); w.unplug(); await w.to(T('2026-12-21T19:00'));
    const v = r.list('p1')[0]; assert.equal(v.status, 'failed'); assert.equal(v.error.message, 'No reading could be collected: The project folder could not be reached.');
  } finally { w.done(); }
});
test('Argus closed while a round waits for its turn: the round is listed as missed', async () => {
  const w = world({ ids: ['p1', 'p2'] });
  try {
    w.sec = 40; let r = w.make(); r.start(); for (const p of ['p1', 'p2']) r.create(p, later({ end: { kind: 'rounds', rounds: 2 } }));
    await w.to(T('2026-12-21T18:30:20')); assert.deepEqual([r.list('p1')[0].busy, r.list('p2')[0].queued], [true, true]);
    w.crash(); w.t = T('2026-12-21T18:35'); w.sec = 5; r = w.make(); r.start(); await w.to(T('2026-12-21T19:00'));
    assert.deepEqual(r.history('p2').map(h => [hm(h.t), h.st, h.why || null]), [['18:30', 'missed', 'Argus was closed before this round began'], ['18:40', 'ok', null]]);
    assert.deepEqual([r.sessions('p2')[0].planned, r.list('p2')[0].counts.missed], [2, 1]);
  } finally { w.done(); }
});
test('a history line cut off by a crash does not spoil the next one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-append-')), f = path.join(dir, 'x.jsonl');
  try {
    fs.writeFileSync(f, '{"a":1}\n{"a":2,"b'); J.append(f, '{"a":3}\n'); J.append(f, '{"a":4}\n');
    assert.equal(fs.readFileSync(f, 'utf8'), '{"a":1}\n{"a":2,"b\n{"a":3}\n{"a":4}\n');
    assert.throws(() => J.write(path.join(dir, 'gone', 'capture', 'jobs.json'), {}), /no longer there/); assert.equal(fs.existsSync(path.join(dir, 'gone')), false);
    assert.throws(() => J.inside(path.join(dir, 'gone'), 'frames', '2026-12-21'), /no longer there/); assert.ok(fs.existsSync(J.inside(dir, 'frames', '2026-12-21', '0800.partial')));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('duplicate and overlapping captures are refused; changes are checked too', async () => {
  const w = world();
  try {
    const r = w.make(); r.start(); r.create('p1', later({ name: 'Evening' }));
    assert.throws(() => r.create('p1', later()), /overlaps with the capture "Evening" \(C0001\)/);
    assert.throws(() => r.create('p1', rec({ plan: { dateRanges: [{ id: 'd', from: '2026-12-21', to: '2026-12-21' }], windows: [{ id: 'w', start: '19:00', end: '20:00', intervalMin: 5 }] } })), /overlaps/);
    const b = r.create('p1', later({ start: T('2026-12-21T20:00') }));
    assert.throws(() => r.update('p1', b.id, { start: T('2026-12-21T19:00') }), /overlaps/);
    assert.equal(r.update('p1', b.id, { start: T('2026-12-21T21:00'), end: { kind: 'rounds', rounds: 2 } }).totals.rounds, 2);
    r.create('p1', later({ source: 'tiles' })); assert.equal(w.synced, 1);
    await w.to(T('2026-12-21T18:35')); assert.throws(() => r.update('p1', 'C0001', { start: T('2026-12-21T22:00') }), /start can no longer be changed/);
    // The form checks a capture that has started: its start is past, and that is not an error.
    const own = r.list('p1').find(j => j.id === 'C0001'), spec = Object.assign({}, own, { intervalMin: 20 }), v = r.validate('p1', spec);
    assert.deepEqual([v.ok, v.errors.length, v.job.mode, v.job.start], [true, 0, 'later', own.start]);
    assert.equal(r.validate('p1', Object.assign({}, spec, { start: own.start - 36e5 })).ok, false, 'another start in the past stays an error');
    r.update('p1', 'C0001', { intervalMin: 20 }); await w.to(T('2026-12-21T20:00'));
    assert.deepEqual(w.rounds.filter(x => x.job === 'C0001').map(x => hm(x.t)), ['18:30', '18:50', '19:10', '19:30']);
    assert.equal(r.list('p1').length, 3);
  } finally { w.done(); }
});
test('several projects share one queue per source; a slow round does not lose the next project’s round', async () => {
  const w = world({ ids: ['p1', 'p2', 'p3'] });
  try {
    w.sec = 50; const r = w.make(); r.start();
    for (const p of ['p1', 'p2', 'p3']) r.create(p, later({ end: { kind: 'rounds', rounds: 2 } }));
    await w.to(T('2026-12-21T19:00'));
    assert.equal(w.rounds.length, 6); assert.deepEqual(w.rounds.slice(0, 3).map(x => [x.pid, (x.at - x.t) / 1000 | 0]), [['p1', 0], ['p2', 50], ['p3', 100]]);
    // A round that takes longer than the interval: the rounds it blocks are missed, not piled up.
    w.sec = 25 * 60; r.create('p1', now({ intervalMin: 10, end: { kind: 'rounds', rounds: 5 } })); await w.to(T('2026-12-21T21:00'));
    const v = r.list('p1')[0]; assert.equal(v.counts.rounds + v.counts.missed, 5); assert.ok(v.counts.missed >= 2);
  } finally { w.done(); }
});
test('a round is told how long it may take without making another one late', async () => {
  const w = world({ ids: ['p1', 'p2', 'p3'] }), rooms = () => w.rounds.splice(0).map(x => x.room / 1000);
  try {
    // Alone: until its own next round; the last one has none.
    const r = w.make(); r.start(); r.create('p1', later({ intervalMin: 1, end: { kind: 'rounds', rounds: 3 } })); await w.to(T('2026-12-21T18:40')); assert.deepEqual(rooms(), [60, 60, Infinity]);
    // Three projects at the same minute: a round may begin half an interval late (150 s), less 5 s to be safe. Two rounds share the time before the third.
    w.sec = 20; for (const p of ['p1', 'p2', 'p3']) r.create(p, later({ start: T('2026-12-21T19:00'), intervalMin: 5, end: { kind: 'rounds', rounds: 1 } })); await w.to(T('2026-12-21T19:10')); assert.deepEqual(rooms(), [72.5, 125, Infinity]);
    // "Capture now" three minutes before the round of another project; a paused capture needs nothing.
    const v = r.create('p2', later({ start: T('2026-12-21T19:20'), intervalMin: 10, end: { kind: 'rounds', rounds: 2 } })); await w.to(T('2026-12-21T19:17')); let ms; await r.takeNow('p1', 'mapbox', async room => { ms = room; }); assert.equal(ms, (180 + 300 - 5) * 1000);
    await w.to(w.t); r.pause('p2', v.id); await r.takeNow('p1', 'mapbox', async room => { ms = room; }); assert.equal(ms, Infinity);
  } finally { w.done(); }
});
test('another Argus process on the same project: rounds are skipped with the reason', async () => {
  const w = world({ t: Date.now() });
  try {
    fs.mkdirSync(path.join(w.root, 'p1', 'capture'), { recursive: true });
    fs.writeFileSync(path.join(w.root, 'p1', 'capture', 'mapbox.lock'), JSON.stringify({ pid: 4, host: 'office-pc', at: new Date().toISOString() }));
    const r = w.make(); r.start(); r.create('p1', now({ end: { kind: 'rounds', rounds: 1 } })); await w.to(w.t + 6000);
    assert.equal(w.rounds.length, 0); assert.match(r.history('p1')[0].why, /Argus on the computer "office-pc" is capturing this project/);
  } finally { w.done(); }
});
test('a lock left behind by a program that ended, or not renewed for long, does not stop the capture', async () => {
  const ended = require('child_process').spawnSync(process.execPath, ['-e', '0']).pid;
  for (const lock of [{ pid: ended, host: os.hostname(), at: new Date().toISOString() }, { pid: 4, host: 'office-pc', at: new Date(Date.now() - 24 * 60 * MIN).toISOString() }, { pid: 4, host: 'office-pc' }, '1']) {
    const w = world({ t: Date.now() });
    try {
      fs.mkdirSync(path.join(w.root, 'p1', 'capture'), { recursive: true });
      fs.writeFileSync(path.join(w.root, 'p1', 'capture', 'mapbox.lock'), JSON.stringify(lock));
      const r = w.make(); r.start(); r.create('p1', now({ end: { kind: 'rounds', rounds: 1 } })); await w.to(w.t + 6000);
      assert.equal(w.rounds.length, 1, JSON.stringify(lock)); assert.equal(r.history('p1')[0].st, 'ok'); assert.equal(fs.existsSync(path.join(w.root, 'p1', 'capture', 'mapbox.lock')), false, 'the lock is removed after the capture');
    } finally { w.done(); }
  }
});
test('a project opened later does not start collecting by itself', async () => {
  const w = world();
  try {
    let r = w.make(); r.start(); r.create('p1', later()); r.shutdown(); w.crash();
    r = w.make(); r.start([]); // as with --no-resume, or a project folder added later
    assert.deepEqual([r.list('p1')[0].status, r.list('p1')[0].held, r.projectStatus('p1')], ['paused', true, 'paused']);
    await w.to(T('2026-12-21T18:45')); assert.equal(w.rounds.length, 0); assert.throws(() => r.pause('p1', 'C0001'), /Only a scheduled or running/);
    assert.equal(r.resume('p1', 'C0001').status, 'running'); await w.to(T('2026-12-21T18:55'));
    assert.deepEqual(times(w), ['18:50']); assert.equal(r.list('p1')[0].counts.missed, 2);
  } finally { w.done(); }
});
test('one real round against the test server: stored with project, route, subpath and time', async () => {
  let r = null;
  const w = world({ t: Date.now() }), server = await mock.start({ scenario: (c, n, pts) => (pts[0][1] > 19.905 ? '422' : 'ok') });
  try {
    const pdir = path.join(w.root, 'p1'), store = SPS.load(pdir);   // with the real check of the folder (jsonfile.js answers)
    for (let i = 0; i < 4; i++) SPS.addItem(store, { ref: String(500 + i), route: 'R' + (i % 2), name: 'x', start: { lat: 19.88 + i / 100, lon: 75.31 }, end: { lat: 19.885 + i / 100, lon: 75.33 }, refLengthM: 2300 });
    SPS.save(pdir, store);
    const P = { ids: () => ['p1'], load: id => ({ id, timezone: TZ }), dir: id => path.join(w.root, id), log: (id, m) => w.logs.push(m) };
    let token = mock.VALID;
    r = new CaptureRunner({ projects: P, exec: { mapbox: mapboxRound({ projects: P, getToken: () => token, fetch, base: server.url }) }, context: () => ({ subpaths: 4, hasToken: true }), stored: storedRound(P) });
    const { once } = require('events');
    r.start(); let e = once(r, 'ended'); r.create('p1', now({ end: { kind: 'rounds', rounds: 1 } })); let [x] = await e;
    assert.equal(x.state, 'completed');
    const v = r.list('p1')[0], rows = ST.readings(pdir).rows;
    assert.deepEqual([v.counts.ok, v.counts.failed, v.counts.requests], [3, 1, 4]); assert.match(v.warning.message, /1 of 4 readings failed: Mapbox did not accept the request/);
    assert.equal(rows.length, 4); assert.ok(rows.every(o => o.job === 'C0001' && o.src === 'simulated' && o.slot === v.start && ST.readDefs(pdir)[o.def].route)); assert.ok(rows[0].cong.knownM > 0 && rows[0].typ > 0);
    token = mock.REFUSED; e = once(r, 'ended'); r.create('p1', now({ start: Date.now() - 60000, end: { kind: 'rounds', rounds: 1 } })); [x] = await e;
    assert.equal(x.state, 'failed'); assert.match(x.message, /refused the access token/);
    for (const f of [w.logs.join('\n'), fs.readFileSync(path.join(pdir, 'capture', 'history.jsonl'), 'utf8'), fs.readFileSync(path.join(pdir, 'capture', 'jobs.json'), 'utf8')]) assert.equal(/pk\.test/.test(f), false);
  } finally { if (r) r.shutdown(); await server.close(); w.done(); }
});
test('a capture that uses up its request limit also says why the readings of its last round failed', async () => {
  let r = null, down = false;
  const w = world({ t: Date.now() }), server = await mock.start({ scenario: () => (down ? 'drop' : 'ok') });
  try {
    const pdir = path.join(w.root, 'p1'), store = SPS.load(pdir);
    for (let i = 0; i < 3; i++) SPS.addItem(store, { ref: String(500 + i), route: 'R', name: 'x', start: { lat: 19.88 + i / 100, lon: 75.31 }, end: { lat: 19.885 + i / 100, lon: 75.33 }, refLengthM: 2300 });
    SPS.save(pdir, store);
    const P = { ids: () => ['p1'], load: id => ({ id, timezone: TZ }), dir: id => path.join(w.root, id), log: (id, m) => w.logs.push(m) }, { once } = require('events');
    r = new CaptureRunner({ projects: P, exec: { mapbox: mapboxRound({ projects: P, getToken: () => mock.VALID, fetch, base: server.url, waitFactor: 0.001 }) }, context: () => ({ subpaths: 3, hasToken: true }), stored: storedRound(P) });
    const one = async limit => { const e = once(r, 'ended'); r.create('p1', now({ start: Date.now() - (limit ? 6e4 : 0), end: { kind: 'rounds', rounds: 1 }, options: { requestLimit: limit } })); return (await e)[0]; };
    r.start(); down = true;
    // Three requests without an answer use up the limit; the second tries are no longer sent.
    const x = await one(3), v = r.list('p1')[0];
    assert.deepEqual([x.state, v.counts.requests, v.counts.ok, v.counts.failed, server.requests.length], ['failed', 3, 0, 3, 3]);
    assert.equal(x.message, 'The request limit of this capture (3) is used up. In this round 3 of 3 readings failed: No connection to Mapbox.');
    assert.equal(r.history('p1')[0].err, '3 of 3 readings failed: No connection to Mapbox');
    assert.deepEqual(ST.readings(pdir).rows.map(o => [o.status, o.tries]), Array(3).fill(['ConnectionError', 1]));
    // Every request was answered, and the limit was simply too low: no further reason to name.
    down = false; const y = await one(2);
    assert.equal(y.state, 'failed'); assert.equal(y.message, 'The request limit of this capture (2) is used up.');
  } finally { if (r) r.shutdown(); await server.close(); w.done(); }
});
test('a round that is stopped while its request limit is used up counts as stopped, not as failed', async () => {
  const w = world({ t: Date.now() });
  try {
    const pdir = path.join(w.root, 'p1'), store = SPS.load(pdir), stop = new AbortController();
    for (let i = 0; i < 2; i++) SPS.addItem(store, { ref: String(500 + i), route: 'R', name: 'x', start: { lat: 19.88 + i / 100, lon: 75.31 }, end: { lat: 19.885 + i / 100, lon: 75.33 }, refLengthM: 2300 });
    SPS.save(pdir, store);
    // The first subpath has no connection and then no request left; the second one waits for its answer until the stop.
    const fetch = (u, o) => (/,19\.880000;/.test(decodeURIComponent(u)) ? Promise.reject(new Error('no network')) : new Promise((res, rej) => { o.signal.addEventListener('abort', () => rej(new Error('aborted'))); setTimeout(() => stop.abort(), 60); }));
    const r = await mapboxRound({ projects: { dir: id => path.join(w.root, id) }, getToken: () => mock.VALID, fetch, base: 'http://127.0.0.1:9', waitFactor: 0.001 })({ project: { id: 'p1', timezone: TZ }, job: { id: 'C0001', options: { requestLimit: 2 } }, slot: w.t, started: w.t, signal: stop.signal, used: 0, onProgress: () => {} });
    assert.deepEqual([r.aborted, r.fatal, r.requests, r.failed, r.error], [true, null, 2, 1, '1 of 2 readings failed: No connection to Mapbox']);
  } finally { w.done(); }
});
