'use strict';
// Stored snapshots: PNG integrity, capture-quality checks (completeness, damaged or blank images, extent, zoom, time,
// duplicates, georeferencing, processing), and the review state with its audit trail.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const png = require('../../../app/core/lib/png');
const Q = require('../../../app/modules/snapshots/lib/snapqa');
const P = require('../../../app/core/lib/projects');
const { encodePng } = require('../../support/mock-tiles');

const img = (w, h, v = 200) => encodePng(w, h, Buffer.alloc(w * h * 4, v));

test('png: intact, cut off, damaged, wrong size, not a PNG', () => {
  const good = img(8, 4);
  assert.deepEqual(png.inspect(good), { ok: true, width: 8, height: 4, bitDepth: 8, colorType: 6, errors: [] });
  const cut = png.inspect(good.subarray(0, good.length - 20));
  assert.equal(cut.ok, false);
  assert.match(cut.errors.join(' '), /cut off|end marker/);
  const bad = Buffer.from(good);
  const idat = good.indexOf('IDAT') + 4;             // first byte of the IDAT data
  bad[idat + 2] ^= 0xff;
  assert.match(png.inspect(bad).errors.join(' '), /IDAT chunk is damaged/);
  // A header that promises more rows than the data holds.
  const short = Buffer.from(good);
  short.writeUInt32BE(6, 20);                        // IHDR height 4 -> 6 (CRC fixed below)
  const { crc32 } = require('../../../app/core/lib/zip');
  short.writeUInt32BE(crc32(short.subarray(12, 29)), 29);
  assert.match(png.inspect(short).errors.join(' '), /holds 132 bytes instead of 198/);
  assert.deepEqual(png.inspect(Buffer.from('GIF89a……')).errors, ['not a PNG file']);
  const noEnd = good.subarray(0, good.length - 12);   // drop IEND
  assert.match(png.inspect(noEnd).errors.join(' '), /IEND/);
});

// A snapshot row as P.frames() returns it, at zoom 15 on a 2 × 2 grid.
const GRID = { z: 15, x0: 23300, y0: 14231, nx: 2, ny: 2 };
const geo = require('../../../app/core/lib/geo');
const PROJECT = { zoom: 15, bbox: (() => { const b = geo.gridBounds(GRID); return { s: b.s + 0.001, w: b.w + 0.001, n: b.n - 0.001, e: b.e - 0.001 }; })() };
function row(hhmm, o = {}) {
  const [h, m] = [+hhmm.slice(0, 2), +hhmm.slice(2)];
  return Object.assign({
    date: '2026-12-14', hhmm, key: `2026-12-14 ${hhmm}`, takenAt: new Date(2026, 11, 14, h, m, 20).toISOString(), captureMs: 15000,
    stats: { trafficPx: 1000 }, missing: 0, provider: 'google', zoom: 15, grid: GRID, width: 512, height: 512,
    analysedAt: '2026-12-14T09:00:00Z', matchedAt: '2026-12-14T09:00:00Z',
  }, o);
}
const files = (o = {}) => Object.assign({ original: { name: 'traffic.png', size: 100, mtimeMs: 1 }, derived: [{ name: 'preview.jpg', size: 10 }, { name: 'mask.png', size: 5 }], totalBytes: 115 }, o);
const orig = (sha1, o = {}) => ({ sig: Q.sigOf({ size: 100, mtimeMs: 1 }), sha1, png: Object.assign({ ok: true, width: 512, height: 512, errors: [] }, o) });
function run(rows, o = {}) {
  const ctx = Object.assign({ project: PROJECT, files: {}, orig: {}, obsNet: {}, netFetched: 'NET1', now: Date.parse('2026-12-15T00:00:00Z') }, o);
  rows.forEach((r, i) => {
    if (!(r.key in ctx.files)) ctx.files[r.key] = files();
    if (!(r.key in ctx.orig)) ctx.orig[r.key] = orig('h' + i);
    if (!(r.key in ctx.obsNet)) ctx.obsNet[r.key] = 'NET1';
  });
  return Q.evaluate(rows, ctx);
}
const st = (res, key, id) => { const c = res.results[key].checks.find(x => x.id === id); return c ? c.status : null; };

test('quality checks: a good snapshot passes every check', () => {
  const r = run([row('0900')]);
  assert.equal(r.results['2026-12-14 0900'].status, 'ok');
  assert.deepEqual(r.results['2026-12-14 0900'].checks.map(c => [c.id, c.status]), [['original', 'pass'], ['tiles', 'pass'], ['colours', 'pass'], ['georef', 'pass'], ['extent', 'pass'], ['zoom', 'pass'], ['time', 'pass'], ['duplicate', 'pass'], ['processing', 'pass']]);
  assert.deepEqual(r.summary, { checked: 1, ok: 1, warning: 0, problem: 0, notInspected: 0, byCheck: {} });
});

