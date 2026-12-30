'use strict';
// Files with entries that cannot be made again (core/lib/jsonfile.js): a damaged file is put aside and reported, never taken
// for an empty one and overwritten by the next save.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const J = require('../../../app/core/lib/jsonfile');
const P = require('../../../app/core/lib/projects');
const SPS = require('../../../app/modules/subpaths/lib/subpaths');
const LC = require('../../../app/modules/links/lib/linkcorrections');
const V = require('../../../app/modules/validation/lib/validation');
const ST = require('../../../app/modules/traveltimes/lib/ttstore');
const { CaptureRunner } = require('../../../app/modules/captures/lib/capturerunner');

const CUT = '{"version": 1, "items": [{"id": "SP0001", "na';   // a file cut off in the middle
const world = fn => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-json-')), told = [];
  J.onBroken = x => told.push(x);
  try { P.setRoot(root); P.setExternal({}); return fn(root, told); } finally { J.onBroken = null; fs.rmSync(root, { recursive: true, force: true }); }
};
const make = () => P.create({ name: 'Files', bbox: { s: 19.86, w: 75.30, n: 19.90, e: 75.35 }, timezone: 'Asia/Kolkata', provider: 'mock' });
const asides = d => fs.readdirSync(d).filter(n => n.includes('.unreadable-'));
const spoil = (pdir, rel) => { const f = path.join(pdir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, CUT); return f; };

