#!/usr/bin/env node
'use strict';
// End-to-end test of captures in the real app window: New project with a subpath table and Start Capture (immediate,
// later, recurring), the access token, monitoring, pause, resume, stop, history, a restart of the app, and a traffic-map
// capture. Travel times come from a local test server (test/support/mock-mapbox.js) and are marked as simulated.
//   node test/e2e/run-e2e-capture.js [create] [schedule] [manage]
// The three parts do not depend on each other: each has its own project, settings and servers, and two run side by side.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-capture-'));
const check = (cond, label) => ({ eval: `(${cond}) ? 'PASS ' + ${JSON.stringify(label)} : 'FAIL ' + ${JSON.stringify(label)}` });
const T = s => `(document.querySelector(${JSON.stringify(s)}) || { innerText: '' }).innerText`;
const click = s => ({ clickSel: s });
const by = (root, re) => ({ clickAt: `(() => { const e = [...document.querySelectorAll('${root}')].find(x => ${re}.test(x.textContent) && x.offsetParent && !x.disabled); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()` });
const put = (sel, v) => ({ eval: `(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()` });
const jobs = "A.captures.list()";
const day = n => `ArgusSchedule.addDays(ArgusSchedule.todayIn('Asia/Kolkata'), ${n})`;

async function launch(part, steps, env) {
  const dir = path.join(WORK, part), file = path.join(dir, 'steps.json');
  fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(steps, null, 1));
  const code = await new Promise(res => {
    const p = spawn(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'app', `--projects-root=${path.join(dir, 'projects')}`, `--user-data=${path.join(dir, 'userData')}`, '--no-maximize', `--drive=${file}`], { cwd: ROOT, env: Object.assign({}, process.env, env), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; for (const x of [p.stdout, p.stderr]) x.on('data', d => { out += d; });
    const timer = setTimeout(() => p.kill(), 5 * 60000);
    p.on('exit', c => { clearTimeout(timer); fs.writeFileSync(path.join(dir, 'app.log'), out); res(c); });
  });
  const f = path.join(dir, 'shots', 'driver.log'), log = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '', results = [];
  for (const line of log.split('\n')) {
    const m = line.match(/=> "(PASS|FAIL) (.+)"$/);
    if (m) results.push({ name: `${part}: ${m[2]}`, ok: m[1] === 'PASS' });
    if (/FAILED:|RENDERER GONE|console\[3\]/.test(line)) results.push({ name: `${part}: driver: ${line.slice(11, 240)}`, ok: false });
  }
  const want = steps.filter(x => x.eval && /'PASS '/.test(x.eval)).length;
  if (results.length < want) results.push({ name: `${part}: all ${want} checks ran (app exit ${code})`, ok: false });
  return results;
}
const START = [{ wait: 2500 }, { resize: [1366, 768] }, { wait: 400 }];
const OPEN = [click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { eval: "A.setView('capture')" }, { waitFor: "document.querySelector('#capJobs') && A.captures.list().length", timeout: 10000 }, { wait: 700 }];