test('quality checks: incomplete, blank, damaged and repeated captures', () => {
  const rows = [row('0900'), row('0905', { missing: 1 }), row('0910', { missing: 2 }), row('0915', { stats: { trafficPx: 0 } }), row('0920', { stats: { trafficPx: 100 } }),
    row('0925'), row('0930'), row('0935'), row('0940')];
  const k = h => `2026-12-14 ${h}`;
  const r = run(rows, {
    orig: { [k('0925')]: orig('h0'), [k('0930')]: orig('x', { ok: false, errors: ['the IDAT chunk is damaged (checksum mismatch)'] }), [k('0935')]: orig('y', { width: 256 }) },
    files: { [k('0940')]: files({ original: { name: 'traffic.png', missing: true } }) },
  });
  assert.equal(st(r, k('0905'), 'tiles'), 'fail', '1 of 4 tiles is 25% missing, above the 5% limit');
  assert.equal(st(r, k('0910'), 'tiles'), 'fail');
  // On a 20 × 20 grid one missing tile (0.25%) is only a warning.
  const big = run([row('0900', { missing: 1, grid: Object.assign({}, GRID, { nx: 20, ny: 20 }), width: 5120, height: 5120 })], { project: Object.assign({}, PROJECT, { bbox: PROJECT.bbox }) });
  assert.equal(st(big, '2026-12-14 0900', 'tiles'), 'warn');
  assert.equal(st(r, k('0915'), 'colours'), 'fail');
  assert.equal(st(r, k('0920'), 'colours'), 'warn', '10% of the median traffic colour');
  assert.equal(st(r, k('0925'), 'duplicate'), 'fail', 'the same bytes as 09:00');
  assert.equal(st(r, k('0900'), 'duplicate'), 'pass', 'the first of two identical images is not the repeat');
  assert.match(r.results[k('0925')].checks.find(c => c.id === 'duplicate').detail, /14\/12\/2026 09:00/);
  assert.equal(st(r, k('0930'), 'original'), 'fail');
  assert.match(r.results[k('0935')].checks.find(c => c.id === 'original').detail, /256 × 512 px but the snapshot record says 512 × 512/);
  assert.equal(st(r, k('0940'), 'original'), 'fail', 'missing original');
  assert.equal(r.results[k('0910')].status, 'problem');
  assert.equal(r.summary.problem, 7);
  assert.equal(r.summary.warning, 1);
  assert.deepEqual(r.summary.byCheck.duplicate, { label: 'Duplicate', warn: 0, fail: 1 });
});

test('quality checks: extent, zoom, georeferencing, time and processing', () => {
  const k = '2026-12-14 0900';
  const wide = Object.assign({}, PROJECT, { bbox: Object.assign({}, PROJECT.bbox, { n: PROJECT.bbox.n + 0.05 }) });
  assert.equal(st(run([row('0900')], { project: wide }), k, 'extent'), 'fail', 'the study area grew after the capture');
  assert.equal(st(run([row('0900')], { project: Object.assign({}, PROJECT, { zoom: 16 }) }), k, 'zoom'), 'warn');
  assert.equal(st(run([row('0900', { width: 500 })]), k, 'georef'), 'fail');
  assert.equal(st(run([row('0900', { grid: null })]), k, 'georef'), 'fail');
  assert.equal(st(run([row('0900', { takenAt: new Date(2026, 11, 14, 9, 12).toISOString() })]), k, 'time'), 'warn', '12 min after the slot');
  assert.equal(st(run([row('0900', { takenAt: '2027-01-01T00:00:00Z' })]), k, 'time'), 'fail', 'in the future');
  assert.equal(st(run([row('0900', { captureMs: 9 * 60000 })]), k, 'time'), 'warn');
  // The label is read in the time zone of the project, whatever the clock of this computer says.
  for (const [tz, utc] of [['Asia/Kolkata', '03:30:20'], ['America/New_York', '14:00:20'], ['Pacific/Auckland', null]]) {
    const at = utc ? `2026-12-14T${utc}.000Z` : '2026-12-13T20:00:20.000Z', q = run([row('0900', { takenAt: at })], { project: Object.assign({ timezone: tz }, PROJECT) }).results[k].checks.find(c => c.id === 'time');
    assert.equal(q.status, 'pass', `${tz}: ${q.detail}`); assert.match(q.detail, /^Taken 14\/12\/2026 09:00/);
  }
  const old = run([row('0900', { takenAt: '2026-12-14T07:00:20.000Z' })], { project: Object.assign({ timezone: 'Asia/Kolkata' }, PROJECT) }).results[k].checks.find(c => c.id === 'time');
  assert.equal(old.status, 'warn', 'filed by the clock of a computer in another time zone'); assert.match(old.detail, /Filed under 09:00 but taken at 12:30 \(3 h 30 min later\)/);
  assert.equal(st(run([row('0900', { analysedAt: null })]), k, 'processing'), 'fail');
  assert.equal(st(run([row('0900')], { obsNet: { [k]: 'NET0' } }), k, 'processing'), 'warn', 'matched to an older network');
  assert.equal(st(run([row('0900')], { obsNet: { [k]: null } }), k, 'processing'), 'warn', 'not matched');
  assert.equal(st(run([row('0900')], { netFetched: null, obsNet: { [k]: null } }), k, 'processing'), 'pass', 'no network: nothing to match');
  assert.equal(st(run([row('0900')], { files: { [k]: files({ derived: [] }) } }), k, 'processing'), 'warn', 'derived files missing');
  // Not inspected yet: the original is "not checked", not passed.
  const n = run([row('0900')], { orig: { [k]: { sig: 'old', sha1: 'a', png: { ok: true } } } });
  assert.equal(st(n, k, 'original'), 'info');
  assert.equal(st(n, k, 'duplicate'), null, 'no duplicate verdict without a hash');
  assert.equal(n.summary.notInspected, 1);
  assert.equal(st(run([row('0900', { simulated: true })]), k, 'simulated'), 'info');
});

