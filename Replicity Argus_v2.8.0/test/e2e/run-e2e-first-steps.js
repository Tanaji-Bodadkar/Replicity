#!/usr/bin/env node
'use strict';
// End-to-end test of the first steps in a project without results: the misplaced study area, the list of what is
// missing, the first snapshot, and a road download without a connection. Real app, real mouse and keyboard events.
//   node test/e2e/run-e2e-first-steps.js
// Simulated traffic tiles; the OpenStreetMap server is an address that does not answer. Nothing leaves this computer
// except the background map tiles.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-first-'));
const PROJ = path.join(WORK, 'projects'), SHOTS = path.join(WORK, 'shots');

const check = (cond, label) => ({ eval: `(${cond}) ? 'PASS ' + ${JSON.stringify(label)} : 'FAIL ' + ${JSON.stringify(label)}` });
const strip = "document.querySelector('#strip').innerText";
const button = (root, re) => ({ clickAt: `(() => { const e = [...document.querySelectorAll('${root} button')].find(x => ${re}.test(x.textContent) && x.offsetParent); const b = e.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()` });
const go = view => [{ eval: `A.setView('${view}')` }, { wait: 900 }];
/* The snapshot fills the viewer: the map has the closest zoom level of the map service at which the whole study area can be
   seen, and the study area lies in the middle. Worked out here from the coordinates, not asked of the viewer. */
const fits = `(() => {
  const v = A.netViewer(), f = v.fr, r = v.host.getBoundingClientRect(), b = A.S.project.bbox; if (!f || !(v.now || v.img)) return false;
  const n = 2 ** f.grid.z * 256 * v.s, x = lon => (lon + 180) / 360 * n - f.grid.x0 * 256 * v.s + v.tx, y = lat => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * n - f.grid.y0 * 256 * v.s + v.ty;
  const w = x(b.e) - x(b.w), h = y(b.s) - y(b.n), level = f.grid.z + Math.log2(v.s), seen = w <= r.width && h <= r.height, closer = 2 * w <= r.width * 0.9 && 2 * h <= r.height * 0.9;
  return Number.isInteger(level) && seen && (level === f.grid.z || !closer) && Math.abs(x(b.w) + w / 2 - r.width / 2) < 1 && Math.abs(y(b.n) + h / 2 - r.height / 2) < 1;
})()`;

