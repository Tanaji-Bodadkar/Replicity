'use strict';
/* Settings and API keys (settings.json in the user folder). The core knows its own settings; a module adds the ones it owns
   with ctx.setting(key, definition). A setting whose module is switched off stays in the file untouched. */
const path = require('path');
const fs = require('fs');
const { app, safeStorage } = require('electron');
const platform = require('../lib/platform');
const secrets = require('../lib/secrets');
const J = require('../lib/jsonfile');
const logger = require('../lib/logger');

const file = () => path.join(app.getPath('userData'), 'settings.json');
let settings = {};
const listeners = [];
// key → { fallback(), clean(value, now) → value to store, apply(value), show(value) → value for the window }
const defs = new Map();
const core = (key, fallback, o = {}) => defs.set(key, Object.assign({ fallback: () => fallback, core: true }, o));
core('closeToTray', true); core('lastProject', null); core('lowMemory', 'auto');
core('hardwareAcceleration', true, { show: v => v !== false });

// def: { fallback, clean, apply, show }; only the fallback is required.
function define(key, def) {
  if (defs.has(key)) throw new Error(`The setting "${key}" belongs to another part of Argus`);
  defs.set(key, def);
  const saved = settings[key], fb = def.fallback();
  settings[key] = saved === undefined ? fb : def.merge ? def.merge(fb, saved) : saved;
}
function undefine(keys) { for (const k of keys) defs.delete(k); }

function load(over = {}) {
  const saved = J.read(file(), {}) || {};
  settings = Object.assign({ projectsRoot: platform.defaultProjectsRoot(), keys: {}, recentProjects: [], externalProjects: {} }, Object.fromEntries([...defs].map(([k, d]) => [k, d.fallback()])), saved, over);
  if (!Array.isArray(settings.recentProjects)) settings.recentProjects = [];
  if (!settings.externalProjects || typeof settings.externalProjects !== 'object') settings.externalProjects = {};
}
function save() { J.write(file(), settings, { mode: 0o600 }); }
// Changes from the window. All values are checked before the first one is stored.
function change(patch) {
  const next = [];
  for (const [k, d] of defs) if (k in patch) next.push([k, d, d.clean ? d.clean(patch[k], settings[k]) : patch[k]]);
  for (const [k, , v] of next) settings[k] = v;
  for (const [k, d, v] of next) if (d.apply) { try { d.apply(v); } catch (e) { logger.error(`The setting ${k} could not be applied`, e); } }
  if (patch.keys) for (const [k, v] of Object.entries(patch.keys)) if (ENV_KEYS[k]) setKey(k, typeof v === 'string' ? v.trim() : v);
  save();
}

// ---------- API keys ----------
// v0.2 stores { v: 2, enc: 'os' | 'basic', data } where 'os' is DPAPI (Windows), Keychain (macOS) or the Secret Service /
// KWallet (Linux) through safeStorage, and 'basic' is only obfuscation (Linux without a keyring; the Settings screen warns
// about it). v0.1 strings are still read and migrated on save. ARGUS_ANTHROPIC_API_KEY / ARGUS_GEMINI_API_KEY / ARGUS_TOMTOM_API_KEY /
// ARGUS_MAPBOX_ACCESS_TOKEN (or MAPBOX_ACCESS_TOKEN, the name used by the Mapbox collector script) override stored keys and
// are never written to disk.
const ENV_KEYS = { anthropic: ['ARGUS_ANTHROPIC_API_KEY'], gemini: ['ARGUS_GEMINI_API_KEY'], tomtom: ['ARGUS_TOMTOM_API_KEY'], mapbox: ['ARGUS_MAPBOX_ACCESS_TOKEN', 'MAPBOX_ACCESS_TOKEN'] };
const envKey = name => { const k = (ENV_KEYS[name] || []).find(e => (process.env[e] || '').trim()); return k ? process.env[k].trim() : ''; };
const decode = v => secrets.decode(safeStorage, v);
function getKey(name) { return envKey(name) || decode(settings.keys && settings.keys[name]); }
function setKey(name, value) {
  settings.keys = settings.keys || {};
  if (!value) delete settings.keys[name];
  else settings.keys[name] = secrets.encode(safeStorage, value, platform.keyStorageInfo());
  save();
  for (const fn of listeners) fn(name);
}
function migrateKeys() {
  for (const [k, v] of Object.entries(settings.keys || {})) {
    if (typeof v !== 'string') continue;
    const text = decode(v);
    if (text) { setKey(k, text); logger.info(`Migrated the stored ${k} key to the v0.2 format.`); }
  }
}

// ---------- recently opened projects (most recent first), shown on the start screen ----------
function touchRecent(id) {
  settings.recentProjects = [{ id, at: new Date().toISOString() }].concat((settings.recentProjects || []).filter(r => r && r.id !== id)).slice(0, 12);
  settings.lastProject = id;
  save();
}
function forgetProject(id) {
  delete settings.externalProjects[id];
  settings.recentProjects = (settings.recentProjects || []).filter(r => r && r.id !== id);
  if (settings.lastProject === id) settings.lastProject = null;
  save();
}

// What the window may see: never a key itself.
function visible(version) {
  const ks = platform.keyStorageInfo(), names = Object.keys(ENV_KEYS), out = {
    projectsRoot: settings.projectsRoot, recentProjects: settings.recentProjects || [], version,
    hasKey: Object.fromEntries(names.map(n => [n, !!getKey(n)])), keyFromEnv: Object.fromEntries(names.map(n => [n, !!envKey(n)])),
    keyStorage: { label: ks.label, weak: ks.weak, backend: ks.backend },
  };
  for (const [k, d] of defs) { try { out[k] = d.show ? d.show(settings[k]) : settings[k]; } catch (e) { logger.error(`The setting ${k} cannot be shown`, e); } }
  return out;
}
// Hardware acceleration must be decided before the app is ready (restart needed after a change).
function graphics() {
  let off = process.env.ARGUS_DISABLE_GPU === '1';
  try { if (JSON.parse(fs.readFileSync(file(), 'utf8')).hardwareAcceleration === false) off = true; } catch { /* no settings yet */ }
  if (off) app.disableHardwareAcceleration();
}
module.exports = { all: () => settings, define, undefine, load, save, change, getKey, setKey, onKey: fn => listeners.push(fn), migrateKeys, touchRecent, forgetProject, visible, graphics };
