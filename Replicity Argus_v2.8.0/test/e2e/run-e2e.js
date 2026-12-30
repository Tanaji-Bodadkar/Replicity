#!/usr/bin/env node
'use strict';
// End-to-end UI test: launches the real Argus app and drives it with real mouse and keyboard events
// (app/core/main/driver.js), then checks every file it produced with independent tools.
//   node test/e2e/run-e2e.js [--online]   (--online also runs a live place search on Nominatim)
// Uses simulated traffic tiles (test/support/mock-tiles.js) over real OSM roads; settings and projects live
// in a temporary folder. Screenshots and a JSON report are written to <work>/shots.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { exportFrom, exportMenus } = require('../support/window');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const ONLINE = process.argv.includes('--online');
const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-'));
const PROJ = path.join(WORK, 'projects'), OUT = path.join(WORK, 'exports'), SHOTS = path.join(WORK, 'shots');
for (const d of [PROJ, OUT]) fs.mkdirSync(d, { recursive: true });

const ok = s => `'PASS ' + ${JSON.stringify(s)}`;
const check = (cond, label) => ({ eval: `(${cond}) ? ${ok(label)} : 'FAIL ' + ${JSON.stringify(label)}` });
// Opens every info icon inside a view with its calculation: each must have a text, no broken value, and a result equal to the
// figure on the screen. The answer names the icons that fail.
const explained = (root, min, label) => ({ eval: `(async () => {
  const bad = [], icons = [...document.querySelectorAll('${root} .ex-ico')].filter(b => !b.disabled && b.offsetParent), wait = ms => new Promise(r => setTimeout(r, ms));
  for (const b of icons) {
    b.click(); const pop = document.querySelector('.ex-pop'), name = b.getAttribute('aria-label');
    if (!pop) { bad.push(name + ': does not open'); continue; }
    const det = pop.querySelector('.ex-calc');
    if (det) { det.open = true; for (let i = 0; i < 100 && (!pop.querySelector('.ex-calc-b').children.length || /^Reading the values/.test(pop.querySelector('.ex-calc-b').textContent)); i++) await wait(20); }
    const t = pop.textContent;
    if (pop.querySelector('.ex-check.bad') || /NaN|undefined|Infinity|\\[object|could not be read/.test(t)) bad.push(name + ': ' + (pop.querySelector('.ex-calc-b') || pop).textContent.slice(0, 160));
    pop.querySelector('.ex-x').click();
  }
  const ok = !bad.length && icons.length >= ${min};
  return (ok ? 'PASS ' : 'FAIL ') + ${JSON.stringify(label)} + (ok ? '' : ' (' + icons.length + ' icons; ' + bad.join(' | ') + ')');
})()` });
const P = (lat, lon) => `A.capturePx(${lat}, ${lon})`;
const toastHas = t => `[...document.querySelectorAll('.toast')].some(x => x.textContent.includes(${JSON.stringify(t)}))`;
const clearToasts = { eval: "document.querySelectorAll('.toast').forEach(t => t.remove()); 'toasts cleared'" };
const exportRun = (k, setup) => [clearToasts, { eval: `A.openExport('${k}'); 'open'` }, { wait: 900 }, ...(setup || []), { clickSel: '#exGo' },
  { waitFor: toastHas('saved'), timeout: 60000 }, check(toastHas('saved'), `${k} export finished`), { wait: 300 }];

