'use strict';
// Helpers of the window tests: steps for app/core/main/driver.js and one run of the real app with its own project and settings folder.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
// The expression may be a promise. true is a pass; anything else is printed with the failure.
const check = (expr, label) => ({ eval: `Promise.resolve().then(() => (${expr})).then(v => (v === true ? 'PASS ' : 'FAIL ') + ${JSON.stringify(label)} + (v === true ? '' : ' (' + JSON.stringify(v) + ')'), e => 'FAIL ' + ${JSON.stringify(label)} + ' (' + e.message + ')')` });
const T = s => `(document.querySelector(${JSON.stringify(s)}) || { innerText: '' }).innerText`;
const same = (sel, text) => `(v => v === ${JSON.stringify(text)} || v)(${T(sel)})`;
const click = s => ({ clickSel: s });
const by = (root, re) => ({ clickAt: `(() => { const e = [...document.querySelectorAll('${root}')].find(x => ${re}.test(x.textContent) && x.offsetParent && !x.disabled); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()` });
const put = (sel, v) => ({ eval: `(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()` });
const js = code => ({ eval: `(() => { ${code}; return 1; })()` });
// Ask Argus: the text of the last answer, and a question with the wait for its answer.
const answer = `[...document.querySelectorAll('#chat .msg.bot')].pop().innerText.replace(/\\s+/g, ' ')`;
const say = q => [js(`A.ask(${JSON.stringify(q)})`), { wait: 120 }, { waitFor: `[...document.querySelectorAll('#chat .msg.me')].pop().innerText === ${JSON.stringify(q)} && !/Working…|^Asking/.test(${answer})`, timeout: 15000 }, { wait: 120 }];
// The Export button of the title bar: a section and one of its entries. Without `item` the section stays open.
const exportFrom = (section, item) => [click('#exportBtn'), { waitFor: "document.querySelector('.menu .mi')", timeout: 5000 }, by('.menu .mi', `/^${section}$/`),
  { waitFor: "(m => !!m && m.textContent === 'All sections')(document.querySelector('.menu .mi'))", timeout: 10000 }, { wait: 150 }, ...(item ? [by('.menu .mi', item)] : [])];
// In the page: opens every section of the Export button. Resolves to { list: their names in order, bad: what is wrong with one }.
const exportMenus = `(async () => {
  const items = () => [...document.querySelectorAll('.menu .mi')], until = async f => { for (let i = 0; i < 200 && !f(); i++) await new Promise(r => setTimeout(r, 25)); return f(); };
  const start = async () => { document.querySelector('#exportBtn').click(); await until(() => items().length); return items(); };
  const list = (await start()).map(m => m.textContent), bad = [];
  for (const [i, name] of list.entries()) {
    (await start())[i].click();
    if (!await until(() => items().length && items()[0].textContent === 'All sections')) { bad.push(name + ': does not open'); continue; }
    const t = items().slice(1).map(m => m.innerText);
    if (!t.length || /undefined|NaN|null|\\[object/.test(t.join())) bad.push(name + ': ' + t.join(' | '));
  }
  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  return { list, bad };
})()`;
const START = [{ wait: 2500 }, { resize: [1440, 900] }, { wait: 400 }];

