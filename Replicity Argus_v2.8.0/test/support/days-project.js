'use strict';
// The project of the window test run-e2e-days.js: twelve snapshots of two past days over real OSM roads, taken from the
// simulated tile server. One snapshot (15 December, 09:30) comes without any traffic colour and one (18:30, the evening peak of
// that day) is marked invalid. Beside the project: a link network of another "source" and a complete archive of the project.
//   ARGUS_TEST_DIR=<folder> TZ=Asia/Kolkata node scripts/run-electron.js test/support/days-project.js
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..'), APP = path.join(ROOT, 'app'), OUT = process.env.ARGUS_TEST_DIR;
app.setPath('userData', path.join(OUT, 'builderData'));
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  const mocks = require('./mock-tiles'), network = mocks.loadNetwork(path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz')), mock = await mocks.start({ network });
  process.env.ARGUS_MOCK_TILES = mock.url;
  const P = require(path.join(APP, 'core', 'lib', 'projects')), capture = require(path.join(APP, 'modules', 'trafficmap', 'lib', 'capture')), ctx = require(path.join(APP, 'modules', 'roads', 'lib', 'context')), exporter = require(path.join(APP, 'modules', 'exports', 'lib'));
  P.setRoot(path.join(OUT, 'projects'));
  const p = P.create({ name: 'Two days', city: 'Chh. Sambhajinagar', bbox: { s: 19.858, w: 75.312, n: 19.880, e: 75.346 }, provider: 'mock', zoom: 15, timezone: 'Asia/Kolkata' });
  fs.mkdirSync(path.join(P.dir(p.id), 'context'), { recursive: true });
  fs.writeFileSync(path.join(P.dir(p.id), 'context', 'network.json'), JSON.stringify(network));
  for (const day of [14, 15]) for (const h of [8, 9, 10, 17, 18, 19]) {
    const when = new Date(2026, 11, day, h, 30);
    mock.state.blank = day === 15 && h === 9;
    const f = (await capture.captureFrame(P.load(p.id), { slot: when, takenAt: when })).frame;
    ctx.matchStoredFrame(P.load(p.id), f.date, f.hhmm);
  }
  P.setQa(p.id, ['2026-12-15 1830'], 'invalid', 'Wrong capture time', { by: 'test' });

  // A link network with IDs of its own: three roads of the area, and one line far away from every road.
  const named = network.roads.filter(r => r.name && r.rank >= 4 && r.geom.length > 4 && r.geom.every(([lat, lon]) => lat > 19.86 && lat < 19.878 && lon > 75.314 && lon < 75.344)).slice(0, 3);
  const line = (id, road, coordinates) => ({ type: 'Feature', properties: { seg_id: id, road }, geometry: { type: 'LineString', coordinates } });
  fs.writeFileSync(path.join(OUT, 'city-links.geojson'), JSON.stringify({ type: 'FeatureCollection', features: [
    ...named.map((r, i) => line(`CITY-${i + 1}`, r.name, r.geom.map(([lat, lon]) => [lon, lat]))), line('CITY-9', 'Bypass (proposed)', [[75.40, 19.80], [75.41, 19.81]])] }));
  await exporter.run(p.id, { format: 'project', filters: {}, options: { container: 'zip', includeRaw: true } }, path.join(OUT, 'archive.zip'));

  fs.writeFileSync(path.join(OUT, 'expected.json'), JSON.stringify({ id: p.id, name: p.name, roads: named.map(r => r.name),
    frames: P.frames(p.id).map(f => ({ date: f.date, hhmm: f.hhmm, km: f.links.congKm, ci: f.stats.ci, px: f.stats.trafficPx, excluded: f.excluded })) }, null, 1));
  await mock.close();
  app.exit(0);
}).catch(e => { console.error(e); app.exit(1); });
