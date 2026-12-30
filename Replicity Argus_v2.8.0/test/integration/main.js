'use strict';
// Integration tests in a real Electron main process (nativeImage, net.fetch and safeStorage are the
// platform's own). Traffic comes from the simulated tile server over real OSM roads.
//   node scripts/run-electron.js test/integration/main.js            # tests (offline)
//   node scripts/run-electron.js test/integration/main.js --online   # also fetch ESA WorldCover live
//   node scripts/run-electron.js test/integration/main.js --samples  # build the sample exports in samples/
// Writes a JSON report next to the work folder and exits 0 when every test passes.
const { app, nativeImage, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const { spawnSync, spawn } = require('child_process');
const assert = require('assert/strict');

const ROOT = path.join(__dirname, '..', '..');
const APP = path.join(ROOT, 'app');
const V01 = path.join(ROOT, 'Replicity-Argus-0.1-Windows-x64', 'Replicity Argus', 'resources', 'app');
const FIXTURE = path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz');
const SAMPLES = process.argv.includes('--samples');
const ONLINE = process.argv.includes('--online') || SAMPLES;
const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-it-'));
fs.mkdirSync(WORK, { recursive: true });
app.setPath('userData', path.join(WORK, 'userData'));
// Tests open and close hidden windows (report PDF); the harness ends with app.exit(), not when windows close.
app.on('window-all-closed', () => {});
// The suite ends only through app.exit() below, which skips 'will-quit'. Any other quit means tests were skipped:
// fail loudly instead of exiting 0 with a partial run.
app.on('will-quit', e => { e.preventDefault(); console.error('FAIL the app quit before every test had run'); app.exit(2); });
process.env.ARGUS_RETRY_MS = '1500';

const results = [];
// ARGUS_IT_ONLY=<regular expression>: runs only the tests with a matching name, while working on one of them. Later tests
// use the projects of earlier ones, so name those too. The full run (without it) is what counts.
const ONLY = process.env.ARGUS_IT_ONLY ? new RegExp(process.env.ARGUS_IT_ONLY, 'i') : null;
async function test(name, fn) {
  const t0 = Date.now();
  if (ONLY && !ONLY.test(name)) { console.log(`skip ${name} (not selected)`); return; }
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log(`ok   ${name} (${Date.now() - t0} ms)`); }
  catch (e) { results.push({ name, ok: false, ms: Date.now() - t0, error: e.stack }); console.log(`FAIL ${name}\n     ${String(e.stack).split('\n').slice(0, 4).join('\n     ')}`); }
}
const local = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0);
// An irregular study area (a pentagon with a notch) inside the fixture's OSM extent.
const POLY = { type: 'Polygon', coordinates: [[[75.312, 19.861], [75.346, 19.859], [75.349, 19.884], [75.331, 19.876], [75.315, 19.885], [75.312, 19.861]]] };
const BBOX = { s: 19.855, w: 75.305, n: 19.890, e: 75.355 };