async function main() {
  // A v0.1-format project named Lucknow whose box is the old default one at Chh. Sambhajinagar.
  const id = 'lucknow';
  fs.mkdirSync(path.join(PROJ, id, 'frames'), { recursive: true });
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(PROJ, id, 'project.json'), JSON.stringify({ id, name: 'Lucknow', city: '', created: now, updated: now, provider: 'google', zoom: 13, labels: 'en', bbox: { s: 19.835, w: 75.255, n: 19.935, e: 75.425 }, schedule: { intervalMin: 15, from: '08:00', to: '20:00' } }));
  const mock = await require('../support/mock-tiles').start({ networkFile: path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz') });
  const capSelect = opt => `[...document.querySelectorAll('#capSide select')].find(s => [...s.options].some(o => o.value === ${JSON.stringify(opt)}))`;
  const steps = [
    { wait: 3000 }, { resize: [1366, 728] }, { wait: 500 },
    check(`/check the area/i.test(document.querySelector('.pcard[data-id="${id}"]').innerText)`, 'the project card warns about the study area'),
    { clickSel: `.pcard[data-id="${id}"]` }, { waitFor: `A.S.project && A.S.project.id === '${id}' && !A.homeVisible()`, timeout: 10000 }, { wait: 800 },
    ...go('network'), { shot: '01-network-empty' },
    check(`/not near the city in the project name/.test(${strip}) && /Chh\\. Sambhajinagar/.test(${strip})`, 'the strip says where the study area is'),
    check("document.querySelectorAll('#view-network .ready li').length === 3 && /Covers Chh\\. Sambhajinagar, not Lucknow/.test(document.querySelector('#view-network .ready').innerText)", 'Network lists what is missing'),
    check("document.querySelector('#view-network .panel').classList.contains('hidden') && [...document.querySelectorAll('#timebar .play button')].every(b => b.disabled)", 'no empty side panel; play controls are off'),
    ...go('links'),
    check("/once the study area is settled/.test(document.querySelector('#lkPanel').innerText) && !/Download it now/.test(document.querySelector('#lkPanel').innerText)", 'Links does not offer the roads of the wrong city'),
    check("A.linkData.K.map.getBounds().contains([19.885, 75.34]) && A.linkData.K.map.getZoom() > 9", 'Links shows the study area, not the whole country'),
    ...go('network'), button('#strip', '/Move it to Lucknow/'), { wait: 2500 }, { shot: '02-proposed' },
    check(`A.S.view === 'capture' && A.S.project.bbox.s === 19.835 && Math.abs(ArgusAoi.centroid(A.captureEditor().get().geometry).lat - 26.86) < 0.01 && /not saved yet/.test(${strip})`, 'the new area is shown on Capture and not saved'),
    { clickSel: '#areaConfirm' }, { wait: 1200 },
    check(`Math.abs(A.S.project.bbox.s - 26.79) < 1e-6 && A.S.project.city === 'Lucknow, Uttar Pradesh' && ${strip} === ''`, 'after Confirm the area and the city are saved and the warning is gone'),
    // First snapshot, taken on Capture while the Network screen is hidden.
    { eval: `(() => { const s = ${capSelect('mock')}; s.value = 'mock'; s.dispatchEvent(new Event('change')); return s.value; })()` }, { wait: 300 },
    { clickSel: '#nowBtn' }, { waitFor: 'A.S.frames.length >= 1', timeout: 90000 }, { wait: 800 },
    ...go('network'), { wait: 800 }, { shot: '03-first-snapshot' },
    check(fits, 'the first snapshot fills the Network view'),
    check("!document.querySelector('#view-network .panel').classList.contains('hidden') && !document.querySelector('#view-network .ready')", 'the side panel is back and the list is gone'),
    // The simulated tiles have no road in Lucknow, so this snapshot is blank: that is missing data, never free flow.
    check("(t => /No data/.test(t) && /missing data, not free-flowing/.test(t) && !/0\\.00/.test(t))(document.querySelector('#netPanel').innerText)", 'a snapshot without any traffic colour is shown as missing data'),
    ...go('dashboard'), { wait: 2500 }, check("/No traffic data in this selection/.test(document.querySelector('#dbNotes').innerText) && A.dash.data.kpis.meanCi.value === null && !/0\\.00/.test(document.querySelector('#view-dashboard').innerText)", 'the Dashboard says there is no traffic data and shows no zeros'), { shot: '03b-dashboard-blank' },
    ...go('network'),
    { resize: [1200, 700] }, { wait: 700 }, check(fits, 'the picture fits again after the window changes size'),
    { eval: 'window.__s = (A.netViewer().zoomAt(2, 200, 200), A.netViewer().s)' }, { resize: [1366, 728] }, { wait: 700 },
    check('A.netViewer().s === window.__s', 'a view the user zoomed is kept when the window changes size'),
    // Road download without a connection.
    ...go('hotspots'), button('#hsMain', '/Download it now/'), { waitFor: `/could not reach the OpenStreetMap servers/.test(${strip})`, timeout: 30000 }, { shot: '04-no-connection' },
    check(`/Argus tries again at \\d\\d:\\d\\d/.test(${strip})`, 'a failed download says why and when it is tried again'),
    button('#strip', '/Cancel/'), { wait: 1000 }, check(`${strip} === ''`, 'Cancel ends the download and clears the strip'),
    // Manual.
    { key: 'F1' }, { wait: 900 }, { eval: "document.querySelector('.manual nav input').focus(); 'focus'" }, { type: 'hour peak' }, { wait: 500 },
    check("/places mention/.test(document.querySelector('.manual article').innerText) && document.querySelectorAll('.manual article .mn-hit .x b').length > 2", 'the manual search finds words in any order'),
    { eval: "(() => { const i = document.querySelector('.manual nav input'); i.value = 'recorded as missed'; i.dispatchEvent(new Event('input', { bubbles: true })); return [...document.querySelectorAll('.mn-hit')].map(x => x.innerText.split('\\n')[0]).join(' | '); })()" }, { wait: 300 },
    { eval: "document.querySelector('.mn-hit').click(); 'hit'" }, { wait: 500 }, { shot: '05-manual-hit' },
    check("[...document.querySelectorAll('.manual article mark')].some(m => /recorded as missed/i.test(m.textContent) && m.getBoundingClientRect().top > 0 && m.getBoundingClientRect().bottom < innerHeight) && document.querySelector('.manual nav button.on').textContent.startsWith('4.')", 'a search result opens its chapter with the words marked and in view'),
    { eval: `(async () => {
      const bad = [], wait = ms => new Promise(r => setTimeout(r, ms)), nav = () => [...document.querySelectorAll('.manual nav button[data-id]')], art = document.querySelector('.manual article');
      if (nav().length !== 13) bad.push(nav().length + ' chapters');
      let slowest = 0;
      for (let i = 0; i < nav().length; i++) {
        const t = performance.now(); nav()[i].click(); art.getBoundingClientRect(); slowest = Math.max(slowest, performance.now() - t); await wait(40);
        const name = nav()[i].textContent;
        for (const img of art.querySelectorAll('img')) { img.loading = 'eager'; if (!img.complete) await new Promise(r => { img.onload = img.onerror = r; }); if (!img.naturalWidth) bad.push('picture: ' + img.alt); }
        for (const svg of art.querySelectorAll('.doc-dia svg')) if (svg.getBoundingClientRect().height < 80) bad.push('diagram in ' + name);
        for (const d of art.querySelectorAll('details.doc-more')) d.open = true;
        if (/undefined|NaN|\\[object/.test(art.textContent)) bad.push('text of ' + name);
        if (art.scrollWidth > art.clientWidth + 1) bad.push(name + ' is wider than the window');
        for (const x of document.querySelectorAll('.manual nav .secs button')) { x.click(); const h = document.getElementById('mn-' + x.dataset.sec), y = h && h.getBoundingClientRect().top - art.getBoundingClientRect().top; if (!h || y < -5 || (y > 60 && art.scrollTop + art.clientHeight < art.scrollHeight - 2)) bad.push('section ' + x.textContent + ' is not reached'); }
      }
      if (slowest > 700) bad.push('a chapter takes ' + Math.round(slowest) + ' ms');
      return (bad.length ? 'FAIL ' : 'PASS ') + 'manual: 13 chapters, every section, picture and diagram is shown' + (bad.length ? ' (' + bad.join('; ') + ')' : '');
    })()` },
    { eval: "[...document.querySelectorAll('.manual nav button[data-id]')][3].click(); 'chapter 4'" }, { wait: 300 }, { eval: "document.querySelector('.manual [data-metric=\"cap.missed\"]').click(); 'chip'" }, { wait: 400 },
    check("(() => { const e = document.querySelector('.manual details[data-metric=\"cap.missed\"]'); return !!e && e.open && /Worked example/.test(e.innerText) && e.getBoundingClientRect().top < innerHeight; })()", 'a figure named in the text leads to its entry with formula and example'),
    { key: 'Escape' }, { wait: 300 }, { quit: true },
  ];
  fs.writeFileSync(path.join(WORK, 'steps.json'), JSON.stringify(steps, null, 1));
  const env = Object.assign({}, process.env, { ARGUS_MOCK_TILES: mock.url, ARGUS_BG: '1', ARGUS_OVERPASS_URL: 'http://127.0.0.1:9/api', ARGUS_OVERPASS_GAP_MS: '0' });
  const t0 = Date.now();
  const code = await new Promise(res => {
    const p = spawn(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'app', `--projects-root=${PROJ}`, `--user-data=${path.join(WORK, 'userData')}`, '--no-maximize', '--no-resume', `--drive=${path.join(WORK, 'steps.json')}`], { cwd: ROOT, env, stdio: 'ignore' });
    const timer = setTimeout(() => p.kill(), 6 * 60000);
    p.on('exit', c => { clearTimeout(timer); res(c); });
  });
  await mock.close();
  // Argus runs once. While it is open it is started again, twice: as the same version, and as if the open one were an older one.
  const user = path.join(WORK, 'userData'), start = (args, more) => new Promise(res => {
    let out = ''; const p = spawn(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'app', `--projects-root=${PROJ}`, `--user-data=${user}`, '--no-maximize', '--no-resume', ...args], { cwd: ROOT, env: Object.assign({}, env, more), stdio: ['ignore', 'pipe', 'ignore'] });
    const timer = setTimeout(() => p.kill(), 40000); p.stdout.on('data', d => { out += d; }); p.on('exit', c => { clearTimeout(timer); res({ code: c, out }); });
  });
  const go2 = path.join(WORK, 'second', 'steps.json'), argusLog = path.join(user, 'logs', 'argus.log'), starts = () => (fs.readFileSync(argusLog, 'utf8').match(/ starting on /g) || []).length, before = starts();
  fs.mkdirSync(path.dirname(go2), { recursive: true }); fs.writeFileSync(go2, JSON.stringify([{ wait: 9000 }, { quit: true }]));
  const open = start([`--drive=${go2}`]);
  for (let i = 0; i < 100 && starts() === before; i++) await new Promise(r => setTimeout(r, 100));
  await new Promise(r => setTimeout(r, 1200));
  const same = await start([], { ARGUS_SAVE_DIR: WORK }), version = require('../../app/package.json').version;
  fs.appendFileSync(argusLog, `${new Date().toISOString()} [info] Replicity Argus 2.6.0 starting on a test\n`);
  const older = await start([], { ARGUS_SAVE_DIR: WORK }), count = starts(), first = await open;
  const second = [['a second start of the same version only shows the open window', same.code === 0 && !/still running/.test(same.out)],
    ['when another version is open, the second start says so and what to do', older.code === 0 && older.out.includes('Replicity Argus 2.6.0 is still running.') && older.out.includes(`To use version ${version}, quit version 2.6.0 first`)],
    ['only one Argus was running', first.code === 0 && count === before + 2]];
  const log = fs.existsSync(path.join(SHOTS, 'driver.log')) ? fs.readFileSync(path.join(SHOTS, 'driver.log'), 'utf8') : '';
  const results = [];
  for (const line of log.split('\n')) {
    const m = line.match(/=> "(PASS|FAIL) (.+)"$/);
    if (m) results.push({ name: m[2], ok: m[1] === 'PASS' });
    if (/FAILED:|RENDERER GONE|console\[3\]/.test(line)) results.push({ name: 'driver: ' + line.slice(11, 240), ok: false });
  }
  const want = steps.filter(s => s.eval && /'PASS '/.test(s.eval)).length;
  if (results.length < want) results.push({ name: `all ${want} checks ran`, ok: false });
  for (const [name, ok] of second) results.push({ name, ok });
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}`);
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed in ${Math.round((Date.now() - t0) / 1000)} s (app exit ${code}). Shots: ${SHOTS}`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