async function main() {
  const sample = require('../support/sample-project');
  fs.mkdirSync(WORK, { recursive: true });
  const table = path.join(WORK, 'subpaths.csv');
  fs.writeFileSync(table, ['Subpath ID,Route,From,To,Start Latitude,Start Longitude,End Latitude,End Longitude,Length (m)',
    'N1,North road,Mill Corner,Station,19.8800,75.3200,19.8800,75.3350,1600', 'N2,North road,Station,Fort Gate,19.8800,75.3350,19.8850,75.3480,1500', 'S1,South road,Fort Gate,Mill Corner,19.8850,75.3480,19.8740,75.3210,3200'].join('\n'));
  const tiles = await require('../support/mock-tiles').start({ networkFile: path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz') });
  const mock = await require('../support/mock-mapbox').start({ factor: (c, n) => 1 + (n % 4) * 0.2 });
  const env = { ARGUS_MAPBOX_URL: mock.url, ARGUS_MOCK_TILES: tiles.url, ARGUS_OPEN_FILE: table, ARGUS_BG: '1', ARGUS_OVERPASS_URL: 'http://127.0.0.1:9/api', ARGUS_OVERPASS_GAP_MS: '0', ARGUS_RETRY_MS: '3000', ARGUS_MAPBOX_ACCESS_TOKEN: '', MAPBOX_ACCESS_TOKEN: '', TZ: process.env.ARGUS_TEST_TZ || 'Asia/Kolkata' };
  const seeded = Object.assign({}, env, { ARGUS_MAPBOX_ACCESS_TOKEN: 'pk.test.valid' });
  const t0 = Date.now(), PARTS = {};
  PARTS.create = () => launch('create', [...START,
    { eval: 'A.newProject(); 1' }, { wait: 900 }, { shot: '01-project' },
    check(`[...document.querySelectorAll('.cw-steps button')].map(b => b.innerText.replace(/\\s+/g, ' ').trim()).join('|') === '1 Project|2 Capture|3 Times|4 Subpaths|5 Summary'`, 'New project shows the steps of Start Capture'),
    check("document.querySelector('#npCreate').disabled && document.querySelector('#npNext').disabled", 'nothing can be created without a study area'),
    by('.np-seg button', '/Subpath table/'), { wait: 300 }, click('#npTable'), { waitFor: "document.querySelector('.sp-imp')", timeout: 15000 }, { wait: 500 }, by('.sp-impm .modal-f button', '/Use this table/'), { wait: 1200 }, { shot: '02-table' },
    check("/3 subpaths/.test(document.querySelector('.npm').innerText) && !document.querySelector('#npNext').disabled", 'a subpath table sets the study area'),
    put('#npName', 'Capture test'), put('#npDesc', 'Test of the capture steps'), click('#npNext'), { wait: 900 }, { shot: '03-capture' },
    check("document.querySelectorAll('.cw-card[data-mode]').length === 3 && document.querySelectorAll('.cw-card[data-source]').length === 2 && document.querySelector('#cwTz')", 'three ways to start, two sources and the time zone'),
    click('#npNext'), { wait: 700 }, check(`/No Mapbox access token/.test(${T('.cw-msg')}) && document.querySelector('.cw-steps .cur').innerText.includes('Capture')`, 'without a token the step cannot be left'),
    put('#mbToken', 'pk.test.refused'), by('.cw-tokrow button', '/Save and check/'), { wait: 900 }, check(`/not accept|not valid|refused|invalid/i.test(${T('.cw-token')}) && !A.S.settings.hasKey.mapbox`, 'a refused token is not saved'),
    put('#mbToken', 'pk.test.valid'), by('.cw-tokrow button', '/Save and check/'), { waitFor: 'A.S.settings.hasKey.mapbox', timeout: 8000 }, { wait: 300 }, { shot: '03-token' }, check(`/Token saved/i.test(${T('.cw-token')}) && A.S.settings.hasKey.mapbox`, 'a valid token is checked and saved'),
    { eval: "document.querySelector('#cwTz').value = 'Asia/Kolkata'; document.querySelector('#cwTz').dispatchEvent(new Event('change')); 1" },
    click('#npNext'), { wait: 700 }, put('#cwInterval', '1'), by('.cw-opt', '/number of rounds/'), put('#cwRounds', '2'), { wait: 700 }, { shot: '04-times' },
    check(`/In total\\s*2/.test(${T('.cw-right')})`, 'the preview counts the rounds'),
    click('#npNext'), { wait: 1500 }, { shot: '05-subpaths' }, check(`/3 of 3 selected/.test(${T('.cw-left')}) && document.querySelectorAll('.cw-map .leaflet-overlay-pane path').length >= 3`, 'the subpaths are listed and drawn'),
    click('[data-sp="2"] input'), { wait: 600 }, check(`/2 of 3 selected/.test(${T('.cw-left')})`, 'a subpath can be left out'), click('[data-sp="2"] input'), { wait: 500 },
    click('#npNext'), { wait: 900 }, { shot: '06-summary' },
    check(`/3 subpaths every 1 minute/.test(${T('#cwText')}) && /6 requests/.test(${T('#cwText')}) && /Everything is ready/.test(${T('.cw-left')})`, 'the summary says what is collected'),
    check(`/Between two rounds/.test(${T('.cw-sp')}) && /Between two requests/.test(${T('.cw-sp')}) && /Between two sessions/.test(${T('.cw-sp')})`, 'round, request and session spacing are told apart'),
    // Rounds are taken at full minutes: created late in a minute, the second round would follow within seconds.
    { waitFor: 'new Date().getSeconds() < 40', timeout: 25000 },
    click('#npGo'), { waitFor: "A.S.project && A.S.view === 'capture' && A.captures.list().length === 1", timeout: 20000 }, { wait: 2500 }, { shot: '07-running' },
    check(`A.S.project.description === 'Test of the capture steps' && A.S.project.timezone === 'Asia/Kolkata'`, 'the project keeps description and time zone'),
    check(`${jobs}[0].status === 'running' && ${jobs}[0].counts.ok === 3 && /Readings\\s*3/.test(${T('#capJobs')})`, 'the first round is collected at once and shown'),
    { waitFor: `${jobs}[0].status === 'completed'`, timeout: 90000 }, { wait: 600 }, { shot: '08-completed' },
    check(`${jobs}[0].counts.ok === 6 && ${jobs}[0].counts.rounds === 2 && ${jobs}[0].counts.missed === 0`, 'both rounds are complete'),
    { quit: true },
  ], env);
  PARTS.schedule = () => { sample.build(path.join(WORK, 'schedule', 'projects'), { days: 1 }); return launch('schedule', [...START, ...OPEN,
    { eval: 'A.startCapture(); 1' }, { wait: 1200 }, click('[data-mode="later"]'), { wait: 400 }, click('#cwNext'), { wait: 800 }, { shot: '09-later' },
    click('#cwNext'), { wait: 500 }, check(`/start date and time/i.test(${T('.cw-msg')})`, 'a start time is required'),
    { eval: `document.querySelector('.cw-day[data-date="' + ${day(1)} + '"]').click(); 1` }, put('#cwStartTime', '08:00'), { wait: 500 }, check(`document.querySelector('#cwStartDate').value === ArgusSchedule.toDMY(${day(1)})`, 'a click on the calendar sets the start date'),
    click('#cwNext'), { wait: 700 }, put('#cwDuration', '60'), { wait: 600 }, check(`/In total\\s*7/.test(${T('.cw-right')})`, '60 minutes every 10 minutes are 7 rounds'),
    click('#cwNext'), { wait: 1200 }, click('#cwNext'), { wait: 900 }, click('#cwGo'), { waitFor: `${jobs}.length === 2`, timeout: 10000 }, { wait: 500 }, { shot: '10-scheduled' },
    check(`${jobs}[0].status === 'scheduled' && /tomorrow 08:00/.test(${T('#capJobs')})`, 'the later capture is scheduled'),
    // The same time once more is refused; a recurring capture with an excluded day.
    { eval: "A.startCapture({ mode: 'later' }); 1" }, { wait: 1000 }, click('#cwNext'), { wait: 500 }, { eval: `document.querySelector('.cw-day[data-date="' + ${day(1)} + '"]').click(); 1` }, put('#cwStartTime', '08:30'), click('#cwNext'), { wait: 500 }, click('#cwNext'), { wait: 900 }, click('#cwNext'), { wait: 900 }, { shot: '11-overlap' },
    check(`/overlaps with the capture/.test(${T('.cw-left')}) && document.querySelector('#cwGo').disabled`, 'an overlapping capture is refused with its reason'),
    { eval: "A.captureForm.model.mode = 'recurring'; A.captureForm.go('dates'); 1" }, { wait: 500 }, { shot: '12-dates-empty' }, check(`/Nothing here yet/.test(${T('.cw-left')}) && /Create new date/.test(${T('.cw-left')})`, 'the empty dates step invites to add dates'),
    click('#cwNewDate'), { wait: 400 }, { eval: `document.querySelector('.cw-day[data-date="' + ${day(2)} + '"]').click(); document.querySelector('.cw-day[data-date="' + ${day(8)} + '"]').click(); 1` }, { wait: 300 }, { eval: `document.querySelector('.cw-day[data-date="' + ${day(4)} + '"]').click(); 1` }, { wait: 300 }, { shot: '13-new-date' },
    check(`document.querySelector('#cwFrom').value === ArgusSchedule.toDMY(${day(2)}) && document.querySelector('#cwTo').value === ArgusSchedule.toDMY(${day(8)}) && document.querySelectorAll('.cw-day.ex').length === 1 && document.querySelector('.cw-exl').innerText.includes(ArgusSchedule.toDMY(${day(4)}))`, 'range and excluded day are set on the calendar'),
    by('.cw-presets button', '/Weekdays/'), { wait: 200 }, check("document.querySelectorAll('.cw-days .on').length === 5 && document.querySelectorAll('.cw-day.in.off').length >= 1", 'the weekday preset changes chips and calendar'), by('.cw-presets button', '/Everyday/'),
    click('#cwAddDate'), { wait: 500 }, check(`/every day, 6 days, 1 excluded day/.test(${T('.cw-list')})`, 'the date range is listed with its days'),
    click('#cwNext'), { wait: 600 }, click('#cwNewTime'), { wait: 300 }, put('#cwWinName', 'Evening peak'), put('#cwWinFrom', '17:00'), put('#cwWinTo', '20:00'), put('#cwWinIv', '15'), { wait: 300 }, { shot: '14-new-time' }, check(`/13 rounds per day/.test(${T('.cw-right')})`, 'the window shows its rounds per day'),
    click('#cwAddTime'), { wait: 700 }, { shot: '15-times' }, click('#cwNext'), { wait: 900 }, click('[data-sp="SP0003"] input'), { wait: 400 }, click('[data-sp="SP0004"] input'), { wait: 400 },
    { eval: "(async () => { const F = A.captureForm, t = performance.now(); await F.refreshCheck(); const a = performance.now(); await F.forward(); return `check ${Math.round(a - t)} ms, step ${Math.round(performance.now() - a)} ms`; })()" }, { wait: 700 }, { shot: '16-recurring-summary' },
    check(`(t => /Time zone\\s+Asia\\/Kolkata/.test(t) && /On this computer \\(/.test(t) === ${!/Kolkata/.test(env.TZ)} || t.slice(0, 600))(document.querySelector('.cw-prev').innerText)`, 'the summary names the time zone, and the time on this computer when that is another one'),
    check(`/78 rounds on 6 days, 156 requests/.test(${T('#cwText')})`, 'the recurring summary counts days, rounds and requests'),
    click('#cwGo'), { waitFor: `${jobs}.length === 3`, timeout: 10000 }, { wait: 500 }, check(`${jobs}[0].status === 'scheduled' && ${jobs}[0].subpaths.join() === 'SP0001,SP0002'`, 'the recurring capture is scheduled for two subpaths'),
    { quit: true },
  ], seeded); };
  PARTS.manage = () => { sample.build(path.join(WORK, 'manage', 'projects'), { days: 1, scheduled: true }); return launch('manage', [...START,
    check("/Capture scheduled/i.test(document.querySelector('.pcard').innerText)", 'after a restart the project card shows the scheduled captures'), ...OPEN,
    check(`${jobs}.map(j => j.status).join() === 'scheduled,scheduled,completed' && /2 captures scheduled/.test(${T('#capPill')})`, 'every capture kept its state'),
    by('#capJobs [data-act="pause"]', '/Pause/'), { wait: 700 }, { shot: '01-paused' }, check(`${jobs}[0].status === 'paused' && /Paused/.test(${T('#capJobs')})`, 'pause'), by('#capJobs [data-act="resume"]', '/Resume/'), { wait: 700 }, check(`${jobs}[0].status === 'scheduled'`, 'resume'),
    by('#capJobs [data-job="C0002"] [data-act="edit"]', '/Change/'), { wait: 1000 }, put('#cwInterval', '20'), { wait: 400 }, click('#cwNext'), { wait: 800 }, click('#cwNext'), { wait: 800 }, click('#cwGo'), { wait: 900 }, check(`${jobs}.find(j => j.id === 'C0002').totals.rounds === 4`, 'a scheduled capture can be changed'),
    by('#capJobs [data-job="C0002"] [data-act="stop"]', '/Stop/'), { wait: 500 }, by('.modal-f button', '/Stop capture/'), { wait: 900 }, check(`${jobs}.find(j => j.id === 'C0002').status === 'stopped'`, 'stop'),
    { eval: "document.querySelector('.cap-ended').open = true; 1" }, by('[data-job="C0001"] [data-act="history"]', '/History/'), { wait: 700 }, { shot: '02-history' }, check("document.querySelectorAll('.cap-hpane tbody tr').length === 2", 'the history lists the sessions with their rounds and readings'),
    by('.cap-hist .seg button', '/Rounds/'), { wait: 500 }, check("document.querySelectorAll('.cap-hpane tbody tr').length === 50 && /Missed/i.test(document.querySelector('.cap-hpane').innerText) && /Partial/i.test(document.querySelector('.cap-hpane').innerText)", 'every round is listed, also the missed and the partial ones'), { key: 'Escape' }, { wait: 300 },
    { eval: "(() => { const s = [...document.querySelectorAll('#capSide select')].find(x => [...x.options].some(o => o.value === 'mock')); s.value = 'mock'; s.dispatchEvent(new Event('change')); return 1; })()" }, { wait: 300 },
    { eval: "A.startCapture({ source: 'tiles', mode: 'now' }); 1" }, { wait: 1200 }, click('#cwNext'), { wait: 500 }, put('#cwDuration', '0'), { wait: 400 }, click('#cwNext'), { wait: 1200 }, { shot: '03-area' }, check(`/Rectangle/.test(${T('.cw-left')}) && /km²/.test(${T('.cw-left')}) && (() => { const p = document.querySelectorAll('.cw-map .leaflet-overlay-pane path'), b = document.querySelector('.cw-map').getBoundingClientRect(), r = p[0].getBoundingClientRect(); return p.length === 1 && r.top >= b.top && r.bottom <= b.bottom && r.left >= b.left && r.right <= b.right; })() && /Map tiles/.test(${T('.cw-right')})`, 'the area step shows the study area and what a snapshot takes'), click('#cwNext'), { wait: 700 }, click('#cwGo'), { waitFor: `${jobs}[0].source === 'tiles' && ${jobs}[0].status === 'completed'`, timeout: 90000 }, { wait: 1200 }, { shot: '04-tiles' },
    check(`${jobs}[0].counts.ok === 1 && A.S.frames.length === 1`, 'a traffic-map capture stores its snapshot'),
    { eval: 'A.projectDetails(); 1' }, { wait: 400 }, put('#pdName', 'Capture test 2'), click('#pdSave'), { wait: 900 }, check("A.S.project.name === 'Capture test 2' && /Capture test 2/.test(document.querySelector('#projBtn').innerText)", 'project details can be changed'),
    click('#projBtn'), { waitFor: "document.querySelector('.menu .mi')", timeout: 5000 }, { wait: 150 }, check("(b => (m => Math.abs(m.left - b.left) < 1 && Math.abs(m.top - b.bottom - 6) < 1)(document.querySelector('.menu').getBoundingClientRect()))(document.querySelector('#projBtn').getBoundingClientRect())", 'the project list opens under its button'),
    // The zoom button of the map keeps mousedown to itself; the list has to close all the same.
    click('#capLeaf .leaflet-control-zoom-in'), { wait: 200 }, check("!document.querySelector('.menu')", 'a click outside closes the project list'),
    { quit: true },
  ], seeded); };
  const want = process.argv.slice(2).filter(a => PARTS[a]), queue = want.length ? want.slice() : Object.keys(PARTS), results = [];
  await Promise.all([0, 1].map(async () => { while (queue.length) { const k = queue.shift(); results.push(...await PARTS[k]()); } }));
  // What is on disk.
  const ok = (cond, name) => results.push({ name: 'files: ' + name, ok: !!cond }), made = path.join(WORK, 'create', 'projects');
  if (!want.length || want.includes('create')) {
    const pdir = path.join(made, fs.readdirSync(made).find(d => fs.existsSync(path.join(made, d, 'project.json'))) || ''), od = path.join(pdir, 'traveltimes', 'obs');
    const obs = fs.existsSync(od) ? fs.readdirSync(od).flatMap(f => fs.readFileSync(path.join(od, f), 'utf8').trim().split('\n').map(l => JSON.parse(l))) : [];
    ok(obs.length === 6 && obs.every(o => o.src === 'simulated' && o.status === 'OK' && o.job === 'C0001' && /^SP000[123]@/.test(o.def)), 'six readings with their capture and definition, marked as simulated');
    ok(mock.requests.length === 6 && mock.requests.every(r => r.profile === 'driving-traffic'), 'one request per subpath and round, nothing else');
  }
  const all = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (fs.statSync(p).size < 5e6) all.push(p); } })(WORK);
  const leak = all.filter(f => !/steps\.json|driver\.log/.test(f) && fs.readFileSync(f).includes('pk.test.valid'));
  ok(!leak.length, `the access token is in no file of the project or the log${leak.length ? ': ' + leak.map(f => path.relative(WORK, f)).join(', ') : ''}`);
  await mock.close(); await tiles.close();
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}`);
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed in ${Math.round((Date.now() - t0) / 1000)} s. Shots: ${WORK}/<part>/shots`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
