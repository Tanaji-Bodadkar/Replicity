'use strict';
// The modules of the program (app/modules/, docs/ARCHITECTURE.md): the rules that keep them apart are kept, every module
// starts, and a broken one is switched off alone. That the window goes on without it: test/e2e/run-e2e-modules.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Modules, command, DIR } = require('../../../app/core/main/modules');
const { check } = require('../../../scripts/check-modules');
const { context } = require('../../support/source');

const IDS = fs.readdirSync(DIR, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();
const temp = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-mod-')); temp.push(d); return d; };
test.after(() => { for (const d of temp) fs.rmSync(d, { recursive: true, force: true }); });

// Loads a folder of modules as the program does. ask(): what the window gets for a command.
function load(dir) {
  const answers = new Map(), errors = [], quiet = () => {}, api = context();
  for (const k of ['id', 'logger', 'handle', 'handleFrames', 'service', 'optional', 'on', 'tell', 'provide', 'provided', 'cli', 'handlers', 'call', 'fire']) delete api[k];
  const m = new Modules({ dir, api, projects: { warm: async () => {} }, logger: { info: quiet, warn: quiet, error: (text, e) => errors.push(`${text}${e ? ': ' + (e.message || e) : ''}`) }, ipcMain: { handle: (ch, fn) => { assert.ok(!answers.has(ch), ch + ' twice'); answers.set(ch, fn); } } });
  m.load();
  return { m, errors, answers, ask: (ch, ...a) => answers.get(ch)(null, ...a), states: Object.fromEntries(m.parts().map(p => [p.id, p.state])) };
}
// A folder with small modules: { id: { json, main } }. json may be a text that is no JSON; without main there is no main.js.
function make(mods) {
  const dir = tmp();
  for (const [id, x] of Object.entries(mods)) {
    fs.mkdirSync(path.join(dir, id));
    if (x.json !== null) fs.writeFileSync(path.join(dir, id, 'module.json'), typeof x.json === 'string' ? x.json : JSON.stringify(Object.assign({ name: 'Part ' + id }, x.json)));
    if (x.main) fs.writeFileSync(path.join(dir, id, 'main.js'), x.main);
  }
  return dir;
}
const GOOD = { json: { commands: { 'good.hello(name)': 'good:hello' } }, main: "module.exports = { register(ctx) { ctx.handle('good:hello', n => 'Hello ' + n); return { twice: x => 2 * x }; } };" };

test('the rules that keep the modules apart are kept', () => { assert.deepEqual(check().faults, []); });

test('every module starts and answers exactly the commands of its module.json', () => {
  const w = load(DIR);
  assert.deepEqual(w.m.parts().filter(p => p.state !== 'on').map(p => `${p.id}: ${p.error}`), []); assert.deepEqual(w.errors, []);
  assert.equal(w.m.parts().length, IDS.length); assert.ok(IDS.length >= 20);
  for (const m of w.m.list) assert.deepEqual([...m.handlers.keys()].sort(), Object.values(m.manifest.commands).sort(), m.id);
  // Screens: each with its own place in the rail, and one start function at least for a module with scripts.
  const views = w.m.parts().flatMap(p => p.views); assert.equal(new Set(views.map(v => v.id)).size, views.length); assert.ok(views.length >= 11);
});

test('each module can be broken without another one failing; its commands say what is not working', async () => {
  for (const id of IDS) {
    // All other modules as they are; this one stops with an error while it starts.
    const dir = tmp();
    for (const o of IDS) if (o !== id) fs.symlinkSync(path.join(DIR, o), path.join(dir, o), 'junction');
    fs.mkdirSync(path.join(dir, id)); fs.copyFileSync(path.join(DIR, id, 'module.json'), path.join(dir, id, 'module.json'));
    fs.writeFileSync(path.join(dir, id, 'main.js'), "module.exports = { register() { throw new Error('broken on purpose'); } };");
    const w = load(dir), p = w.m.parts().find(x => x.id === id);
    assert.deepEqual(Object.entries(w.states).filter(([, s]) => s !== 'on').map(([k]) => k), [id]);
    assert.match(p.error, /broken on purpose/);
    for (const ch of Object.values(w.m.byId.get(id).manifest.commands)) {
      const r = await w.ask(ch); assert.equal(r.ok, false, ch);
      assert.ok(r.error.includes(`The part "${p.name}" of Argus is not working`) && /Everything else can be used/.test(r.error) && /broken on purpose/.test(r.error), r.error);
    }
  }
});

test('whatever is wrong with a module, it is switched off with the reason and the others work', async () => {
  const cases = {
    'no module.json': [{ json: null, main: 'module.exports = { register() {} };' }, /ENOENT|no such file/],
    'a module.json that cannot be read': [{ json: '{ "name": "Bad",' }, /JSON/],
    'no name': [{ json: '{}' }, /has no "name"/],
    'a command that is none': [{ json: { commands: { 'x hello': 'x:hello' } } }, /is not a command/],
    'a typing error': [{ json: {}, main: 'module.exports = { register(ctx) { ' }, /Unexpected end of input/],
    'an error while loading': [{ json: {}, main: "const x = require('./lib/gone');" }, /Cannot find module/],
    'an error in register()': [{ json: {}, main: 'module.exports = { register(ctx) { return ctx.nothing.at.all; } };' }, /Cannot read propert/],
    'no register()': [{ json: {}, main: 'module.exports = {};' }, /register is not a function/],
    'a command twice': [{ json: {}, main: "module.exports = { register(ctx) { ctx.handle('x:a', () => 1); ctx.handle('x:a', () => 2); } };" }, /registered twice/],
    'a register() that is not finished': [{ json: {}, main: 'module.exports = { async register() {} };' }, /cannot be async/],
    'a module it needs is not working': [{ json: { needs: ['worse'] }, main: "module.exports = { register(ctx) { ctx.service('worse'); } };" }, /The part "Part worse" of Argus is not working.*Reason: worse/, { worse: { json: {}, main: "module.exports = { register() { throw new Error('worse'); } };" } }],
  };
  for (const [name, [bad, why, more]] of Object.entries(cases)) {
    const w = load(make(Object.assign({ aaa: bad, good: GOOD }, more))), p = w.m.parts().find(x => x.id === 'aaa');
    assert.equal(p.state, 'off', name); assert.match(p.error, why, name); assert.ok(w.errors.some(e => e.includes('"aaa" is switched off')), name + ': in the log');
    assert.deepEqual(await w.ask('good:hello', 'you'), { ok: true, data: 'Hello you' }, name); assert.equal(w.m.service('good').twice(4), 8, name);
  }
});

test('a module that stops half way leaves nothing behind', async () => {
  const w = load(make({
    aaa: { json: { commands: { 'a.one()': 'a:one' }, cli: ['a-mode'] }, main: "module.exports = { register(ctx) { ctx.handle('a:one', () => 1); ctx.on('start', () => { throw new Error('must not run'); }); ctx.provide('source', 'half'); ctx.cli('a-mode', () => {}); throw new Error('half way'); } };" },
    good: { json: GOOD.json, main: "module.exports = { register(ctx) { ctx.handle('good:hello', () => ctx.provided('source')); ctx.provide('source', 'whole'); } };" },
  }));
  assert.match((await w.ask('a:one')).error, /half way/); assert.deepEqual((await w.ask('good:hello')).data, ['whole']);
  const before = w.errors.length; await w.m.tell('start'); assert.equal(w.errors.length, before); assert.equal(w.m.cliModes.size, 0);
});

test('a fault while working stays with the module that has it', async () => {
  const w = load(make({
    aaa: { json: { commands: { 'a.fail()': 'a:fail', 'a.gone()': 'a:gone' } }, main: "module.exports = { register(ctx) { ctx.handle('a:fail', () => { throw new Error('no such day'); }); ctx.on('start', () => { throw new Error('at once'); }); ctx.on('start', async () => { throw new Error('later'); }); ctx.on('may-leave', () => { throw new Error('x'); }); ctx.on('info', () => { throw new Error('y'); }); return {}; } };" },
    good: { json: {}, main: "module.exports = { register(ctx) { ctx.on('start', () => { ctx.heard = 'start'; }); ctx.on('may-leave', () => 'A capture is running.'); ctx.on('info', () => ({ good: ctx.heard || 'here' })); return { heard: () => ctx.heard }; } };" },
  }));
  assert.deepEqual(await w.ask('a:fail'), { ok: false, error: 'no such day' });
  assert.match((await w.ask('a:gone')).error, /is not available/); assert.ok(w.errors.some(e => /lists the command a:gone but does not answer it/.test(e)));
  await w.m.tell('start'); assert.equal(w.m.service('good').heard(), 'start'); assert.ok(w.errors.some(e => /at once/.test(e)) && w.errors.some(e => /later/.test(e)));
  assert.equal(w.m.objection('may-leave'), 'A capture is running.'); assert.deepEqual(w.m.gather('info'), { good: 'start' });
  assert.throws(() => w.m.service('unknown'), /The part "unknown" of Argus is not working/); assert.deepEqual(w.states, { aaa: 'on', good: 'on' });
});

test('a command of module.json becomes a function of the window', () => {
  assert.deepEqual(command('links.series(id, linkId, q)', 'links:series'), { path: 'links.series', args: 3, channel: 'links:series' }); assert.equal(command('app.info()', 'x').args, 0);
  assert.throws(() => command('links.series', 'x'), /is not a command/);
});

// The checker of the rules: a small program with one fault of each kind.
test('the checker finds what would tie modules together', () => {
  const app = tmp(), put = (f, t) => { fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true }); fs.writeFileSync(path.join(app, f), typeof t === 'string' ? t : JSON.stringify(t)); };
  const json = (order, more) => Object.assign({ name: 'N' + order, about: 'About', order, needs: [], uses: [] }, more);
  put('core/commands.json', { commands: { 'info()': 'app:info' }, events: {} });
  put('core/ui/contracts.js', "(function () {\n  const CONTRACTS = {\n    one: off => ({\n      shared: { a: null },\n    }),\n  };\n})();\n");
  put('core/main/index.js', "const x = require('../../modules/one/lib/a');\n");
  put('modules/one/lib/a.js', 'module.exports = 1;\n');
  put('modules/one/ui/one.js', '(function () {\n  A.shared = { a: 1 }; A.secret = 2;\n})();\n');
  put('modules/one/module.json', json(10, { needs: ['two'], commands: { 'one.go()': 'one:go' }, views: [{ id: 'v', label: 'V', place: 1, key: '1' }], ui: { scripts: ['ui/one.js', 'ui/gone.js'] } }));
  put('modules/one/main.js', "const b = require('../two/lib/b');\n");
  put('modules/two/lib/b.js', "const a = require('../../one/lib/a');\n");
  put('modules/two/main.js', "function register(ctx) { ctx.service('one'); }\nmodule.exports = { register };\n");
  put('modules/two/ui/two.js', '(function () {\n  A.shared.a = A.secret + A.nowhere; argus.one.go(); argus.one.stop();\n})();\n');
  put('modules/two/ui/extra.js', '');
  put('modules/two/module.json', json(20, { needs: ['one'], uses: [], comands: {}, commands: { 'one.go()': 'two:go' }, views: [{ id: 'v', label: 'W', place: 2, key: '1' }], ui: { scripts: ['ui/two.js'] } }));
  put('modules/Three/module.json', '{');
  const f = check(app).faults.join('\n');
  for (const re of [/the core loads a file of the module "one"/, /one\/module\.json {2}ui\/gone\.js does not exist/, /command one\.go is also in/, /screen v is also in/, /key 1 is also in/, /unknown entry "comands"/, /ui\/extra\.js is not listed under "ui"/, /needs in a circle/, /secret belongs to "one"/, /A\.nowhere is set nowhere/, /there is no command argus\.one\.stop/, /only small letters/, /Three\/module\.json {2}cannot be read/])
    assert.match(f, re);
});