app.whenReady().then(async () => {
  const mocks = require('../support/mock-tiles');
  const network = mocks.loadNetwork(FIXTURE);
  const mock = await mocks.start({ network });
  process.env.ARGUS_MOCK_TILES = mock.url;
  const P = require(path.join(APP, 'core', 'lib', 'projects'));
  const capture = require(path.join(APP, 'modules', 'trafficmap', 'lib', 'capture'));
  const ctxm = require(path.join(APP, 'modules', 'roads', 'lib', 'context'));
  const analysis = require(path.join(APP, 'modules', 'hotspots', 'lib', 'analysis'));
  const aoi = require(path.join(APP, 'core', 'lib', 'aoi'));
  const geo = require(path.join(APP, 'core', 'lib', 'geo'));
  const img = require(path.join(APP, 'core', 'lib', 'imaging'));
  const platform = require(path.join(APP, 'core', 'lib', 'platform'));
  const secrets = require(path.join(APP, 'core', 'lib', 'secrets'));
  const exporter = require(path.join(APP, 'modules', 'exports', 'lib'));
  const dataset = require(path.join(APP, 'modules', 'exports', 'lib', 'dataset'));
  const G = require(path.join(APP, 'core', 'lib', 'geojson'));
  const { readZip } = require(path.join(APP, 'core', 'lib', 'zip'));
  const { importBoundary } = require(path.join(APP, 'core', 'lib', 'boundary-import'));
  P.setRoot(path.join(WORK, 'projects'));
  const putContext = id => { const d = path.join(P.dir(id), 'context'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'network.json'), JSON.stringify(network)); };
  const shot = async (p, when, o) => (await capture.captureFrame(P.load(p.id), Object.assign({ slot: when, takenAt: when }, o))).frame;
  // What a module gets from the program and from other modules.
  const { context } = require('../support/source'), analytics = require(path.join(APP, 'core', 'lib', 'analytics')), render = require(path.join(APP, 'modules', 'trafficmap', 'lib', 'render'));
  const services = { trafficmap: { ensureBase: capture.ensureBase, analyse: capture.analyseFrameFiles, crop: render.crop }, roads: { match: (p, d, h) => ctxm.matchStoredFrame(p, d, h) } };
  console.log(`Argus integration tests · Electron ${process.versions.electron} · ${platform.describe().os} · work dir ${WORK}`);

  let A, B;
  capture.setDetail(() => 'off');   // the display tiles have their own test
  await test('polygon study area masks analysis to the boundary', async () => {
    A = P.create({ name: 'Masked polygon', bbox: BBOX, provider: 'mock', zoom: 15, studyArea: { kind: 'polygon', geometry: aoi.orient(POLY), source: 'test', mask: true } });
    B = P.create({ name: 'Unmasked legacy', bbox: aoi.bbox(POLY), provider: 'mock', zoom: 15 });
    delete B.studyArea; P.save(B); // v0.1-style project: bbox only, no mask
    assert.deepEqual(P.load(A.id).bbox, Object.fromEntries(Object.entries(aoi.bbox(aoi.orient(POLY))).map(([k, v]) => [k, +v.toFixed(6)])), 'bbox follows the polygon');
    const fa = await shot(A, local(2026, 12, 14, 9, 30));
    const fb = await shot(B, local(2026, 12, 14, 9, 30));
    assert.equal(fa.aoi.masked, true);
    assert.equal(fb.aoi.masked, false);
    assert.ok(fa.stats.trafficPx > 1000, 'traffic seen inside');
    assert.ok(fb.stats.trafficPx > fa.stats.trafficPx * 1.15, `unmasked sees more (${fb.stats.trafficPx} vs ${fa.stats.trafficPx})`);
    // Every congested mask pixel lies inside the polygon (checked at the pixel centre, 3 px tolerance at the edge).
    const im = nativeImage.createFromPath(path.join(P.framePath(A.id, fa.date, fa.hhmm), 'mask.png'));
    const { width, height } = im.getSize();
    const mask = img.bgraToMask(im.toBitmap(), width, height);
    const prep = aoi.prepare(aoi.orient(POLY));
    let outside = 0, on = 0;
    for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
      if (!mask[y * width + x]) continue;
      on++;
      const ll = geo.pxToLatLon(fa.grid, x * 2 + 1, y * 2 + 1);
      if (!prep.contains(ll.lon, ll.lat)) {
        const near = [[-3, 0], [3, 0], [0, -3], [0, 3]].some(([dx, dy]) => { const q = geo.pxToLatLon(fa.grid, x * 2 + 1 + dx, y * 2 + 1 + dy); return prep.contains(q.lon, q.lat); });
        if (!near) outside++;
      }
    }
    assert.ok(on > 500, 'mask has traffic');
    assert.equal(outside, 0, `${outside} mask pixels outside the boundary`);
  });

  await test('a snapshot also holds the map as the service draws it at every zoom, and the figures do not depend on it', async () => {
    const LIB = path.join(APP, 'modules', 'trafficmap', 'lib'), view = require(path.join(LIB, 'view')), PNG = require(path.join(LIB, 'png')), LV = require(path.join(LIB, 'maplevels'));
    const p = P.load(A.id), when = local(2026, 12, 13, 18, 30), without = P.frame(A.id, '2026-12-14', '0930'), get = async u => Buffer.from(await (await fetch(mock.url + u)).arrayBuffer());
    assert.equal(without.view, undefined, 'captured above without display tiles');
    capture.setDetail(() => 'map0');
    mock.state.viewRequests = 0;
    const f = await shot(A, when), fdir = P.framePath(A.id, f.date, f.hhmm), n = LV.count(LV.plan(f.grid, p.bbox)), same = await capture.captureFrame(p, { slot: local(2026, 12, 14, 9, 30), takenAt: local(2026, 12, 14, 9, 30) });
    assert.deepEqual(f.view.levels, LV.plan(f.grid, p.bbox)); assert.equal(f.view.missing, 0); assert.deepEqual(f.view.area, p.bbox); assert.equal(f.view.bytes, fs.statSync(path.join(fdir, 'view.bin')).size);
    assert.equal(mock.state.viewRequests, 3 * n, 'base map once, traffic for each snapshot');
    for (const k of ['stats', 'spots', 'grid', 'width', 'height']) assert.deepEqual(same.frame[k], without[k], `${k} as without display tiles`);
    // What is drawn is, pixel by pixel, what the service sends for this level.
    const colours = async (under, over) => { const a = await PNG.decode(under), d = over && await PNG.decode(over); return a.idx.reduce((out, i, k) => { const c = d ? d.colours[d.idx[k]] : 0; out[k] = c & 255 ? c : a.colours[i]; return out; }, new Uint32Array(a.idx.length)); };
    for (const l of f.view.levels) {
      const at = { x0: l.x0 + (l.nx >> 1), y0: l.y0 + (l.ny >> 1), x1: l.x0 + (l.nx >> 1), y1: l.y0 + (l.ny >> 1) }, a = await view.read(path.join(P.dir(A.id), 'base', 'view', f.view.gen + '.bin'), l.z, at), d = await view.read(path.join(fdir, 'view.bin'), l.z, at);
      assert.deepEqual(await colours(a.data, d.data.length ? d.data : null), await colours(await get(`/traffic/${l.z}/${at.x0}/${at.y0}.png?t=${encodeURIComponent(when.toISOString())}&scale=2`)), `level ${l.z}`);
    }
    // The analysed picture is stored without a change, and the small picture shows the map as drawn for its size.
    const im = nativeImage.createFromPath(path.join(fdir, 'traffic.png')), bmp = im.toBitmap(), g = f.grid; assert.deepEqual(im.getSize(), { width: g.nx * 256, height: g.ny * 256 });
    const t0 = nativeImage.createFromBuffer(await get(`/traffic/${g.z}/${g.x0 + 1}/${g.y0 + 1}.png?t=${encodeURIComponent(when.toISOString())}`)).toBitmap(); for (let y = 0; y < 256; y += 5) for (let x = 0; x < 256; x += 3) assert.equal(bmp.readUInt32LE(((y + 256) * g.nx * 256 + x + 256) * 4), t0.readUInt32LE((y * 256 + x) * 4));
    const small = nativeImage.createFromPath(path.join(fdir, 'preview.jpg')), s = small.getSize(), tiles = await view.fetchAll(f.view.levels, (z, x, y) => get(`/traffic/${z}/${x}/${y}.png?t=${encodeURIComponent(when.toISOString())}&scale=2`)), far = pic => { const q = nativeImage.createFromBitmap(pic.buf, { width: pic.width, height: pic.height }).resize({ width: s.width, height: s.height, quality: 'best' }).toBitmap(), r = small.toBitmap(); let e = 0; for (let i = 0; i < q.length; i += 4) e += Math.abs(q[i] - r[i]) + Math.abs(q[i + 1] - r[i + 1]) + Math.abs(q[i + 2] - r[i + 2]); return e / (q.length / 4 * 3); };
    const own = far(await view.picture(g, f.view.levels, tiles, s.width)), shrunk = far({ buf: bmp, width: g.nx * 256, height: g.ny * 256 });   // what remains in the first is the loss of JPEG
    assert.ok(own < 6 && shrunk > own * 3, `the map as drawn for this size, not the analysed picture made smaller (${own.toFixed(2)}, ${shrunk.toFixed(2)})`);
    // Analysed again: the small picture and the display tiles stay.
    const before = fs.readFileSync(path.join(fdir, 'preview.jpg')), again = capture.analyseFrameFiles(p, fdir, await capture.ensureBase(p, f.grid), P.frame(A.id, f.date, f.hhmm)).frame; assert.deepEqual(again.view, f.view); assert.ok(before.equals(fs.readFileSync(path.join(fdir, 'preview.jpg')))); assert.deepEqual(again.stats, f.stats);
    // The source refuses the display tiles: the snapshot is stored all the same, and shown from the analysed picture.
    mock.state.failView = true; mock.state.viewRequests = 0;
    const bare = await shot(A, local(2026, 12, 13, 19, 30)), bdir = P.framePath(A.id, bare.date, bare.hhmm); mock.state.failView = false;
    assert.equal(bare.view, undefined); assert.ok(bare.spots.length > 0 && fs.existsSync(path.join(bdir, 'preview.jpg')) && !fs.existsSync(path.join(bdir, 'view.bin'))); assert.ok(mock.state.viewRequests < 60, `${mock.state.viewRequests} requests to a source that refuses`);
    // It is left alone for an hour then, also when it would answer again; the analysed tiles are asked for as before.
    mock.state.viewRequests = 0; const rested = await shot(A, local(2026, 12, 13, 19, 40)); assert.equal(rested.view, undefined); assert.equal(rested.missingTiles, 0); assert.equal(mock.state.viewRequests, 0); capture.viewRest.clear();
    // A round that has to make room for another one: no display tiles. With enough time they are back.
    const hurry = await shot(A, local(2026, 12, 13, 19, 50), { room: 8500 }); assert.equal(hurry.view, undefined); assert.equal(mock.state.viewRequests, 0); assert.equal((await shot(A, local(2026, 12, 13, 20, 0), { room: 60000 })).view.missing, 0);
    capture.setDetail(() => 'off');
    fs.rmSync(path.join(P.dir(A.id), 'frames', '2026-12-13'), { recursive: true });
    console.log(`     ${n} display tiles over ${f.view.levels.length} levels, ${(f.view.bytes / 1024).toFixed(0)} KB, traffic.png ${(fs.statSync(path.join(P.framePath(A.id, '2026-12-14', '0930'), 'traffic.png')).size / 1024).toFixed(0)} KB`);
  });

  await test('frames are written atomically; interrupted captures are recovered', async () => {
    const d = path.join(P.dir(A.id), 'frames', '2026-12-14');
    assert.ok(!fs.readdirSync(d).some(n => n.includes('.partial')), 'no partial folder left behind');
    const part = path.join(d, '0945.partial');
    fs.mkdirSync(part, { recursive: true });
    fs.writeFileSync(path.join(part, 'frame.json'), '{"date":"2026-12-14","hhmm":"0945"}');
    const old = new Date(Date.now() - 600000); fs.utimesSync(part, old, old);
    assert.ok(!P.frames(A.id).some(f => f.hhmm === '0945' || /partial/.test(f.hhmm)), 'partial snapshot not listed');
    const rec = P.recoverPartials(A.id);
    assert.deepEqual(rec, ['2026-12-14 0945']);
    assert.ok(!fs.existsSync(part));
    // A replaced snapshot whose rename was interrupted is restored.
    const f0 = P.frames(A.id)[0];
    const fdir = P.framePath(A.id, f0.date, f0.hhmm), bak = `${fdir}.old-123`;
    fs.renameSync(fdir, bak); fs.utimesSync(bak, old, old);
    P.recoverPartials(A.id);
    assert.ok(fs.existsSync(path.join(fdir, 'frame.json')), 'snapshot restored from .old');
  });

  await test('two days of scheduled-slot captures over real OSM roads are matched', async () => {
    putContext(A.id); putContext(B.id);
    for (const day of [14, 15]) for (let h = 7; h <= 21; h++) if (!(day === 14 && h === 9)) await shot(A, local(2026, 12, day, h, 30));
    const p = P.load(A.id);
    for (const f of P.frames(A.id)) ctxm.matchStoredFrame(p, f.date, f.hhmm);
    const frames = P.frames(A.id);
    assert.equal(frames.length, 30);
    const peak = frames.find(f => f.date === '2026-12-14' && f.hhmm === '1830');
    const night = frames.find(f => f.date === '2026-12-14' && f.hhmm === '0730');
    assert.ok(peak.links.congKm > 2, `PM peak congested km ${peak.links.congKm}`);
    assert.ok(peak.links.congKm > night.links.congKm * 3, 'peak much worse than 07:30');
    const fr = P.frame(A.id, peak.date, peak.hhmm);
    assert.ok(fr.links.length > 10 && fr.spots.every(s => s.label), 'links and labelled spots');
  });

  await test('export dataset reproduces the Hotspots screen exactly', async () => {
    const h = analysis.hotspots(A.id, {});
    const d = dataset.build(A.id, {});
    assert.ok(h.corridors.length > 5);
    const top = h.corridors.slice(0, 40);
    for (const c of top) {
      const e = d.corridors.find(x => x.name === c.name);
      assert.ok(e, 'corridor present: ' + c.name);
      assert.equal(e.kmh, +c.kmh.toFixed(2), c.name + ' km·h');
      assert.equal(e.recurrence, c.recurrence, c.name + ' recurrence');
      assert.equal(e.peakDate, c.peak.date); assert.equal(e.peakTime.replace(':', ''), c.peak.hhmm);
    }
    for (const j of h.junctions) {
      const e = d.junctions.find(x => x.id === j.id);
      assert.ok(e && e.framesCongested === j.frames, 'junction ' + j.label);
    }
    assert.equal(d.frames.length, 30);
    assert.ok(d.hotspots.length > 0 && d.hotspots[0].frequency > 0);
    assert.ok(d.roadSegments.length > 20 && d.recurring.length > 0);
    assert.equal(d.meta.simulated, true, 'mock snapshots are flagged as simulated');
    assert.equal(d.frames[0].utcOffset, (() => { const o = -new Date(2026, 11, 14, 7, 30).getTimezoneOffset(); return `${o >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(o) / 60)).padStart(2, '0')}:${String(Math.abs(o) % 60).padStart(2, '0')}`; })());
    assert.ok(d.composition && d.composition.landuse.length && d.composition.roads.length, 'study-area composition');
  });

  await test('links and wards: worker analysis over matched snapshots, corrections, missing observations', async () => {
    const analytics = require(path.join(APP, 'core', 'lib', 'analytics'));
    const wardsm = require(path.join(APP, 'modules', 'wards', 'lib', 'wards'));
    const LC = require(path.join(APP, 'modules', 'links', 'lib', 'linkcorrections'));
    const obsf = require(path.join(APP, 'core', 'lib', 'obs'));
    const fc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'wards-sample.geojson'), 'utf8'));
    const cands = fc.features.filter(f => f.geometry && /Polygon/.test(f.geometry.type) && f.properties.ward_no && !/crossed/.test(f.properties.name)).map((f, i) => ({ index: i, name: f.properties.name, number: f.properties.ward_no, props: f.properties, geometry: f.geometry }));
    wardsm.save(A.id, cands, { file: 'wards-sample.geojson', format: 'GeoJSON' });
    const p = P.load(A.id);
    const sa = aoi.studyAreaOf(p);
    const args = extra => Object.assign({ pdir: P.dir(A.id), project: { id: p.id, bbox: p.bbox, studyArea: p.studyArea }, wards: wardsm.load(A.id), masked: !!(sa && sa.mask) }, extra);
    const all = P.analysisFrames(A.id).map(f => ({ date: f.date, hhmm: f.hhmm }));
    const t0 = Date.now();
    const r = await analytics.call('links/analyse', args({ frames: all, intervalMin: 60 }));
    const ms = Date.now() - t0;
    assert.equal(r.totals.used, 30); assert.equal(r.totals.missingObs, 0); assert.equal(r.totals.staleObs, 0);
    assert.ok(r.network.totals.links > 10000, 'links derived from the real network');
    assert.equal(r.wards.length, 6);
    const active = r.wards.filter(w => w.valid > 0);
    assert.ok(active.length >= 3, 'wards inside the study area are analysed');
    for (const w of active) {
      assert.ok(w.analysedKm > 0 && w.analysedKm <= w.roadKm + 1e-6, w.ward_id + ' analysed <= road length');
      assert.ok(w.pctCongested >= 0 && w.pctCongested <= 1 && w.wci >= 0 && w.wci <= 100);
      assert.ok(w.valid <= w.snapshots);
    }
    const ranked = r.links.filter(l => l.ranked);
    assert.ok(ranked.length > 50, 'links with enough valid observations');
    for (const l of ranked.slice(0, 200)) assert.equal(l.freq, +(l.cong / l.valid).toFixed(3));
    // Evening peak worse than early morning (mock traffic follows the time of day).
    const pm = await analytics.call('links/analyse', args({ frames: [{ date: '2026-12-14', hhmm: '1830' }] }));
    const am = await analytics.call('links/analyse', args({ frames: [{ date: '2026-12-14', hhmm: '0730' }] }));
    assert.ok(pm.totals.pctCongested > am.totals.pctCongested * 2, `${pm.totals.pctCongested} vs ${am.totals.pctCongested}`);
    // A snapshot without obs.bin is reported (not treated as free flow), and preparing it restores it.
    const fdir = P.framePath(A.id, '2026-12-15', '1230');
    fs.renameSync(path.join(fdir, 'obs.bin'), path.join(fdir, 'obs.bin.bak'));
    const r2 = await analytics.call('links/analyse', args({ frames: all, intervalMin: 60 }));
    assert.equal(r2.totals.missingObs, 1); assert.equal(r2.totals.used, 29);
    ctxm.matchStoredFrame(P.load(A.id), '2026-12-15', '1230');
    assert.ok(obsf.read(fdir).ways.size > 10);
    fs.rmSync(path.join(fdir, 'obs.bin.bak'));
    // Excluding a link is audited and removes it from the metrics.
    const top = ranked.slice().sort((a, b) => b.freq - a.freq || b.length - a.length)[0];
    LC.apply(P.dir(A.id), { action: 'exclude', ids: [top.id], reason: 'test: service road picks up the main road colour' });
    const st = LC.state(P.dir(A.id));
    const r3 = await analytics.call('links/analyse', args({ frames: all, intervalMin: 60, excluded: [...st.excluded] }));
    assert.equal(r3.links.find(l => l.id === top.id).conf, 'excluded');
    assert.equal(LC.list(P.dir(A.id), top.id).entries.length, 1);
    // IDs are stable when the links are rebuilt (wards changed: same network).
    wardsm.save(A.id, cands.slice(0, 4), { file: 'wards-4.geojson', format: 'GeoJSON' });
    const r4 = await analytics.call('links/analyse', args({ frames: all, intervalMin: 60, wards: wardsm.load(A.id) }));
    assert.equal(r4.wards.length, 4);
    assert.equal(r4.network.generation, r.network.generation, 'no new link generation for a ward change');
    assert.ok(r4.links.find(l => l.id === top.id), 'same link ID after the rebuild');
    console.log(`     ${r.network.totals.links} links (${r.network.mode}); ${ranked.length} ranked; wards ${active.map(w => w.ward_id + ' WCI ' + w.wci).join(', ')}; worker ${ms} ms`);

    // External link set: the ranked links re-drawn 5 m off as a "city layer" with its own IDs, plus a line far away,
    // matched by the worker; a manual edit; derived metrics equal the Argus link's metrics for a one-to-one match.
    const EX = require(path.join(APP, 'modules', 'extlinks', 'lib', 'extlinks'));
    const links = require(path.join(APP, 'modules', 'links', 'lib', 'links'));
    const lj = links.readGz(path.join(P.dir(A.id), 'links', 'links.json.gz'));
    const pickL = ranked.slice(0, 40).map(rr => lj.links.find(l => l.id === rr.id)).filter(Boolean);
    const shift = g => g.map(([la, lo]) => [lo, la + 5 / 111320]);
    const cityFc = { type: 'FeatureCollection', features: pickL.map((l, i) => ({ type: 'Feature', properties: { SEG: 'C' + (i + 1) }, geometry: { type: 'LineString', coordinates: shift(l.geom) } }))
      .concat([{ type: 'Feature', properties: { SEG: 'FAR' }, geometry: { type: 'LineString', coordinates: [[p.bbox.e + 0.05, p.bbox.n + 0.05], [p.bbox.e + 0.06, p.bbox.n + 0.05]] } }]) };
    const parsed = EX.parse(Buffer.from(JSON.stringify(cityFc)), 'city.geojson');
    assert.equal(parsed.idDefault, 'SEG');
    const src = EX.save(P.dir(A.id), parsed, { idField: 'SEG', source: 'test: derived from the fixture OSM network (ODbL)' });
    const mr = await analytics.call('extlinks/extMatch', args({ setId: src.id, tol: 15 }));
    const mt = EX.storeAuto(P.dir(A.id), src.id, mr.auto, { generation: mr.generation, tolerance: 15 });
    const feats = EX.readFeatures(P.dir(A.id), src.id);
    const eff = EX.effective(mt, feats, new Set(await analytics.call('links/linkIds', args())));
    const cnt = EX.counts(eff);
    assert.equal(eff.get('FAR').status, 'unmatched');
    assert.ok(cnt.matched >= 36, `matched ${JSON.stringify(cnt)}`);   // a shifted copy finds its own link (a few short links share a junction area)
    let same = 0;
    pickL.forEach((l, i) => { const e = eff.get('C' + (i + 1)); if (e.to[0] && e.to[0][0] === l.id) same++; });
    assert.ok(same >= 36, `${same} of ${pickL.length} external links matched first to the link they were drawn from`);
    const rows = new Map(r.links.map(x => [x.id, x]));
    const one = pickL.findIndex((l, i) => { const e = eff.get('C' + (i + 1)); return e.to.length === 1 && e.to[0][0] === l.id; });
    assert.ok(one >= 0);
    const met = EX.metricsOf(eff.get('C' + (one + 1)), rows);
    assert.equal(met.freq, rows.get(pickL[one].id).freq, 'one-to-one: the derived frequency is the link frequency');
    const ov = await analytics.call('extlinks/extOverlap', args({ setId: src.id, extId: 'FAR', ids: [pickL[0].id, 'LK999999'] }));
    assert.deepEqual(ov.unknown, ['LK999999']);
    assert.deepEqual(ov.to, [[pickL[0].id, null, null]], 'a hand-picked link that does not run along the line has no overlap');
    EX.addEdit(P.dir(A.id), src.id, { extId: 'FAR', action: 'set', to: ov.to, reason: 'test' });
    const eff2 = EX.effective(EX.readMatches(P.dir(A.id), src.id), feats);
    assert.equal(eff2.get('FAR').source, 'manual');
    assert.equal(EX.metricsOf(eff2.get('FAR'), rows).freq, rows.get(pickL[0].id).freq, 'weighted by the link length when there is no overlap');
    console.log(`     external set: ${JSON.stringify(cnt)} in ${mr.ms} ms; ${same}/${pickL.length} matched to their source link`);
  });

  await test('dashboard: worker payload agrees with the dataset and the ward / link analysis; report HTML and PDF', async () => {
    const analytics = require(path.join(APP, 'core', 'lib', 'analytics'));
    const wardsm = require(path.join(APP, 'modules', 'wards', 'lib', 'wards'));
    const LC = require(path.join(APP, 'modules', 'links', 'lib', 'linkcorrections'));
    const report = require(path.join(APP, 'modules', 'dashboard', 'lib', 'report'));
    const { BrowserWindow } = require('electron');
    const p = P.load(A.id);
    const sa = aoi.studyAreaOf(p);
    const corr = LC.state(P.dir(A.id));
    const link = frames => ({ pdir: P.dir(A.id), project: { id: p.id, bbox: p.bbox, studyArea: p.studyArea }, wards: wardsm.load(A.id), masked: !!(sa && sa.mask), frames, intervalMin: 60, excluded: [...corr.excluded], verified: [...corr.verified] });
    const all = P.analysisFrames(A.id).map(f => ({ date: f.date, hhmm: f.hhmm }));
    const t0 = Date.now();
    const d = await analytics.call('dashboard/dashboard', { root: P.root(), external: P.external(), id: A.id, filters: {}, q: {}, link: link(all) });
    const ms = Date.now() - t0;
    // Pixel and length figures equal the export dataset built here; ward and link figures equal the analysis.
    const ds = dataset.build(A.id, {});
    assert.equal(d.frames.length, ds.frames.length);
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    assert.ok(Math.abs(d.kpis.meanCongKm.value - mean(ds.frames.map(f => f.congKm))) < 0.006, 'mean congested km');
    assert.ok(Math.abs(d.kpis.slowShare.value - mean(ds.frames.map(f => f.slowShare))) < 0.0001, 'mean congested share');
    assert.equal(d.daily.length, ds.daily.length);
    assert.deepEqual(d.hourly.map(h => h.meanCongKm), ds.hourly.map(h => h.meanCongKm));
    const la = await analytics.call('links/analyse', link(all));
    assert.equal(d.kpis.wci.value, la.totals.wci);
    assert.equal(d.kpis.recurringLinks.value, la.totals.linksRecurring);
    assert.equal(d.wards.length, la.wards.length);
    const top = la.links.filter(l => l.ranked).sort((a, b) => b.freq - a.freq || b.congHours - a.congHours || b.length - a.length).slice(0, 10).map(l => l.id);
    assert.deepEqual(d.topLinks.map(l => l.id), top);
    assert.deepEqual(Object.fromEntries(Object.entries(d.kpis).map(([k, v]) => [k, v.type])), { snapshots: 'Observed', meanCongKm: 'Derived', slowShare: 'Observed', meanCi: 'Derived', peakHour: 'Estimated', meanSpots: 'Derived', wci: 'Derived', recurringLinks: 'Derived' });
    assert.equal(d.meta.simulated, true);
    // Weekday filter: Monday 14/12 only (the dataset and the link analysis both select by weekday).
    const monFrames = all.filter(f => new Date(f.date + 'T12:00:00Z').getUTCDay() === 1);
    const mon = await analytics.call('dashboard/dashboard', { root: P.root(), external: P.external(), id: A.id, filters: { dows: [1] }, q: { dows: [1] }, link: link(monFrames) });
    assert.ok(mon.frames.length === 15 && mon.frames.every(f => f.date === '2026-12-14'), 'Monday only');
    assert.match(mon.meta.filterText, /weekdays Mon/);
    // Nothing selected: figures are missing, never zero.
    const none = await analytics.call('dashboard/dashboard', { root: P.root(), external: P.external(), id: A.id, filters: { dateFrom: '2030-01-01' }, q: {}, link: link([]) });
    assert.equal(none.frames.length, 0);
    for (const k of ['meanCongKm', 'slowShare', 'meanCi', 'peakHour', 'meanSpots', 'wci', 'recurringLinks']) assert.equal(none.kpis[k].value, null, k + ' is missing, not zero');
    // Report: one self-contained document; the PDF prints from it with scripts off.
    const html = report.html(d, { compare: mon, labels: { a: 'all days', b: 'Mondays' } });
    assert.ok(/<svg/.test(html) && /Limitations/.test(html) && /Sources and licences/.test(html) && /simulated test snapshots/.test(html) && /Compared with \(B\)/.test(html));
    assert.ok(!/<(link|img)\b/i.test(html) && !/src="http/i.test(html), 'no external resources');
    const printable = report.html(d, { print: true });
    assert.ok(!/<script/i.test(printable), 'the printable document has no scripts');
    const tmp = path.join(WORK, 'dash-report.html');
    fs.writeFileSync(tmp, printable);
    const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
    await w.loadFile(tmp);
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true });
    w.destroy();
    assert.equal(pdf.slice(0, 5).toString(), '%PDF-');
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    assert.ok(pages >= 3, `report PDF has ${pages} pages`);
    console.log(`     dashboard payload in ${ms} ms (${JSON.stringify(d).length} bytes); report HTML ${html.length} bytes, PDF ${pdf.length} bytes, ${pages} pages`);
  });

  await test('"How was this calculated?": every figure of the screens is worked out again from its values and agrees', async () => {
    const analytics = require(path.join(APP, 'core', 'lib', 'analytics')), wardsm = require(path.join(APP, 'modules', 'wards', 'lib', 'wards')), obsf = require(path.join(APP, 'core', 'lib', 'obs'));
    const F = require(path.join(APP, 'modules', 'explain', 'lib', 'figures')), EXP = require(path.join(APP, 'modules', 'explain', 'lib', 'explain')), IN = require(path.join(APP, 'modules', 'explain', 'lib', 'interpret')), R = require(path.join(APP, 'modules', 'explain', 'lib', 'metrics', 'registry'));
    const p = P.load(A.id), sa = aoi.studyAreaOf(p), all = P.analysisFrames(A.id).map(f => ({ date: f.date, hhmm: f.hhmm }));
    const args = x => Object.assign({ pdir: P.dir(A.id), project: { id: p.id, bbox: p.bbox, studyArea: p.studyArea }, wards: wardsm.load(A.id), masked: !!(sa && sa.mask), frames: all, intervalMin: 60 }, x);
    const bad = [], tally = {}, unclear = /NaN|undefined|Infinity|\[object|\bnull\b/;
    const run = (M, ids, x, name, must) => {
      for (const id of ids) {
        assert.ok(R.get(id), id + ' is registered');
        const b = M.breakdown(id, x), say = M.valueSentence(id, x), t = tally[id] = tally[id] || { shown: 0, checked: 0, none: 0 };
        if (say && unclear.test(say)) bad.push(`${id} ${name}: sentence "${say}"`);
        if (!b.available) { t.none++; if (!b.note || unclear.test(b.note)) bad.push(`${id} ${name}: no calculation and no reason (${b.note})`); if (must) bad.push(`${id} ${name}: ${b.note}`); continue; }
        t.shown++;
        for (const k of ['scope', 'formula', 'substitution', 'result']) if (!b[k]) bad.push(`${id} ${name}: ${k} missing`);
        const text = JSON.stringify([b.scope, b.inputs, b.formula, b.steps || '', b.substitution, b.result, b.note || '']);
        if (!b.inputs.length || unclear.test(text)) bad.push(`${id} ${name}: ${text.slice(0, 200)}`);
        if (b.check) { t.checked++; if (!b.check.match) bad.push(`${id} ${name}: shown ${b.check.stored}, worked out ${b.check.computed}`); }
      }
    };
    // Snapshots and their spots.
    for (const k of all.filter((f, i) => i % 3 === 0)) {
      const f = P.frame(A.id, k.date, k.hhmm), n = [0, 0, 0, 0, 0];
      for (const b of obsf.read(P.framePath(A.id, k.date, k.hhmm)).ways.values()) for (const c of b) n[c]++;
      run(F, F.IDS.snapshot, { fig: 'snapshot', f, sections: { free: n[1], slow: n[2], heavy: n[3], severe: n[4] } }, `${k.date} ${k.hhmm}`, true);
      for (const s of f.spots) run(F, F.IDS.spot, { fig: 'spot', s, mPerPx: 4.5 }, `spot ${s.id}`, true);
      for (const s of f.spots.slice(0, 2)) run(F, F.IDS.strip, { fig: 'strip', cells: analysis.boxTimeline(A.id, { dates: [k.date] }, s) }, `area of spot ${s.id}`, true);
      { const r = analysis.recurrence(A.id, { dates: [k.date] }); run(F, F.IDS.recurrence, { fig: 'recurrence', r: { n: r.n, stretches: analysis.stretches(r) } }, k.date, true); }
    }
    // Hotspots, wards, links.
    const h = analysis.hotspots(A.id, {});
    for (const c of h.corridors) run(F, F.IDS.corridor, { fig: 'corridor', r: h, c }, c.name, true);
    h.junctions.forEach((j, i) => run(F, i < 40 ? F.IDS.junction : ['junction.frames', 'junction.recurrence'], { fig: 'junction', r: h, j }, j.label, true));
    const la = await analytics.call('links/analyse', args());
    run(F, ['area.wci', 'ward.pctCongested', 'ward.coverage', 'ward.valid'], { fig: 'ward', r: la, w: null }, 'all wards', true);
    for (const w of la.wards) run(F, F.IDS.ward.filter(id => id !== 'area.wci'), { fig: 'ward', r: la, w }, w.name);
    run(F, ['link.count', 'link.valid', 'kpi.recurringLinks'], { fig: 'link', r: la, l: null }, 'all links', true);
    const lj = require(path.join(APP, 'modules', 'links', 'lib', 'links')).readGz(path.join(P.dir(A.id), 'links', 'links.json.gz')), geom = new Map(lj.links.map(l => [l.id, l]));
    const seen = la.links.filter(l => l.valid > 0), pick = seen.filter((l, i) => i % Math.ceil(seen.length / 40) === 0);
    for (const l of pick) {
      const ser = await analytics.call('links/series', args({ linkId: l.id }));
      run(F, F.IDS.link.filter(id => !['link.count', 'dq.interval'].includes(id)), { fig: 'link', r: la, l, g: geom.get(l.id), series: ser.series }, l.id);
      for (const k of ['link', 'linkHours']) { const s = F.note(k, { fig: 'link', r: la, l, series: ser.series }); assert.ok(s && !unclear.test(s), `${k}: ${s}`); }
    }
    for (const w of la.wards.filter(x => x.valid)) for (const k of ['wardHours', 'wardDays']) { const s = F.note(k, { r: la, w }); assert.ok(s == null || !unclear.test(s), `${k}: ${s}`); }
    // Subpaths along three of the links, one of them without a route.
    const long = lj.links.filter(l => l.length > 150 && seen.some(x => x.id === l.id && x.valid > 2)).slice(0, 3);
    const defs = long.map((l, i) => ({ id: 'SP000' + (i + 1), ref: 'T' + i, name: '', via: [], start: { lat: l.geom[0][0], lon: l.geom[0][1] }, end: { lat: l.geom[l.geom.length - 1][0], lon: l.geom[l.geom.length - 1][1] }, refLengthM: i === 1 ? null : Math.round(l.length * 1.03) }));
    defs.push({ id: 'SP0009', ref: 'FAR', name: '', via: [], start: { lat: 10, lon: 10 }, end: { lat: 10.1, lon: 10.1 } });
    const sp = await analytics.call('subpaths/spAnalyse', args({ items: defs })); sp.linkSettings = sp.settings;
    for (const s of sp.items) run(F, F.IDS.subpath, { fig: 'subpath', r: sp, s, def: defs.find(d => d.id === s.id) }, s.id);
    run(F, ['sp.count', 'sp.freq', 'sp.lengthCheck', 'sp.valid'], { fig: 'subpath', r: sp, s: null }, 'all subpaths', true);
    // Dashboard and Data screens.
    const d = await analytics.call('dashboard/dashboard', { root: P.root(), external: P.external(), id: A.id, filters: {}, q: {}, link: args() });
    run(EXP, [...Object.values(EXP.KPI_METRIC), ...Object.values(EXP.CHART_METRIC), 'congPctObserved', 'coveredKm', 'dq.matchCoverage', 'dq.unobservedKm', 'dq.obsMissing', 'dq.noData', 'col.missingTiles'], d, 'dashboard', true);
    for (const id of Object.keys(EXP.CHART_METRIC)) { const s = IN.chartNote(id, d); if (!s || unclear.test(s)) bad.push(`chart ${id}: ${s}`); }
    assert.deepEqual(bad.slice(0, 12), [], `${bad.length} explanations disagree`);
    for (const id of [...F.IDS.snapshot, ...F.IDS.spot, ...F.IDS.corridor, ...F.IDS.junction, ...F.IDS.strip, ...F.IDS.recurrence, ...F.IDS.ward, ...F.IDS.link, ...F.IDS.subpath]) if (!['dq.interval', 'ward.peak'].includes(id)) assert.ok(tally[id] && tally[id].shown > 0, `${id} is written out at least once`);
    console.log(`     ${Object.values(tally).reduce((a, t) => a + t.shown, 0)} calculations written out, ${Object.values(tally).reduce((a, t) => a + t.checked, 0)} compared with the stored figure, ${Object.values(tally).reduce((a, t) => a + t.none, 0)} without a value and with a reason`);
  });

  await test('filters: dates, time window, severity and sub-area', async () => {
    const all = dataset.build(A.id, {});
    const one = dataset.build(A.id, { dateFrom: '2026-12-15', dateTo: '2026-12-15' });
    assert.equal(one.frames.length, 15);
    const am = dataset.build(A.id, { timeFrom: '08:00', timeTo: '11:00' });
    assert.ok(am.frames.every(f => f.time >= '08:00' && f.time <= '11:00'));
    assert.equal(am.frames.length, 6, '08:30, 09:30 and 10:30 on two days');
    const sev = dataset.build(A.id, { minSeverity: 4 });
    sev.frames.forEach((f, i) => assert.ok(f.congKm <= all.frames[i].congKm + 1e-9));
    assert.ok(sev.corridors.reduce((s, c) => s + c.kmh, 0) < all.corridors.reduce((s, c) => s + c.kmh, 0));
    const sub = { type: 'Polygon', coordinates: [[[75.318, 19.864], [75.334, 19.864], [75.334, 19.875], [75.318, 19.875], [75.318, 19.864]]] };
    const sd = dataset.build(A.id, { area: { geometry: sub, label: 'test sub-area' } });
    const prep = aoi.prepare(aoi.orient(sub));
    assert.ok(sd.junctions.every(j => prep.contains(j.lon, j.lat)), 'junctions inside the sub-area');
    assert.ok(sd.roadSegments.length > 0 && sd.roadSegments.every(r => r.lines.every(l => l.every(p => prep.contains(p[0], p[1])))), 'clipped road geometry lies inside the sub-area');
    const sum = d => d.frames.reduce((s, f) => s + (f.congKm || 0), 0);
    assert.ok(sum(sd) < sum(all) && sum(sd) > 0, 'sub-area congestion is a part of the whole');
    assert.ok(sd.frames.every(f => f.pixelSource === 'class mask within sub-area'));
    assert.throws(() => dataset.build(A.id, { area: { geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]] } } }), /crosses itself/);
  });

  const out = fs.mkdtempSync(path.join(WORK, 'exports-'));   // a new one for each run in the same folder
  await test('CSV, XLSX, GeoJSON, boundary and project exports are valid', async () => {
    const csvDir = path.join(out, 'csv');
    fs.mkdirSync(csvDir);
    const r1 = await exporter.run(A.id, { format: 'csv', options: { datasets: Object.keys(exporter.DATASETS) } }, csvDir);
    assert.equal(r1.files.length, Object.keys(exporter.DATASETS).length);
    const corr = fs.readFileSync(path.join(csvDir, 'corridors.csv'), 'utf8');
    assert.ok(corr.startsWith('﻿rank,corridor,road_class,functional_class,congestion_km_h,heavy_km_h,recurrence_share,peak_date,peak_time,peak_congested_m,'), 'v0.1 column order kept');
    const xlsx = path.join(out, 'report.xlsx');
    await exporter.run(A.id, { format: 'xlsx' }, xlsx);
    const z = readZip(fs.readFileSync(xlsx));
    assert.equal([...z.keys()].filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).length, 12);
    assert.ok([...z.keys()].filter(k => /^xl\/charts\/chart\d+\.xml$/.test(k)).length >= 8, 'charts');
    const gj = path.join(out, 'layers.geojson');
    const r3 = await exporter.run(A.id, { format: 'geojson', options: { layers: Object.keys(exporter.LAYERS) } }, gj);
    const fc = JSON.parse(fs.readFileSync(gj, 'utf8'));
    assert.deepEqual(G.validate(fc), []);
    for (const l of ['study_area', 'capture_extent', 'road_segment', 'corridor', 'recurring_stretch', 'congested_stretch', 'junction', 'congestion_hotspot', 'land_use', 'place']) assert.ok(r3.counts[l] > 0, 'layer ' + l);
    assert.ok(fc.features.every(f => f.properties.layer && f.properties.data_type), 'layer and data_type on every feature');
    const split = path.join(out, 'split');
    fs.mkdirSync(split);
    const r4 = await exporter.run(A.id, { format: 'geojson', options: { mode: 'split' } }, split);
    for (const f of r4.files) { const c = JSON.parse(fs.readFileSync(f, 'utf8')); assert.deepEqual(G.validate(c), []); assert.equal(new Set(c.features.map(x => x.geometry.type)).size, 1, 'one geometry type per file'); assert.ok(c.features.every(x => Object.values(x.properties).every(v => typeof v !== 'string' || !/^\d{2}:\d{2}$/.test(v))), 'no HH:MM strings (GDAL Time fields)'); }
    for (const fmt of ['geojson', 'kml', 'csv', 'wkt']) await exporter.run(A.id, { format: 'boundary', options: { boundaryFormat: fmt } }, path.join(out, 'boundary.' + fmt));
    const back = importBoundary(fs.readFileSync(path.join(out, 'boundary.kml')), 'b.kml').candidates[0];
    assert.ok(Math.abs(back.areaKm2 - aoi.area(aoi.orient(POLY)) / 1e6) < 1e-6, 'KML round trip keeps the area');
    const zipPath = path.join(out, 'project.zip');
    await exporter.run(A.id, { format: 'project' }, zipPath);
    const pz = readZip(fs.readFileSync(zipPath));
    for (const n of ['README.txt', 'metadata.json', 'project.json', 'report.xlsx', 'study_area.geojson', 'study_area.kml', 'csv/corridors.csv', 'capture.log', 'context/network.json']) assert.ok(pz.has(n), 'zip has ' + n);
    assert.ok([...pz.keys()].some(k => /^geojson\/.+_all_layers\.geojson$/.test(k)));
    const folder = path.join(out, 'project-folder');
    fs.mkdirSync(folder);
    await exporter.run(A.id, { format: 'project', options: { container: 'folder', includeRaw: true } }, folder);
    assert.ok(fs.existsSync(path.join(folder, 'project', 'frames', '2026-12-15')), 'raw snapshots copied');
  });

  if (!fs.existsSync(V01)) console.log('skip v0.1 compatibility: v0.1 source folder not present');
  else await test('v0.1 projects open, analyse and export unchanged (and v0.1 opens v0.2 projects)', async () => {
    const v1P = require(path.join(V01, 'core', 'lib', 'projects'));
    const v1cap = require(path.join(V01, 'modules', 'trafficmap', 'lib', 'capture'));
    const v1ctx = require(path.join(V01, 'modules', 'roads', 'lib', 'context'));
    const v1an = require(path.join(V01, 'modules', 'hotspots', 'lib', 'analysis'));
    v1cap.PROVIDERS.google.traffic = (z, x, y) => `${mock.url}/traffic/${z}/${x}/${y}.png?t=${encodeURIComponent(local(2026, 12, 10, 18, 30).toISOString())}`;
    v1cap.PROVIDERS.google.normal = (z, x, y) => `${mock.url}/normal/${z}/${x}/${y}.png`;
    const root = path.join(WORK, 'projects');
    v1P.setRoot(root);
    const L = v1P.create({ name: 'Legacy v0.1 study', city: 'Chhatrapati Sambhajinagar', bbox: aoi.bbox(POLY) });
    await v1cap.captureFrame(L, { slot: local(2026, 12, 10, 18, 30) });
    await v1cap.captureFrame(L, { slot: local(2026, 12, 10, 18, 45) });
    putContext(L.id);
    for (const f of v1P.frames(L.id)) v1ctx.matchStoredFrame(v1P.load(L.id), f.date, f.hhmm);
    const before = v1an.hotspots(L.id, {});
    const v1frame = v1P.frame(L.id, '2026-12-10', '1830');
    // v0.2 reads it as a legacy, unmasked rectangle and computes the same ranking.
    const p2 = P.load(L.id);
    assert.equal(p2.studyArea, undefined);
    assert.equal(aoi.studyAreaOf(p2).legacy, true);
    assert.equal(P.frames(L.id).length, 2);
    const after = analysis.hotspots(L.id, {});
    assert.deepEqual(after.corridors.map(c => [c.name, c.kmh, c.recurrence]), before.corridors.map(c => [c.name, c.kmh, c.recurrence]));
    assert.deepEqual(after.junctions.map(j => [j.id, j.frames]), before.junctions.map(j => [j.id, j.frames]));
    // v0.2 re-analysis of a v0.1 snapshot gives identical statistics and spots (no mask for legacy projects).
    const base = await capture.ensureBase(p2, v1frame.grid);
    const re = capture.analyseFrameFiles(p2, P.framePath(L.id, '2026-12-10', '1830'), base, v1frame).frame;
    assert.deepEqual(re.stats, v1frame.stats);
    assert.deepEqual(re.spots.map(s => [s.x, s.y, s.w, s.h, s.weight, s.level]), v1frame.spots.map(s => [s.x, s.y, s.w, s.h, s.weight, s.level]));
    const d = dataset.build(L.id, {});
    assert.equal(d.meta.studyArea.legacy, true);
    assert.ok(d.meta.notes.some(n => /v0.1 bounding box/.test(n)), 'legacy area noted in the export');
    await exporter.run(L.id, { format: 'xlsx' }, path.join(out, 'legacy.xlsx'));
    // Forward compatibility: v0.1 code opens a v0.2 project (it ignores studyArea and uses bbox).
    const v2p = v1P.load(A.id);
    assert.ok(v2p.bbox && v2p.studyArea);
    const v1view = v1an.hotspots(A.id, {});
    assert.ok(v1view.corridors.length > 0);
  });

  await test('API keys: v0.1 format migrates; v0.2 uses the OS secret store', async () => {
    const info = platform.keyStorageInfo();
    const key = 'sk-ant-test-0123456789abcdef';
    const v01 = (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key)).toString('base64');
    assert.equal(secrets.decode(safeStorage, v01), key, 'v0.1 encrypted key');
    assert.equal(secrets.decode(safeStorage, Buffer.from(key).toString('base64')), key, 'v0.1 plain fallback');
    const v2 = secrets.encode(safeStorage, key, info);
    assert.equal(v2.v, 2);
    assert.ok(!JSON.stringify(v2).includes(key), 'key not stored in clear text');
    assert.equal(secrets.decode(safeStorage, v2), key);
    assert.equal(secrets.decode(safeStorage, 'bm90IGEga2V5'), '', 'garbage is rejected');
    console.log(`     key storage: ${info.label}${info.backend ? ` (backend ${info.backend})` : ''}${info.weak ? ' [WEAK]' : ''}`);
  });

  // The captures of the app (modules/captures/lib/captures.js) with the real snapshot code. `w` collects what the window would be told.
  const { createCaptures } = require(path.join(APP, 'modules', 'captures', 'lib', 'captures')), { trafficMapSource } = require(path.join(APP, 'modules', 'trafficmap', 'lib', 'capturesource'));
  const captureWorld = () => {
    const w = { events: [], ended: [], log: [] };
    const send = (ch, x) => w.events.push([ch, x]), source = trafficMapSource({ P, capture, match: (p, d, h) => ctxm.matchStoredFrame(p, d, h), send });
    w.c = createCaptures({ P, sources: () => [source], send, log: m => w.log.push(m), onStarted: () => {}, retryMs: 1500, onChange: st => { w.status = st; }, onEnded: e => w.ended.push(e) });
    return w;
  };
  const until = async (f, ms = 20000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out waiting for ' + f); await new Promise(r => setTimeout(r, 50)); } };
  const SMALL = { s: 19.862, w: 75.318, n: 19.870, e: 75.328 };

  await test('captures: a round during a provider outage is reported, retried and stored once under its slot', async () => {
    const sched = { intervalMin: 15, start: '08:00', end: '09:00', fromDate: '2026-12-14', toDate: '2026-12-15' };
    assert.equal(capture.nextSlot(sched, local(2026, 12, 14, 8, 7)).getTime(), local(2026, 12, 14, 8, 15).getTime());
    assert.equal(capture.nextSlot(sched, local(2026, 12, 15, 9, 1)), null);
    const C = P.create({ name: 'Outage', bbox: SMALL, provider: 'mock', zoom: 15 }), w = captureWorld();
    try {
      w.c.start([C.id]);
      mock.state.failTraffic = true;
      const j = w.c.runner.create(C.id, { source: 'tiles', mode: 'now', intervalMin: 10, end: { kind: 'rounds', rounds: 1 } });
      await until(() => w.c.runner.list(C.id)[0].retryAt);
      assert.match(w.c.runner.list(C.id)[0].warning.message, /tiles failed/, 'the failure is reported'); assert.equal(P.frames(C.id).length, 0);
      mock.state.failTraffic = false;
      await until(() => w.c.runner.list(C.id)[0].status === 'completed');
      const f = P.frames(C.id);
      assert.equal(f.length, 1, 'the retry took the snapshot'); assert.equal(P.frame(C.id, f[0].date, f[0].hhmm).retry, 1);
      const { rows } = { rows: w.c.runner.history(C.id).filter(r => r.job === j.id) };
      assert.equal(rows[rows.length - 1].st, 'ok'); assert.ok(w.events.some(([ch, x]) => ch === 'frames:changed' && x.projectId === C.id)); assert.equal(w.ended[0].state, 'completed');
    } finally { mock.state.failTraffic = false; w.c.shutdown(); }
  });

  await test('a snapshot of a map without traffic colours is missing data on every screen, from the picture to the averages', async () => {
    const G1 = P.create({ name: 'Blank map', bbox: BBOX, provider: 'mock', zoom: 15 });
    putContext(G1.id);
    await shot(G1, local(2026, 12, 14, 18, 0));
    mock.state.blank = true;
    try { await shot(G1, local(2026, 12, 14, 18, 30)); } finally { mock.state.blank = false; }
    await shot(G1, local(2026, 12, 14, 19, 0));
    for (const f of P.frames(G1.id)) ctxm.matchStoredFrame(P.load(G1.id), f.date, f.hhmm);
    assert.deepEqual(P.frames(G1.id).map(f => f.stats.trafficPx > 0), [true, false, true]);
    const d = dataset.build(G1.id, {}), h = analysis.hotspots(G1.id, {}), own = d.frames.filter(f => !f.noData).map(f => f.congKm);
    assert.equal(h.used, 2); assert.equal(d.meta.noData, 1); assert.equal(d.frames[1].congKm, null);
    assert.ok(h.corridors.length > 0 && h.corridors.every(c => c.series[1] === null && c.recurrence === +(c.framesCong / 2).toFixed(3)));
    assert.deepEqual(d.corridors.map(c => [c.name, c.recurrence]).sort(), h.corridors.map(c => [c.name, c.recurrence]).sort());
    assert.ok(Math.abs(d.daily[0].meanCongKm - (own[0] + own[1]) / 2) < 0.001);
    // A stretch congested in both snapshots with data has recurred in 100 % of them, not in two thirds.
    const rec = analysis.recurrence(G1.id, {}); assert.equal(rec.n, 2); assert.equal(Math.max(...[...rec.bins.values()].flatMap(m => [...m.values()])), 2);
    // The strip of the spot window: no colour in the box is "no data", never free-flowing.
    const f0 = P.frame(G1.id, '2026-12-14', '1800'), sp = f0.spots.sort((a, b) => b.weight - a.weight)[0], cells = analysis.boxTimeline(G1.id, {}, { x: sp.x, y: sp.y, w: sp.w, h: sp.h });
    assert.ok(cells[0].w > 0); assert.equal(cells[1].w, null); assert.equal(cells[1].noData, true);
    assert.equal(require(path.join(APP, 'core', 'lib', 'frameset')).days(G1.id)[0].meanKm, +((own[0] + own[1]) / 2).toFixed(2));
    // Wards and links: rates per snapshot rest on the two snapshots with data.
    const analytics = require(path.join(APP, 'core', 'lib', 'analytics')), wardsm = require(path.join(APP, 'modules', 'wards', 'lib', 'wards')), fc = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'wards-sample.geojson'), 'utf8'));
    wardsm.save(G1.id, fc.features.filter(f => f.geometry && /Polygon/.test(f.geometry.type) && f.properties.ward_no && !/crossed/.test(f.properties.name)).map((f, i) => ({ index: i, name: f.properties.name, number: f.properties.ward_no, props: f.properties, geometry: f.geometry })), { file: 'w.geojson', format: 'GeoJSON' });
    const p1 = P.load(G1.id), la = await analytics.call('links/analyse', { pdir: P.dir(G1.id), project: { id: p1.id, bbox: p1.bbox, studyArea: p1.studyArea }, wards: wardsm.load(G1.id), masked: false, frames: P.analysisFrames(G1.id).map(f => ({ date: f.date, hhmm: f.hhmm })), intervalMin: 30 });
    const js = la.wards.flatMap(w => w.junctions || []);
    assert.ok(js.length > 0 && js.every(j => j.recurrence === +(j.snapshots / 2).toFixed(3)), JSON.stringify(js[0]));
  });

  await test('captures: Snapshot now takes the project that was asked for, labelled in its own time zone', async () => {
    const A1 = P.create({ name: 'Running', bbox: SMALL, provider: 'mock', zoom: 15 }), B1 = P.create({ name: 'Asked for', bbox: SMALL, provider: 'mock', zoom: 15, timezone: 'America/New_York' }), w = captureWorld();
    try {
      w.c.start([A1.id, B1.id]);
      w.c.runner.create(A1.id, { source: 'tiles', mode: 'now', intervalMin: 60, end: { kind: 'manual' } });
      await until(() => P.frames(A1.id).length === 1 && !w.c.status().busy);
      const label = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}${p.minute}`; };
      const before = label(), f = await w.c.snapshotNow(B1.id), after = label();
      assert.ok([before, after].includes(`${f.date} ${f.hhmm}`), `${f.date} ${f.hhmm} is New York time (${before})`);
      assert.equal(P.frames(B1.id).length, 1, 'stored in the project asked for'); assert.equal(P.frames(A1.id).length, 1, 'the capturing project is untouched');
      assert.match(w.c.objection(A1.id, 'deleting it'), /Stop it before deleting it/); assert.ok(!w.c.objection(B1.id, 'deleting it'));
    } finally { w.c.shutdown(); }
  });

  await test('captures: the daily schedule of 2.6 goes on as a capture, and one that is over is switched off', async () => {
    const SCH = require(path.join(APP, 'core', 'lib', 'schedule')), tz = Intl.DateTimeFormat().resolvedOptions().timeZone, today = SCH.todayIn(tz);
    const mk = (name, x) => P.create({ name, bbox: SMALL, provider: 'mock', zoom: 15, schedule: Object.assign({ intervalMin: 15, start: '00:00', end: '23:45', fromDate: today, toDate: null, enabled: true }, x) });
    const on = mk('Daily'), off = mk('Over', { end: '00:00', toDate: today }), idle = mk('Off', { enabled: false }), w = captureWorld();
    try {
      w.c.start([on.id, off.id, idle.id]);
      const j = w.c.runner.list(on.id)[0];
      assert.equal(j.mode, 'recurring'); assert.ok(['running', 'scheduled'].includes(j.status)); assert.equal(P.load(on.id).schedule.enabled, true, 'an older version could go on with it');
      assert.equal(P.load(off.id).schedule.enabled, false); assert.equal(w.c.runner.list(off.id).length, 0); assert.match(P.readLog(off.id).join('\n'), /is over and was switched off/);
      assert.ok(!w.c.status().active.some(x => x.projectId === off.id), 'a schedule that is over keeps nothing awake'); assert.equal(w.c.runner.list(idle.id).length, 0);
      w.c.runner.stop(on.id, j.id);
      assert.equal(P.load(on.id).schedule.enabled, false, 'stopped here is stopped for an older version too');
      w.c.start([on.id]);
      assert.equal(w.c.runner.list(on.id).filter(x => x.state === 'active').length, 0, 'and it does not start again by itself');
    } finally { w.c.shutdown(); }
  });

  await test('context jobs: OSM fetched over a (mock) Overpass server keeps node IDs, retries 429, re-matches snapshots', async () => {
    const { ContextJobs, check } = require(path.join(APP, 'modules', 'roads', 'lib', 'contextjobs'));
    const osm = require(path.join(APP, 'modules', 'roads', 'lib', 'osm'));
    process.env.ARGUS_OVERPASS_URL = mock.url + '/api/interpreter';
    process.env.ARGUS_OVERPASS_GAP_MS = '50';
    const C = P.create({ name: 'Auto context', bbox: BBOX, provider: 'mock', zoom: 15, studyArea: { kind: 'polygon', geometry: aoi.orient(POLY), source: 'test', mask: true } });
    await shot(C, local(2026, 12, 14, 18, 30));
    await shot(C, local(2026, 12, 14, 19, 30));
    assert.deepEqual(check(P.load(C.id)).needed, ['osm', 'landcover']);
    mock.state.overpassFail = 1; // the first request is refused with 429 + Retry-After: 1
    let matched = 0;
    const jobs = new ContextJobs({
      fetchOsm: (p, s, o) => osm.fetchContext(p, s, o),
      fetchLandcover: async () => { throw Object.assign(new Error('offline test: no land cover'), { transient: false }); },
      rematch: async (p, onProgress) => { const keys = P.frameKeys(p.id); keys.forEach((k, i) => { ctxm.matchStoredFrame(p, k.date, k.hhmm); matched++; onProgress(i + 1, keys.length); }); },
      backoffMs: [100],
    });
    const states = [];
    jobs.on('update', u => states.push(u.state));
    const t0 = Date.now();
    const res = await jobs.ensure(C.id, 'project created').promise;
    assert.equal(res.state, 'partial', 'OSM ready, land cover failed');
    assert.ok(states.includes('waiting'), 'the 429 put the job in the waiting state');
    assert.ok(Date.now() - t0 >= 950, 'Retry-After: 1 was honoured');
    const net = JSON.parse(fs.readFileSync(path.join(P.dir(C.id), 'context', 'network.json'), 'utf8'));
    assert.equal(net.version, 2);
    assert.ok(net.roads.length > 100 && net.roads.every(r => Array.isArray(r.nodes) && r.nodes.length === r.geom.length), 'every road keeps its OSM node IDs');
    assert.ok(net.junctions.length > 10, 'junctions derived');
    assert.equal(matched, 2, 'stored snapshots re-matched');
    const fr = P.frame(C.id, '2026-12-14', '1830');
    assert.ok(fr.links && fr.links.length > 5, 'snapshot matched to the fetched roads');
    const st = JSON.parse(fs.readFileSync(path.join(P.dir(C.id), 'context', 'fetch-state.json'), 'utf8'));
    assert.equal(st.osm.version, 2);
    assert.ok(st.landcoverError && /offline/.test(st.landcoverError.message));
    assert.deepEqual(check(P.load(C.id)).needed, ['landcover'], 'OSM cache now valid; only land cover still needed');
    // Cancelling a running fetch leaves the previous data untouched.
    const before = fs.statSync(path.join(P.dir(C.id), 'context', 'network.json')).mtimeMs;
    process.env.ARGUS_OVERPASS_GAP_MS = '1500';
    const j2 = jobs.ensure(C.id, 'manual refresh', { force: true, parts: ['osm'] });
    setTimeout(() => jobs.cancel(C.id), 300);
    await assert.rejects(j2.promise, /Cancelled/);
    assert.equal(fs.statSync(path.join(P.dir(C.id), 'context', 'network.json')).mtimeMs, before, 'network.json unchanged after cancel');
    delete process.env.ARGUS_OVERPASS_URL; delete process.env.ARGUS_OVERPASS_GAP_MS;
    console.log(`     Overpass requests: ${mock.state.overpassRequests} (1 refused with 429); ${net.roads.length} roads, ${net.junctions.length} junctions`);
  });

  await test('snapshots: quality checks, thumbnails, review exclusion, reprocessing keeps the original, delete', async () => {
    const sent = [], ctx = context({ id: 'snapshots', send: (ch, x) => sent.push([ch, x]), logger: console, analytics, services }), call = ctx.call;
    require(path.join(APP, 'modules', 'snapshots', 'main')).register(ctx);
    const Q = P.create({ name: 'Snapshot QA', bbox: { s: 19.862, w: 75.318, n: 19.874, e: 75.334 }, provider: 'mock', zoom: 15 });
    for (const m of [30, 45, 0]) await shot(Q, local(2026, 12, 14, m ? 8 : 9, m));
    const keys = P.frames(Q.id).map(f => f.key || `${f.date} ${f.hhmm}`);
    assert.deepEqual(keys, ['2026-12-14 0830', '2026-12-14 0845', '2026-12-14 0900']);
    let q = await call('snapshots:qa', Q.id);
    assert.equal(q.snapshots.length, 3); assert.equal(q.summary.problem, 0, JSON.stringify(q.snapshots.map(s => s.checks.filter(c => c.status === 'fail'))));
    assert.ok(q.provider.simulated && q.snapshots.every(s => s.checks.some(c => c.id === 'simulated' && c.status === 'info')), 'simulated snapshots are labelled');
    const th = await call('snapshots:thumb', Q.id, keys[0]);
    assert.equal(nativeImage.createFromPath(path.join(P.dir(Q.id), th.rel.replace(/^.*?cache/, 'cache'))).getSize().width, 360);
    // A repeated capture and a cut-off original.
    const fd = k => path.join(P.dir(Q.id), 'frames', k.slice(0, 10), k.slice(11));
    fs.copyFileSync(path.join(fd(keys[0]), 'traffic.png'), path.join(fd(keys[1]), 'traffic.png'));
    const full = fs.readFileSync(path.join(fd(keys[2]), 'traffic.png'));
    fs.writeFileSync(path.join(fd(keys[2]), 'traffic.png'), full.subarray(0, Math.floor(full.length / 2)));
    q = await call('snapshots:qa', Q.id);
    const st = Object.fromEntries(q.snapshots.map(s => [s.key, s]));
    assert.equal(st[keys[1]].status, 'problem'); assert.ok(st[keys[1]].checks.some(c => c.id === 'duplicate' && c.status === 'fail' && /14\/12\/2026 08:30/.test(c.detail)));
    assert.equal(st[keys[2]].status, 'problem'); assert.ok(st[keys[2]].checks.some(c => c.id === 'original' && c.status === 'fail' && /cut off|incomplete|instead of/.test(c.detail)), JSON.stringify(st[keys[2]].checks[0]));
    assert.equal(st[keys[0]].status === 'problem', false);
    // Marking invalid takes a snapshot out of every analysis; restoring puts it back. Both are audited.
    await assert.rejects(() => call('snapshots:setState', Q.id, [keys[1]], 'invalid', ''), /Say why/);
    await call('snapshots:setState', Q.id, [keys[1]], 'invalid', 'Repeat of an earlier snapshot');
    assert.deepEqual(P.analysisFrames(Q.id).map(f => f.hhmm), ['0830', '0900']);
    await call('snapshots:setState', Q.id, [keys[1]], 'clear', '');
    assert.equal(P.analysisFrames(Q.id).length, 3);
    assert.ok(sent.some(([ch]) => ch === 'frames:changed'));
    // Reprocessing reproduces the stored result and never writes the original.
    const sha = f => require('crypto').createHash('sha1').update(fs.readFileSync(f)).digest('hex');
    const before = sha(path.join(fd(keys[0]), 'traffic.png'));
    const r = await call('snapshots:reprocess', Q.id, [keys[0], keys[2]]);
    assert.equal(r.done.length, 1); assert.equal(r.failed.length, 1, JSON.stringify(r));
    assert.deepEqual(r.done[0].after, r.done[0].before, 'same original, same settings, same result');
    assert.equal(r.done[0].originalSha1, before); assert.equal(sha(path.join(fd(keys[0]), 'traffic.png')), before);
    // Delete: to the project's .deleted folder in test runs (the system trash otherwise), with an audit entry.
    const del = await call('snapshots:delete', Q.id, [keys[2]], 'damaged');
    assert.equal(del.length, 1); assert.ok(!fs.existsSync(fd(keys[2]))); assert.ok(fs.existsSync(path.join(P.dir(Q.id), del[0].where)) || fs.readdirSync(path.join(P.dir(Q.id), '.deleted', 'frames')).length === 1);
    assert.equal(P.frames(Q.id).length, 2);
    const au = await call('snapshots:audit', Q.id);
    assert.deepEqual(au.map(e => e.action), ['invalid', 'clear', 'reprocess', 'delete']);
    assert.ok(au.every(e => e.at && e.seq));
  });

  await test('validation: mock ground truth, time and place matching, same-source vs independent, reviews, sample, exports', async () => {
    const wardsm = require(path.join(APP, 'modules', 'wards', 'lib', 'wards'));
    const linkArgs = id => { const p = P.load(id); const sa = aoi.studyAreaOf(p); return { pdir: P.dir(id), project: { id: p.id, bbox: p.bbox, studyArea: p.studyArea || null }, wards: wardsm.load(id), masked: !!(sa && sa.mask) }; };
    const out = path.join(WORK, 'validation-exports');
    const parts = Object.assign({}, services), ctx = context({ id: 'validation', logger: console, analytics, scope: linkArgs, services: parts,
      htmlToPdf: async html => Buffer.from(`%PDF-1.4 test ${html.length}`), saveTarget: async name => { fs.mkdirSync(out, { recursive: true }); return path.join(out, name); } });
    parts.snapshots = require(path.join(APP, 'modules', 'snapshots', 'main')).register(ctx);
    require(path.join(APP, 'modules', 'validation', 'main')).register(ctx);
    const call = ctx.call;
    const p = P.load(A.id);
    // Nothing yet: nothing claimed.
    let r = await call('validation:run', A.id);
    assert.equal(r.overview.independent.refs.length, 0); assert.equal(r.overview.consistency.sample.meta, null);
    assert.equal(r.overview.consistency.sample.metrics.verdict.outcome, 'none');
    // Ground truth from the mock tile server: a segment of a rank ≥ 3 road is drawn in the class of the chunk at its start.
    const { level, classOf } = mocks;
    const CLS = { free: 1, slow: 2, heavy: 3, severe: 4 };
    const z = p.zoom, n2 = 2 ** z * 256;
    const px = (lat, lon) => [(lon + 180) / 360 * n2, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n2];
    const ring = POLY.coordinates[0];
    const inside = (lat, lon) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) c = !c; } return c; };
    const segs = [];
    for (const rd of network.roads) {
      if (rd.rank < 3) continue;
      const pts = rd.geom.map(g => px(g[0], g[1]));
      const mpp = 156543.034 * Math.cos(rd.geom[0][0] * Math.PI / 180) / 2 ** z;
      let acc = 0;
      const chunks = pts.map((q, i) => { if (i) acc += Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) * mpp; return Math.floor(acc / 150); });
      for (let i = 1; i < rd.geom.length; i++) {
        const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) * mpp;
        if (len < 90) continue;
        const lat = (rd.geom[i - 1][0] + rd.geom[i][0]) / 2, lon = (rd.geom[i - 1][1] + rd.geom[i][1]) / 2;
        segs.push({ rd, chunk: chunks[i - 1], lat, lon, in: inside(lat, lon) });
      }
    }
    const R = (() => { let a = 99; return () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; }; })();
    const slots = [local(2026, 12, 14, 8, 30), local(2026, 12, 15, 9, 30), local(2026, 12, 14, 12, 30), local(2026, 12, 14, 18, 30), local(2026, 12, 15, 19, 30), local(2026, 12, 14, 21, 30)];
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const loc = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const NAME = ['', 'free', 'slow', 'heavy', 'severe'];
    const rows = [['time', 'lat', 'lon', 'level']], truth = [];
    const ins = segs.filter(s => s.in), outs = segs.filter(s => !s.in);
    // Traffic lines are 18-27 m wide at zoom 15, so roads closer than that share pixels and the later one drawn wins.
    // Half the points are drawn on roads with no other coloured road within 35 m, half anywhere.
    const drawn = network.roads.filter(rd => rd.rank >= 3).map(rd => {
      const pts = rd.geom.map(g => px(g[0], g[1]));
      const mpp = 156543.034 * Math.cos(rd.geom[0][0] * Math.PI / 180) / 2 ** z;
      let acc = 0;
      return { rd, chunks: pts.map((q, i) => { if (i) acc += Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) * mpp; return Math.floor(acc / 150); }) };
    });
    const nearest = (lat, lon, self, when) => {
      const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540;
      let best = null;
      for (const o of drawn) {
        if (o.rd.id === self.id) continue;
        const g = o.rd.geom;
        for (let i = 1; i < g.length; i++) {
          const ax = (g[i - 1][1] - lon) * kx, ay = (g[i - 1][0] - lat) * ky, dx = (g[i][1] - g[i - 1][1]) * kx, dy = (g[i][0] - g[i - 1][0]) * ky, L2 = dx * dx + dy * dy;
          const u = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;
          const d = Math.hypot(ax + u * dx, ay + u * dy);
          if (!best || d < best.d) best = { d, rd: o.rd, cls: CLS[classOf(level(o.rd, o.chunks[i - 1], when))] };
        }
      }
      return best;
    };
    const alone = ins.filter(g => { const n = nearest(g.lat, g.lon, g.rd, slots[0]); return !n || n.d > 35; });
    assert.ok(alone.length >= 5, `${alone.length} segments without a coloured road alongside`);
    assert.ok(ins.length > 60 && outs.length > 5, `${ins.length} segments inside, ${outs.length} outside`);
    let k = 0;
    for (const when of slots) for (let j = 0; j < 10; j++, k++) {
      const pool = j % 2 ? alone : ins;
      const s = pool[Math.floor(R() * pool.length)];
      const cls = CLS[classOf(level(s.rd, s.chunk, when))];
      const perturbed = k % 10 === 9;
      const shown = perturbed ? (cls === 4 ? 3 : cls + 1) : cls;
      const t = new Date(when.getTime() + Math.round((R() * 4 - 2) * 60000));
      rows.push([k % 2 ? loc(t) : t.toISOString(), s.lat.toFixed(6), s.lon.toFixed(6), NAME[shown]]);
      truth.push({ cls, perturbed, road: s.rd, when, s });
    }
    for (const s of outs.slice(0, 2)) rows.push([slots[3].toISOString(), s.lat.toFixed(6), s.lon.toFixed(6), 'heavy']); // outside the masked study area
    for (let j = 0; j < 3; j++) rows.push([new Date(slots[0].getTime() + 45 * 60000).toISOString(), ins[j].lat.toFixed(6), ins[j].lon.toFixed(6), 'slow']); // 15 min from any snapshot
    rows.push(['tomorrow', ins[0].lat.toFixed(6), ins[0].lon.toFixed(6), 'free']);
    const csv = path.join(WORK, 'mock-truth.csv');
    fs.writeFileSync(csv, rows.map(x => x.join(',')).join('\n'));
    // Import: the permission guard, then the same file twice under two declared sources.
    const f = await call('validation:pick', A.id, csv);
    const meta = src => ({ label: src.label, source: src.source, kind: 'field', licence: 'Synthetic test data', permits: { analysis: true, redistribution: src.redistribution }, timezone: tz, valueKind: 'class', map: f.guess });
    assert.equal(f.guess.time, 'time'); assert.equal(f.guess.value, 'level');
    await assert.rejects(() => call('validation:import', A.id, f.token, { ...meta({ label: 'G', source: 'Google Maps export', redistribution: false }) }), /Google licence or written agreement/);
    await assert.rejects(() => call('validation:import', A.id, f.token, { ...meta({ label: 'N', source: 'Team', redistribution: false }), licence: '' }), /licence/);
    const pv = await call('validation:preview', A.id, f.token, meta({ label: 'Mock truth', source: 'Mock tile server (simulated ground truth)', redistribution: true }));
    assert.equal(pv.records, 66); assert.equal(pv.usable, 65); assert.equal(pv.hows.local, 30); assert.equal(pv.hows.offset, 35);
    assert.equal(pv.check.sameSource, true, 'data from the capture provider is the same source');
    const m1 = await call('validation:import', A.id, f.token, meta({ label: 'Mock truth', source: 'Mock tile server (simulated ground truth)', redistribution: true }));
    const f2 = await call('validation:pick', A.id, csv);
    const m2 = await call('validation:import', A.id, f2.token, meta({ label: 'Field team', source: 'Field team (test fixture)', redistribution: false }));
    assert.deepEqual([m1.id, m1.sameSource, m2.id, m2.sameSource], ['RF001', true, 'RF002', false]);
    r = await call('validation:run', A.id);
    const o = r.overview;
    assert.equal(o.consistency.refs.length, 1); assert.equal(o.consistency.refs[0].meta.id, 'RF001');
    assert.equal(o.independent.refs.length, 1); assert.equal(o.independent.refs[0].meta.id, 'RF002');
    const items = r.items.filter(x => x.src === 'RF002');
    assert.equal(items.length, 66);
    const main = items.slice(0, 60);
    const cmpd = main.map((x, i) => [x, truth[i]]).filter(([x]) => x.status === 'matched' || x.status === 'mismatch');
    const unpert = cmpd.filter(([, t]) => !t.perturbed).map(([x]) => x), pert = cmpd.filter(([, t]) => t.perturbed).map(([x]) => x);
    // Points where Argus has (almost) no colour around the point are Not Verifiable, never counted as agreement.
    const nv = main.map((x, i) => [x, truth[i]]).filter(([x]) => x.status !== 'matched' && x.status !== 'mismatch');
    for (const [x, t] of nv) console.log(`     not compared: ${x.reason} · matched ${x.linkId} ${x.linkName || ''} (${x.functional}) at ${x.dist} m · source road ${t.road.id} ${t.road.name || ''} rank ${t.road.rank} ${t.road.hw}`);
    assert.ok(nv.length <= 6 && nv.every(([x]) => x.status === 'not_verifiable' && /observed (no|only)/.test(x.reason)), JSON.stringify(nv.map(([x]) => x.reason)));
    assert.ok(main.every(x => Math.abs(x.dtMin) <= 2.1 && x.dist < 3), 'nearest snapshot within the drawn offset; points on the road');
    const agree = unpert.filter(x => x.status === 'matched').length / unpert.length;
    for (const [, t] of cmpd) t.near = nearest(t.s.lat, t.s.lon, t.road, t.when);
    const dis = cmpd.filter(([x, t]) => !t.perturbed && x.status === 'mismatch');
    for (const [x, t] of dis) console.log(`     disagreement: truth ${t.cls}, Argus ${x.argusCls} on ${t.road.name || t.road.id} (rank ${t.road.rank}); Argus: ${x.spacing}${x.nextRoad ? ` (${x.nextRoad.name || x.nextRoad.id} ${x.nextRoad.m} m)` : ''}; nearest other coloured road ${t.near ? `${t.near.rd.name || t.near.rd.id} at ${t.near.d.toFixed(1)} m, class ${t.near.cls}` : 'none'}`);
    const explained = dis.filter(([x, t]) => t.near && t.near.d <= 27 && x.argusCls === t.near.cls);
    const flagged = dis.filter(([x]) => x.spacing === 'Beside another road');
    const clear = cmpd.filter(([x, t]) => !t.perturbed && x.spacing === 'No road alongside');
    const agreeClear = clear.filter(([x]) => x.status === 'matched').length / clear.length;
    console.log(`     ${explained.length} of ${dis.length} disagreements read the true colour of a road drawn within 27 m; Argus flagged ${flagged.length}; where Argus found no road alongside: ${clear.length} points, agreement ${Math.round(agreeClear * 1000) / 10}%`);
    assert.ok(explained.length >= dis.length - 1, 'disagreements come from roads drawn on top at this zoom');
    assert.ok(flagged.length >= dis.length - 1, 'and the comparisons say so');
    // Unambiguous in the image: no other coloured road within 27 m, or it has the same class at that time.
    const unamb = cmpd.filter(([, t]) => !t.perturbed && (!t.near || t.near.d > 27 || t.near.cls === t.cls));
    const agreeU = unamb.filter(([x]) => x.status === 'matched').length / unamb.length;
    console.log(`     unambiguous in the image: ${unamb.length} points, agreement ${Math.round(agreeU * 1000) / 10}%`);
    assert.ok(unamb.length >= 20 && agreeU >= 0.95, `agreement ${Math.round(agreeU * 100)}% on ${unamb.length} unambiguous points`);
    assert.ok(clear.length >= 10 && agreeClear >= 0.95, `agreement ${Math.round(agreeClear * 100)}% on ${clear.length} points with no road alongside`);
    assert.ok(agree >= 0.75, `overall agreement ${Math.round(agree * 100)}%`);
    assert.ok(r.overview.independent.refs[0].metrics.strata.spacing.length === 2, 'metrics split by road spacing');
    assert.ok(cmpd.every(([x, t]) => t.perturbed || x.status !== 'matched' || x.argusCls === t.cls));
    console.log(`     mock ground truth: ${cmpd.length} of 60 compared, agreement ${Math.round(agree * 1000) / 10}% on all unperturbed points, ${pert.filter(x => x.status === 'mismatch').length} of ${pert.length} perturbed caught`);
    assert.ok(pert.filter(x => x.status === 'mismatch').length >= pert.length - 1, 'perturbed references are caught');
    const tail = items.slice(60);
    assert.ok(tail.slice(0, 2).every(x => x.status === 'not_verifiable' && /no traffic colour/.test(x.reason)), JSON.stringify(tail.slice(0, 2).map(x => x.reason)));
    assert.ok(tail.slice(2, 5).every(x => x.status === 'not_verifiable' && /no snapshot within ±10 min \(nearest 15 min\)/.test(x.reason)));
    assert.equal(tail[5].status, 'invalid');
    const M = o.independent.refs[0].metrics;
    assert.equal(M.n, cmpd.length); assert.equal(M.total, 66); assert.equal(M.numeric.mae, null);
    assert.equal(M.verdict.outcome, M.agreement >= 0.8 ? 'pass' : 'fail');
    assert.ok(o.independent.combined && o.independent.combined.n === cmpd.length);
    // An invalid snapshot makes its comparisons Invalid (the next snapshot is an hour away); restoring brings them back.
    const key = main[0].key;
    await call('snapshots:setState', A.id, [key], 'invalid', 'test');
    r = await call('validation:run', A.id);
    const onKey = r.items.filter(x => x.src === 'RF002' && x.dtMin != null && x.key === key);
    assert.ok(onKey.length >= 5 && onKey.every(x => x.status === 'invalid' && /marked invalid/.test(x.reason)));
    await call('snapshots:setState', A.id, [key], 'clear', '');
    // Reviewer corrections with an audit trail; Google traffic readings only for recent snapshots.
    await call('validation:review', A.id, [{ item: 'RF002:0', action: 'review', status: 'invalid', note: 'surveyor on the service road' }]);
    await assert.rejects(() => call('validation:review', A.id, [{ item: 'RF002:1', action: 'google', gmCls: 2, gmDtMin: 2000 }]), /current traffic/);
    await call('validation:review', A.id, [{ item: 'RF002:1', action: 'google', gmGeom: true }]);
    await assert.rejects(() => call('validation:review', A.id, [{ item: '../x', action: 'review' }]), /Unknown review item/);
    r = await call('validation:run', A.id);
    const it0 = r.items.find(x => x.id === 'RF002:0');
    assert.equal(it0.status, 'invalid'); assert.equal(it0.reason, 'surveyor on the service road'); assert.ok(it0.auto && it0.auto.status);
    assert.equal(r.overview.independent.google.geometry.correct, 1);
    // The image-review sample: stratified, both periods, stretches with and without colour.
    const sm = await call('validation:sample', A.id);
    r = await call('validation:run', A.id);
    const S = r.items.filter(x => x.kind === 'sample');
    assert.equal(S.length, sm.items); assert.ok(S.length >= 30);
    assert.ok(S.every(x => x.status === 'pending' && /^SM01-S\d{3}$/.test(x.id) && x.geom.length >= 2));
    assert.deepEqual([...new Set(S.map(x => x.period))].sort(), ['off-peak', 'peak']);
    assert.ok(new Set(S.map(x => x.argusCls)).size >= 3, 'several classes in the sample');
    await call('validation:review', A.id, [{ item: S[0].id, action: 'review', seen: S[0].argusCls, issues: [] }, { item: S[1].id, action: 'review', seen: S[1].argusCls === 0 ? 2 : 0, issues: [S[1].argusCls === 0 ? 'missing_segment' : 'false_detection'] }]);
    r = await call('validation:run', A.id);
    const sv = r.overview.consistency.sample;
    assert.equal(sv.metrics.n, 2); assert.equal(sv.metrics.byStatus.matched, 1); assert.equal(sv.metrics.byStatus.mismatch, 1);
    assert.equal(sv.metrics.verdict.outcome, 'insufficient');
    const hist = await call('validation:history', A.id, 'RF002:0');
    assert.equal(hist.length, 1); assert.equal(hist[0].status, 'invalid'); assert.ok(hist[0].by != null);
    // Crops for side-by-side review: original and processed, with the stretch in image pixels.
    const crop = await call('validation:crop', A.id, { key: S[0].key, geom: S[0].geom, mode: 'traffic', outW: 400 });
    assert.ok(crop.src.startsWith('data:image/jpeg;base64,') && crop.w === 400 && crop.line.length === S[0].geom.length);
    assert.ok(crop.line.every(([x, y]) => x >= 0 && x <= crop.w && y >= 0 && y <= crop.h), 'the stretch lies inside the crop');
    // Exports: values of a reference without redistribution rights are withheld; no Google readings anywhere.
    const g = await call('validation:export', A.id, 'geojson');
    const gj = JSON.parse(fs.readFileSync(g.path, 'utf8'));
    const by = id => gj.features.filter(x => x.properties.id.startsWith(id));
    assert.ok(by('RF001').some(x => x.properties.reference_class), 'redistribution permitted: values exported');
    assert.ok(by('RF002').length > 50 && by('RF002').every(x => x.properties.reference_class == null && x.properties.reference_withheld));
    assert.ok(gj.features.every(x => !Object.keys(x.properties).some(k => /^gm|google/i.test(k))), 'no Google check fields');
    const x = await call('validation:export', A.id, 'xlsx');
    assert.equal(fs.readFileSync(x.path).subarray(0, 2).toString(), 'PK');
    const h = await call('validation:export', A.id, 'html');
    const html = fs.readFileSync(h.path, 'utf8');
    for (const s of ['Capture quality', 'Source consistency', 'Independent accuracy', 'withheld (licence)', 'MAE', 'Mock truth', 'Field team']) assert.ok(html.includes(s), s);
    const s2 = JSON.parse(fs.readFileSync(path.join(P.dir(A.id), 'validation', 'summary.json'), 'utf8'));
    assert.equal(s2.independent.refs[0].id, 'RF002'); assert.equal(s2.consistency.sample.n, 2);
    // The report lists the newest 60 notes and says that there are more.
    assert.ok(/<h2>Reviewer notes<\/h2><ul>/.test(html) && html.includes('surveyor on the service road'));
    await call('validation:review', A.id, Array.from({ length: 61 }, (_, i) => ({ item: 'RF002:0', action: 'review', status: 'invalid', note: `note ${i + 1}.` })));
    const h2 = fs.readFileSync((await call('validation:export', A.id, 'html')).path, 'utf8'), noted = require(path.join(APP, 'modules', 'validation', 'lib', 'validation')).readReviews(P.dir(A.id)).entries.filter(e => e.note && e.gmCls == null).length;
    assert.ok(noted > 60 && h2.includes(`The newest 60 of ${noted} notes. The Excel export lists all of them.`));
    assert.ok(h2.includes('note 61.') && h2.includes('note 2.') && !h2.includes('note 1.') && !h2.includes('surveyor on the service road'));
    // Removal keeps the files and the history.
    await call('validation:removeRef', A.id, 'RF001', 'test');
    assert.deepEqual((await call('validation:refs', A.id)).map(m => m.id), ['RF002']);
    assert.ok(fs.readdirSync(path.join(P.dir(A.id), 'validation', 'references', '.removed')).some(n => n.startsWith('RF001_')));
  });

  await test('MP4 time-lapse through the platform ffmpeg', async () => {
    const ff = platform.findFfmpeg('');
    assert.ok(ff.ok, 'ffmpeg found: ' + JSON.stringify(ff));
    const file = path.join(out, 'timelapse.mp4');
    const args = ['-hide_banner', '-y', '-f', 'image2pipe', '-framerate', '4', '-c:v', 'mjpeg', '-i', '-', ...platform.encoderArgs(ff.encoder, {}), '-movflags', '+faststart', '-r', '24', file];
    const proc = spawn(ff.path, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '';
    proc.stderr.on('data', b => { err += b; });
    const frames = P.frames(A.id).slice(0, 12);
    for (const f of frames) {
      const jpg = nativeImage.createFromPath(path.join(P.framePath(A.id, f.date, f.hhmm), 'preview.jpg')).resize({ width: 640, height: 360 }).toJPEG(85);
      if (!proc.stdin.write(jpg)) await new Promise(r => proc.stdin.once('drain', r));
    }
    proc.stdin.end();
    const code = await new Promise(r => proc.on('close', r));
    assert.equal(code, 0, err.slice(-400));
    const info = require('../support/video-info').videoInfo(file, ff.path);
    assert.equal(info.width, 640); assert.equal(info.pixFmt, 'yuv420p');
    assert.ok(Math.abs(info.duration - 3) < 0.2, 'duration ' + info.duration);
    console.log(`     ${ff.source} ffmpeg ${ff.version}, encoder ${ff.encoder} → ${info.codec}`);
  });

  if (ONLINE) await test('ESA WorldCover land cover is read live (online)', async () => {
    const lcmod = require(path.join(APP, 'modules', 'roads', 'lib', 'landcover'));
    const meta = await lcmod.fetchLandcover(P.load(A.id), () => {});
    assert.ok(meta.width > 100 && meta.height > 100);
    const c = ctxm.get(P.load(A.id));
    assert.ok(c.hasLandcover && c.composition(aoi.orient(POLY)).landcover.some(x => x.label === 'Built-up'));
  });

  if (SAMPLES) await test('sample exports written to samples/', async () => buildSamples({ P, capture, ctxm, aoi, exporter, network, mock, putContext, local }));

  await mock.close();
  const failed = results.filter(r => !r.ok).length;
  const report = { when: new Date().toISOString(), electron: process.versions.electron, platform: platform.describe(), work: WORK, results };
  fs.writeFileSync(path.join(WORK, 'integration-report.json'), JSON.stringify(report, null, 1));
  console.log(`\n${results.length - failed} passed, ${failed} failed · report ${path.join(WORK, 'integration-report.json')}`);
  app.exit(failed ? 1 : 0);
});

// Sample project: two weekdays of simulated captures every 20 minutes over the real OSM network.
async function buildSamples({ P, capture, ctxm, aoi, exporter, network, putContext, local }) {
  const dir = path.join(ROOT, 'samples');
  const S = P.create({
    name: 'Sample study - central Chh. Sambhajinagar (SIMULATED traffic)', city: 'Chhatrapati Sambhajinagar, Maharashtra', provider: 'mock', zoom: 15,
    schedule: { intervalMin: 20, start: '07:00', end: '21:00', fromDate: '2026-12-14', toDate: '2026-12-15', enabled: false },
    studyArea: { kind: 'polygon', geometry: aoi.orient(POLY), source: 'sample', name: 'Central study area', mask: true }, bbox: aoi.bbox(POLY),
  });
  putContext(S.id);
  await require(path.join(APP, 'modules', 'roads', 'lib', 'landcover')).fetchLandcover(P.load(S.id), () => {});
  for (const day of [14, 15]) for (let m = 7 * 60; m <= 21 * 60; m += 20) await capture.captureFrame(P.load(S.id), { slot: local(2026, 12, day, Math.floor(m / 60), m % 60), takenAt: local(2026, 12, day, Math.floor(m / 60), m % 60) });
  const p = P.load(S.id);
  for (const f of P.frames(S.id)) ctxm.matchStoredFrame(p, f.date, f.hhmm);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'geojson'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'csv'), { recursive: true });
  await exporter.run(S.id, { format: 'xlsx' }, path.join(dir, 'Argus_sample_report.xlsx'));
  await exporter.run(S.id, { format: 'geojson', options: { layers: ['study_area', 'capture_extent', 'road_segment', 'corridor', 'recurring_stretch', 'junction', 'congestion_hotspot'] } }, path.join(dir, 'Argus_sample_all_layers.geojson'));
  await exporter.run(S.id, { format: 'geojson', options: { mode: 'split' } }, path.join(dir, 'geojson'));
  await exporter.run(S.id, { format: 'csv', options: { datasets: Object.keys(exporter.DATASETS).filter(k => k !== 'stretches') } }, path.join(dir, 'csv'));
  await exporter.run(S.id, { format: 'boundary', options: { boundaryFormat: 'geojson' } }, path.join(dir, 'sample_study_area.geojson'));
  await exporter.run(S.id, { format: 'boundary', options: { boundaryFormat: 'kml' } }, path.join(dir, 'sample_study_area.kml'));
  fs.writeFileSync(path.join(WORK, 'sample-project-id.txt'), S.id);
  console.log(`     sample project ${S.id}: ${P.frames(S.id).length} snapshots → ${dir}`);
}
