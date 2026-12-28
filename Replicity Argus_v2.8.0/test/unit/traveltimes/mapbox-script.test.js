'use strict';
// The Mapbox collector of Argus gives the results of the original Python script. Both run against the same test server
// (test/support/mock-mapbox.js) with normal answers and every kind of failure, and their CSV and GeoJSON files are
// compared cell by cell; only the times of the run may differ. Needs Python 3 with requests and openpyxl (skipped
// without them). When a folder with recorded results of the script is given (ARGUS_LINKTT_DIR), the derived columns
// of every recorded row are worked out again too.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const TT = require('../../../app/modules/traveltimes/lib/ttmath');
const MB = require('../../../app/modules/traveltimes/lib/mapbox');
const mock = require('../../support/mock-mapbox');

const SCRIPT = path.join(__dirname, '..', '..', '..', 'docs', 'reference', 'mapbox_collector.py');
const PY = process.platform === 'win32' ? 'python' : 'python3';
process.env.PYTHONDONTWRITEBYTECODE = '1';   // no __pycache__ beside the script in docs/reference
const hasPy = spawnSync(PY, ['-c', 'import requests, openpyxl'], { encoding: 'utf8' }).status === 0;
const parse = csv => { const [h, ...rows] = require('../../../app/core/lib/tableread').readTable(Buffer.from(csv), 'x.csv').sheets[0].rows; return rows.filter(r => r.some(v => v != null)).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] == null ? '' : String(r[i])]))); };

// Made-up subpaths; the scenario of each one is chosen by its position.
const SCEN = ['ok', 'ok', 'notypical', 'noroute', 'emptyroutes', 'zero', '422', '500', '500once', '429once', 'badjson', 'droponce', 'drop'];
const defs = SCEN.map((s, i) => { const start = { lat: +(20.01 + i * 0.013).toFixed(6), lon: +(75.31 + i * 0.007).toFixed(6) }, end = { lat: +(start.lat + 0.009).toFixed(6), lon: +(start.lon + 0.0125).toFixed(6) };
  const straight = TT.haversineM(start.lat, start.lon, end.lat, end.lon);
  return { id: 'SP' + i, ref: String(9000 + i), route: 'Route, ' + (i % 3), name: `A${i} to B${i}`, from: 'A' + i, to: 'B' + i, start, end, refLengthM: +(straight * [1.03, 1.08, 1.2, 1.04][i % 4]).toFixed(1) }; });
const scenarioOf = coords => SCEN[defs.findIndex(d => coords.startsWith(`${d.start.lon.toFixed(6)},`))];

