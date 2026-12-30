'use strict';
// For tests that read the source of the application, and for tests that start one module without the program.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..'), APP = path.join(ROOT, 'app');
const walk = d => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
const read = f => fs.readFileSync(f, 'utf8');
const isUi = f => f.split(path.sep).includes('ui');
// Every script of the application, libraries and commands before the scripts of the window.
const files = () => [path.join(APP, 'main.js'), path.join(APP, 'preload.js'), ...walk(path.join(APP, 'core')), ...walk(path.join(APP, 'modules'))].filter(f => f.endsWith('.js')).sort((a, b) => isUi(a) - isUi(b) || (a < b ? -1 : 1));
const uiFiles = () => files().filter(isUi);
// The files of that name: one name can belong to a library and to a screen.
const named = name => files().filter(f => path.basename(f, '.js') === name);

/* What register(ctx) of a module gets, without the program around it (core/main/modules.js, context()).
   o: values that replace the ones here, for example { services: { roads: { match } }, scope: id => … }.
   ctx.call(channel, …) asks a command, ctx.fire(event, …) tells an event. */
function context(o = {}) {
  const handlers = new Map(), hooks = new Map(), given = new Map(), services = o.services || {}, none = () => null;
  const put = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
  const ctx = Object.assign({
    id: 'test', version: '0', testMode: true, logger: { info() {}, warn() {}, error() {} },
    handle: (ch, fn) => { handlers.set(ch, fn); }, handleFrames: (ch, fn) => { handlers.set(ch, fn); }, handlers,
    service: id => { if (!services[id]) throw new Error(`The part "${id}" of Argus is not working`); return services[id]; }, optional: id => services[id] || null,
    on: (e, fn) => put(hooks, e, fn), tell: async (e, ...a) => (hooks.get(e) || []).map(fn => fn(...a)), provide: (p, v) => put(given, p, v), provided: p => given.get(p) || [], cli() {},
    settings: () => ({}), setting() {}, getKey: () => '', onKey() {}, memory: () => ({}), send() {}, notice() {}, notify() {}, window: none, windowVisible: () => false, setBackground() {},
    saveTarget: none, openTarget: none, htmlToPdf: none, analytics: null, scope: none, flag: none, userData: none, exit() {}, checkStudyArea: x => x,
  }, o);
  ctx.call = async (ch, ...a) => handlers.get(ch)(...a);   // like ipcMain.handle: a thrown error rejects
  ctx.fire = (e, ...a) => (hooks.get(e) || []).map(fn => fn(...a));
  return ctx;
}
module.exports = { ROOT, APP, files, uiFiles, named, read, walk, context };
