#!/usr/bin/env node
'use strict';
// A broken module fails alone. In a copy of the program two modules at a time are really broken, one in the main process and
// one in the window; then the program is started and used: open the project, every screen, settings, manual, export, questions
// to Ask Argus, new project, new capture. The broken parts must say so, and everything else must work without a single error.
// Every module is broken once on each side. The first run adds the example module of docs/ARCHITECTURE.md instead: a new
// module works as soon as its folder is there.
//   node test/e2e/run-e2e-modules.js             all modules
//   node test/e2e/run-e2e-modules.js links       the two runs in which this module is broken
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, check, T, click, js, answer, say, exportMenus, launch, copyApp } = require('../support/window');

const WORK = process.env.ARGUS_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'argus-e2e-mod-')), LANES = 3;
const MODS = path.join(ROOT, 'app', 'modules'), json = id => JSON.parse(fs.readFileSync(path.join(MODS, id, 'module.json'), 'utf8'));
const M = Object.fromEntries(fs.readdirSync(MODS).filter(d => fs.existsSync(path.join(MODS, d, 'module.json'))).map(id => [id, json(id)]));
const IDS = Object.keys(M).sort((a, b) => M[a].order - M[b].order), VIEWS = IDS.flatMap(id => (M[id].views || []).map(v => Object.assign({ part: id }, v)));
const WORD = 'broken on purpose', STOP = `throw new Error('${WORD}');\n`;

// Ways to break a module: (folder, module.json) → which modules cannot work then.
const edit = (f, fn) => fs.writeFileSync(f, fn(fs.readFileSync(f, 'utf8')));
const needing = id => { const out = new Set([id]); for (let n = 0; n !== out.size;) { n = out.size; for (const o of IDS) if ((M[o].needs || []).some(x => out.has(x))) out.add(o); } return [...out]; };
const scripts = m => m.ui.scripts;
// The sections of the Export button: module, title.
const EXPORTS = [['exports', 'Whole project'], ['dashboard', 'Dashboard'], ['trafficmap', 'Network'], ['spatial', 'Spatial'], ['hotspots', 'Hotspots'], ['wards', 'Wards'], ['links', 'Links'],
  ['subpaths', 'Subpaths'], ['extlinks', 'Link sets'], ['captures', 'Capture'], ['validation', 'Validation'], ['traveltimes', 'Travel times']];
const MAIN = {
  'main.js stops with an error': (dir, m, id) => { const f = path.join(dir, 'main.js'); if (!fs.existsSync(f)) return MAIN['module.json is cut off'](dir, m, id); edit(f, t => t + STOP); return [id]; },
  'the folder is gone': (dir, m, id) => { fs.rmSync(dir, { recursive: true }); return needing(id); },   // others load files of it at the start: module.json, "needs"
  'module.json is cut off': (dir, m, id) => { edit(path.join(dir, 'module.json'), t => t.slice(0, t.length / 2)); return [id]; },
  'main.js has a typing error': (dir, m, id) => { const f = path.join(dir, 'main.js'); if (!fs.existsSync(f)) return MAIN['the folder is gone'](dir, m, id); edit(f, t => t + '\nfunction (\n'); return [id]; },
};
const WINDOW = {
  'its first script stops with an error': (dir, m, id) => { edit(path.join(dir, scripts(m)[0]), t => STOP + t); return [id]; },
  'its last script has a typing error': (dir, m, id) => { edit(path.join(dir, scripts(m)[scripts(m).length - 1]), t => t + '\nfunction (\n'); return [id]; },
  'its start stops with an error': (dir, m, id) => { const s = (m.ui.start || [])[0]; if (!s) return WINDOW['its first script stops with an error'](dir, m, id); edit(path.join(dir, scripts(m)[scripts(m).length - 1]), t => `${t}\nA.${s} = () => { ${STOP.trim()} };\n`); return [id]; },
  'a script is missing': (dir, m, id) => { fs.rmSync(path.join(dir, scripts(m)[scripts(m).length - 1])); return [id]; },
};
// Only the pictures stay, and the log of a run that failed.
const tidy = (dir, failed) => { for (const d of ['app', 'projects', ...(failed ? [] : ['userData'])]) fs.rmSync(path.join(dir, d), { recursive: true, force: true }); };
// Every module once on each side, never with one it needs or that needs it.
function plan() {
  const kin = (a, b) => needing(a).includes(b) || needing(b).includes(a), left = IDS.slice(), ma = Object.keys(MAIN), wi = Object.keys(WINDOW);
  return IDS.map((id, i) => { let k = left.findIndex((o, n) => !kin(id, o) && (n >= 7 || left.length < 8)); if (k < 0) k = left.findIndex(o => !kin(id, o)); const other = left.splice(Math.max(0, k), 1)[0]; return { main: id, how: ma[i % ma.length], window: other, howW: wi[i % wi.length] }; });
}

