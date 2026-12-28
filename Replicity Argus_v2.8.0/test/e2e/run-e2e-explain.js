#!/usr/bin/env node
'use strict';
// End-to-end test of the explanations. It goes through the screens and windows of the real app, opens every ⓘ that can be
// seen and its calculation, and checks that the explanation
//   - opens inside the window and shows no placeholder such as "null" or "NaN",
//   - has a calculation with the values on the screen (not just "12 = 12"), their source and the meaning of the result, or says
//     why there is none (a setting has none), and marks figures that are new or changed,
//   - agrees with the figure stored by the analysis.
// At the end every entry of the registry that belongs to a screen must have been opened somewhere.
//   node test/e2e/run-e2e-explain.js [dashboard] [maps] [roads] [subpaths] [data] [traveltimes] [capture]
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { ROOT, check, click, by, put, js, START, launch, runParts } = require('../support/window');
const R = require('../../app/modules/explain/lib/metrics/registry');

const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-explain-'));

// Runs in the page: opens every ⓘ that can be seen (in the window on top, if there is one) and its calculation.
async function openAll() {
  const nap = ms => new Promise(r => setTimeout(r, ms)), vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const top = [...document.querySelectorAll('.overlay')].filter(vis).pop() || document.body, res = { n: 0, bad: [], ids: [] };
  for (const b of [...top.querySelectorAll('.ex-ico')].filter(x => vis(x) && !x.closest('.ex-pop'))) {
    const near = ((b.parentElement || {}).textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    A.explain.close(); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); b.click(); res.n++;
    const p = document.querySelector('.ex-pop'), say = t => res.bad.push(`${p ? p._metric : '?'} beside "${near}": ${t}`);
    if (!p) { say('nothing opened'); continue; }
    const d = p.querySelector('details.ex-calc'), reading = () => /Reading the (values behind|present values)/.test(p.textContent);
    res.ids.push(p._metric); if (d) d.open = true;
    await nap(12); for (let i = 0; i < 400 && reading(); i++) await nap(25);
    const c = p.querySelector('.ex-check'), text = p.textContent, odd = /\b(NaN|undefined|Infinity|null)\b|\[object/.exec(text), why = (p.querySelector('.ex-calc-b .ex-sub') || {}).textContent;
    if (reading()) say('its values did not arrive');
    if (odd) say(`shows "${text.slice(Math.max(0, odd.index - 40), odd.index + 20)}"`);
    if (c && !c.classList.contains('ok')) say(c.textContent);
    const sum = [...p.querySelectorAll('.ex-step')].find(x => /^Calculation/.test(x.textContent)), eq = sum && sum.querySelector('code').textContent; if (eq && /^(.+?) = \1$/.test(eq.trim())) say(`the calculation only repeats the figure: ${eq}`);
    if (d && !c && !p.querySelector('.ex-result') && !why) say('no calculation and no reason');
    if (/not available for this figure in the current view/.test(text)) say('no calculation and no reason');
    const out = () => { const q = p.getBoundingClientRect(); return q.left < -1 || q.top < -1 || q.right > innerWidth + 1 || q.bottom > innerHeight + 1; };
    for (let i = 0; i < 20 && out(); i++) await nap(25);
    if (out()) say('is partly outside the window');
    const parts = [...p.querySelectorAll('.ex-step-h')].map(x => x.textContent).join('|'), entry = window.ArgusMetrics.get(p._metric);
    if (p.querySelector('.ex-result') && !parts.includes('Data source')) say('the calculation names no data source');
    if (p.querySelector('.ex-result') && p.querySelector('.ex-now') && !parts.includes('What it means')) say('the calculation does not say what the result means');
    if (!!entry.news !== !!p.querySelector('.ex-news')) say('is new or changed and does not say so');
  }
  A.explain.close(); return res;
}
// Opens all explanations of a screen; there must be at least `least` of them.
const tour = (name, least) => [
  { eval: `(window.xt = null, (${openAll})().then(r => { window.xt = r; }, e => { window.xt = { n: 0, bad: [e.message], ids: [] }; }), 1)` }, { waitFor: 'window.xt', timeout: 60000 },
  check(`xt.n >= ${least} || xt.n`, `${name}: at least ${least} explanations`),
  check('!xt.bad.length || xt.bad.slice(0, 8)', `${name}: each opens, is complete and agrees with the figure`), { eval: "'IDS ' + xt.ids.join(' ')" }];
const closeAll = [js("document.querySelectorAll('.overlay').forEach(o => o.remove())"), { wait: 200 }];
const tick = (view, n) => js(`[...document.querySelectorAll('${view} tbody input[type=checkbox]')].slice(0, ${n}).forEach(c => c.click())`);
const tables = view => js(`[...document.querySelectorAll('${view} .seg button')].filter(b => b.textContent.trim() === 'Table' && !b.classList.contains('on')).forEach(b => b.click())`);

async function main() {
  const t0 = Date.now(), PARTS = {}, after = [], SEED = path.join(WORK, 'seed');
  const want = process.argv.slice(2), needsDays = !want.length || want.some(p => !['traveltimes', 'capture'].includes(p));
  let X = null;
  if (needsDays) {
    fs.rmSync(SEED, { recursive: true, force: true }); fs.mkdirSync(SEED, { recursive: true });
    const made = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'test/support/days-project.js'], { cwd: ROOT, env: Object.assign({}, process.env, { ARGUS_TEST_DIR: SEED, TZ: 'Asia/Kolkata' }), encoding: 'utf8', timeout: 120000 });
    if (made.status !== 0) throw new Error('The test project could not be made: ' + made.stderr.slice(-800));
    X = JSON.parse(fs.readFileSync(path.join(SEED, 'expected.json'), 'utf8'));
  }
  const network = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz'))));
  const mock = await require('../support/mock-mapbox').start({}), P = require('../../app/core/lib/projects');
  const env = { ARGUS_BG: '1', ARGUS_AUTOFETCH: '0', ARGUS_MOCK_TILES: 'http://127.0.0.1:9', ARGUS_OVERPASS_URL: 'http://127.0.0.1:9/api', ARGUS_MAPBOX_URL: mock.url, ARGUS_MAPBOX_ACCESS_TOKEN: 'pk.test.valid', ARGUS_ANTHROPIC_API_KEY: '', TZ: process.env.ARGUS_TEST_TZ || 'Asia/Kolkata' };
  // The project of two days for one part, with its wards.
  const seed = part => {
    const root = path.join(WORK, part, 'projects'); fs.rmSync(path.join(WORK, part), { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true });
    fs.cpSync(path.join(SEED, 'projects', X.id), path.join(root, X.id), { recursive: true }); P.setRoot(root);
    const W = require('../../app/modules/wards/lib/wards'), fc = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wards-sample.geojson'), 'utf8'));
    W.save(X.id, fc.features.filter(f => f.geometry && /Polygon/.test(f.geometry.type)).slice(0, 6).map(f => ({ geometry: f.geometry, props: f.properties, name: f.properties.name })), { file: 'wards-sample.geojson', format: 'GeoJSON' });
    return path.join(root, X.id);
  };
  const OPEN = [click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible() && A.S.frames.length === 12', timeout: 15000 }, { wait: 600 }];
  const at = (d, h) => [{ eval: `A.goTo('${d}', '${h}').then(() => 1)` }, { waitFor: `A.S.frame && A.S.frame.date === '${d}' && A.S.frame.hhmm === '${h}'`, timeout: 10000 }, { wait: 400 }];
  const go = (v, ready) => [js(`A.setView('${v}')`), { waitFor: ready, timeout: 30000 }, { wait: 900 }], D1 = '2026-12-14';

  PARTS.dashboard = () => { seed('dashboard'); return launch(WORK, 'dashboard', [...START, ...OPEN, ...go('dashboard', "document.querySelectorAll('#view-dashboard .db-kpi').length > 5 && document.querySelectorAll('#view-dashboard canvas').length > 3"), { wait: 1500 },
    ...tour('Dashboard', 25), { shot: '01-dashboard' },
    // The same figure can stand on a screen twice, for example for the whole period and in a table: each ⓘ opens its own.
    check(`(async () => { const nap = ms => new Promise(r => setTimeout(r, ms)), by = {}, press = b => { b.scrollIntoView({ block: 'nearest' }); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); b.click(); };
      for (const b of document.querySelectorAll('#view-dashboard .ex-ico')) if (b.offsetParent) (by[b.getAttribute('aria-label')] = by[b.getAttribute('aria-label')] || []).push(b);
      const l = Object.values(by).find(x => x.length > 1); if (!l) return 'no figure stands there twice'; press(l[0]); await nap(60); const one = document.querySelector('.ex-pop'); press(l[1]); await nap(60); const two = document.querySelector('.ex-pop'), ok = !!one && !!two && one !== two; press(l[1]); await nap(60); const shut = !document.querySelector('.ex-pop'); A.explain.close(); return ok && shut || [!!one, !!two, one !== two, shut]; })()`, 'two ⓘ of the same figure each open their own explanation, and a second click closes it'), tables('#view-dashboard'), { wait: 700 }, ...tour('Dashboard, tables', 45), { shot: '02-tables' },
    click('#dbCmpBtn'), { wait: 300 }, by('.menu .mi', '/Choose days/'), { wait: 400 }, js(`const l = document.querySelectorAll('.db-cmpm input[type=date]'); l[0].value = l[1].value = '${D1}'`), by('.db-cmpm button', '/^Compare/'), { waitFor: "document.querySelector('#dbCmpBtn.on, .db-cmp, [data-card=compare]') || /Period B/.test(document.querySelector('#view-dashboard').innerText)", timeout: 15000 }, { wait: 1200 },
    ...tour('Dashboard, two periods', 45), { shot: '03-compare' }, { quit: true }], env); };

  PARTS.maps = () => {
    // A land cover of made-up classes: trees in the west, buildings in the rest.
    const dir = seed('maps'), b = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'), 'utf8')).bbox, res = 1 / 2400, w = Math.ceil((b.e - b.w) / res), h = Math.ceil((b.n - b.s) / res);
    fs.writeFileSync(path.join(dir, 'context', 'landcover.json'), JSON.stringify({ bbox: b, width: w, height: h, res, source: 'Made up for this test', fetched: new Date().toISOString() }));
    fs.writeFileSync(path.join(dir, 'context', 'landcover.bin'), Buffer.from(Array.from({ length: w * h }, (_, i) => (i % w < w / 3 ? 10 : 50))));
    return launch(WORK, 'maps', [...START, ...OPEN, ...at(D1, '0930'), ...go('network', "document.querySelector('#netPanel')"), ...tour('Network', 9),
    ...at('2026-12-15', '0930'), ...tour('Network, a snapshot without traffic colours', 1), ...at(D1, '0930'),
    js('A.openSpot({ date: A.S.frame.date, hhmm: A.S.frame.hhmm, spotId: A.S.frame.spots[0].id })'), { waitFor: "document.querySelectorAll('.spotm .heat > div').length >= 5", timeout: 10000 }, { wait: 500 }, ...tour('Spot window', 8), { shot: '01-spot' }, { key: 'Escape' }, { wait: 300 },
    ...go('map', "document.querySelectorAll('#view-map .ex-ico').length > 3"), { wait: 1500 }, ...tour('Spatial', 6), js("const l = [...document.querySelectorAll('#view-map label')].find(x => /Recurrence over the day/.test(x.textContent)), c = l && l.querySelector('input'); if (c && !c.checked) c.click()"), { wait: 2500 }, ...tour('Spatial with the recurrence layer', 6), { shot: '02-spatial' },
    ...go('hotspots', "document.querySelector('#hsDetail canvas')"), ...tour('Hotspots', 11), { shot: '03-hotspots' }, { quit: true }], env);
  };

  PARTS.roads = () => {
    seed('roads'); const set = path.join(SEED, 'city-links.geojson');
    return launch(WORK, 'roads', [...START, ...OPEN, ...go('wards', "document.querySelectorAll('#view-wards tbody tr').length > 3"), { wait: 800 }, ...tour('Wards', 8), tick('#view-wards', 3), { wait: 300 }, click('#wdCmp'), { waitFor: "document.querySelector('.overlay table')", timeout: 10000 }, { wait: 500 }, ...tour('Wards compared', 10), ...closeAll,
      js("[...document.querySelectorAll('#view-wards tbody tr')].find(r => r.offsetParent).click()"), { wait: 1500 }, ...tour('One ward', 9), { shot: '01-ward' },
      ...go('links', 'A.linkData.K.data && A.linkData.K.data.links.length'), { wait: 800 }, ...tour('Links', 8), tick('#view-links', 3), { wait: 300 }, click('#lkCmp'), { waitFor: "document.querySelector('.overlay table')", timeout: 10000 }, { wait: 500 }, ...tour('Links compared', 8), ...closeAll,
      js('A.openLink(A.linkData.K.data.links.filter(l => l.valid).sort((a, b) => b.meanCong - a.meanCong)[0].id)'), { waitFor: "document.querySelector('#lkPanel canvas')", timeout: 10000 }, { wait: 700 }, ...tour('One link', 11), { shot: '02-link' },
      js('A.linkData.openSettings()'), { waitFor: "document.querySelector('.lv-setm')", timeout: 5000 }, { wait: 300 }, ...tour('Analysis settings', 7), ...closeAll,
      { eval: `(async () => { const id = A.S.project.id, p = await argus.extlinks.pick(id, { file: ${JSON.stringify(set)} }); await argus.extlinks.import(id, p.token, { label: 'City', source: 'Test data', idField: 'seg_id', nameField: 'road', tolerance: 15 }); await A.extLinks.open(); return 1; })()` }, { waitFor: "document.querySelector('.ex-set')", timeout: 15000 }, { wait: 400 }, ...tour('External link sets', 1),
      by('.ex-set button', '/^Show/'), { waitFor: "document.querySelectorAll('#lkPanel tr.r').length === 4", timeout: 15000 }, { wait: 500 }, ...tour('External links', 4), js("[...document.querySelectorAll('#lkPanel tr.r')].find(r => /CITY-1/.test(r.innerText)).click()"), { wait: 900 }, ...tour('One external link', 4), { shot: '03-external' }, { quit: true }], env);
  };

  PARTS.subpaths = () => {
    const pdir = seed('subpaths'), SP = require('../../app/modules/subpaths/lib/subpaths'), store = SP.load(pdir);
    const road = network.roads.filter(r => r.rank >= 4 && r.geom.length > 6 && r.geom.every(([la, lo]) => la > 19.861 && la < 19.877 && lo > 75.315 && lo < 75.343)).sort((a, b) => b.geom.length - a.geom.length).slice(0, 2);
    road.forEach((r, i) => { const a = r.geom[0], b = r.geom[r.geom.length - 1], [s, e] = r.oneway === -1 ? [b, a] : [a, b]; SP.addItem(store, { ref: 'T' + (i + 1), route: 'Test', from: 'A' + i, to: 'B' + i, name: `Test ${i + 1}`, start: { lat: s[0], lon: s[1] }, end: { lat: e[0], lon: e[1] }, refLengthM: i ? null : 500 }, { kind: 'manual' }); });
    SP.save(pdir, store);
    return launch(WORK, 'subpaths', [...START, ...OPEN, js('A.subpaths.open()'), { waitFor: "document.querySelectorAll('#lkPanel .sp-tbl tbody tr').length === 2", timeout: 30000 }, { wait: 900 }, js("document.querySelectorAll('#lkPanel details:not([open]) > summary').forEach(x => x.click())"), { wait: 300 }, ...tour('Subpaths', 9), { shot: '01-subpaths' },
      js("document.querySelector('#lkPanel .sp-tbl tbody tr').click()"), { waitFor: "document.querySelector('#lkPanel .sp-kv')", timeout: 10000 }, { wait: 900 }, ...tour('One subpath', 17), { shot: '02-subpath' },
      by('#lkPanel button', '/All subpaths/'), { waitFor: "document.querySelector('#lkPanel button[title=\"Routing settings\"]')", timeout: 5000 }, click('#lkPanel button[title="Routing settings"]'), { waitFor: "document.querySelector('.sp-set')", timeout: 5000 }, { wait: 300 }, ...tour('Subpath routing', 2), { quit: true }], env);
  };

  PARTS.data = () => {
    seed('data'); const pts = [], rows = ['time,lat,lon,ratio'];
    for (const r of network.roads) if (r.rank >= 3) for (let i = 1; i < r.geom.length; i++) { const la = (r.geom[i - 1][0] + r.geom[i][0]) / 2, lo = (r.geom[i - 1][1] + r.geom[i][1]) / 2; if (la > 19.862 && la < 19.876 && lo > 75.316 && lo < 75.342) pts.push([la, lo]); }
    for (let i = 0; i < 60; i++) { const p = pts[(i * 7919) % pts.length], h = String([8, 9, 10, 17, 18, 19][i % 6]).padStart(2, '0'); rows.push(`2026-12-14T${h}:32:00+05:30,${p[0].toFixed(6)},${p[1].toFixed(6)},${[0.9, 0.6, 0.4, 0.2][i % 4]}`); }
    const ref = path.join(WORK, 'data', 'survey.csv'); fs.writeFileSync(ref, rows.join('\n'));
    const review = "(async () => { const id = A.S.project.id; await argus.validation.sample(id); await A.validation.load(true); const l = A.validation.data.items.filter(x => x.kind === 'sample').slice(0, 40); await argus.validation.review(id, l.map((x, i) => ({ item: x.id, action: 'review', seen: i % 5 ? x.argusCls : Math.min(4, x.argusCls + 1), issues: i % 9 ? [] : ['wrong_road'], note: '' }))); await A.validation.load(true); return l.length; })()";
    return launch(WORK, 'data', [...START, ...OPEN, ...go('gallery', "document.querySelectorAll('#view-gallery .gl-card').length === 12"), js("document.querySelector('#view-gallery .gl-card').click()"), { waitFor: "/Scheduled slot/.test((document.querySelector('#glSide') || {}).innerText || '')", timeout: 15000 }, { wait: 700 }, ...tour('One snapshot', 13), { shot: '01-snapshot' },
      ...go('dataquality', "document.querySelectorAll('.dq-tile').length > 4"), ...tour('Data', 8), { shot: '02-data' },
      ...go('validation', 'A.validation.data'), { eval: review }, { wait: 600 }, js(`A.validation.importDialog(${JSON.stringify(ref)})`), { waitFor: "document.querySelector('#vaiLabel')", timeout: 10000 }, put('#vaiLabel', 'Survey'), put('#vaiSource', 'Synthetic survey (test)'), put('#vaiLicence', 'Synthetic test data'), js("document.querySelector('#vaiAnalysis').click()"),
      js("const s = [...document.querySelectorAll('.overlay select')].find(x => [...x.options].some(o => o.value === 'speed_ratio')); s.value = 'speed_ratio'; s.dispatchEvent(new Event('change', { bubbles: true }))"), { wait: 700 }, ...tour('Import of reference data', 1), { shot: '03-import' },
      // class limits in the wrong order are refused with the reason
      js("const l = [...document.querySelectorAll('.overlay input[type=number]')].filter(e => e.step === '0.05'); l[0].value = '0.4'; l[0].dispatchEvent(new Event('input', { bubbles: true })); l[0].dispatchEvent(new Event('change', { bubbles: true }))"), { wait: 900 }, check("/each lower than the one before/.test(document.querySelector('.overlay').innerText) && document.querySelector('#vaiOk').disabled || document.querySelector('.va-check').innerText", 'class limits in the wrong order are refused with the reason'),
      js("const l = [...document.querySelectorAll('.overlay input[type=number]')].filter(e => e.step === '0.05'); l[0].value = '0.75'; l[0].dispatchEvent(new Event('input', { bubbles: true })); l[0].dispatchEvent(new Event('change', { bubbles: true }))"), { waitFor: "!document.querySelector('#vaiOk').disabled", timeout: 8000 }, click('#vaiOk'), { waitFor: 'A.validation.data.overview.independent.refs.length === 1', timeout: 40000 }, { wait: 900 },
      ...tour('Reference data', 2), by('#view-validation button', '/^Overview/'), { wait: 900 }, ...tour('Validation', 18), { shot: '04-validation' }, by('#view-validation button', '/^Review queue/'), { wait: 600 }, js("document.querySelector('#vaBody .va-item').click()"), { wait: 1200 }, ...tour('One comparison', 1),
      js("document.querySelector('#view-validation button[title^=\"Validation settings\"]').click()"), { wait: 700 }, ...tour('Validation settings', 11), { quit: true }], env);
  };

  const sample = require('../support/sample-project');
  PARTS.traveltimes = () => {
    const s = sample.build(path.join(WORK, 'traveltimes', 'projects'), { days: 7 }), READY = { waitFor: "A.tt.r && !document.querySelector('#ttBody').classList.contains('lv-loading') && document.querySelector('[data-kpi=travel] .v')", timeout: 15000 };
    return launch(WORK, 'traveltimes', [...START, click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { wait: 400 }, by('.rail-btn', '/Travel/'), READY, { wait: 900 }, ...tour('Travel times', 45), { shot: '01-figures' },
      ...Array(5).fill(0).flatMap(() => [tables('#view-traveltimes'), { wait: 200 }]), { wait: 300 }, ...tour('Travel times, tables', 60), { shot: '02-tables' },
      js("document.querySelector('#ttTable tbody tr').click()"), { waitFor: "document.querySelector('.tt-det')", timeout: 10000 }, { wait: 1200 }, ...tour('One subpath', 85), { shot: '03-subpath' }, js("document.querySelector('#ttRec tbody tr').click()"), { wait: 600 }, ...tour('One reading', 2), ...closeAll,
      click('#ttCmp'), { wait: 300 }, by('.menu .mi', '/Choose days/'), { wait: 400 }, put('.modal input[type=date]', s.from), js(`const l = document.querySelectorAll('.modal input[type=date]'); l[1].value = ${JSON.stringify(s.from)}`), by('.modal button', '/^Compare/'), { wait: 400 }, READY, { wait: 900 }, ...tour('Two periods', 88), { shot: '04-compare' },
      click('#ttSet'), { waitFor: "document.querySelector('.overlay .lv-set')", timeout: 5000 }, { wait: 300 }, ...tour('Limits of the travel times', 6), { quit: true }], env);
  };

  PARTS.capture = () => {
    sample.build(path.join(WORK, 'capture', 'projects'), { days: 7, scheduled: true });
    const SCH = require('../../app/core/lib/schedule'), d = n => SCH.addDays(SCH.todayIn(sample.TZ), n);
    const model = JSON.stringify({ ranges: [{ id: 'd1', name: 'Week', from: d(20), to: d(26), days: SCH.EVERY_DAY, excluded: [], enabled: true }], windows: [{ id: 'w1', name: 'Evening', start: '17:00', end: '20:00', intervalMin: 15, enabled: true }] });
    const step = (src, k, least) => [js(`A.captureForm.go('${k}')`), { wait: 900 }, js("document.querySelectorAll('.overlay details:not([open]) > summary').forEach(x => x.click())"), { wait: 300 }, ...tour(`Start Capture (${src}), step ${k}`, least), { shot: `wizard-${src}-${k}` }];
    return launch(WORK, 'capture', [...START, click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { wait: 400 }, ...go('capture', "document.querySelectorAll('#capJobs [data-job]').length > 1"), js("document.querySelectorAll('#capJobs details:not([open]) > summary').forEach(x => x.click())"), { wait: 500 }, ...tour('Capture', 18), { shot: '01-capture' },
      by('#capJobs [data-job="C0001"] [data-act="history"]', '/./'), { wait: 1200 }, ...tour('History, sessions', 5), by('.cap-hist [data-tab="rounds"]', '/./'), { wait: 1000 }, ...tour('History, rounds', 4), ...closeAll,
      { eval: "A.startCapture({ source: 'mapbox', mode: 'recurring' }); 1" }, { waitFor: 'A.captureForm && document.querySelector(".cw-steps, .cw-left")', timeout: 8000 }, { wait: 700 }, js(`Object.assign(A.captureForm.model, ${model})`), ...step('travel times', 'capture', 2), ...step('travel times', 'times', 1), ...step('travel times', 'summary', 8), ...closeAll,
      { eval: "A.startCapture({ source: 'tiles', mode: 'now' }); 1" }, { waitFor: 'A.captureForm && document.querySelector(".cw-steps, .cw-left")', timeout: 8000 }, { wait: 700 }, ...step('traffic map', 'times', 3), ...step('traffic map', 'summary', 5), ...closeAll,
      js('A.openSettings()'), { wait: 900 }, ...tour('Settings', 6), ...closeAll, js("A.openExport('xlsx')"), { wait: 1200 }, ...tour('Export', 1), { quit: true }], env);
  };

  // Every entry that belongs to a screen has been opened. Entries whose place is a file (report, table, archive) have no ⓘ.
  after.push(() => {
    if (want.length) return [];
    const seen = new Set(Object.keys(PARTS).flatMap(p => { const f = path.join(WORK, p, 'shots', 'driver.log'); return fs.existsSync(f) ? [...fs.readFileSync(f, 'utf8').matchAll(/=> "IDS ([^"]*)"/g)].flatMap(m => m[1].split(' ')) : []; }));
    const onScreen = R.list().filter(e => (e.ui || []).some(u => !/export|report|csv|geojson|glossary|methodology/i.test(u))), left = onScreen.filter(e => !seen.has(e.id)).map(e => e.id);
    return [{ name: `all ${onScreen.length} entries that belong to a screen were opened there${left.length ? ' (not opened: ' + left.join(', ') + ')' : ''}`, ok: !left.length }];
  });
  await runParts(PARTS, after, WORK, t0);
}
main().catch(e => { console.error(e); process.exit(1); });