test('read: missing file, valid file, byte-order mark, damaged file', () => world(root => {
  const f = path.join(root, 'a.json');
  assert.deepEqual(J.read(f, { d: 1 }), { d: 1 }); assert.equal(asides(root).length, 0);
  J.write(f, { a: [1, 2] }); assert.deepEqual(J.read(f), { a: [1, 2] }); assert.deepEqual(fs.readdirSync(root), ['a.json'], 'no temporary file stays');
  fs.writeFileSync(f, '\uFEFF{"a":3}'); assert.deepEqual(J.read(f), { a: 3 });
  for (const bad of ['', CUT, '\0\0\0\0']) {
    fs.writeFileSync(f, bad); assert.equal(J.read(f, null), null);
    assert.equal(fs.existsSync(f), false); const [n] = asides(root); assert.equal(fs.readFileSync(path.join(root, n), 'utf8'), bad, 'the content is kept as it was'); fs.unlinkSync(path.join(root, n));
  }
}));
test('a file that is there but cannot be opened is an error, not an empty file', () => world(root => {
  const f = path.join(root, 'folder.json'); fs.mkdirSync(f);
  assert.throws(() => J.read(f, null), /cannot be read at the moment/);
}));
test('write: file permissions for the settings', { skip: process.platform === 'win32' }, () => world(root => {
  const f = path.join(root, 's.json'); J.write(f, { k: 1 }, { mode: 0o600 }); assert.equal(fs.statSync(f).mode & 0o777, 0o600); J.write(f, { k: 2 }, { mode: 0o600 }); assert.equal(fs.statSync(f).mode & 0o777, 0o600);
}));
test('damaged subpaths, corrections, reviews, definitions: kept aside, told, and written to the project log', () => world((root, told) => {
  const p = make(), pdir = P.dir(p.id);
  const cases = [
    ['subpaths/subpaths.json', () => { assert.equal(SPS.load(pdir).items.length, 0); SPS.save(pdir, SPS.load(pdir)); }],
    ['links/corrections.json', () => { LC.apply(pdir, { action: 'verify', ids: ['LK000001'], reason: 'checked' }); assert.equal(LC.read(pdir).entries.length, 1); }],
    ['validation/reviews.json', () => assert.equal(V.readReviews(pdir).entries.length, 0)],
    ['traveltimes/defs.json', () => assert.deepEqual(ST.readDefs(pdir), {})],
    ['traveltimes/imports.json', () => assert.deepEqual(ST.readImports(pdir), [])],
  ];
  for (const [rel, use] of cases) {
    const f = spoil(pdir, rel), n = told.length; use();
    const a = asides(path.dirname(f)).filter(x => x.startsWith(path.basename(f))); assert.equal(a.length, 1, rel);
    assert.equal(fs.readFileSync(path.join(path.dirname(f), a[0]), 'utf8'), CUT, rel);
    assert.equal(told.length, n + 1, rel); assert.equal(told[n].project, p.id); assert.ok(told[n].message.startsWith(rel), told[n].message);
  }
  const log = P.readLog(p.id).join('\n'); for (const [rel] of cases) assert.ok(log.includes(`${rel} could not be read`), rel);
}));
test('a damaged list of captures: the captures stay in the file that was put aside, the project log says so', () => world((root, told) => {
  const p = make(), pdir = P.dir(p.id); spoil(pdir, 'capture/jobs.json');
  const r = new CaptureRunner({ projects: { ids: () => [p.id], load: P.load, dir: P.dir, log: P.log }, exec: {} });
  assert.deepEqual(r.book(p.id).jobs, []); r.save(p.id);
  assert.equal(asides(path.join(pdir, 'capture')).length, 1); assert.equal(told.length, 1); assert.match(P.readLog(p.id).join('\n'), /capture\/jobs\.json could not be read/);
}));
test('a project whose project.json is damaged is listed with the reason; nothing in its folder changes', () => world(root => {
  const p = make(), other = P.create({ name: 'Fine', bbox: p.bbox, provider: 'mock' }), f = path.join(P.dir(p.id), 'project.json');
  fs.writeFileSync(f, CUT);
  assert.equal(P.load(p.id), null);
  const s = P.summaries(), bad = s.find(x => x.id === p.id); assert.equal(s.length, 2); assert.equal(s.find(x => x.id === other.id).error, undefined);
  assert.equal(bad.unreadable, true); assert.match(bad.error, /is damaged and cannot be read/); assert.ok(bad.error.includes(P.dir(p.id)));
  assert.equal(fs.readFileSync(f, 'utf8'), CUT); assert.deepEqual(asides(P.dir(p.id)), []);
  assert.deepEqual(P.list().filter(x => !x.missing).map(x => x.id), [other.id], 'nothing is captured or opened for it');
}));
test('a project that cannot be opened: the message names the cause', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-need-')), P = require('../../../app/core/lib/projects'), d = path.join(base, 'p1'), f = path.join(d, 'project.json');
  try {
    P.setRoot(base);
    assert.throws(() => P.need('p1'), e => e.message === `The project folder ${d} cannot be reached. Connect its drive, or check whether it was moved or deleted.`);
    fs.mkdirSync(d); assert.throws(() => P.need('p1'), /holds no Argus project: its project\.json is missing/);
    fs.writeFileSync(f, '{"id": "p1", "na'); assert.throws(() => P.need('p1'), /project\.json is damaged and cannot be read\. Restore it from a copy of the project\.$/);
    fs.mkdirSync(path.join(d, 'backups')); assert.throws(() => P.need('p1'), /the folder "backups" beside it holds the version of an earlier Argus\.$/);
    if (process.platform !== 'win32' && process.getuid() !== 0) { fs.chmodSync(f, 0); assert.throws(() => P.need('p1'), /project\.json cannot be read \(EACCES\)/); fs.chmodSync(f, 0o600); }
    fs.writeFileSync(f, '{"id": "p1", "name": "One"}'); assert.equal(P.need('p1').name, 'One');
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
});
test('a disk that is full only when a file is written through to it: the error is reported and the old file stays', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-full-')), f = path.join(base, 'jobs.json'), real = fs.fsyncSync;
  const full = code => { fs.fsyncSync = () => { throw Object.assign(new Error(`${code}: fsync`), { code }); }; };
  try {
    J.write(f, { n: 1 }); full('ENOSPC');
    assert.throws(() => J.write(f, { n: 2 }), { code: 'ENOSPC' });
    assert.deepEqual([J.read(f), fs.readdirSync(base)], [{ n: 1 }, ['jobs.json']], 'the old file stays, no temporary file is left');
    // The readings of a round are written through when the round is over.
    const it = { id: 'SP0001', start: { lat: 19.88, lon: 75.32 }, end: { lat: 19.88, lon: 75.33 } }, t = Date.parse('2026-12-21T09:00:00+05:30');
    const writer = () => new ST.RoundWriter(base, [it], { slot: t, round: t, tz: 'Asia/Kolkata', job: 'C0001', src: 'simulated', profile: 'driving-traffic' });
    assert.throws(writer, { code: 'ENOSPC' }, 'full before the round: known before anything is requested');
    fs.fsyncSync = real; const w = writer(); w.add(it, { status: 'Timeout', tries: 3, req: t, res: t + 900 });
    full('ENOSPC'); assert.throws(() => w.close(), { code: 'ENOSPC' }, 'full during the round');
    // A folder on some network drives cannot be written through; that is no error.
    full('EINVAL'); J.write(f, { n: 3 }); assert.equal(J.read(f).n, 3);
  } finally { fs.fsyncSync = real; fs.rmSync(base, { recursive: true, force: true }); }
});