// When a module is off, others get its stand-in. What they ask of it must be there, however they write it.
test('the checker finds what a stand-in does not have', () => {
  const app = tmp(), put = (f, t) => { fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true }); fs.writeFileSync(path.join(app, f), typeof t === 'string' ? t : JSON.stringify(t)); };
  put('core/commands.json', { commands: {}, events: {} });
  put('core/ui/contracts.js', `(function () {
  const CONTRACTS = {
    one: off => ({
      shared: { a: off, b: null },
      Shape: off,
    }),
  };
  for (const names of Object.values(CONTRACTS)) for (const [n, v] of Object.entries(names(() => null))) Object.defineProperty(A, n, { configurable: true, enumerable: true, get: () => v });
})();
`);
  const json = (order, more) => Object.assign({ name: 'N' + order, about: 'About', order, needs: [], uses: [] }, more);
  put('modules/one/ui/one.js', '(function () {\n  A.shared = { a() {}, b: 1, c: 2, d: 3, e: 4 }; A.Shape = class { static x() {} };\n  A.shared.c++;\n})();\n');
  put('modules/one/module.json', json(10, { ui: { scripts: ['ui/one.js'] } }));
  put('modules/two/ui/two.js', '(function () {\n  A.shared.a(A.shared.b);\n  A.shared.c;\n  const S = A.shared; S.d();\n  const { b, e } = A.shared;\n  A.Shape.x();\n})();\n');
  put('modules/two/module.json', json(20, { uses: ['one'], ui: { scripts: ['ui/two.js'] } }));
  assert.deepEqual(check(app).faults.filter(f => /stand-in/.test(f)).map(f => f.replace(/: the stand-in.*/, '')).sort(), ['modules/two/ui/two.js:3  uses shared.c', 'modules/two/ui/two.js:4  uses shared.d', 'modules/two/ui/two.js:5  uses shared.e']);
});