async function main() {
  const t0 = Date.now(), SEED = path.join(WORK, 'seed'), results = [];
  fs.mkdirSync(SEED, { recursive: true });
  const made = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), 'test/support/days-project.js'], { cwd: ROOT, env: Object.assign({}, process.env, { ARGUS_TEST_DIR: SEED, TZ: 'Asia/Kolkata' }), encoding: 'utf8', timeout: 120000 });
  if (made.status !== 0) throw new Error('The test project could not be made: ' + made.stderr.slice(-800));
  const X = JSON.parse(fs.readFileSync(path.join(SEED, 'expected.json'), 'utf8')), env = { ARGUS_BG: '1', ARGUS_AUTOFETCH: '0', ARGUS_MOCK_TILES: 'http://127.0.0.1:9', ARGUS_OVERPASS_URL: 'http://127.0.0.1:9/api', ARGUS_MAPBOX_URL: 'http://127.0.0.1:9', ARGUS_ANTHROPIC_API_KEY: '' };
  const want = process.argv.slice(2), unknown = want.find(w => !M[w]);
  if (unknown) throw new Error(`There is no module "${unknown}"`);
  const runs = plan().filter(r => !want.length || want.includes(r.main) || want.includes(r.window)).map((r, i) => Object.assign(r, { no: i + 1 }));

  async function one(r) {
    const part = `${String(r.no).padStart(2, '0')}-${r.main}-${r.window}`, dir = path.join(WORK, part), app = path.join(dir, 'app');
    fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
    fs.cpSync(path.join(SEED, 'projects', X.id), path.join(dir, 'projects', X.id), { recursive: true });
    copyApp(app);
    const offMain = MAIN[r.how](path.join(app, 'modules', r.main), M[r.main], r.main), offWin = WINDOW[r.howW](path.join(app, 'modules', r.window), M[r.window], r.window);
    const gone = !fs.existsSync(path.join(app, 'modules', r.main)), bad = [...new Set([...offMain, ...offWin])], listed = bad.filter(id => !(gone && id === r.main)), ok = id => !bad.includes(id);
    const name = id => (id === r.main && /module\.json/.test(r.how) ? id : M[id].name);   // without its module.json the name is not known
    const noName = id => id === r.main && (gone || /cut off/.test(r.how) || !fs.existsSync(path.join(MODS, id, 'main.js')));
    const clean = sel => `(t => { const x = /undefined|\\bNaN\\b|\\[object|\\bnull\\b/.exec(t); return x ? '… ' + t.slice(Math.max(0, x.index - 90), x.index + 60) : t.trim().length > 30 || t || 'empty'; })(${T(sel)})`;
    const said = id => `(t => /is not working|is not available|its folder is missing/.test(t) || t.slice(0, 300) || 'nothing was said')([...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '))`;
    const wipe = js("document.querySelectorAll('.toast').forEach(t => t.remove())"), shut = js("[...document.querySelectorAll('.overlay')].reverse().forEach(o => { const x = o.querySelector('.modal-h button:last-child, .modal-f button'); if (x) x.click(); }); document.querySelectorAll('.menu').forEach(m => m.remove())");
    // A window that opens when its part works, and a message when not.
    const opens = (id, act, sel, label) => [wipe, js(act), { wait: 700 }, ok(id) ? check(clean(sel), label) : check(said(id), `${label}: says that the part is not working`), shut, { wait: 250 }];
    const steps = [{ resize: [1440, 900] }, { wait: 300 },
      check(`(l => l === '${listed.slice().sort().join()}' || l)(A.parts.list.filter(p => p.state !== 'on').map(p => p.id).sort().join())`, 'exactly the broken parts are switched off'),
      ...listed.map(id => check(`(p => p.error && (/${WORD}|Function statements require|JSON|missing or cannot be read|Cannot find module/.test(p.error) && (/JSON|missing|Cannot find/.test(p.error) || /\\.js:\\d+\\)$/.test(p.error))) || JSON.stringify(p))(A.parts.get('${id}'))`, `${id}: the reason is known`)),
      check(`(t => /not working/.test(t) || t || 'nothing')([...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '))`, 'the start says which parts are not working'), { shot: '01-start' },
      ...(ok('home') ? [click('.pcard')] : [check("!!document.querySelector('.basic-home')", 'the simple list of projects stands in for the start screen'), click('.basic-home [data-project]')]),
      { waitFor: 'A.S.project && A.S.frames.length === 12 && !A.homeVisible()', timeout: 15000 }, check("A.S.frames.length === 12", 'the project opens'), { wait: 300 },
      ...VIEWS.flatMap(v => (gone && v.part === r.main) || (noName(v.part)) ? [check(`!document.querySelector('.rail-btn[data-view="${v.id}"]')`, `${v.label}: no button for a screen that is not there`)] : [
        js(`A.setView('${v.id}')`), ...(ok(v.part) ? [{ waitFor: `(e => !e.querySelector('.lv-loading') && e.innerText.trim().length > 30)(document.querySelector('#view-${v.id}'))`, timeout: 8000 }, { wait: 250 }] : [{ wait: 150 }]),
        ok(v.part) ? check(`(e => e.classList.contains('on') && !e.querySelector('.part-failed') && ${clean('#view-' + v.id)})(document.querySelector('#view-${v.id}'))`, `${v.label}: works`)
          : check(`(e => !!e.querySelector('.part-failed') && e.innerText.includes(${JSON.stringify(v.label + ' is not working')}) || e.innerText.slice(0, 200))(document.querySelector('#view-${v.id}'))`, `${v.label}: says that it is not working`)]), { shot: '02-screen' },
      ...opens('core', "document.querySelector('#settingsBtn').click()", '.settingsm', 'Settings open').map(s => s),
      wipe, js('A.parts.dialog()'), { wait: 300 }, check(`(n => n === ${listed.length + (gone ? 1 : 0)} || n)([...document.querySelectorAll('.partsm .badge.err')].length)`, 'the list of parts shows what is not working or missing'), { shot: '03-parts' }, shut, { wait: 200 },
      ...opens('manual', 'A.openManual()', '.manual', 'the manual opens'),
      // The Export button offers what the working parts can export.
      check(`${exportMenus}.then(r => (l => (l === '${EXPORTS.filter(([id]) => ok(id)).map(x => x[1]).sort().join()}' && !r.bad.length) || [l, ...r.bad].join(' | '))(r.list.sort().join()))`, 'Export leaves out only the parts that are not working'),
      ...opens('exports', "A.openExport('xlsx')", '.exportm', 'the export window opens'),
      ...(ok('home') ? opens('home', 'A.newProject()', '.npm', 'New project opens') : []),
      ...opens('captures', 'A.startCapture()', '.overlay .modal', 'Start Capture opens'),
      ...(ok('askargus') ? [js("document.body.classList.contains('chat-open') || document.querySelector('#chatToggle').click()"), { wait: 200 }, ...say('worst roads'), check(`(t => !/undefined|\\bNaN\\b|\\[object/.test(t) && t.length > 10 || t)(${answer})`, 'Ask Argus answers')] : []),
      { wait: 300 }, { shot: '04-end' },
      check(`(l => !l.length || l.join(' | '))(A.parts.list.filter(p => ${JSON.stringify(IDS.filter(ok))}.includes(p.id) && p.faults).map(p => p.id + ': ' + p.last.what + ' ' + p.last.at + ' in ' + p.last.where))`, 'no other part has an error'),
      { quit: true }];
    const file = new RegExp(`\\[(${bad.join('|')})\\]|${WORD}|/modules/(${bad.join('|')})/|\\((${bad.flatMap(id => scripts(M[id]).map(s => path.basename(s))).join('|').replace(/\./g, '\\.')}):|Failed to load resource|The part it belongs to is missing or not working`);
    const out = await launch(WORK, part, steps, env, { app, expected: file });
    // The log of the main process: nothing that nobody caught, and no fault of another module.
    const logs = path.join(dir, 'userData', 'logs'), log = fs.existsSync(logs) ? fs.readdirSync(logs).map(f => fs.readFileSync(path.join(logs, f), 'utf8')).join('\n') : '';
    const wrong = log.split(/\n(?=\d{4}-\d\d-\d\dT)/).filter(l => /\[error\]/.test(l) && !bad.some(id => l.includes(`"${id}"`)) && !l.includes(WORD));   // an entry can have several lines
    out.push({ name: `${part}: the log has no other error${wrong.length ? ` (${wrong[0].slice(0, 260)})` : ''}`, ok: !wrong.length && log.length > 0 });
    tidy(dir, out.some(x => !x.ok));
    const f = out.filter(x => !x.ok); console.log(`${f.length ? 'FAIL' : 'ok  '} ${r.main} (${r.how}) and ${r.window} (${r.howW}): ${out.length - f.length} of ${out.length} checks`); for (const x of f) console.log(`       ${x.name.slice(part.length + 2, 420)}`);
    results.push(...out);
  }
  // The files of the example in the guide: `name` and the block of code after it.
  async function example() {
    const part = '00-new-module', dir = path.join(WORK, part), app = path.join(dir, 'app'), guide = fs.readFileSync(path.join(ROOT, 'docs', 'ARCHITECTURE.md'), 'utf8'), to = path.join(app, 'modules', 'signals');
    const files = [...guide.slice(guide.indexOf('## Adding a module'), guide.indexOf('## Working in a team')).matchAll(/^`([\w./]+)`\n```\w*\n([^]*?)```/gm)].map(m => [m[1], m[2]]);
    copyApp(app); fs.mkdirSync(path.join(to, 'ui'), { recursive: true }); fs.writeFileSync(path.join(to, 'ui', 'signals.css'), '#view-signals ul { padding: 20px 40px; }\n');
    for (const [f, text] of files) fs.writeFileSync(path.join(to, f), text);
    const rules = require('../../scripts/check-modules').check(app).faults;
    fs.mkdirSync(path.join(dir, 'projects'), { recursive: true }); fs.cpSync(path.join(SEED, 'projects', X.id), path.join(dir, 'projects', X.id), { recursive: true });
    const pj = path.join(dir, 'projects', X.id, 'project.json'); edit(pj, t => JSON.stringify(Object.assign(JSON.parse(t), { signals: [{ name: 'Kranti Chowk' }, { name: 'Mill Corner' }] })));
    const out = await launch(WORK, part, [{ resize: [1440, 900] }, { wait: 300 }, check("A.parts.get('signals').state === 'on' && A.parts.list.every(p => p.state === 'on')", 'the example of the guide starts like every other module'),
      click('.pcard'), { waitFor: 'A.S.project && !A.homeVisible()', timeout: 15000 }, { wait: 300 }, click('.rail-btn[data-view="signals"]'), { wait: 500 },
      check(`(t => t === 'Signals Kranti Chowk Mill Corner' || t)(${T('#view-signals')}.replace(/\\s+/g, ' ').trim())`, 'its screen shows what its command answers'), check("getComputedStyle(document.querySelector('#view-signals ul')).paddingLeft === '40px'", 'with its own styles'), { shot: '01-signals' }, { quit: true }], env, { app });
    out.push({ name: `${part}: it keeps the rules${rules.length ? ` (${rules.join(' | ').slice(0, 300)})` : ''}`, ok: files.length === 3 && !rules.length });
    tidy(dir, out.some(x => !x.ok));
    const f = out.filter(x => !x.ok); console.log(`${f.length ? 'FAIL' : 'ok  '} a new module, the example of the guide: ${out.length - f.length} of ${out.length} checks`); for (const x of f) console.log(`       ${x.name.slice(part.length + 2, 420)}`);
    results.push(...out);
  }
  const queue = [...(want.length ? [] : [example]), ...runs.map(r => () => one(r))];
  await Promise.all(Array.from({ length: LANES }, async () => { while (queue.length) await queue.shift()(); }));
  const failed = results.filter(x => !x.ok).length;
  fs.rmSync(path.join(SEED, 'projects'), { recursive: true, force: true });
  console.log(`\n${results.length - failed} passed, ${failed} failed in ${Math.round((Date.now() - t0) / 1000)} s; ${runs.length} runs. Shots: ${WORK}/<run>/shots`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