test('the port and the Python script write the same rows and geometries for the same answers', { skip: hasPy ? false : 'Python 3 with requests and openpyxl is not installed' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-mbx-'));
  const server = await mock.start({ scenario: scenarioOf, factor: c => 1 + (scenarioOf(c).length % 5) / 7 });
  try {
    const lf = path.join(dir, 'links.json'), out = path.join(dir, 'out');
    fs.mkdirSync(out);
    fs.writeFileSync(lf, JSON.stringify(defs.map(d => ({ name: d.ref, route: d.route, direction: d.name, from: d.from, to: d.to, lat1: d.start.lat, lon1: d.start.lon, lat2: d.end.lat, lon2: d.end.lon, distance: d.refLengthM }))));
    // Rounding: ordinary values, exact ties and near ties, both signs.
    const pairs = [[0.125, 2], [0.375, 2], [2.5, 0], [-0.125, 2], [1.005, 2], [2.675, 2], [5663.405, 2], [1.2465, 3], [0.0625, 3], [-7.845, 2], [24.625, 2], [100, 2], [-0.001, 2]];
    for (let i = 0; i < 400; i++) pairs.push([Math.sin(i * 12.9898) * 437.58, i % 4]);
    fs.writeFileSync(lf + '.round.json', JSON.stringify(pairs));
    const log = await new Promise((res, rej) => { let t = '', e = ''; const p = spawn(PY, [path.join(__dirname, '..', '..', 'support', 'run_reference_collector.py'), SCRIPT, server.url, lf, out]); p.stdout.on('data', d => { t += d; }); p.stderr.on('data', d => { e += d; }); p.on('exit', c => (c ? rej(new Error(e)) : res(t))); });
    const rounded = JSON.parse(log.match(/^ROUND (.*)$/m)[1]);
    pairs.forEach(([v, d], i) => assert.equal(TT.round(v, d), rounded[i] === 0 ? 0 : rounded[i], `round(${v}, ${d})`));
    const pyRequests = server.requests.slice();
    server.reset();
    const env = { token: mock.VALID, fetch, limiter: new MB.RateLimiter(300), opts: { congestion: false, base: server.url }, waitFactor: 0.01 };
    env.limiter.gap = 1;
    const { results, fatal } = await MB.fetchRound(defs, env);
    assert.equal(fatal, null);
    // Same requests: address, parameters and number of tries.
    const norm = a => a.map(r => `${r.profile}|${r.coords}|${r.n}|${Object.keys(r.params).sort().map(k => k + '=' + r.params[k]).join('&')}`).sort();
    assert.deepEqual(norm(server.requests), norm(pyRequests));
    // Same rows.
    const py = parse(fs.readFileSync(path.join(out, 'LinkTT_2026-12-21_18-30-00.csv'), 'utf8'));
    const slot = Date.parse('2026-12-21T18:30:00+05:30');
    const js = parse([TT.LINKTT_COLUMNS.join(','), ...defs.map((d, i) => { const r = results[i]; const row = TT.linkttRow(d, Object.assign({}, r, { slot, round: slot, geom: r.geometry ? 'x' : null })); return TT.LINKTT_COLUMNS.map(k => (/[",]/.test(row[k]) ? `"${row[k]}"` : row[k])).join(','); })].join('\r\n'));
    assert.equal(py.length, defs.length);
    const TIMES = new Set(['snapshot_started_ist', 'request_started_ist', 'response_received_ist']);
    // Two intended differences, both only in the wording of a failed reading: an answer with code "Ok" but without a
    // route is "Ok" in the script and "No route" here; an unreadable answer is "JSONDecodeError" (the name of a Python
    // class) in the script and "Invalid response" here.
    for (const [sc, theirs, ours] of [['emptyroutes', 'Ok', 'No route'], ['badjson', 'JSONDecodeError', 'Invalid response']]) {
      const row = py[SCEN.indexOf(sc)];
      assert.equal(row.type, 'Failed'); assert.equal(row.status, theirs); row.status = ours;
    }
    py.forEach((row, i) => { for (const k of TT.LINKTT_COLUMNS) if (TIMES.has(k)) assert.equal(!!row[k], !!js[i][k], `${SCEN[i]} ${k}`); else assert.equal(js[i][k], row[k], `${SCEN[i]} ${k}`); });
    assert.deepEqual(js.map(r => r.status), ['OK', 'OK', 'OK', 'NoRoute', 'No route', 'Invalid or missing route duration/distance', 'HTTP 422', 'HTTP 500', 'OK', 'OK', 'Invalid response', 'OK', 'ConnectionError']);
    // Same geometry and unrounded values.
    const g = JSON.parse(fs.readFileSync(path.join(out, 'LinkTT_2026-12-21_18-30-00.geojson'), 'utf8')).features;
    const mine = defs.map((d, i) => ({ d, r: results[i] })).filter(x => x.r.geometry);
    assert.equal(g.length, mine.length);
    g.forEach((f, i) => { assert.deepEqual(f.geometry.coordinates, mine[i].r.geometry); assert.equal(f.properties.api_distance_m, mine[i].r.dist); assert.equal(f.properties.travel_time_min, mine[i].r.dur / 60); });
  } finally { await server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('recorded results of the script: every derived column is reproduced from the unrounded values', { skip: process.env.ARGUS_LINKTT_DIR ? false : 'ARGUS_LINKTT_DIR is not set' }, () => {
  const dir = process.env.ARGUS_LINKTT_DIR;
  let rows = 0;
  for (const f of fs.readdirSync(dir).filter(x => /^LinkTT_\d.*\.csv$/.test(x))) {
    const geo = new Map(JSON.parse(fs.readFileSync(path.join(dir, f.replace(/csv$/, 'geojson')), 'utf8')).features.map(x => [x.properties.subpath_id, x.properties]));
    for (const r of parse(fs.readFileSync(path.join(dir, f), 'utf8'))) {
      const p = geo.get(r.subpath_id);
      if (!p) continue;
      rows++;
      const d = TT.derive({ dur: p.travel_time_min * 60, typ: null, dist: p.api_distance_m }, p.reference_distance_m);
      assert.equal(TT.round(d.travelMin), +r.travel_time); assert.equal(TT.round(d.distM), +r.api_distance); assert.equal(TT.round(d.speedKmh), +r.average_speed_kmh);
      assert.equal(TT.round(d.deviationPct), +r.distance_deviation_pct); assert.equal(d.check, r.distance_validation);
      // The unrounded typical time is not in the recorded files: the delay is checked to the precision of the CSV.
      if (r.historic !== '') { const e = TT.derive({ dur: p.travel_time_min * 60, typ: +r.historic * 60, dist: p.api_distance_m }, p.reference_distance_m); assert.ok(Math.abs(e.delayMin - +r.delay_vs_typical_min) <= 0.0101); assert.ok(Math.abs(e.ratio - +r.current_to_typical_ratio) <= 0.0035); }
    }
  }
  assert.ok(rows > 0);
  console.log(`     ${rows} recorded readings reproduced`);
});
