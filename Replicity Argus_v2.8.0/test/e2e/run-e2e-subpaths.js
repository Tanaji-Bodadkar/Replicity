#!/usr/bin/env node
'use strict';
// End-to-end check of Subpaths (Links view): launches the real app, imports a subpath table through the import dialog
// (ARGUS_OPEN_FILE), opens a subpath, colours the map by one snapshot, adds a subpath by hand with its reverse,
// exports the results (ARGUS_SAVE_DIR) and checks the files independently. Screenshots: <work>/shots.
//   node test/e2e/run-e2e-subpaths.js
//       a test project on the sample-area OSM network with three synthetic observation files (labelled test data)
//   node test/e2e/run-e2e-subpaths.js --project <project folder> --table <xlsx|csv>
//       a COPY of an existing project (project.json, context, links and the frames' frame.json + obs.bin); the source
//       folder is only read.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { exportFrom } = require('../support/window');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-sp-'));
const PROJ = path.join(WORK, 'projects'), OUT = path.join(WORK, 'exports'), SHOTS = path.join(WORK, 'shots');
for (const d of [PROJ, OUT]) fs.mkdirSync(d, { recursive: true });
const obsIO = require(path.join(ROOT, 'app', 'core', 'lib', 'obs'));

function copyProject(src, id) {
  const dst = path.join(PROJ, id);
  fs.mkdirSync(path.join(dst, 'frames'), { recursive: true });
  const p = JSON.parse(fs.readFileSync(path.join(src, 'project.json'), 'utf8'));
  p.id = id;
  if (p.schedule) p.schedule.enabled = false;
  fs.writeFileSync(path.join(dst, 'project.json'), JSON.stringify(p, null, 1));
  for (const d of ['context', 'links']) if (fs.existsSync(path.join(src, d))) fs.cpSync(path.join(src, d), path.join(dst, d), { recursive: true });
  let n = 0;
  for (const date of fs.readdirSync(path.join(src, 'frames'))) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    for (const hhmm of fs.readdirSync(path.join(src, 'frames', date))) {
      if (!/^\d{4}$/.test(hhmm)) continue;
      const s = path.join(src, 'frames', date, hhmm), t = path.join(dst, 'frames', date, hhmm);
      if (!fs.existsSync(path.join(s, 'frame.json'))) continue;
      fs.mkdirSync(t, { recursive: true });
      for (const f of ['frame.json', 'obs.bin', 'preview.jpg']) if (fs.existsSync(path.join(s, f))) fs.copyFileSync(path.join(s, f), path.join(t, f));
      n++;
    }
  }
  return { id, name: p.name, frames: n };
}
// Test project: sample-area network (Chh. Sambhajinagar, OSM) with three synthetic observation files on one road.
function syntheticProject() {
  const id = 'sp-e2e';
  const dst = path.join(PROJ, id);
  fs.mkdirSync(path.join(dst, 'context'), { recursive: true });
  const net = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz'))));
  net.fetched = net.fetched || '2026-01-01T00:00:00.000Z';
  fs.writeFileSync(path.join(dst, 'context', 'network.json'), JSON.stringify(net));
  const lats = net.roads.flatMap(r => r.geom.map(g => g[0])), lons = net.roads.flatMap(r => r.geom.map(g => g[1]));
  const bbox = { s: Math.min(...lats), w: Math.min(...lons), n: Math.max(...lats), e: Math.max(...lons) };
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(dst, 'project.json'), JSON.stringify({ id, name: 'Subpath E2E (synthetic observations)', city: 'Chhatrapati Sambhajinagar', created: now, updated: now, provider: 'google', zoom: 15, bbox, timezone: 'Asia/Kolkata', schemaVersion: 3, schedule: { intervalMin: 5, start: '08:00', end: '09:00', enabled: false } }, null, 1));
  // The longest two-way named road with at least 600 m: its ends make the first subpath and its reverse.
  const L = require(path.join(ROOT, 'app', 'core', 'lib', 'geo')).makeLocal((bbox.s + bbox.n) / 2, (bbox.w + bbox.e) / 2);
  const len = r => { let m = 0; for (let i = 1; i < r.geom.length; i++) { const a = L.fwd(...r.geom[i - 1]), b = L.fwd(...r.geom[i]); m += Math.hypot(b[0] - a[0], b[1] - a[1]); } return m; };
  const road = net.roads.filter(r => !r.oneway && r.name && r.rank >= 3).map(r => [r, len(r)]).sort((a, b) => b[1] - a[1])[0];
  const [r, m] = road;
  const bins = Math.ceil(m / 20) + 1;
  const date = new Date().toISOString().slice(0, 10);
  const frames = [['0800', () => new Uint8Array(bins).fill(1)], ['0805', () => { const b = new Uint8Array(bins).fill(1); b.fill(3, 0, Math.floor(bins / 2)); return b; }], ['0810', null]];
  for (const [hhmm, mk] of frames) {
    const fdir = path.join(dst, 'frames', date, hhmm);
    fs.mkdirSync(fdir, { recursive: true });
    fs.writeFileSync(path.join(fdir, 'frame.json'), JSON.stringify({ date, hhmm, takenAt: new Date(`${date}T${hhmm.slice(0, 2)}:${hhmm.slice(2)}:00+05:30`).toISOString(), provider: 'google', zoom: 15, synthetic: true, stats: { traffic: 0, free: 0, slow: 0, heavy: 0, severe: 0, ci: 0, slowShare: 0 }, spots: [] }));
    obsIO.write(fdir, { net: net.fetched, bin: 20, bbox: [bbox.s, bbox.w, bbox.n, bbox.e], takenAt: null, spots: [] }, mk ? new Map([[r.id, mk()]]) : new Map());
  }
  const a = r.geom[0], b = r.geom[r.geom.length - 1];
  const csv = path.join(WORK, 'subpaths.csv');
  fs.writeFileSync(csv, ['subpath_id,route,direction,from,to,start_lat,start_lon,end_lat,end_lon,length_km',
    `T1,"${r.name}","${r.name} forward",West,East,${a[0]},${a[1]},${b[0]},${b[1]},${(m / 1000).toFixed(3)}`,
    `T2,"${r.name}","${r.name} backward",East,West,${b[0]},${b[1]},${a[0]},${a[1]},${(m / 1000).toFixed(3)}`].join('\n'));
  return { id, name: 'Subpath E2E', frames: 3, table: csv, expect: { rows: 2, lengthM: m } };
}