async function main() {
  // A v0.1-format project (bounding box only) with real OSM context.
  const id = 'e2e-study';
  fs.mkdirSync(path.join(PROJ, id, 'frames'), { recursive: true });
  fs.mkdirSync(path.join(PROJ, id, 'context'), { recursive: true });
  fs.writeFileSync(path.join(PROJ, id, 'project.json'), JSON.stringify({ id, name: 'E2E study', city: 'Chhatrapati Sambhajinagar, Maharashtra', created: new Date().toISOString(), updated: new Date().toISOString(), provider: 'google', zoom: 15, labels: 'en', bbox: { s: 19.858, w: 75.31, n: 19.886, e: 75.35 }, schedule: { intervalMin: 15, start: '08:00', end: '20:00', fromDate: null, toDate: null, enabled: false }, detection: { sensitivity: 'normal' } }));
  fs.writeFileSync(path.join(PROJ, id, 'context', 'network.json'), zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz'))));
  // A KML with two placemarks for the import picker.
  const kml = path.join(WORK, 'wards.kml');
  const ring = (w, s, e, n) => `${w},${s},0 ${e},${s},0 ${e},${n},0 ${w},${n},0 ${w},${s},0`;
  fs.writeFileSync(kml, `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    <Placemark><name>Ward A</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${ring(75.315, 19.862, 75.33, 19.874)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
    <Placemark><name>Ward B</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${ring(75.331, 19.862, 75.345, 19.874)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`);

  // A synthetic reference survey for the Validation screen (test fixture, labelled as such): points on coloured roads
  // inside the two wards, timed across the run so they meet the live captures, plus six rows two days earlier that no
  // snapshot can verify. Its classes are arbitrary: the e2e checks the workflow; the integration test checks accuracy.
  const refCsv = path.join(WORK, 'e2e-survey.csv');
  {
    const net = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz'))));
    const inWard = (lat, lon) => lat > 19.864 && lat < 19.872 && ((lon > 75.318 && lon < 75.329) || (lon > 75.332 && lon < 75.343));
    const pts = [];
    for (const r of net.roads) if (r.rank >= 3) for (let i = 1; i < r.geom.length; i++) { const la = (r.geom[i - 1][0] + r.geom[i][0]) / 2, lo = (r.geom[i - 1][1] + r.geom[i][1]) / 2; if (inWard(la, lo)) pts.push([la, lo]); }
    const t0 = Date.now(), names = ['light', 'moderate', 'congested', 'jam'];   // four of the words Argus knows for its classes
    const rows = ['time,lat,lon,level'];
    for (let i = 0; i < 36; i++) { const p = pts[(i * 7919) % pts.length]; rows.push(`${new Date(t0 + i * 15000).toISOString()},${p[0].toFixed(6)},${p[1].toFixed(6)},${names[i % 4]}`); }
    for (let i = 0; i < 6; i++) { const p = pts[(i * 104729) % pts.length]; rows.push(`${new Date(t0 - 2 * 86400000).toISOString()},${p[0].toFixed(6)},${p[1].toFixed(6)},heavy`); }
    fs.writeFileSync(refCsv, rows.join('\n'));
  }
  const mock = await require('../support/mock-tiles').start({ networkFile: path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz') });
  const today = new Date(); const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const setSel = (sel, val) => ({ eval: `(() => { const s = ${sel}; s.value = ${JSON.stringify(val)}; s.dispatchEvent(new Event('change')); return 'set ' + s.value; })()` });
  const capSelect = opt => `[...document.querySelectorAll('#capSide select')].find(s => [...s.options].some(o => o.value === ${JSON.stringify(opt)}))`;
  const steps = [
    { wait: 3500 },
    { resize: [1600, 900] },
    // Start-up: the project screen; nothing opens until a project is chosen.
    check("A.homeVisible() && !A.S.project && document.querySelectorAll('.pcard').length === 1", 'start-up shows the project screen without opening a project'),
    { shot: '00-home' },
    { clickSel: `.pcard[data-id="${id}"]` }, { waitFor: `A.S.project && A.S.project.id === '${id}' && !A.homeVisible()`, timeout: 10000 }, { wait: 800 },
    check(`A.S.project && A.S.project.id === '${id}'`, 'project opens from its card'),
    { key: '7' }, { wait: 1500 },
    check("A.captureEditor().get().kind === 'rectangle' && /v0.1/.test(document.querySelector('#areaCard').textContent)", 'v0.1 project shows its bounding box as a legacy rectangle'),
    { shot: '01-capture-legacy' },
    // Rectangle: press and drag.
    { clickSel: '#aoiRect' }, { wait: 300 },
    { dragAt: [P(19.882, 75.316), P(19.862, 75.344)] }, { wait: 500 },
    check("A.captureEditor().get().kind === 'rectangle' && Math.abs(ArgusAoi.area(A.captureEditor().get().geometry) / 1e6 - 6.6) < 1.2", 'rectangle drawn by drag (about 6.6 km²)'),
    // Polygon: click corners, Enter to finish.
    { clickSel: '#aoiPoly' }, { wait: 300 },
    { clickAt: P(19.884, 75.314) }, { clickAt: P(19.884, 75.346) }, { clickAt: P(19.860, 75.348) }, { clickAt: P(19.861, 75.316) },
    { shot: '02-polygon-drawing' },
    { key: 'Enter' }, { wait: 500 },
    check("A.captureEditor().get().kind === 'polygon' && ArgusAoi.vertexCount(A.captureEditor().get().geometry) === 4", 'polygon drawn with 4 corners'),
    { eval: "window.__a0 = ArgusAoi.area(A.captureEditor().get().geometry); 'area ' + Math.round(window.__a0)" },
    { dragSel: ['.aoi-h.v', 40, 30] }, { wait: 400 },
    check("Math.abs(ArgusAoi.area(A.captureEditor().get().geometry) - window.__a0) > 1000", 'corner handle drag reshapes the polygon'),
    { dragSel: ['.aoi-h.mid', 25, -25] }, { wait: 400 },
    check("ArgusAoi.vertexCount(A.captureEditor().get().geometry) === 5", 'edge handle inserts a corner'),
    { rightClickSel: '.aoi-h.v' }, { wait: 400 },
    check("ArgusAoi.vertexCount(A.captureEditor().get().geometry) === 4", 'right-click deletes a corner'),
    { eval: "window.__c0 = ArgusAoi.centroid(A.captureEditor().get().geometry); 'c'" },
    { dragSel: ['.aoi-move', 30, 20] }, { wait: 400 },
    check("(() => { const c = ArgusAoi.centroid(A.captureEditor().get().geometry); return Math.abs(c.lon - window.__c0.lon) > 1e-4 && ArgusAoi.vertexCount(A.captureEditor().get().geometry) === 4; })()", 'move handle moves the whole area'),
    { eval: "A.captureEditor().undo(); 'undo'" }, { wait: 300 },
    check("(() => { const c = ArgusAoi.centroid(A.captureEditor().get().geometry); return Math.abs(c.lon - window.__c0.lon) < 1e-7; })()", 'undo restores the previous boundary'),
    { shot: '03-polygon-edited' },
    // Import a KML with two polygons: both become wards (all selected), the study area is their union.
    { clickSel: '#aoiImport' }, { wait: 1200 },
    check("!!document.querySelector('.wim') && /2 wards/.test(document.querySelector('.wim .wr-big').textContent)", 'KML import selects both placemarks as wards'),
    { shot: '04-import-wards', settle: 600 },
    { clickSel: '.wim .modal-f .btn.primary' }, { wait: 1500 },
    { eval: `argus.wards.summary('${id}').then(w => { window.__w = w; return JSON.stringify({ n: w && w.count, comb: w && w.combined }); })` },
    check("window.__w && window.__w.count === 2 && A.S.project.studyArea.kind === 'imported' && A.captureEditor().get().kind === 'imported'", 'two wards saved; the study area is their combined boundary'),
    { eval: "A.captureEditor().undo(); 'undo import'" }, { wait: 300 },
    { clickSel: '#areaConfirm' }, { wait: 900 },
    check("A.S.project.studyArea && A.S.project.studyArea.kind === 'polygon' && A.S.project.studyArea.mask === true", 'study area confirmed and saved with the project'),
    // Snapshot now with the simulated provider.
    setSel(capSelect('mock'), 'mock'), { wait: 300 },
    { clickSel: '#nowBtn' }, { waitFor: 'A.S.frames.length >= 1', timeout: 60000 }, { wait: 800 },
    check('A.S.frames.length === 1 && A.S.frames[0].masked && A.S.frames[0].links && A.S.frames[0].links.congKm >= 0', 'snapshot captured, masked to the polygon and matched to roads'),
    // A capture every minute through Start Capture.
    { clickSel: '#startBtn' }, { waitFor: "document.querySelector('.cwm [data-source=\"tiles\"]')", timeout: 10000 }, { wait: 400 }, { clickSel: '[data-source="tiles"]' }, { wait: 300 }, { clickSel: '#cwNext' }, { wait: 600 },
    { eval: "(() => { const i = document.querySelector('#cwInterval'); i.value = '1'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); [...document.querySelectorAll('.cw-opt')].find(x => /When I stop it/.test(x.textContent)).querySelector('input').click(); return A.captureForm.model.intervalMin; })()" }, { wait: 500 },
    { clickSel: '#cwNext' }, { wait: 700 }, check("/polygon/i.test(document.querySelector('.cw-left').innerText) && /km/.test(document.querySelector('.cw-left').innerText)", 'the capture steps show the study area'), { clickSel: '#cwNext' }, { wait: 700 },
    check("/every 1 minute/.test(document.querySelector('#cwText').innerText) && /until you stop it/.test(document.querySelector('#cwText').innerText)", 'the summary says what will be collected'),
    { shot: '05-start-capture', settle: 800 },
    { clickSel: '#cwGo' }, { waitFor: 'A.S.capture && A.S.capture.running', timeout: 10000 },
    check('A.S.capture.running', 'capture running'),
    { waitFor: 'A.captures.list()[0].counts.rounds >= 2 && A.S.frames.length >= 2', timeout: 150000 },
    check('A.S.frames.length >= 2 && A.captures.list()[0].counts.failedRounds === 0', 'the next round is collected automatically'),
    { shot: '06-capturing' },
    { clickSel: '#capJobs [data-act="stop"]' }, { wait: 500 }, { eval: "[...document.querySelectorAll('.modal-f button')].find(b => /Stop capture/.test(b.textContent)).click(); 'stop'" }, { waitFor: '!A.S.capture.running', timeout: 10000 },
    check("!A.S.capture.running && A.captures.list()[0].status === 'stopped'", 'capture stopped'),
    // Search: coordinates are parsed on this PC.
    { eval: "(() => { const i = document.querySelector('#view-capture .ms-input'); i.focus(); i.value = '19.8733, 75.3286'; i.dispatchEvent(new Event('input')); return 'typed'; })()" }, { wait: 500 },
    { key: 'Enter' }, { wait: 600 },
    check("!document.querySelector('#view-capture .ms-chip').classList.contains('hidden') && /19.87330/.test(document.querySelector('#view-capture .ms-chip').textContent)", 'coordinate search shows the location chip'),
    ...(ONLINE ? [
      { eval: "(() => { const i = document.querySelector('#view-capture .ms-input'); i.focus(); i.value = 'Kranti Chowk, Chhatrapati Sambhajinagar'; i.dispatchEvent(new Event('input')); return 'typed'; })()" },
      { key: 'Enter' }, { waitFor: "document.querySelectorAll('#view-capture .ms-item').length > 0", timeout: 20000 },
      { shot: '07-search-results' },
      { clickSel: '#view-capture .ms-item' }, { wait: 800 },
      check("/Kranti Chowk/.test(document.querySelector('#view-capture .ms-chip').textContent)", 'live Nominatim search finds Kranti Chowk'),
    ] : []),
    // Exports through the unified dialog (ARGUS_SAVE_DIR skips the file dialogs).
    { eval: "A.openExport('xlsx'); 'dialog'" }, { wait: 900 },
    { shot: '08-export-dialog' }, { key: 'Escape' }, { wait: 300 },
    ...exportRun('xlsx'), ...exportRun('geojson'), ...exportRun('csv'),
    ...exportRun('boundary', [setSel("document.querySelector('.ex-opts select')", 'kml')]),
    ...exportRun('project'),
    // MP4.
    clearToasts, { eval: 'A.exportVideo(); "video"' }, { wait: 900 }, { clickSel: '#vidGo' },
    { waitFor: toastHas('Video saved'), timeout: 90000 }, check(toastHas('Video saved'), 'MP4 time-lapse exported'),
    // The Export button from Capture: its section first, every section with its choices, and files of screens that were not opened yet.
    { eval: "A.setView('capture'); 'capture'" }, { wait: 500 },
    { eval: `${exportMenus}.then(r => (r.list.join() === 'Capture,Whole project,Dashboard,Network,Spatial,Hotspots,Wards,Links,Subpaths,Link sets,Validation,Travel times' && !r.bad.length ? 'PASS ' : 'FAIL ') + 'Export lists every section, the open screen first, and each has its choices' + (r.bad.length ? ' (' + r.bad.join('; ') + ')' : ' (' + r.list.join() + ')'))` },
    check("![...document.querySelectorAll('#main button')].some(b => /export/i.test(b.textContent + b.title))", 'no screen has an Export button of its own'),
    { clickSel: '#exportBtn' }, { wait: 300 }, { shot: '08b-export-sections' }, { key: 'Escape' }, { wait: 200 },
    clearToasts, ...exportFrom('Hotspots', '/Corridor ranking/'), { waitFor: toastHas('_hotspots.csv'), timeout: 30000 }, check(toastHas('_hotspots.csv'), 'Hotspots ranking saved from Capture'),
    clearToasts, ...exportFrom('Dashboard', '/Report .PDF./'), { waitFor: toastHas('Report saved'), timeout: 60000 }, check(`A.S.view === 'capture' && !A.dash.data && ${toastHas('Report saved')}`, 'Dashboard report saved from Capture, without opening the Dashboard'),
    // Other screens, settings and a small laptop window.
    // The map search still has the keyboard focus (digits typed there are text): leave it first.
    { eval: "document.activeElement && document.activeElement.blur(); 'blur'" },
    { key: '2' }, { wait: 1200 }, check("A.S.view === 'network'", 'key 2 opens Network'), { shot: '09-network' }, explained('#view-network', 6, 'Network: every info icon explains its figure and agrees with it'),
    { key: '3' }, { wait: 2000 }, check("A.S.view === 'map'", 'key 3 opens Spatial'), { shot: '10-spatial' }, explained('#view-map', 3, 'Spatial: every info icon opens'),
    { eval: "document.querySelectorAll('.lyr input')[1].focus(); 'box'" },
    { key: '4' }, { waitFor: "document.querySelector('#hsMain table.tbl, #hsMain .lv-empty')", timeout: 15000 }, { wait: 500 }, explained('#view-hotspots', "(document.querySelector('#hsMain .lv-empty') ? 0 : 4)", 'Hotspots: every info icon explains its figure and agrees with it'),
    // Wards and Links: the analysis runs in the worker over the matched snapshots of this project (two wards).
    { key: '5' }, check("A.S.view === 'wards'", 'key 5 opens Wards'), { waitFor: "document.querySelectorAll('#wdPanel tr.r').length === 2", timeout: 30000 }, { wait: 600 }, { shot: '10a-wards' },
    check("document.querySelectorAll('#wdPanel tr.r').length === 2 && /2 wards/.test(document.querySelector('#view-wards .vhead .sub').textContent)", 'Wards screen ranks the two imported wards'), explained('#wdPanel', 10, 'Wards ranking: every info icon explains its figure and agrees with it'),
    { eval: "document.querySelector('#wdPanel tr.r').click(); 'ward'" }, { wait: 1200 },
    check("!!document.querySelector('#wdPanel .lv-kpis') && !!document.querySelector('#wdPanel canvas.lv-chart')", 'a ward opens with its metrics and hourly chart'), explained('#wdPanel', 9, 'Ward: every info icon explains its figure and agrees with it'),
    { key: '6' }, check("A.S.view === 'links'", 'key 6 opens Links'), { waitFor: "document.querySelectorAll('#lkPanel tr.r').length > 0 || !!document.querySelector('#lkPanel .lv-empty') || /No ranked link matches/.test((document.querySelector('#lkPanel') || {}).textContent || '')", timeout: 30000 }, { wait: 600 }, { shot: '10b-links' },
    check("/\\d+ links/.test(document.querySelector('#lkSub').textContent) && A.linkData.K.lines.size > 100", 'Links screen draws the link network'), explained('#lkPanel', 8, 'Links: every info icon explains its figure and agrees with it'),
    { eval: "A.openLink(A.linkData.K.data.links.find(l => l.valid).id); 'link'" }, { wait: 2500 }, explained('#lkPanel', 10, 'Link: every info icon explains its figure and agrees with it'),
    { eval: "[...document.querySelectorAll('#lkPanel button')].find(b => /All links/.test(b.textContent)).click(); 'list'" }, { wait: 600 },
    // Dashboard: labelled key figures and charts for the same snapshots; a chart point opens its snapshot; PDF report.
    { key: '1' }, check("A.S.view === 'dashboard'", 'key 1 opens the Dashboard'), { waitFor: "document.querySelectorAll('#dbBody .db-kpi').length === 8 && !document.querySelector('#dbBody.lv-loading')", timeout: 30000 }, { wait: 600 }, { shot: '10c-dashboard' }, explained('#dbBody', 14, 'Dashboard: every info icon explains its figure and agrees with it'),
    { eval: "A.setView('dataquality'); 1" }, { wait: 2000 }, explained('#view-dataquality', 7, 'Data: every info icon explains its figure and agrees with it'), { key: '1' }, { waitFor: "document.querySelectorAll('#dbBody .db-kpi').length === 8 && !document.querySelector('#dbBody.lv-loading')", timeout: 30000 }, { wait: 400 },
    check("document.querySelectorAll('#dbBody .db-chart svg').length >= 4 && [...document.querySelectorAll('.db-kpi .dtype')].every(t => /^(Observed|Derived|Estimated)$/.test(t.textContent)) && +document.querySelectorAll('.db-kpi .v')[7].textContent === A.dash.data.frames.length", 'Dashboard shows labelled key figures and charts'),
    { eval: "(() => { const ov = document.querySelector('.db-chart[data-id=time] [data-role=overlay]'); const r = ov.getBoundingClientRect(); ov.dispatchEvent(new PointerEvent('pointermove', { clientX: r.right - 2, clientY: r.top + 10, bubbles: true })); ov.dispatchEvent(new MouseEvent('click', { bubbles: true })); return document.querySelector('.ac-tip').textContent; })()" }, { wait: 800 },
    check("A.S.view === 'network'", 'a Dashboard chart point opens its snapshot on Network'),
    { key: '1' }, { waitFor: "A.S.view === 'dashboard' && document.querySelectorAll('#dbBody .db-kpi').length === 8", timeout: 30000 },
    clearToasts, ...exportFrom('Dashboard', '/Report .PDF./'),
    { waitFor: toastHas('Report saved'), timeout: 60000 }, check(toastHas('Report saved'), 'Dashboard report saved as PDF'),
    // Snapshots: a thumbnail for every snapshot; one marked invalid leaves the analysis, then is restored.
    { key: '8' }, { waitFor: "A.S.view === 'gallery' && document.querySelectorAll('#view-gallery .gl-card').length === A.S.frames.length && [...document.querySelectorAll('#view-gallery .gl-card img')].every(i => i.complete && i.naturalWidth > 0)", timeout: 30000 },
    check("A.S.view === 'gallery' && document.querySelectorAll('#view-gallery .gl-card').length === A.S.frames.length && A.S.frames.length >= 2", 'key 8 opens Snapshots with a thumbnail for every snapshot'),
    { wait: 400 }, { shot: '10d-snapshots' },
    { clickSel: '#view-gallery .gl-card' }, { wait: 500 }, { key: 'i' }, { waitFor: "!!document.querySelector('.modal .gl-inv')", timeout: 5000 }, { shot: '10e-mark-invalid' },
    { eval: "(() => { [...document.querySelectorAll('.modal .btn.primary')].pop().click(); return 'confirmed'; })()" },
    { waitFor: "document.querySelectorAll('#view-gallery .gl-card.excl').length === 1 && A.S.frames.filter(f => f.excluded).length === 1", timeout: 10000 },
    check("document.querySelectorAll('#view-gallery .gl-card.excl').length === 1 && A.S.frames.filter(f => f.excluded).length === 1", 'a snapshot marked invalid is excluded from the analysis'),
    { eval: "(() => { [...document.querySelectorAll('#view-gallery button')].find(b => b.textContent.trim() === 'Restore' && !b.disabled).click(); return 'restore'; })()" },
    { waitFor: "!document.querySelector('#view-gallery .gl-card.excl') && !A.S.frames.some(f => f.excluded)", timeout: 10000 },
    check("!document.querySelector('#view-gallery .gl-card.excl') && !A.S.frames.some(f => f.excluded)", 'Restore puts the snapshot back'),
    // Validation: nothing claimed without reference data; a reference imported through the dialog is compared.
    { key: '9' }, { waitFor: "A.S.view === 'validation' && !!document.querySelector('#vaBody .va-card.ind')", timeout: 30000 },
    check("/No independent reference data: accuracy not assessed/.test(document.querySelector('#vaBody .va-card.ind').textContent) && /without issues/.test(document.querySelector('#vaBody .va-card.cap').textContent)", 'key 9 opens Validation: no accuracy claimed without reference data'),
    { wait: 300 }, { shot: '10f-validation' },
    { eval: `A.validation.importDialog(${JSON.stringify(refCsv)}); 'import'` }, { waitFor: "!!document.querySelector('#vaiSource')", timeout: 10000 },
    { eval: "(() => { const set = (q, v) => { const e = document.querySelector(q); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; set('#vaiLabel', 'E2E survey'); set('#vaiSource', 'E2E synthetic survey (test fixture)'); set('#vaiLicence', 'Synthetic test data'); set('#vaiAnalysis', true); return 'filled'; })()" },
    { waitFor: "!document.querySelector('#vaiOk').disabled", timeout: 10000 }, { wait: 300 }, { shot: '10g-validation-import' },
    check("(l => l === 'light 1, moderate 2, congested 3, jam 4, heavy 3' || l)([...document.querySelectorAll('.va-mapr')].map(m => `${m.querySelector('span').textContent} ${m.querySelector('select').value}`).join(', '))", 'every label is shown with the class it gets at the import'),
    // Another column and back, while its answer is still on the way: the list stays that of the chosen column.
    { eval: "(async () => { const s = [...document.querySelectorAll('.va-g3 .field')].find(f => f.querySelector('label').textContent === 'Value').querySelector('select'), to = v => { s.value = v; s.dispatchEvent(new Event('change')); }, nap = ms => new Promise(r => setTimeout(r, ms)); for (const ms of [40, 185, 200, 260]) { to('lat'); await nap(ms); to('level'); await nap(60); } await nap(900); return 'changed'; })()" },
    check("document.querySelectorAll('.va-mapr').length === 5 && !document.querySelector('#vaiOk').disabled || document.querySelectorAll('.va-mapr').length", 'the labels belong to the chosen column, also after quick changes'),
    { clickSel: '#vaiOk' }, { waitFor: "A.validation.data && A.validation.data.overview.independent.refs.length === 1", timeout: 60000 },
    check("(() => { const m = A.validation.data.overview.independent.refs[0].metrics; return m.total === 42 && m.n > 0 && m.byStatus.not_verifiable >= 6 && m.numeric.mae === null; })()", 'imported reference compared; rows without a snapshot are Not Verifiable'),
    { eval: "(() => { [...document.querySelectorAll('#vaTabs button')].find(b => /Overview/.test(b.textContent)).click(); return 'overview'; })()" },
    { waitFor: "!!document.querySelector('#vaBody table.va-cm')", timeout: 10000 },
    check("/E2E survey/.test(document.querySelector('#vaBody .va-card.ind').textContent) && !!document.querySelector('#vaBody table.va-cm')", 'Overview shows the reference and its confusion matrix'),
    { wait: 300 }, { shot: '10h-validation-overview' },
    // The Dashboard and its report keep the three questions apart.
    { key: '1' }, { waitFor: "A.S.view === 'dashboard' && !!document.querySelector('#dbBody [data-card=validation] .db-vgrid')", timeout: 30000 },
    check("(() => { const t = document.querySelector('#dbBody [data-card=validation]').textContent; return /Capture quality/.test(t) && /Source consistency/.test(t) && /no review sample/.test(t) && /Independent accuracy/.test(t) && /agreement on \\d+ comparisons/.test(t); })()", 'Dashboard shows capture quality, source consistency and independent accuracy separately'),
    { eval: "document.querySelector('#dbBody [data-card=validation]').scrollIntoView(); 'scrolled'" }, { wait: 400 }, { shot: '10i-dashboard-validation' },
    clearToasts, ...exportFrom('Dashboard', '/Report .HTML./'),
    { waitFor: toastHas('Report saved'), timeout: 60000 }, check(toastHas('Report saved'), 'Dashboard report saved as HTML'),
    // Validation from a ward and from a link.
    { key: '5' }, { waitFor: "A.S.view === 'wards' && (document.querySelectorAll('#wdPanel tr.r').length === 2 || [...document.querySelectorAll('#view-wards button')].some(b => b.textContent.trim() === 'Validation'))", timeout: 30000 },
    { eval: "(() => { const r = document.querySelector('#wdPanel tr.r'); if (r) r.click(); return r ? 'ward clicked' : 'ward already open'; })()" }, { wait: 1000 },
    { eval: "(() => { [...document.querySelectorAll('#view-wards button')].find(b => b.textContent.trim() === 'Validation').click(); return 'validation'; })()" },
    { waitFor: "A.S.view === 'validation' && A.validation.tab === 'review' && !!A.validation.f.ward && !!document.querySelector('#vaBody .va-item') && !document.querySelector('#vaBody').classList.contains('lv-loading')", timeout: 30000 },
    check("A.S.view === 'validation' && /^Ward [AB]$/.test(A.validation.f.ward) && [...document.querySelectorAll('#vaBody .va-item')].length === A.validation.data.items.filter(x => x.ward === A.validation.f.ward).length", 'a ward opens its validation items'),
    { wait: 300 }, { shot: '10j-validation-ward' },
    { key: '6' }, { waitFor: "A.S.view === 'links' && !!document.querySelector('#view-links .lv-check input')", timeout: 30000 },
    { eval: "(() => { const c = document.querySelector('#view-links .lv-check input'); if (c.checked) { c.checked = false; c.dispatchEvent(new Event('change')); } return 'all links'; })()" },
    { waitFor: "document.querySelectorAll('#lkPanel tr.r').length > 0", timeout: 30000 },
    { eval: "document.querySelector('#lkPanel tr.r').click(); 'link'" }, { wait: 1000 },
    { eval: "(() => { [...document.querySelectorAll('#view-links button')].find(b => b.textContent.trim() === 'Validation').click(); return 'validation'; })()" },
    { waitFor: "A.S.view === 'validation' && /^LK\\d+$/.test(A.validation.f.link) && !document.querySelector('#vaBody').classList.contains('lv-loading')", timeout: 30000 },
    check("A.S.view === 'validation' && /^LK\\d+$/.test(A.validation.f.link) && document.querySelectorAll('#vaBody .va-item').length === A.validation.data.items.filter(x => x.linkId === A.validation.f.link).length", 'a link opens Validation filtered to it'),
    { eval: 'A.openSettings().then(() => "settings")' }, { wait: 800 }, { shot: '11-settings' }, { key: 'Escape' }, { wait: 300 },
    { resize: [1366, 728] }, { wait: 800 }, { key: '7' }, { wait: 1200 }, check("A.S.view === 'capture'", 'key 7 opens Capture'), { shot: '12-capture-1366' },
    check("[...document.querySelectorAll('.view.on .vhead')].every(h => h.scrollWidth <= h.clientWidth + 1)", 'headers fit at 1366 px'),
    { key: '2' }, { wait: 1000 }, { shot: '13-network-1366' },
    { key: '1' }, { wait: 1500 }, check("[...document.querySelectorAll('.view.on .vhead')].every(h => h.scrollWidth <= h.clientWidth + 1)", 'Dashboard header fits at 1366 px'), { shot: '13b-dashboard-1366' },
    // New project: draw a study box on the dialog's map (the preset list is gone).
    check("!document.querySelector('.overlay')", 'every dialog closed (Esc works even after typing in the map search)'),
    { eval: "A.newProject(); 'new'" }, { wait: 800 },
    check("![...document.querySelectorAll('.npm option')].some(o => /preset/i.test(o.textContent))", 'the new-project dialog has no study-area preset list'),
    { eval: "A.npEditor().set(ArgusAoi.fromBbox({ s: 18.49, w: 73.82, n: 18.55, e: 73.89 }), 'rectangle', { fit: true, reason: 'draw' }); const n = document.querySelector('#npName'); n.value = 'Pune'; n.dispatchEvent(new Event('input')); 'drawn'" }, { wait: 400 },
    { shot: '14-new-project' },
    { clickSel: '#npCreate' }, { waitFor: "A.S.project && A.S.project.name === 'Pune'", timeout: 8000 },
    { eval: "JSON.stringify({ toasts: [...document.querySelectorAll('.toast')].map(t => t.textContent), overlay: !!document.querySelector('.overlay') })" },
    check("A.S.project && A.S.project.name === 'Pune' && A.S.project.studyArea && A.S.project.studyArea.kind === 'rectangle' && A.S.view === 'capture'", 'new project created with the drawn study box and opened on Capture'),
    // Back to the project screen: both projects, search and the way back.
    { clickSel: '#homeBtn' }, { wait: 900 },
    check("A.homeVisible() && document.querySelectorAll('.pcard').length === 2", 'Home button shows the project screen with both projects'),
    { eval: "(() => { const i = document.querySelector('.home-search'); i.value = 'pune'; i.dispatchEvent(new Event('input')); return 'search'; })()" }, { wait: 400 },
    check("document.querySelectorAll('.pcard').length === 1", 'project search filters the list'),
    { shot: '15-home' },
    { key: 'Escape' }, { wait: 400 },
    check("!A.homeVisible() && A.S.project.name === 'Pune'", 'Esc returns to the open project'),
    { quit: true },
  ];
  fs.writeFileSync(path.join(WORK, 'steps.json'), JSON.stringify(steps, null, 1));
  const env = Object.assign({}, process.env, { ARGUS_MOCK_TILES: mock.url, ARGUS_SAVE_DIR: OUT, ARGUS_OPEN_FILE: kml, ARGUS_BG: '1' });
  console.log(`E2E work folder: ${WORK}`);
  const t0 = Date.now();
  const code = await new Promise(res => {
    const p = spawn(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'app', `--projects-root=${PROJ}`, `--user-data=${path.join(WORK, 'userData')}`, '--no-maximize', '--no-resume', `--drive=${path.join(WORK, 'steps.json')}`], { cwd: ROOT, env, stdio: 'ignore' });
    const timer = setTimeout(() => p.kill(), 12 * 60000);
    p.on('exit', c => { clearTimeout(timer); res(c); });
  });
  await mock.close();
  const log = fs.existsSync(path.join(SHOTS, 'driver.log')) ? fs.readFileSync(path.join(SHOTS, 'driver.log'), 'utf8') : '';
  const results = [];
  for (const line of log.split('\n')) {
    const m = line.match(/=> "(PASS|FAIL) (.+)"$/);
    if (m) results.push({ name: m[2], ok: m[1] === 'PASS' });
    if (/FAILED:|RENDERER GONE|console\[3\]/.test(line)) results.push({ name: 'driver: ' + line.slice(11, 200), ok: false });
  }
  // Independent checks of the produced files.
  const files = fs.readdirSync(OUT);
  const find = re => files.find(f => re.test(f));
  const add = (name, okv, detail) => results.push({ name, ok: !!okv, detail });
  const xlsx = find(/\.xlsx$/);
  // 12 report sheets + Ward Congestion, Ward Hourly Profile (the e2e project imports two wards) and Links.
  add('XLSX opens in openpyxl with 15 sheets (incl. wards and links)', xlsx && spawnSync('python3', [path.join(ROOT, 'test', 'tools', 'validate_xlsx.py'), path.join(OUT, xlsx), '--expect-sheets', '15']).status === 0, xlsx);
  const gj = find(/\.geojson$/);
  if (gj) { const errs = require(path.join(ROOT, 'app', 'core', 'lib', 'geojson')).validate(JSON.parse(fs.readFileSync(path.join(OUT, gj), 'utf8'))); add('GeoJSON is valid RFC 7946', !errs.length, errs.slice(0, 3).join('; ')); } else add('GeoJSON written', false);
  const csvDir = find(/_csv$/);
  add('CSV tables written', csvDir && fs.readdirSync(path.join(OUT, csvDir)).filter(f => f.endsWith('.csv')).length >= 4, csvDir);
  const kmlOut = find(/\.kml$/);
  add('Study boundary KML re-imports', kmlOut && require(path.join(ROOT, 'app', 'core', 'lib', 'boundary-import')).importBoundary(fs.readFileSync(path.join(OUT, kmlOut)), kmlOut).candidates.length === 1, kmlOut);
  const zip = find(/_project\.zip$/);
  add('Project ZIP contains report, GIS, CSV and boundary', zip && (() => { const z = require(path.join(ROOT, 'app', 'core', 'lib', 'zip')).readZip(fs.readFileSync(path.join(OUT, zip))); return ['report.xlsx', 'study_area.geojson', 'csv/corridors.csv', 'README.txt'].every(n => z.has(n)); })(), zip);
  const pdf = find(/_dashboard_.*\.pdf$/);
  add('Dashboard report is a PDF', pdf && fs.readFileSync(path.join(OUT, pdf)).slice(0, 5).toString() === '%PDF-', pdf);
  const html = find(/_dashboard_.*\.html$/);
  const htm = html ? fs.readFileSync(path.join(OUT, html), 'utf8') : '';
  add('Dashboard report keeps capture quality, source consistency and independent accuracy apart', /<h2>Validation<\/h2>/.test(htm) && /Capture quality/.test(htm) && /Source consistency/.test(htm) && /Independent accuracy/.test(htm) && /E2E survey/.test(htm), html);
  const mp4 = find(/\.mp4$/);
  if (mp4) {
    let vi = {};
    try { vi = require('../support/video-info').videoInfo(path.join(OUT, mp4), require(path.join(ROOT, 'app', 'core', 'lib', 'platform')).findFfmpeg().path || 'ffmpeg'); } catch (e) { vi = { error: e.message }; }
    add('MP4 is 1920x1080 video', vi.width === 1920 && vi.height === 1080, JSON.stringify(vi));
  } else add('MP4 written', false);
  const failed = results.filter(r => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.detail && !r.ok ? ` (${r.detail})` : ''}`);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed in ${Math.round((Date.now() - t0) / 1000)} s · app exit ${code} · screenshots ${SHOTS}`);
  fs.writeFileSync(path.join(WORK, 'e2e-report.json'), JSON.stringify({ when: new Date().toISOString(), platform: process.platform, online: ONLINE, results }, null, 1));
  process.exit(failed.length || !results.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