// A small program without a fault. Each change below breaks one rule, and the checker says that and nothing else.
test('the checker names every broken rule by itself', () => {
  const json = (order, more) => Object.assign({ name: 'N' + order, about: 'About', order, needs: [], uses: [] }, more);
  const standIns = (inOne = '', more = '', end = '') => `(function () {
  const CONTRACTS = {
    one: off => ({
      shared: { a: null },${inOne}
    }),${more}
  };
  for (const names of Object.values(CONTRACTS)) for (const [n, v] of Object.entries(names(() => null))) Object.defineProperty(A, n, { configurable: true, enumerable: true, get: () => v });
})();
${end}`;
  const clean = {
    'core/commands.json': { commands: { 'info()': 'app:info' }, events: {} }, 'core/ui/contracts.js': standIns(),
    'modules/one/module.json': json(10, { commands: { 'one.go()': 'one:go' }, ui: { scripts: ['ui/one.js'] } }), 'modules/one/ui/one.js': '(function () {\n  A.shared = { a: 1 };\n})();\n', 'modules/one/lib/a.js': 'module.exports = 1;\n',
    'modules/two/module.json': json(20, { uses: ['one'], ui: { scripts: ['ui/two.js'] } }), 'modules/two/ui/two.js': '(function () {\n  A.shared.a = 2; argus.one.go(); argus.info();\n})();\n',
    'modules/two/main.js': "function register(ctx) {\n  ctx.service('one');\n}\nmodule.exports = { register };\n",
    'modules/three/module.json': json(30),
  };
  const faults = change => {
    const app = tmp();
    for (const [f, t] of Object.entries(Object.assign({}, clean, change))) { fs.mkdirSync(path.dirname(path.join(app, f)), { recursive: true }); fs.writeFileSync(path.join(app, f), typeof t === 'string' ? t : JSON.stringify(t)); }
    return check(app).faults;
  };
  assert.deepEqual(faults({}), []);
  const screen = text => ({ 'modules/three/module.json': json(30, { ui: { scripts: ['ui/three.js'] } }), 'modules/three/ui/three.js': `(function () {\n  ${text}\n})();\n` });
  for (const [change, ...says] of [
    [{ 'modules/three/module.json': { name: 'N', order: 30 } }, /^modules\/three\/module\.json {2}"about" is missing$/],
    [{ 'modules/three/module.json': json(30, { commands: { 'three.go': 'three:go' } }) }, /"three\.go" is not "group\.name\(parameters\)"/],
    [{ 'modules/three/module.json': json(30, { uses: ['four'] }) }, /there is no module "four"/, /"four" is listed but not used/],
    [{ 'modules/three/module.json': json(30, { uses: ['three'] }) }, /names itself/, /"three" is listed but not used/],
    [{ 'modules/three/module.json': json(30, { uses: ['one'] }) }, /^modules\/three\/module\.json {2}"one" is listed but not used$/],
    [{ 'modules/three/lib/x.js': "\nconst y = require('./y');\n" }, /^modules\/three\/lib\/x\.js:2 {2}\.\/y does not exist$/],
    [{ 'modules/three/lib/x.js': "const a = require('../../one/lib/a');\n" }, /x\.js:1 {2}loads a file of "one" at the start/],
    [{ 'modules/three/lib/x.js': "function f() {\n  return require('../../one/lib/a');\n}\n" }, /x\.js:2 {2}uses "one", which is not under/],
    [{ 'modules/three/main.js': "function register(ctx) {\n  ctx.optional('one');\n}\n" }, /three\/main\.js:2 {2}uses "one", which is not under/],
    [{ 'core/ui/contracts.js': standIns('', '\n    nine: off => ({\n      other: null,\n    }),') }, /contracts\.js {2}there is no module "nine"/],
    [{ 'core/ui/contracts.js': standIns('', '', "throw new Error('stop');\n") }, /contracts\.js {2}cannot be run: stop/],
    [Object.assign({ 'core/ui/contracts.js': standIns('\n      gone: null,') }, screen('A.own = 1;'), { 'modules/two/ui/two.js': '(function () {\n  A.shared.a = A.gone; argus.one.go();\n})();\n' }), /gone is listed under "one", which does not set it/],
    [Object.assign(screen('A.own = 1;'), { 'modules/two/ui/two.js': '(function () {\n  A.shared.a = 2; A.own = 3; argus.one.go();\n})();\n' }), /A\.own is set by two modules \((?:two, three|three, two)\)/],
    [screen('A.shared.a = 5;'), /three\.js:2 {2}uses shared of "one", which is not under/],
    [screen('argus.one.go();'), /three\.js:2 {2}uses argus\.one\.go of "one", which is not under/],
    [{ 'core/ui/state.js': '(function () {\n  argus.one.go();\n})();\n' }, /^core\/ui\/state\.js:2 {2}the core uses a command of the module "one"$/],
  ]) {
    const f = faults(change); assert.equal(f.length, says.length, `${says}\n${f.join('\n') || 'nothing found'}`);
    for (const re of says) assert.ok(f.some(x => re.test(x)), `${re}\n${f.join('\n')}`);
  }
});