// Starts the app in <work>/<part> (projects, userData), drives it and returns one result for each check, for errors of the page
// and for checks that did not run.
//   o.settings   start with this settings file (with a projects folder inside the work folder) instead of --projects-root
//   o.on         { name: function } called once when the step { log: 'do <name>' } is reached: changes files while the app runs
//   o.args       more arguments for Electron
//   o.app        another folder of the program than app/ (copyApp below)
//   o.expected   error lines of the page that belong to the test (regular expression)
async function launch(work, part, steps, env, o = {}) {
  const dir = path.join(work, part), file = path.join(dir, 'steps.json');
  if (o.settings) {
    if (!String(o.settings.projectsRoot).startsWith(dir + path.sep)) throw new Error('A test never uses a projects folder outside its work folder.');
    fs.mkdirSync(path.join(dir, 'userData'), { recursive: true }); fs.writeFileSync(path.join(dir, 'userData', 'settings.json'), JSON.stringify(o.settings));
  }
  fs.rmSync(path.join(dir, 'saved'), { recursive: true, force: true });   // files of an earlier run in the same folder
  fs.mkdirSync(path.join(dir, 'projects'), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(steps, null, 1));
  const drv = path.join(dir, 'shots', 'driver.log'), todo = Object.entries(o.on || {}), bad = [];
  fs.rmSync(drv, { force: true });
  const watch = setInterval(() => {
    const log = todo.length && fs.existsSync(drv) ? fs.readFileSync(drv, 'utf8') : '';
    while (todo.length && log.includes(`] do ${todo[0][0]}\n`)) { const [name, fn] = todo.shift(); try { fn(); } catch (e) { bad.push({ name: `${part}: ${name}: ${e.message}`, ok: false }); } }
  }, 100);
  const code = await new Promise(res => {
    const p = spawn(process.execPath, [path.join(ROOT, 'scripts', 'run-electron.js'), o.app || 'app', ...(o.settings ? [] : [`--projects-root=${path.join(dir, 'projects')}`]), `--user-data=${path.join(dir, 'userData')}`, '--no-maximize', `--drive=${file}`, ...(o.args || [])], { cwd: ROOT, env: Object.assign({}, process.env, env, { ARGUS_SAVE_DIR: path.join(dir, 'saved') }), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; for (const x of [p.stdout, p.stderr]) x.on('data', d => { out += d; });
    const timer = setTimeout(() => p.kill(), 4 * 60000);
    p.on('exit', c => { clearTimeout(timer); fs.writeFileSync(path.join(dir, 'app.log'), out); res(c); });
  });
  clearInterval(watch);
  const log = fs.existsSync(drv) ? fs.readFileSync(drv, 'utf8') : '', results = bad;
  for (const line of log.split('\n')) {
    const m = line.match(/=> "(PASS|FAIL) (.+)"$/);
    if (m) results.push({ name: `${part}: ${m[2]}`, ok: m[1] === 'PASS' });
    if (/FAILED:|RENDERER GONE|console\[3\]|no element for/.test(line) && !(o.expected && /console\[3\]/.test(line) && o.expected.test(line))) results.push({ name: `${part}: driver: ${line.slice(11, 240)}`, ok: false });
  }
  const want = steps.filter(x => x.eval && /'PASS '/.test(x.eval)).length;
  if (results.length < want) results.push({ name: `${part}: all ${want} checks ran (app exit ${code})`, ok: false });
  return results;
}
// A copy of the program in which a test may break something. The libraries in node_modules are linked, not copied.
function copyApp(to) {
  const app = path.join(ROOT, 'app');
  fs.cpSync(app, to, { recursive: true, filter: f => path.basename(f) !== 'node_modules' });
  fs.symlinkSync(path.join(app, 'node_modules'), path.join(to, 'node_modules'), 'junction');
  return to;
}
// Runs the wanted parts, two side by side, then the checks of the files they wrote; prints the results and ends the process.
async function runParts(PARTS, after, work, t0) {
  const want = process.argv.slice(2).filter(a => PARTS[a]), queue = want.length ? want.slice() : Object.keys(PARTS), results = [];
  await Promise.all([0, 1].map(async () => { while (queue.length) { const k = queue.shift(); results.push(...await PARTS[k]()); } }));
  for (const f of after) results.push(...f());
  for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}`);
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed in ${Math.round((Date.now() - t0) / 1000)} s. Shots: ${work}/<part>/shots`);
  process.exit(failed ? 1 : 0);
}
module.exports = { ROOT, check, T, same, click, by, put, js, answer, say, exportFrom, exportMenus, START, launch, copyApp, runParts };
