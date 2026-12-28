'use strict';
// ZIP64 archives (more than 65 535 entries), the on-disk reader used by project import, entry-name safety,
// and the ward store (IDs, attributes, combined boundary, history).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ZipWriter, ZipFile, readZip, safeName } = require('../../../app/core/lib/zip');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'argus-z64-'));

test('ZIP64: an archive with more than 65 535 entries round-trips (memory and disk readers)', () => {
  const dir = tmp();
  const file = path.join(dir, 'many.zip');
  const w = new ZipWriter(file);
  const N = 66000;
  for (let i = 0; i < N; i++) w.add(`f/${i}.txt`, String(i), { compress: false });
  w.finish();
  const buf = fs.readFileSync(file);
  // The ZIP64 end-of-central-directory record and locator are present.
  assert.ok(buf.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])), 'ZIP64 EOCD record');
  assert.ok(buf.includes(Buffer.from([0x50, 0x4b, 0x06, 0x07])), 'ZIP64 locator');
  const files = readZip(buf);
  assert.equal(files.size, N);
  assert.equal(files.get('f/65999.txt').toString(), '65999');
  const z = new ZipFile(file);
  assert.equal(z.entries.length, N);
  const e = z.entries.find(x => x.name === 'f/65536.txt');
  assert.equal(z.readEntry(e).toString(), '65536');
  z.close();
  // The system unzip agrees, when it is installed.
  const r = require('child_process').spawnSync('unzip', ['-l', file], { encoding: 'utf8' });
  if (!r.error) assert.match(r.stdout, /66000 files/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ZipFile.extractTo checks the CRC and leaves no file behind when an entry is corrupt', () => {
  const dir = tmp();
  const file = path.join(dir, 'a.zip');
  const big = Buffer.alloc(200000, 7);
  const w = new ZipWriter(file);
  w.add('ok.txt', 'hello '.repeat(100));
  w.add('raw.bin', big, { compress: false });
  w.finish();
  const z = new ZipFile(file);
  const out = path.join(dir, 'x', 'ok.txt');
  z.extractTo(z.entries[0], out);
  assert.equal(fs.readFileSync(out, 'utf8'), 'hello '.repeat(100));
  z.close();
  // Flip a byte inside the stored entry's data.
  const b = fs.readFileSync(file);
  const at = b.indexOf(Buffer.from('raw.bin')) + 'raw.bin'.length + 1000;
  b[at] ^= 0xff;
  fs.writeFileSync(file, b);
  const z2 = new ZipFile(file);
  const bad = path.join(dir, 'x', 'raw.bin');
  assert.throws(() => z2.extractTo(z2.entries[1], bad), /CRC/);
  assert.equal(fs.existsSync(bad), false);
  z2.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('safeName refuses entries that would escape the destination folder', () => {
  assert.equal(safeName('frames/2026-12-16/0815/frame.json'), 'frames/2026-12-16/0815/frame.json');
  assert.equal(safeName('../evil.txt'), null);
  assert.equal(safeName('a/../../evil.txt'), null);
  assert.equal(safeName('/etc/passwd'), null);
  assert.equal(safeName('C:/Windows/x.dll'), null);
  assert.equal(safeName('..\\evil.txt'), null);
});

test('wards: IDs follow ward numbers, attributes are kept, the union is one boundary, history is archived', () => {
  const root = tmp();
  const P = require('../../../app/core/lib/projects');
  const wards = require('../../../app/modules/wards/lib/wards');
  P.setRoot(root);
  const sq = (i, n, extra) => ({ index: i, name: `Ward ${n}`, number: n, props: Object.assign({ ward_no: n, zone: 'A', nested: { a: 1 } }, extra), geometry: { type: 'Polygon', coordinates: [[[75.3 + i * 0.01, 19.86], [75.31 + i * 0.01, 19.86], [75.31 + i * 0.01, 19.87], [75.3 + i * 0.01, 19.87], [75.3 + i * 0.01, 19.86]]] } });
  const p = P.create({ name: 'Ward test', bbox: { s: 19.85, w: 75.29, n: 19.88, e: 75.35 } });
  const b = wards.save(p.id, [sq(0, 12), sq(1, 7), sq(2, 30)], { file: 'w.kml', format: 'KML' });
  assert.deepEqual(b.features.map(f => f.id), ['W012', 'W007', 'W030']);
  assert.equal(b.meta.idScheme, 'ward-number');
  assert.equal(b.combined.method, 'dissolve');
  assert.equal(b.combined.parts, 1);
  const w = wards.load(p.id);
  assert.equal(w.features.length, 3);
  assert.equal(w.features[1].properties.attrs.zone, 'A');
  assert.equal(w.features[1].properties.attrs.nested, '{"a":1}');
  assert.equal(w.meta.source.file, 'w.kml');
  // Duplicate numbers: IDs fall back to the order in the file.
  const b2 = wards.save(p.id, [sq(0, 5), sq(1, 5)], { file: 'dup.geojson' });
  assert.deepEqual(b2.features.map(f => f.id), ['W001', 'W002']);
  assert.equal(b2.meta.idScheme, 'file-order');
  const h = wards.history(p.id);
  assert.equal(h.length, 1, 'the first ward set was archived, not deleted');
  assert.equal(h[0].count, 3);
  // Re-importing an Argus wards file unwraps the original attributes.
  const re = wards.build([{ name: 'Ward 12', number: 12, props: { ward_id: 'W012', attrs: { zone: 'A', ward_no: 12 } }, geometry: sq(0, 12).geometry }, { name: 'Ward 7', number: 7, props: { ward_id: 'W007', attrs: { zone: 'B' } }, geometry: sq(1, 7).geometry }]);
  assert.deepEqual(re.features[0].properties.attrs, { zone: 'A', ward_no: 12 });
  fs.rmSync(root, { recursive: true, force: true });
});

test('projects: rename keeps the id, summaries count snapshots from folders, external folders are listed', () => {
  const root = tmp(), other = tmp();
  const P = require('../../../app/core/lib/projects');
  P.setRoot(root);
  P.setExternal({});
  const p = P.create({ name: 'Pune CBD', bbox: { s: 18.5, w: 73.8, n: 18.53, e: 73.86 }, timezone: 'Asia/Kolkata' });
  assert.equal(p.timezone, 'Asia/Kolkata');
  for (const t of ['0800', '0815']) fs.mkdirSync(path.join(root, p.id, 'frames', '2026-12-16', t), { recursive: true });
  const r = P.rename(p.id, '  Pune central  ');
  assert.equal(r.id, p.id);
  assert.equal(P.load(p.id).name, 'Pune central');
  assert.throws(() => P.rename(p.id, '   '), /empty/);
  // A project in another folder.
  fs.mkdirSync(path.join(other, 'far'), { recursive: true });
  fs.writeFileSync(path.join(other, 'far', 'project.json'), JSON.stringify({ id: 'far', name: 'Far away', bbox: { s: 1, w: 1, n: 1.01, e: 1.01 } }));
  assert.ok(P.isProjectFolder(path.join(other, 'far')));
  P.setExternal({ far: path.join(other, 'far'), gone: path.join(other, 'missing') });
  const s = P.summaries();
  const byId = Object.fromEntries(s.map(x => [x.id, x]));
  assert.equal(byId[p.id].snapshots, 2);
  assert.deepEqual(byId[p.id].lastSnapshot, { date: '2026-12-16', hhmm: '0815' });
  assert.equal(byId.far.external, path.join(other, 'far'));
  assert.equal(byId.gone.missing, true);
  assert.equal(P.freeId('far'), 'far-2', 'ids of external projects are not reused');
  P.setExternal({});
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(other, { recursive: true, force: true });
});

test('project archive import: complete archives, packages, unsafe entries and non-project archives', async () => {
  const root = tmp(), dir = tmp();
  const P = require('../../../app/core/lib/projects');
  const { importArchive } = require('../../../app/core/lib/projectio');
  P.setRoot(root);
  P.setExternal({});
  const pj = { id: 'chh', name: 'Chh. Sambhajinagar', bbox: { s: 19.85, w: 75.3, n: 19.89, e: 75.35 }, schedule: { intervalMin: 15, start: '08:00', end: '20:00', enabled: true } };
  // Complete archive (project/ folder with snapshots).
  const full = path.join(dir, 'full.zip');
  let w = new ZipWriter(full);
  w.add('README.txt', 'x');
  w.add('project/project.json', JSON.stringify(pj));
  w.add('project/frames/2026-12-16/0815/frame.json', '{"t":1}');
  w.add('project/frames/2026-12-16/0830.partial/frame.json', '{}');
  w.add('project/capture.lock', '1');
  w.add('project/../evil.txt', 'no');
  w.finish();
  const r = await importArchive(full);
  assert.equal(r.id, 'chh');
  assert.equal(r.package, false);
  assert.ok(fs.existsSync(path.join(root, 'chh', 'frames', '2026-12-16', '0815', 'frame.json')));
  assert.equal(fs.existsSync(path.join(root, 'chh', 'frames', '2026-12-16', '0830.partial')), false, 'partial frames are not imported');
  assert.equal(fs.existsSync(path.join(root, 'chh', 'capture.lock')), false);
  assert.equal(fs.existsSync(path.join(root, 'evil.txt')), false, 'no file outside the project folder');
  const p = P.load('chh');
  assert.equal(p.schedule.enabled, false, 'an imported schedule does not start capturing by itself');
  assert.equal(p.importedFrom.file, 'full.zip');
  // Importing the same archive again gets a new id; nothing is overwritten.
  const r2 = await importArchive(full);
  assert.equal(r2.id, 'chh-2');
  // A project package (export without raw snapshots): only project data is taken.
  const pkg = path.join(dir, 'pkg.zip');
  w = new ZipWriter(pkg);
  w.add('metadata.json', '{}');
  w.add('project.json', JSON.stringify(Object.assign({}, pj, { id: 'pkg', name: 'Package' })));
  w.add('report.xlsx', 'not project data');
  w.add('csv/frames.csv', 'a,b');
  w.add('context/network.json', '{"version":1}');
  w.finish();
  const r3 = await importArchive(pkg);
  assert.equal(r3.package, true);
  assert.ok(fs.existsSync(path.join(root, r3.id, 'context', 'network.json')));
  assert.equal(fs.existsSync(path.join(root, r3.id, 'report.xlsx')), false);
  assert.equal(fs.existsSync(path.join(root, r3.id, 'csv')), false);
  // Not a project.
  const other = path.join(dir, 'other.zip');
  w = new ZipWriter(other); w.add('hello.txt', 'hi'); w.finish();
  await assert.rejects(importArchive(other), /does not contain an Argus project/);
  assert.equal(fs.existsSync(path.join(root, '.importing')) ? fs.readdirSync(path.join(root, '.importing')).length : 0, 0, 'no staging folders left behind');
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(dir, { recursive: true, force: true });
});
