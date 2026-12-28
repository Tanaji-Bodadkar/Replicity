'use strict';
/* Checks the rules that keep the modules independent of each other (docs/ARCHITECTURE.md). Run: npm run check:modules
   With --fix the lists "uses" in the module.json files are brought in line with the code. Used by test/unit/app/modules.test.js. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const APP = path.join(__dirname, '..', 'app');
const KEYS = ['name', 'about', 'order', 'needs', 'uses', 'views', 'cli', 'ui', 'commands', 'events'];
const list = (d, out = []) => { if (fs.existsSync(d)) for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) list(f, out); else out.push(f); } return out; };
// Comments must not count as code. Line comments only at the start of a line or after a space ("https://…" stays).
const code = f => fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).replace(/(^|\s)\/\/.*$/gm, '$1');

// What the stand-ins of core/ui/contracts.js offer: name -> its members (null for a function, a class or a list).
function standIns(app) {
  const any = () => new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => '' : any()), apply: () => any(), construct: () => any() });   // eslint-disable-line prefer-arrow-callback
  const window = {}, A = { el: any(), icon: any(), toast: any(), kit: any(), shell: any(), parts: { ok: () => false, message: () => '', say() {}, fault() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(app, 'core', 'ui', 'contracts.js'), 'utf8'), { A, window, L: any(), Proxy, Reflect, console });
  const out = {};
  for (const o of [A, window]) for (const n of Object.getOwnPropertyNames(o)) if (Object.getOwnPropertyDescriptor(o, n).get) { const v = o[n]; out[n] = v && typeof v === 'object' && !Array.isArray(v) && !(Symbol.iterator in v) ? Object.keys(v) : null; }
  return out;
}

function check(app = APP) {
  const faults = [], say = (f, line, text) => faults.push(`${path.relative(app, f).split(path.sep).join('/')}${line ? ':' + line : ''}  ${text}`);
  const dir = path.join(app, 'modules'), ids = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort(), M = {};
  const lineOf = (t, i) => t.slice(0, i).split('\n').length;

  // ---------- module.json ----------
  for (const id of ids) {
    const file = path.join(dir, id, 'module.json');
    if (!/^[a-z][a-z0-9]*$/.test(id)) say(path.join(dir, id), 0, 'the name of a module folder has only small letters and digits');
    let m;
    try { m = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { say(file, 0, `cannot be read: ${e.message}`); continue; }
    M[id] = Object.assign({ needs: [], uses: [], views: [], commands: {}, events: {}, cli: [] }, m);
    for (const k of Object.keys(m)) if (!KEYS.includes(k)) say(file, 0, `unknown entry "${k}"`);
    for (const k of ['name', 'about', 'order']) if (!m[k]) say(file, 0, `"${k}" is missing`);
    const ui = m.ui || {}, listed = new Set([...(ui.scripts || []), ...(ui.styles || [])]);
    for (const f of listed) if (!fs.existsSync(path.join(dir, id, f))) say(file, 0, `${f} does not exist`);
    for (const f of list(path.join(dir, id, 'ui'))) { const r = path.relative(path.join(dir, id), f).split(path.sep).join('/'); if (/\.(js|css)$/.test(r) && !listed.has(r)) say(file, 0, `${r} is not listed under "ui"`); }
  }
  const seen = new Map();
  const once = (kind, key, id) => { const k = `${kind} ${key}`; if (seen.has(k)) say(path.join(dir, id, 'module.json'), 0, `${k} is also in ${seen.get(k)}`); else seen.set(k, id); };
  const core = JSON.parse(fs.readFileSync(path.join(app, 'core', 'commands.json'), 'utf8'));
  for (const [id, m] of [['core', core], ...Object.entries(M)]) {
    for (const [sig, ch] of Object.entries(m.commands || {})) { once('command', sig.split('(')[0], id); once('channel', ch, id); if (!/^[\w.]+\([^)]*\)$/.test(sig)) say(path.join(dir, id, 'module.json'), 0, `"${sig}" is not "group.name(parameters)"`); }
    for (const ev of Object.keys(m.events || {})) once('event', ev, id);
    for (const v of m.views || []) { once('screen', v.id, id); once('place', v.place, id); if (v.key) once('key', v.key, id); }
  }
  for (const [id, m] of Object.entries(M)) for (const o of [...m.needs, ...m.uses]) if (!M[o]) say(path.join(dir, id, 'module.json'), 0, `there is no module "${o}"`); else if (o === id) say(path.join(dir, id, 'module.json'), 0, 'names itself');
  const walk = (id, way) => { for (const n of (M[id] || { needs: [] }).needs) { if (n === way[0]) say(path.join(dir, id, 'module.json'), 0, `needs in a circle: ${[...way, n].join(' → ')}`); else if (!way.includes(n)) walk(n, [...way, n]); } };
  for (const id of Object.keys(M)) walk(id, [id]);

  // ---------- main process: who loads whose files ----------
  const owner = f => { const r = path.relative(app, f).split(path.sep); return r[0] === 'modules' ? r[1] : r[0]; };
  const used = {}, note = (id, o) => { (used[id] = used[id] || new Set()).add(o); };
  for (const f of [...list(path.join(app, 'core')), ...list(dir)].filter(x => x.endsWith('.js'))) {
    const me = owner(f), t = code(f);
    for (const x of t.matchAll(/require\('(\.[^']+)'\)/g)) {
      const target = path.resolve(path.dirname(f), x[1]), it = owner(target), line = lineOf(t, x.index);
      if (!['.js', '', '.json', '/index.js'].some(e => fs.existsSync(target + e))) say(f, line, `${x[1]} does not exist`);
      if (it === me || it === 'core' || !target.startsWith(dir)) continue;
      if (me === 'core') { say(f, line, `the core loads a file of the module "${it}"`); continue; }
      const text = t.split('\n')[line - 1], late = /^\s/.test(text) || /soft\(\(\) =>/.test(text);
      note(me, it);
      if (!late && !M[me].needs.includes(it)) say(f, line, `loads a file of "${it}" at the start: list it under "needs", or load it with soft()`);
      if (late && ![...M[me].needs, ...M[me].uses].includes(it)) say(f, line, `uses "${it}", which is not under "needs" or "uses"`);
    }
    if (M[me]) for (const x of t.matchAll(/ctx\.(?:service|optional)\('(\w+)'\)/g)) { note(me, x[1]); if (![...M[me].needs, ...M[me].uses].includes(x[1])) say(f, lineOf(t, x.index), `uses "${x[1]}", which is not under "needs" or "uses"`); }
  }

  // ---------- window: names one module sets and another one uses ----------
  const contracts = {}, ct = code(path.join(app, 'core', 'ui', 'contracts.js'));
  const block = ct.slice(ct.indexOf('const CONTRACTS = {'), ct.indexOf('\n  };', ct.indexOf('const CONTRACTS = {')));
  for (const part of block.split(/\n {4}(?=\w+: off => )/).slice(1)) {
    const id = part.match(/^\w+/)[0]; let depth = 0, name = '', start = true;
    for (const [i, c] of [...part.slice(part.indexOf('=> ({') + 5)].entries()) {   // the names one level inside ({ … })
      if (depth === 0 && start && /[\w$]/.test(c)) name += c;
      else if (depth === 0 && c === ':' && name) { contracts[name] = id; name = ''; start = false; }
      else if (depth === 0 && c === ',') { name = ''; start = true; }
      else if (!/\s/.test(c)) { if ('([{'.includes(c)) depth++; else if (')]}'.includes(c)) { if (--depth < 0) break; } if (depth === 0 && !/[\w$]/.test(c) && start) name = ''; }
      if (i > 1e5) break;
    }
    if (!M[id]) say(path.join(app, 'core', 'ui', 'contracts.js'), 0, `there is no module "${id}"`);
  }
  const ui = [...list(path.join(app, 'core', 'ui')), ...ids.flatMap(id => ((M[id] || {}).ui || { scripts: [] }).scripts.map(s => path.join(dir, id, s)))].filter(f => fs.existsSync(f));
  const sets = {}, takes = [];
  for (const f of ui) {
    const me = owner(f), t = code(f), put = (n, i) => { const o = sets[n] = sets[n] || new Map(); if (!o.has(me)) o.set(me, `${f}:${lineOf(t, i)}`); };
    for (const x of t.matchAll(/(?<![\w.])A\.([A-Za-z_]\w*)\s*=(?![=>])/g)) put(x[1], x.index);
    for (const x of t.matchAll(/(?:root|window)\.(Argus[A-Z]\w*)\s*=(?!=)/g)) put(x[1], x.index);
    for (const x of t.matchAll(/Object\.assign\(A, \{([^}]*)\}/g)) for (const n of x[1].split(',').map(s => s.trim().split(':')[0]).filter(Boolean)) put(n, x.index);
    for (const x of t.matchAll(/(?<![\w.])A\.([A-Za-z_]\w*)/g)) takes.push([x[1], me, f, lineOf(t, x.index)]);
    for (const x of t.matchAll(/\{([^{}]*)\} = A;/g)) for (const n of x[1].split(',').map(s => s.trim().split(':')[0]).filter(Boolean)) takes.push([n, me, f, lineOf(t, x.index)]);
    for (const x of t.matchAll(/(?<![\w])(Argus[A-Z]\w*)\b/g)) if (!/'[^']*$/.test(t.slice(t.lastIndexOf('\n', x.index) + 1, x.index).replace(/'[^']*'/g, ''))) takes.push([x[1], me, f, lineOf(t, x.index)]);
  }
  for (const [n, o] of Object.entries(sets)) if (o.size > 1 && !contracts[n] && !['A'].includes(n) && ![...o.keys()].includes('core')) say([...o.values()][1].replace(/:\d+$/, ''), +[...o.values()][1].split(':').pop(), `A.${n} is set by two modules (${[...o.keys()].join(', ')})`);
  for (const [n, me, f, line] of takes) {
    const by = sets[n] ? [...sets[n].keys()] : [];
    if (!by.length && !contracts[n]) { if (!/^Argus/.test(n)) say(f, line, `A.${n} is set nowhere`); continue; }
    if (by.includes(me) || by.includes('core')) continue;
    const it = contracts[n] || by[0];
    if (!contracts[n]) { say(f, line, `${n} belongs to "${it}": other modules may use it only when it is listed in core/ui/contracts.js`); continue; }
    if (!by.includes(it)) say(path.join(app, 'core', 'ui', 'contracts.js'), 0, `${n} is listed under "${it}", which does not set it`);
    if (me !== 'core' && M[me]) { note(me, it); if (![...M[me].needs, ...M[me].uses].includes(it)) say(f, line, `uses ${n} of "${it}", which is not under "needs" or "uses"`); }
  }
  // A stand-in must have every member that another module asks for: else that module fails as soon as this one is off.
  let spare = {};
  try { spare = standIns(app); } catch (e) { say(path.join(app, 'core', 'ui', 'contracts.js'), 0, `cannot be run: ${e.message}`); }
  for (const f of ui) {
    const me = owner(f), t = code(f), alias = {};
    for (const x of t.matchAll(/(?<![\w.])(\w+) = (?:window\.(Argus[A-Z]\w*)|A\.(\w+))(?=[,;)\s])(?!\s*[.(?|&=])/g)) alias[x[1]] = x[2] || x[3];
    // Files for the window and for the main process get the names as parameters: factory(root.ArgusA, …) … function (A, …) {
    const given = /factory\((root\.\w+(?:, *root\.\w+)*)\)/.exec(t), names = given && /\}\)?\(typeof [^\n]*function \(([^)]*)\) \{/.exec(t);
    if (names) { const to = names[1].split(',').map(s => s.trim()); given[1].split(',').forEach((g, i) => { if (to[i]) alias[to[i]] = g.trim().slice(5); }); }
    const ask = (n, member, i) => { const it = contracts[n]; if (it && it !== me && spare[n] && !spare[n].includes(member)) say(f, lineOf(t, i), `uses ${n}.${member}: the stand-in for "${it}" in core/ui/contracts.js does not have it`); };
    for (const x of t.matchAll(/(?<![\w.])(?:window\.)?(Argus[A-Z]\w*)\.(\w+)/g)) ask(x[1], x[2], x.index);
    for (const x of t.matchAll(/(?<![\w.])A\.(\w+)\.(\w+)/g)) ask(x[1], x[2], x.index);
    for (const x of t.matchAll(/(?<![\w.'])(\w+)\.(\w+)/g)) if (Object.hasOwn(alias, x[1])) ask(alias[x[1]], x[2], x.index);
    for (const x of t.matchAll(/\{([^{}]*)\} = (?:window\.(Argus[A-Z]\w*)|A\.(\w+))\s*[,;]/g)) for (const n of x[1].split(',').map(s => s.trim().split(':')[0]).filter(Boolean)) ask(x[2] || x[3], n, x.index);
  }
  // Commands of other modules, called from a screen.
  const cmd = {};
  for (const [id, m] of [['core', core], ...Object.entries(M)]) { for (const s of Object.keys(m.commands || {})) cmd[s.split('(')[0]] = id; for (const ev of Object.keys(m.events || {})) cmd['on.' + ev] = id; }
  for (const f of ui) {
    const me = owner(f), t = code(f);
    for (const x of t.matchAll(/(?<![\w.])argus\.((?:\w+\.)?\w+)\(/g)) {
      const it = cmd[x[1]], line = lineOf(t, x.index);
      if (!it) { say(f, line, `there is no command argus.${x[1]}`); continue; }
      if (it === me || it === 'core' || me === 'core') { if (me === 'core' && it !== 'core') say(f, line, `the core uses a command of the module "${it}"`); continue; }
      note(me, it);
      if (![...M[me].needs, ...M[me].uses].includes(it)) say(f, line, `uses argus.${x[1]} of "${it}", which is not under "needs" or "uses"`);
    }
  }
  for (const [id, m] of Object.entries(M)) for (const o of [...m.needs, ...m.uses]) if (!(used[id] && used[id].has(o))) say(path.join(dir, id, 'module.json'), 0, `"${o}" is listed but not used`);
  return { faults: [...new Set(faults)], modules: M, contracts, used };
}
module.exports = { check };

// "uses" of every module as the code has it (without those under "needs"), in the order in which the modules start.
function fix() {
  const r = check(), order = Object.entries(r.modules).sort((a, b) => a[1].order - b[1].order).map(([id]) => id);
  for (const [id, m] of Object.entries(r.modules)) {
    const uses = order.filter(o => r.used[id] && r.used[id].has(o) && !m.needs.includes(o)), file = path.join(APP, 'modules', id, 'module.json'), text = fs.readFileSync(file, 'utf8');
    const next = text.replace(/"uses": \[[^\]]*\]/, `"uses": [${uses.map(u => `"${u}"`).join(', ')}]`);
    if (next !== text) { fs.writeFileSync(file, next); console.log(`${id}: uses ${uses.join(', ') || 'nothing'}`); }
  }
}

if (require.main === module) {
  if (process.argv.includes('--fix')) fix();
  const r = check();
  if (process.argv.includes('--uses')) for (const [id, s] of Object.entries(r.used)) console.log(id.padEnd(12), [...s].sort().join(' '));
  console.log(r.faults.length ? r.faults.join('\n') : 'All rules are kept.');
  console.log(`${Object.keys(r.modules).length} modules, ${Object.keys(r.contracts).length} names shared in the window, ${r.faults.length} fault${r.faults.length === 1 ? '' : 's'}`);
  process.exit(r.faults.length ? 1 : 0);
}
