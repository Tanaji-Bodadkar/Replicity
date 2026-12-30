#!/usr/bin/env node
'use strict';
// End-to-end test of project folders that are not there: a drive that is connected only after the start, one that is unplugged
// during a capture, a project deleted by another program, a change of the projects folder, a project deleted during its map
// download, and settings that cannot be read. The app must keep its window, say what is wrong, go on when it is solved, and
// never create a project folder again.
//   node test/e2e/run-e2e-folders.js [away] [unplugged] [removed] [change] [deleted] [settings]
// Travel times and map data come from test servers on this computer.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, check, T, click, by, put, START, launch, runParts } = require('../support/window');
const sample = require('../support/sample-project');

const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-folders-'));
const toasts = T('#toasts'), jobs = 'A.captures.list()';
const files = d => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)])) : []);

async function main() {
  const t0 = Date.now(), PARTS = {};
  const mapbox = await require('../support/mock-mapbox').start({ factor: () => 1.2 });
  const tiles = await require('../support/mock-tiles').start({ networkFile: path.join(ROOT, 'test', 'fixtures', 'sample-area', 'network.json.gz') });
  const env = { ARGUS_BG: '1', ARGUS_AUTOFETCH: '0', ARGUS_MAPBOX_URL: mapbox.url, ARGUS_MAPBOX_ACCESS_TOKEN: 'pk.test.valid', ARGUS_MOCK_TILES: tiles.url, ARGUS_OVERPASS_URL: 'http://127.0.0.1:9/api', ARGUS_WORLDCOVER_URL: 'http://127.0.0.1:9', TZ: 'Asia/Kolkata' };
  // A folder that stands for a drive: <part>/drive/Projects. It is unplugged by renaming it.
  const onDrive = (part, o) => {
    const dir = path.join(WORK, part), drive = path.join(dir, 'drive'), root = path.join(drive, 'Projects');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true });
    const s = sample.build(root, o), away = drive + '-unplugged';
    return { s, drive, root, left: null, unplug: () => fs.renameSync(drive, away), plug() { this.left = fs.existsSync(drive); fs.renameSync(away, drive); } };
  };
  const extra = (r, name, ok) => r.concat({ name, ok: !!ok });
  const OPEN = [click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 10000 }, { eval: "A.setView('capture')" }, { waitFor: "document.querySelector('#capJobs')", timeout: 10000 }, { wait: 500 }];
  // A capture with a round every minute; its first round is taken at once. Not created late in a minute: the next round would follow within seconds.
  const EVERY_MINUTE = id => [{ waitFor: 'new Date().getSeconds() < 40', timeout: 25000 },
    { eval: `argus.captures.create('${id}', { name: 'Every minute', source: 'mapbox', mode: 'now', intervalMin: 1, end: { kind: 'manual' }, timezone: 'Asia/Kolkata' }).then(j => j.id)` }, { waitFor: `${jobs}[0] && ${jobs}[0].counts.ok === 4`, timeout: 15000 }];

  PARTS.away = async () => {
    const d = onDrive('away', { days: 1, scheduled: true }); d.unplug();
    const r = await launch(WORK, 'away', [...START, { shot: '01-away' },
      check(`(t => /The projects folder cannot be reached/.test(t) && t.includes(${JSON.stringify(d.root)}) && !/No projects yet/.test(document.body.innerText) || t)(${T('.home-away')})`, 'the start screen says that the projects folder is missing, and which one'),
      click('#homeNew'), { wait: 400 }, check(`!document.querySelector('.npm') && /Connect its drive/.test(${toasts})`, 'a new project is refused before its area is drawn'),
      { waitFor: `!/Connect its drive/.test(${toasts})`, timeout: 15000 }, click('#homeImport'), { wait: 400 }, check(`/Connect its drive/.test(${toasts})`, 'so is the import of an archive'),
      { log: 'do plug' }, { waitFor: "document.querySelector('.pcard') && !document.querySelector('.home-away')", timeout: 20000 }, { waitFor: `/can be reached again/.test(${toasts})`, timeout: 15000 }, { wait: 800 }, { shot: '02-back' },
      check(`(t => /Capture scheduled/i.test(t) || t)(${T('.pcard')})`, 'when the drive is connected the project appears by itself, with its captures scheduled'),
      check(`argus.captures.list('${d.s.id}').then(l => (x => x === 'scheduled,scheduled,completed' || x)(l.map(j => j.status).join()))`, 'its captures go on without being resumed by hand'),
      { quit: true }], env, { settings: { projectsRoot: d.root }, on: { plug: () => d.plug() } });
    return extra(r, 'away: nothing was created in the place of the missing folder', d.left === false);
  };

  PARTS.unplugged = async () => {
    const d = onDrive('unplugged', { days: 0 });
    const r = await launch(WORK, 'unplugged', [...START, ...OPEN, ...EVERY_MINUTE(d.s.id),
      { log: 'do unplug' }, { waitFor: `/could not be reached/.test(${toasts})`, timeout: 90000 }, { wait: 600 }, { shot: '01-unplugged' },
      check(`(j => j.status === 'running' && j.counts.missed === 1 && /Rounds are missed until this is solved; the capture then goes on by itself/.test(${T('#capJobs')}) || [j.status, j.counts, ${T('#capJobs')}])(${jobs}[0])`, 'a drive that is unplugged: the round is missed, the reason is shown, the capture stays active'),
      { log: 'do plug' }, { waitFor: `/can be written again/.test(${toasts})`, timeout: 60000 }, check(`(t => /can be written again, 1 round was missed\\. Captures go on/.test(t) || t)(${toasts})`, 'connected again: the message says how many rounds were missed'),
      { waitFor: `${jobs}[0].counts.ok === 8`, timeout: 90000 }, { wait: 600 }, { shot: '02-back' },
      check(`(j => j.status === 'running' && !j.warning && j.counts.missed === 1 || j)(${jobs}[0])`, 'and the next round is collected without any help'),
      { quit: true }], env, { settings: { projectsRoot: d.root }, on: { unplug: () => d.unplug(), plug: () => d.plug() } });
    const f = path.join(d.s.pdir, 'capture', 'history.jsonl'), h = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l)) : [];
    return extra(extra(r, 'unplugged: nothing was created in the place of the missing folder', d.left === false), 'unplugged: the missed round is in the history with its reason', h.map(x => x.st).join() === 'ok,missed,ok' && h[1].why === 'The project folder could not be reached');
  };

  PARTS.removed = async () => {
    const d = onDrive('removed', { days: 0 });
    const r = await launch(WORK, 'removed', [...START, ...OPEN, ...EVERY_MINUTE(d.s.id),
      { log: 'do remove' }, { waitFor: `/is no longer there/.test(${toasts})`, timeout: 90000 }, { wait: 500 }, { shot: '01-removed' },
      check(`(t => /The capture "Every minute" stopped: The project folder .* is no longer there\\. It was deleted, moved or renamed/.test(t) || t)(${toasts})`, 'a project deleted by another program: its capture ends, and the message says why'),
      check('argus.captures.list(A.S.project.id).then(l => l.length === 0)', 'and it is not collected any more'),
      { eval: 'A.showHome(); 1' }, { wait: 900 }, check(`/No projects yet/.test(${T('.home-grid')})`, 'the project is off the list'), { quit: true }], env, { settings: { projectsRoot: d.root }, on: { remove: () => fs.rmSync(d.s.pdir, { recursive: true }) } });
    return extra(r, 'removed: its folder does not come back', !fs.existsSync(d.s.pdir));
  };

  PARTS.change = async () => {
    const dir = path.join(WORK, 'change'), other = path.join(dir, 'other'); fs.rmSync(dir, { recursive: true, force: true });
    const o = sample.build(other, { days: 0, name: 'Other study' }), s = sample.build(path.join(dir, 'projects'), { days: 1, scheduled: true }), before = files(other).length;
    const save = [{ eval: 'A.openSettings(); 1' }, { wait: 700 }, put('.settingsm input[readonly]', other), by('.settingsm .modal-f button', '/^Save$/'), { wait: 1200 }];
    const r = await launch(WORK, 'change', [...START, ...OPEN, ...save, { shot: '01-refused' },
      check(`(t => /Captures are scheduled, running or paused in: Sample travel times\\. Stop them before changing the projects folder/.test(t) || t)(${toasts})`, 'another projects folder is refused while captures are active'),
      check(`argus.info().then(i => i.settings.projectsRoot === ${JSON.stringify(path.join(dir, 'projects'))} && ${jobs}.filter(j => j.status === 'scheduled').length === 2)`, 'and nothing was changed'),
      { key: 'Escape' }, { wait: 300 }, { eval: `Promise.all(['C0002', 'C0003'].map(id => argus.captures.stop('${s.id}', id))).then(l => l.map(j => j.status).join())` }, { wait: 500 }, ...save, { wait: 500 }, { shot: '02-changed' },
      check(`(t => /Other study/.test(t) && !/Sample travel times/.test(t) && A.homeVisible() && A.S.project === null || [t, A.S.project && A.S.project.id])(${T('.home-grid')})`, 'after they are stopped the folder is changed, and the project of the old folder is closed'), { quit: true }], env);
    return extra(r, 'change: nothing of the old project is written into the new folder', files(other).length === before && !fs.existsSync(path.join(other, s.id === o.id ? '-' : s.id)));
  };

  PARTS.deleted = async () => {
    const dir = path.join(WORK, 'deleted'), root = path.join(dir, 'projects'); fs.rmSync(dir, { recursive: true, force: true });
    const poly = { type: 'Polygon', coordinates: [[[75.312, 19.861], [75.346, 19.859], [75.349, 19.884], [75.331, 19.876], [75.315, 19.885], [75.312, 19.861]]] };
    const spec = { name: 'Gone', bbox: { s: 19.855, w: 75.305, n: 19.890, e: 75.355 }, provider: 'google', zoom: 15, studyArea: { kind: 'polygon', geometry: poly, source: 'test', mask: true } };
    const r = await launch(WORK, 'deleted', [...START, { eval: `argus.projects.create(${JSON.stringify(spec)}).then(p => { window.ID = p.id; return p.id; })` },
      { waitFor: "(argus.context.job(ID).then(j => { window.J = j && j.job && j.job.state; }), window.J === 'running')", timeout: 15000 }, { wait: 800 },
      check("argus.context.job(ID).then(j => j.job.state === 'running')", 'the road network is being downloaded'),
      check("argus.projects.remove(ID).then(r => /\\.deleted/.test(r.where) || r.where)", 'the project can be deleted meanwhile'),
      { wait: 7000 }, check("argus.projects.summaries().then(d => d.projects.length === 0)", 'it is off the list'), { quit: true }],
      Object.assign({}, env, { ARGUS_AUTOFETCH: '1', ARGUS_OVERPASS_URL: tiles.url + '/api/interpreter', ARGUS_OVERPASS_GAP_MS: '2000' }));
    return extra(r, 'deleted: the download does not bring its folder back', fs.readdirSync(root).join() === '.deleted');
  };

  PARTS.settings = async () => {
    if (process.platform === 'win32' || (process.getuid && process.getuid() === 0)) return [];   // file rights do not work this way there
    const dir = path.join(WORK, 'settings'), f = path.join(dir, 'userData', 'settings.json'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, '{}'); fs.writeFileSync(path.join(dir, 'steps.json'), '[]'); fs.chmodSync(f, 0);
    const x = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'app', `--projects-root=${path.join(dir, 'projects')}`, `--user-data=${path.join(dir, 'userData')}`, `--drive=${path.join(dir, 'steps.json')}`], { cwd: ROOT, env: Object.assign({}, process.env, env), encoding: 'utf8', timeout: 60000 });
    fs.chmodSync(f, 0o600);
    return [{ name: `settings: a settings file that cannot be read ends the program with a message instead of leaving it without a window (exit ${x.status})`, ok: x.status === 1 && /Argus could not start: settings\.json cannot be read/.test(x.stderr + x.stdout) }];
  };

  await runParts(PARTS, [], WORK, t0);
}
main().catch(e => { console.error(e); process.exit(1); });