test('files: the original is told apart from derived files; inspection reads and hashes it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-snap-'));
  fs.writeFileSync(path.join(dir, 'traffic.png'), img(4, 4));
  fs.writeFileSync(path.join(dir, 'preview.jpg'), 'x');
  fs.writeFileSync(path.join(dir, 'frame.json'), '{}');
  const ft = Q.fileTable(dir, 'google');
  assert.equal(ft.original.name, 'traffic.png');
  assert.deepEqual(ft.derived.map(d => d.name), ['frame.json', 'preview.jpg']);
  assert.equal(Q.originalName('tomtom'), 'overlay.png', 'overlay providers: the transparent traffic tiles are the original');
  const t2 = Q.fileTable(dir, 'tomtom');
  assert.ok(t2.original.missing && t2.derived.some(d => d.name === 'traffic.png'), 'the composite counts as derived');
  assert.equal(ft.shown, null); fs.writeFileSync(path.join(dir, 'view.bin'), Buffer.alloc(7)); const t3 = Q.fileTable(dir, 'google');
  assert.deepEqual([t3.shown, t3.derived.length, t3.totalBytes - ft.totalBytes], [{ name: 'view.bin', size: 7 }, 2, 7], 'the tiles for display come from the provider: not derived, but they need space');
  const o = Q.inspectOriginal(path.join(dir, 'traffic.png'));
  assert.equal(o.png.ok, true);
  assert.match(o.sha1, /^[0-9a-f]{40}$/);
  assert.equal(Q.inspectOriginal(path.join(dir, 'none.png')).png.ok, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('review: invalid snapshots leave the analysis, every change is audited, nothing is deleted', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-qa-'));
  P.setRoot(root);
  const id = 'qa-test';
  fs.mkdirSync(path.join(root, id), { recursive: true });
  fs.writeFileSync(path.join(root, id, 'project.json'), JSON.stringify({ id, name: 'QA', bbox: PROJECT.bbox, zoom: 15, provider: 'google', schemaVersion: 2 }));
  for (const hhmm of ['0900', '0905']) {
    const fdir = path.join(root, id, 'frames', '2026-12-14', hhmm);
    fs.mkdirSync(fdir, { recursive: true });
    fs.writeFileSync(path.join(fdir, 'frame.json'), JSON.stringify({ date: '2026-12-14', hhmm, takenAt: '2026-12-14T03:30:00Z', stats: { trafficPx: 10 }, zoom: 15 }));
  }
  const k = '2026-12-14 0905';
  P.setQa(id, [k, 'bad key'], 'invalid', 'blank render', { by: 'tester' });
  const fr = P.frames(id);
  assert.deepEqual(fr.map(f => [f.key, f.review, f.excluded, f.reason]), [['2026-12-14 0900', null, false, ''], [k, 'invalid', true, 'blank render']]);
  assert.deepEqual(P.analysisFrames(id).map(f => f.hhmm), ['0900']);
  P.setQa(id, [k], 'invalid', 'again');                       // no change: no new entry
  P.setQa(id, [k], 'valid', '', { by: 'tester' });
  P.setQa(id, [k], 'clear');
  const a = P.qaAudit(id).entries;
  assert.deepEqual(a.map(e => [e.seq, e.action, e.keys.join(), e.detail.from[k]]), [[1, 'invalid', k, 'clear'], [2, 'valid', k, 'invalid'], [3, 'clear', k, 'valid']]);
  assert.equal(a[0].reason, 'blank render');
  assert.equal(a[0].by, 'tester');
  assert.ok(fs.existsSync(path.join(root, id, 'frames', '2026-12-14', '0905', 'frame.json')), 'marking invalid deletes nothing');
  assert.throws(() => P.setQa(id, [k], 'deleted'), /Unknown snapshot state/);
  fs.rmSync(root, { recursive: true, force: true });
});
