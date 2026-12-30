'use strict';
// The project of the window test run-e2e-maps.js: six snapshots of one day over real OSM roads, taken from the simulated tile
// server. Three are complete (08:30, 09:30, 18:30), 12:30 has no display tiles, as from versions before 2.8, at 17:30 one tile
// did not arrive, and the display tiles of 19:30 are damaged. expected.json holds a check sum of every tile the server draws.
//   ARGUS_TEST_DIR=<folder> TZ=Asia/Kolkata node scripts/run-electron.js test/support/map-project.js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..'), APP = path.join(ROOT, 'app'), OUT = process.env.ARGUS_TEST_DIR;
app.setPath('userData', path.join(OUT, 'builderData'));
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const mocks = require('./mock-tiles'), { sum } = require('./tile-sum'), network = mocks.loadNetwork(path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz')), mock = await mocks.start({ network });
  process.env.ARGUS_MOCK_TILES = mock.url;
  const LIB = path.join(APP, 'modules', 'trafficmap', 'lib'), P = require(path.join(APP, 'core', 'lib', 'projects')), aoi = require(path.join(APP, 'core', 'lib', 'aoi')), capture = require(path.join(LIB, 'capture')), PNG = require(path.join(LIB, 'png')),
    ctx = require(path.join(APP, 'modules', 'roads', 'lib', 'context'));
  P.setRoot(path.join(OUT, 'projects'));
  const area = aoi.orient({ type: 'Polygon', coordinates: [[[75.312, 19.861], [75.346, 19.859], [75.349, 19.884], [75.331, 19.876], [75.315, 19.885], [75.312, 19.861]]] });
  const p = P.create({ name: 'Map look', city: 'Chh. Sambhajinagar', bbox: aoi.bbox(area), studyArea: { kind: 'polygon', geometry: area, source: 'test', mask: true }, provider: 'mock', zoom: 15, timezone: 'Asia/Kolkata' });
  fs.mkdirSync(path.join(P.dir(p.id), 'context'), { recursive: true });
  fs.writeFileSync(path.join(P.dir(p.id), 'context', 'network.json'), JSON.stringify(network));
  const tile = mocks.createRenderer(network), sums = {}, date = '2026-12-14', sumOf = async (z, x, y, when) => { const d = await PNG.decode(tile(z, x, y, when, 2)); return sum(Uint32Array.from(d.idx, i => { const c = d.colours[i]; return (c >>> 24) | ((c >>> 16) & 255) << 8 | ((c >>> 8) & 255) << 16; })); };
  let levels = null, gap = null;
  for (const [h, mi] of [[8, 30], [9, 30], [12, 30], [17, 30], [18, 30], [19, 30]]) {
    const when = new Date(2026, 11, 14, h, mi), hhmm = `${String(h).padStart(2, '0')}${mi}`;
    capture.setDetail(() => (h === 12 ? 'off' : 'map0'));
    if (h === 17) { const l = levels[0]; gap = { z: l.z, x: l.x0 + (l.nx >> 1), y: l.y0 + (l.ny >> 1) }; }
    mock.state.failTile = h === 17 ? (kind, z, x, y, k) => kind === 'traffic' && k === 2 && z === gap.z && x === gap.x && y === gap.y : null;
    const f = (await capture.captureFrame(P.load(p.id), { slot: when, takenAt: when })).frame;
    ctx.matchStoredFrame(P.load(p.id), f.date, f.hhmm);
    if (f.view && !levels) levels = f.view.levels;
    if (f.view) { sums[hhmm] = {}; for (const l of levels) for (let y = l.y0; y < l.y0 + l.ny; y++) for (let x = l.x0; x < l.x0 + l.nx; x++) sums[hhmm][`${l.z}/${x}/${y}`] = await sumOf(l.z, x, y, when); }
    if (h === 19) { const file = path.join(P.framePath(p.id, date, hhmm), 'view.bin'); fs.writeFileSync(file, fs.readFileSync(file).subarray(0, 300)); }
  }
  sums.base = {}; for (const l of levels) for (let y = l.y0; y < l.y0 + l.ny; y++) for (let x = l.x0; x < l.x0 + l.nx; x++) sums.base[`${l.z}/${x}/${y}`] = await sumOf(l.z, x, y, null);
  fs.writeFileSync(path.join(OUT, 'expected.json'), JSON.stringify({ id: p.id, date, levels, gap, sums }));
  await mock.close();
  app.exit(0);
}).catch(e => { console.error(e.stack); app.exit(1); });
