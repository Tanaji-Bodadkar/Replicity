'use strict';
/* Loads the modules (app/modules/<id>/) and keeps a fault in one of them away from all others.

   A module is a folder with a module.json. Its main.js exports register(ctx): it adds commands (ctx.handle) and may return
   functions for other modules (ctx.service). What it registers counts only once register() has returned without an error.
   Otherwise the module is switched off as a whole: its commands answer with a clear message, and the rest of Argus works.
   The rules for modules are in docs/ARCHITECTURE.md; scripts/check-modules.js checks them. */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', '..', 'modules');
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
// The reason in one line, with the place in the code: "x is not defined (modules/hotspots/main.js:12)".
const plain = e => {
  const text = String((e && e.message) || e).split('\n')[0], at = /\b((?:modules|core)[\\/][\w.\\/-]+\.js(?:on)?):(\d+)/.exec(String((e && e.stack) || ''));
  return at && !text.includes(at[1]) ? `${text} (${at[1].replace(/\\/g, '/')}:${at[2]})` : text;
};

// "links.series(id, linkId, q)": "links:series"  →  { path: 'links.series', args: 3, channel: 'links:series' }
function command(sig, channel) {
  const m = /^([\w.]+)\(([^)]*)\)$/.exec(sig);
  if (!m) throw new Error(`module.json: "${sig}" is not a command. Expected: "group.name(first, second)": "channel"`);
  return { path: m[1], args: m[2].split(',').filter(s => s.trim()).length, channel };
}
function readManifest(dir, id) {
  const m = readJson(path.join(dir, id, 'module.json'));
  if (!m.name) throw new Error('module.json has no "name"');
  return Object.assign({ needs: [], uses: [], commands: {}, events: {}, views: [], cli: [], order: 500 }, m, { id });
}
// Modules others need come first; within that, by "order".
function sorted(list) {
  const by = new Map(list.map(m => [m.id, m])), out = [], state = new Map();
  const visit = m => {
    if (state.get(m.id)) return; // done, or a circle: the check script reports circles
    state.set(m.id, 1);
    for (const n of m.manifest.needs) if (by.has(n)) visit(by.get(n));
    out.push(m);
  };
  for (const m of list.slice().sort((a, b) => a.manifest.order - b.manifest.order || (a.id < b.id ? -1 : 1))) visit(m);
  return out;
}

/* host: { ipcMain, logger, projects, api (functions of the core that every module gets), dir (another modules folder, for tests) } */
class Modules {
  constructor(host) {
    this.host = host; this.list = []; this.byId = new Map(); this.channels = new Map();
    this.hooks = new Map(); this.given = new Map(); this.commands = []; this.events = {}; this.cliModes = new Map();
    this.read();
  }

  // ---------- which modules there are ----------
  read() {
    const dir = this.host.dir || DIR;
    let ids = [];
    try { ids = fs.readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort(); } catch (e) { this.host.logger.error('The modules folder cannot be read', e); }
    const found = [];
    for (const id of ids) {
      const m = { id, dir: path.join(dir, id), state: 'waiting', error: null, where: null, manifest: null, service: null, handlers: new Map() };
      try {
        m.manifest = readManifest(dir, id);
      } catch (e) { m.manifest = { id, name: id, needs: [], uses: [], commands: {}, events: {}, views: [], cli: [], order: 999 }; this.off(m, 'module.json', e); }
      found.push(m);
    }
    this.list = sorted(found);
    for (const m of this.list) {
      this.byId.set(m.id, m);
      for (const [ev, ch] of Object.entries(m.manifest.events)) this.events[ev] = ch;
      try { for (const [sig, ch] of Object.entries(m.manifest.commands)) { const c = Object.assign(command(sig, ch), { module: m.id }); this.commands.push(c); this.channels.set(ch, m.id); } } catch (e) { this.off(m, 'module.json', e); }
    }
  }
  off(m, where, e) {
    if (m.state !== 'off') { m.state = 'off'; m.where = where; m.error = plain(e); }
    m.handlers.clear(); m.service = null;
    for (const [k, l] of this.hooks) this.hooks.set(k, l.filter(h => h.id !== m.id));
    for (const [k, l] of this.given) this.given.set(k, l.filter(h => h.id !== m.id));
    for (const [k, h] of this.cliModes) if (h.id === m.id) this.cliModes.delete(k);
    this.host.logger.error(`The module "${m.id}" is switched off (${where})`, e);
  }
  message(id) {
    const m = this.byId.get(id);
    return `The part "${m ? m.manifest.name : id}" of Argus is not working, so this is not available. Everything else can be used.${m && m.error ? ` Reason: ${m.error}` : ''}`;
  }