async function main() {
  const src = arg('--project'), table = arg('--table');
  const P = src ? Object.assign(copyProject(path.resolve(src), 'sp-real'), { table: path.resolve(table) }) : syntheticProject();
  const ok = s => `'PASS ' + ${JSON.stringify(s)}`;
  const check = (cond, label) => ({ eval: `(${cond}) ? ${ok(label)} : 'FAIL ' + ${JSON.stringify(label)}` });
  const btn = (scope, text) => `[...document.querySelectorAll(${JSON.stringify(scope)})].find(b => b.textContent.trim().startsWith(${JSON.stringify(text)}))`;
  const panel = "document.querySelector('#lkPanel')";
  const steps = [
    { wait: 1500 },
    { clickSel: `.pcard[data-id="${P.id}"]` }, { waitFor: `A.S.project && A.S.project.id === '${P.id}' && !A.homeVisible()`, timeout: 15000 }, { wait: 800 },
    { eval: "A.setView('links'); 'links'" }, { waitFor: "document.querySelector('#lkPanel') && !document.querySelector('#lkPanel').classList.contains('lv-loading') && document.querySelector('#lkPanel').children.length > 0", timeout: 60000 }, { wait: 800 },
    { eval: `(${btn('#view-links .vhead button', 'Subpaths')}).click(); 'subpaths'` },
    { waitFor: `${panel}.textContent.includes('No subpaths yet')`, timeout: 20000 },
    check(`${panel}.textContent.includes('No subpaths yet')`, 'empty state explains what to do'),
    { shot: '00-empty' },
    { eval: `(${btn('#lkPanel button', 'Import Excel or CSV')}).click(); 'import'` },
    { waitFor: "document.querySelector('.sp-imp') && /subpaths? found/.test(document.querySelector('.sp-imp').textContent)", timeout: 20000 }, { wait: 400 },
    check(`/${P.expect ? P.expect.rows : '\\d+'} subpaths? found/.test(document.querySelector('.sp-imp').textContent)`, 'import dialog finds the subpaths'),
    { shot: '01-import' },
    { eval: `(${btn('.modal button', 'Import')}).click(); 'go'` },
    { waitFor: "document.querySelectorAll('.sp-tbl tbody tr.r').length > 0", timeout: 60000 }, { wait: 800 },
    check(P.expect ? `document.querySelectorAll('.sp-tbl tbody tr.r').length === ${P.expect.rows}` : "document.querySelectorAll('.sp-tbl tbody tr.r').length > 0", 'list shows every imported subpath'),
    check("![...document.querySelectorAll('.sp-tbl tbody tr.r')].some(r => r.textContent.includes('Not routed'))", 'every subpath is routed'),
    check("A.linkData.K.lines.size === 0 && !document.querySelector('#lkLegend').children.length", 'only subpaths are drawn (Argus links and their legend hidden)'),
    { shot: '02-list' },
    { clickSel: '.sp-tbl tbody tr.r' }, { waitFor: "document.querySelector('.sp-kv')", timeout: 20000 }, { wait: 900 },
    check("document.querySelector('.sp-kv').textContent.includes('Argus route')", 'detail shows the route check'),
    check(`${panel}.textContent.includes('Congested share by snapshot')`, 'detail shows the per-snapshot series'),
    { shot: '03-detail' },
    { eval: "(() => { const r = document.querySelector('.sp-series tbody tr.r'); if (r) r.click(); return !!r; })()" },
    { waitFor: `${panel}.textContent.includes('Map: colours on')`, timeout: 20000 }, { wait: 700 },
    check(`${panel}.textContent.includes('Map: colours on')`, 'choosing a snapshot colours the route by that snapshot'),
    { shot: '04-snapshot' },
    // Add a subpath by hand (with its reverse) from the first route's end points.
    { eval: `(() => { const d = A.S && [...document.querySelectorAll('.sp-kv')].length; ${btn('#lkPanel button', 'All subpaths')}.click(); return d; })()` },
    { waitFor: "document.querySelectorAll('.sp-tbl tbody tr.r').length > 0", timeout: 20000 },
    { eval: `(${btn('#lkPanel button', 'Add')}).click(); 'add'` }, { waitFor: "document.querySelector('.sp-form')", timeout: 10000 },
    // Paste a Google Maps directions link into the start field: start and end are filled from it.
    { eval: "(async () => { const d = await argus.subpaths.analyse(A.S.project.id, A.filter.apiQ()); const it = d.defs[0]; window.__sp = it; const e = document.querySelectorAll('.sp-form input.input')[0]; e.value = 'https://www.google.com/maps/dir/' + it.start.lat + ',' + it.start.lon + '/' + it.end.lat + ',' + it.end.lon + '/@' + it.start.lat + ',' + it.start.lon + ',13z/data=!4m2!4m1!3e0'; e.dispatchEvent(new Event('input')); return it.ref; })()" },
    { wait: 400 },
    check("(() => { const i = document.querySelectorAll('.sp-form input.input'); return i[0].value === (+__sp.start.lat).toFixed(6) + ', ' + (+__sp.start.lon).toFixed(6) && i[1].value === (+__sp.end.lat).toFixed(6) + ', ' + (+__sp.end.lon).toFixed(6); })()", 'a Google Maps directions link fills start and end'),
    // Type the end point the wrong way round: it is read as longitude, latitude, flagged and still routed.
    { eval: "(() => { const e = document.querySelectorAll('.sp-form input.input')[1]; e.value = __sp.end.lon + ', ' + __sp.end.lat; e.dispatchEvent(new Event('input')); return e.value; })()" },
    { waitFor: "document.querySelector('#spPrev') && /longitude, latitude/.test(document.querySelector('#spPrev').textContent)", timeout: 20000 },
    check("/longitude, latitude/.test(document.querySelector('#spPrev').textContent) && /Argus route/.test(document.querySelector('#spPrev').textContent)", 'swapped coordinates are recognised, flagged and routed'),
    { eval: "(() => { const set = (i, v) => { const e = document.querySelectorAll('.sp-form input.input')[i]; e.value = v; e.dispatchEvent(new Event('input')); }; set(1, __sp.end.lat + ', ' + __sp.end.lon); set(2, 'MANUAL-1'); return 'ok'; })()" },
    { eval: "(() => { const c = document.querySelector('.sp-form input[type=checkbox]'); c.click(); return c.checked; })()" },
    { waitFor: "document.querySelector('#spPrev') && /Argus route/.test(document.querySelector('#spPrev').textContent)", timeout: 20000 },
    check("/Argus route/.test(document.querySelector('#spPrev').textContent)", 'add form previews the route'),
    { shot: '05-add' },
    { eval: `(${btn('#lkPanel button', 'Add subpath')}).click(); 'save'` },
    { waitFor: "document.querySelector('.sp-kv') && document.querySelector('.big-name').textContent.includes('MANUAL-1')", timeout: 20000 },
    check("document.querySelector('.big-name').textContent.trim() === 'MANUAL-1'", 'manual subpath saved and opened (title not repeated)'),
    check(`(async () => (await argus.subpaths.list(A.S.project.id)).items.some(x => x.ref === 'MANUAL-1-R'))()`, 'reverse direction added'),
    // Exports (ARGUS_SAVE_DIR: no file dialogs).
    { eval: "argus.subpaths.export(A.S.project.id, 'series-csv', A.filter.apiQ()).then(r => r && r.target)" },
    { eval: "argus.subpaths.export(A.S.project.id, 'summary-csv', A.filter.apiQ()).then(r => r && r.target)" },
    { eval: "argus.subpaths.export(A.S.project.id, 'geojson', A.filter.apiQ()).then(r => r && r.target)" },
    { eval: `(${btn('#lkPanel button', 'All subpaths')}).click(); 'list'` }, { waitFor: "document.querySelectorAll('.sp-tbl tbody tr.r').length > 0", timeout: 20000 },
    { wait: 900 }, { shot: '06-list-after-add' },
    // Leaving Subpaths brings the Argus links back.
    { eval: `(${btn('#lkPanel button', 'All links')}).click(); 'links'` }, { waitFor: "A.linkData.K.lines.size > 0", timeout: 30000 },
    check("!A.subpaths.active() && A.linkData.K.lines.size > 0", 'All links returns to the Argus links'),
    { eval: "document.querySelectorAll('.toast').forEach(t => t.remove()); 'toasts cleared'" }, ...exportFrom('Subpaths', '/Summary by subpath/'), { waitFor: "/Saved .*subpaths_summary/.test(document.body.innerText)", timeout: 20000 },
    check("!A.subpaths.active() && /Saved .*subpaths_summary/.test(document.body.innerText)", 'the Export button saves the subpaths while their list is closed'),
    // The manual explains the feature (Wards and links → Subpaths) and its limitation.
    { eval: "A.openManual('Wards and links'); 'manual'" }, { waitFor: "[...document.querySelectorAll('.modal h3')].some(h => h.textContent === 'Subpaths')", timeout: 10000 },
    check("[...document.querySelectorAll('.modal h3')].some(h => h.textContent === 'Subpaths') && /not travel time, speed or delay/.test(document.querySelector('.modal').textContent)", 'manual has the Subpaths section'),
    { eval: "(() => { const h = [...document.querySelectorAll('.modal h3')].find(x => x.textContent === 'Subpaths'); h.scrollIntoView(); return 'scrolled'; })()" }, { wait: 400 }, { shot: '07-manual' },
    { key: 'Escape' }, { wait: 400 },
    { eval: "A.openManual('Limitations'); 'limits'" }, { wait: 400 },
    check("document.querySelectorAll('.modal').length === 1 && /both directions of a subpath read the same colour/.test([...document.querySelectorAll('.modal')].pop().textContent)", 'manual lists the subpath limitation'),
    { quit: true },
  ];
  fs.writeFileSync(path.join(WORK, 'steps.json'), JSON.stringify(steps, null, 1));
  const env = Object.assign({}, process.env, { ARGUS_SAVE_DIR: OUT, ARGUS_OPEN_FILE: P.table, ARGUS_BG: '1' });
  console.log(`E2E work folder: ${WORK}`);
  const code = await new Promise(res => {
    const p = spawn(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'app', `--projects-root=${PROJ}`, `--user-data=${path.join(WORK, 'userData')}`, '--no-maximize', '--no-resume', `--drive=${path.join(WORK, 'steps.json')}`], { cwd: ROOT, env, stdio: 'ignore' });
    const timer = setTimeout(() => p.kill(), 6 * 60000);
    p.on('exit', c => { clearTimeout(timer); res(c); });
  });
  const log = fs.existsSync(path.join(SHOTS, 'driver.log')) ? fs.readFileSync(path.join(SHOTS, 'driver.log'), 'utf8') : '';
  const results = [];
  for (const line of log.split('\n')) {
    const m = line.match(/=> "(PASS|FAIL) (.+)"$/);
    if (m) results.push({ name: m[2], ok: m[1] === 'PASS' });
    if (/FAILED:|RENDERER GONE|console\[3\]/.test(line)) results.push({ name: 'driver: ' + line.slice(11, 220), ok: false });
  }
  const add = (name, v, detail) => results.push({ name, ok: !!v, detail });
  const files = fs.readdirSync(OUT);
  const find = re => files.find(f => re.test(f));
  const series = find(/subpaths_by_snapshot.*\.csv$/), summary = find(/subpaths_summary.*\.csv$/), gj = find(/subpaths_routes.*\.geojson$/);
  const csvRows = f => fs.readFileSync(path.join(OUT, f), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (series) {
    const rows = csvRows(series);
    const head = rows[0].split(',');
    add('series CSV has the definition and result columns', ['subpath_id', 'argus_route_length_m', 'length_check', 'snapshot_local', 'coverage_pct', 'congested_share_pct', 'congestion_index'].every(c => head.includes(c)), rows[0]);
    add('series CSV has one row per subpath and snapshot', rows.length - 1 === (P.expect ? (P.expect.rows + 2) * P.frames : rows.length - 1), `${rows.length - 1} rows`);
  } else add('series CSV written', false);
  if (summary) add('summary CSV has one row per subpath', csvRows(summary).length - 1 === (P.expect ? P.expect.rows + 2 : csvRows(summary).length - 1)); else add('summary CSV written', false);
  if (gj) {
    const errs = require(path.join(ROOT, 'app', 'core', 'lib', 'geojson')).validate(JSON.parse(fs.readFileSync(path.join(OUT, gj), 'utf8')));
    add('routes GeoJSON is valid RFC 7946', !errs.length, errs.slice(0, 3).join('; '));
  } else add('routes GeoJSON written', false);
  const store = path.join(PROJ, P.id, 'subpaths', 'subpaths.json');
  add('definitions stored in the project folder', fs.existsSync(store) && JSON.parse(fs.readFileSync(store, 'utf8')).items.length >= 2);
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.detail && !r.ok ? ` (${r.detail})` : ''}`);
  const failed = results.filter(r => !r.ok);
  fs.writeFileSync(path.join(WORK, 'e2e-subpaths-report.json'), JSON.stringify({ when: new Date().toISOString(), platform: process.platform, project: src ? 'copy of ' + src : 'synthetic', results }, null, 1));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed (app exit ${code}). Shots: ${SHOTS}`);
  process.exit(failed.length || !results.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