  // ---------- start ----------
  load() {
    for (const m of this.list) {
      if (m.state === 'off') continue;
      try {
        const file = path.join(m.dir, 'main.js');
        m.service = (fs.existsSync(file) && require(file).register(this.context(m))) || {};
        if (typeof m.service.then === 'function') throw new Error('register() must be finished when it returns: it cannot be async');
        m.state = 'on';
      } catch (e) { this.off(m, 'main.js', e); }
    }
    this.connect();
  }
  // Every command gets a handler: the one of its module, or one that says why it cannot be answered.
  connect() {
    const { ipcMain, logger } = this.host, done = new Set();
    for (const m of this.list) for (const [ch, fn] of m.handlers) {
      if (done.has(ch)) { logger.error(`The command ${ch} of the module "${m.id}" exists twice; the first one counts.`); continue; }
      done.add(ch);
      ipcMain.handle(ch, async (_e, ...args) => {
        try { return { ok: true, data: await fn(...args) }; } catch (err) {
          logger.warn(`IPC ${ch} failed: ${err && err.message}`);
          return { ok: false, error: (err && err.message) || String(err) };
        }
      });
    }
    for (const c of this.commands) if (!done.has(c.channel)) {
      done.add(c.channel);
      const m = this.byId.get(c.module);
      if (m.state === 'on') logger.error(`The module "${m.id}" lists the command ${c.channel} but does not answer it.`);
      ipcMain.handle(c.channel, () => ({ ok: false, error: m.state === 'on' ? `The command ${c.channel} is not available.` : this.message(m.id) }));
    }
  }

  // ---------- what a module gets ----------
  context(m) {
    const { logger, projects } = this.host, own = (map, key, v) => { if (!map.has(key)) map.set(key, []); map.get(key).push(Object.assign({ id: m.id }, v)); };
    const handle = (ch, fn) => { if (m.handlers.has(ch)) throw new Error(`The command ${ch} is registered twice`); m.handlers.set(ch, fn); };
    return Object.assign({}, this.host.api, {
      id: m.id, logger,
      handle,
      // For answers about the snapshots of a project (first argument): files that are new since the last answer are read first,
      // one after the other, so that the window and a running capture are not held up.
      handleFrames: (ch, fn) => handle(ch, async (id, ...args) => { await projects.warm(id); return fn(id, ...args); }),
      service: id => this.service(id),
      optional: id => { const o = this.byId.get(id); return o && o.state === 'on' ? o.service : null; },
      on: (event, fn) => own(this.hooks, event, { fn }),
      tell: (event, ...args) => this.tell(event, ...args),
      provide: (point, value) => own(this.given, point, { value }),
      provided: point => this.provided(point),
      cli: (flag, run) => this.cliModes.set(flag, { id: m.id, run }),
    });
  }
  // The functions of another module; an error with a clear message when it is not working.
  service(id) {
    const m = this.byId.get(id);
    if (!m || m.state !== 'on') throw new Error(this.message(id));
    return m.service;
  }

  // ---------- events and extension points ----------
  // Tells every module that listens; a fault in one of them does not keep the others from hearing it.
  tell(event, ...args) {
    const out = [];
    for (const h of this.hooks.get(event) || []) { try { out.push(h.fn(...args)); } catch (e) { this.host.logger.error(`The module "${h.id}" failed at "${event}"`, e); } }
    return Promise.all(out.map(p => Promise.resolve(p).catch(e => this.host.logger.error(`A module failed at "${event}"`, e))));
  }
  // The first reason (text) a module gives against something, or null.
  objection(event, ...args) {
    for (const h of this.hooks.get(event) || []) { try { const r = h.fn(...args); if (typeof r === 'string' && r) return r; } catch (e) { this.host.logger.error(`The module "${h.id}" failed at "${event}"`, e); } }
    return null;
  }
  // What modules add to an answer of the core: { ...fields of all modules }.
  gather(event, ...args) {
    const out = {};
    for (const h of this.hooks.get(event) || []) { try { Object.assign(out, h.fn(...args)); } catch (e) { this.host.logger.error(`The module "${h.id}" failed at "${event}"`, e); } }
    return out;
  }
  provided(point) { return (this.given.get(point) || []).map(g => g.value); }

  // ---------- for the window ----------
  bridge(core) {
    return { commands: core.commands.concat(this.commands).map(c => [c.path, c.channel, c.args]), events: Object.assign({}, core.events, this.events) };
  }
  parts() {
    return this.list.map(m => ({
      id: m.id, name: m.manifest.name, about: m.manifest.about || '', state: m.state === 'on' ? 'on' : 'off', where: m.where, error: m.error,
      needs: m.manifest.needs, uses: m.manifest.uses, views: m.manifest.views, ui: m.manifest.ui || null,
    }));
  }
  // A module whose screen part failed in the window.
  uiFault(id, where, message) {
    this.host.logger.error(`The module "${id}" has a fault in the window (${where}): ${message}`);
    return true;
  }
}
module.exports = { Modules, command, readManifest, sorted, DIR };
