'use strict';
// Project folders on disk:
//   <root>/<id>/project.json
//   <root>/<id>/base/normal_z<z>.png            normal (no-traffic) mosaic, fetched once
//   <root>/<id>/frames/<YYYY-MM-DD>/<HHMM>/      traffic.png, preview.jpg, marked.jpg, mask.png, frame.json
//   <root>/<id>/context/                         network.json, landcover.bin/.json/.png
//   <root>/<id>/capture.log
// v0.2 adds project.studyArea (GeoJSON polygon) and project.schemaVersion = 2. Everything else is
// unchanged, so v0.1 projects open as they are and v0.1 can still open v0.2 projects (it ignores the
// extra fields and uses project.bbox, which v0.2 keeps as the study area's bounding box).

const fs = require('fs');
const path = require('path');
const J = require('./jsonfile');
const aoi = require('./aoi');
const areacheck = require('./areacheck');
const frameIndex = require('./frameindex');

const APP_VERSION = (() => { try { return require('../../package.json').version; } catch { return '2.8.0'; } })();
// v3 (Argus 0.3): wards/ (ward features), qa.json (snapshot validation flags), cache/ (thumbnails, analytics),
// context/fetch-state.json, project.timezone. All additive: v0.2 ignores them. The first v3 save of an older
// project copies the original project.json to backups/ first.
const SCHEMA_VERSION = 3;
let ROOT = null;
// Projects opened from other folders: id -> absolute folder. Kept in settings by the main process.
const EXTERNAL = new Map();
// make: create the folder when it is missing. Not for a folder the user chose: its drive may not be connected, and an empty
// folder in its place would look as if the projects were lost.
function setRoot(r, make = true) { ROOT = r; if (make) fs.mkdirSync(ROOT, { recursive: true }); else fs.accessSync(ROOT); }
function needRoot() { if (!fs.existsSync(ROOT)) throw new Error(`The projects folder ${ROOT} cannot be reached. Connect its drive, or choose another folder in Settings.`); return ROOT; }
function root() { return ROOT; }
function setExternal(obj) { EXTERNAL.clear(); for (const [id, dirp] of Object.entries(obj || {})) if (dirp) EXTERNAL.set(id, dirp); }
function external() { return Object.fromEntries(EXTERNAL); }

function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'project';
}
function dir(id) { return EXTERNAL.get(id) || path.join(ROOT, id); }
// The folder of an existing project. Only create() makes one: a file saved after the project was deleted, or while its
// drive is not connected, must not bring an empty project folder back.
function folder(id) { const d = dir(id); if (!fs.existsSync(d)) throw Object.assign(new Error(`The project folder ${d} is not there.`), { code: 'ENOENT' }); return d; }
function isExternal(id) { return EXTERNAL.has(id); }
function readJSON(p, dflt = null) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return dflt; }
}
// Atomic write: temporary file, then rename. opts.mode sets POSIX permissions (e.g. 0o600 for settings).
function writeJSON(p, obj, opts = {}) {
  J.subfolder(path.dirname(p));
  const tmp = p + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1), opts.mode ? { mode: opts.mode } : undefined);
  if (opts.mode && process.platform !== 'win32') { try { fs.chmodSync(tmp, opts.mode); } catch { /* ignore */ } }
  renameWithRetry(tmp, p);
}
// Windows can refuse a rename for a moment while an antivirus scanner or indexer holds the file.
function sleepMs(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function renameWithRetry(a, b) {
  for (let i = 0; ; i++) {
    try { fs.renameSync(a, b); return; } catch (e) {
      if (i >= 6 || !/EPERM|EBUSY|EACCES|ENOTEMPTY|EEXIST/.test(e.code || '')) throw e;
      sleepMs(80 * (i + 1));
    }
  }
}
// Replace directory `to` with the finished directory `from` (both in the same parent).
function commitDir(from, to) {
  let old = null;
  if (fs.existsSync(to)) { old = `${to}.old-${Date.now()}`; renameWithRetry(to, old); }
  try { renameWithRetry(from, to); } catch (e) { if (old) { try { renameWithRetry(old, to); } catch { /* keep both */ } } throw e; }
  if (old) fs.rmSync(old, { recursive: true, force: true });
}
// Leftovers of interrupted captures: "<HHMM>.partial" and "<HHMM>.old-<t>" folders older than two minutes.
function recoverPartials(id) {
  const out = [];
  const fdir = path.join(dir(id), 'frames');
  if (!fs.existsSync(fdir)) return out;
  for (const date of fs.readdirSync(fdir)) {
    const ddir = path.join(fdir, date);
    let entries;
    try { entries = fs.readdirSync(ddir); } catch { continue; }
    for (const name of entries) {
      const m = name.match(/^(\d{4})\.(partial|old-\d+)$/);
      if (!m) continue;
      const p = path.join(ddir, name);
      try {
        if (Date.now() - fs.statSync(p).mtimeMs < 120000) continue; // may still be in progress
        if (m[2] !== 'partial' && !fs.existsSync(path.join(ddir, m[1]))) { renameWithRetry(p, path.join(ddir, m[1])); continue; } // restore
        fs.rmSync(p, { recursive: true, force: true });
        out.push(`${date} ${m[1]}`);
      } catch { /* leave it for next time */ }
    }
  }
  return out;
}

// Fill in derived fields: bbox always equals the study area's bounding box (capture, OSM and land cover use it).
function normalize(p) {
  if (!p) return p;
  if (p.studyArea && p.studyArea.geometry) {
    const b = aoi.bbox(p.studyArea.geometry);
    p.bbox = { s: +b.s.toFixed(6), w: +b.w.toFixed(6), n: +b.n.toFixed(6), e: +b.e.toFixed(6) };
  }
  return p;
}
// A project folder whose project.json is damaged: nothing in it is touched, and every other list leaves it out (missing).
const unreadable = (id, folder) => ({ id, name: path.basename(folder), missing: true, unreadable: true, external: EXTERNAL.has(id) ? folder : null, folder });
function list() {
  const out = [];
  const seen = new Set();
  if (ROOT && fs.existsSync(ROOT)) {
    for (const d of fs.readdirSync(ROOT, { withFileTypes: true })) {
      if (!d.isDirectory() || EXTERNAL.has(d.name)) continue;
      const p = readJSON(path.join(ROOT, d.name, 'project.json'));
      // The folder name is the id; a copied folder whose project.json names another id is listed by its folder.
      if (p) { p.id = d.name; out.push(p); seen.add(d.name); } else if (fs.existsSync(path.join(ROOT, d.name, 'project.json'))) { out.push(unreadable(d.name, path.join(ROOT, d.name))); seen.add(d.name); }
    }
  }
  for (const [id, folder] of EXTERNAL) {
    if (seen.has(id)) continue;
    const p = readJSON(path.join(folder, 'project.json'));
    if (p) { p.id = id; p.external = folder; out.push(p); } else out.push(fs.existsSync(path.join(folder, 'project.json')) ? unreadable(id, folder) : { id, name: path.basename(folder), external: folder, missing: true });
  }
  return out.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
}
function load(id) {
  const p = readJSON(path.join(dir(id), 'project.json'));
  if (p) p.id = id;
  return normalize(p);
}
// The project, or an error that says why there is none.
function need(id) { const p = load(id); if (!p) throw J.noProject(dir(id)); return p; }
// Versioned migration: before the first save in a newer schema, keep the original file in backups/.
function backupBeforeMigration(p) {
  const file = path.join(dir(p.id), 'project.json');
  const disk = readJSON(file);
  if (!disk || (disk.schemaVersion || 1) >= SCHEMA_VERSION) return null;
  const bdir = J.subfolder(path.join(dir(p.id), 'backups'));
  const dest = path.join(bdir, `project.v${disk.schemaVersion || 1}.${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.copyFileSync(file, dest);
  return dest;
}
function save(p) {
  normalize(p);
  backupBeforeMigration(p);
  p.updated = new Date().toISOString();
  p.schemaVersion = Math.max(p.schemaVersion || 1, SCHEMA_VERSION);
  if (!p.timezone) p.timezone = localTimezone();
  delete p.external; delete p.missing;
  J.write(path.join(folder(p.id), 'project.json'), p);
  return p;
}
function localTimezone() { try { return require('./schedule').tzName(Intl.DateTimeFormat().resolvedOptions().timeZone) || 'UTC'; } catch { return 'UTC'; } }
function rename(id, name) {
  const p = need(id);
  const n = String(name || '').trim();
  if (!n) throw new Error('The project name cannot be empty.');
  if (n.length > 120) throw new Error('The project name is too long (120 characters at most).');
  p.name = n;
  return save(p);
}

// ---------- project summaries (project home screen) ----------
// Counted from folder names (no frame.json parsing), so the home screen opens quickly with many snapshots.
function countFrames(id) {
  const fdir = path.join(dir(id), 'frames');
  let n = 0, last = null, first = null;
  let dates = [];
  try { dates = fs.readdirSync(fdir).filter(d => DATE_RE.test(d)).sort(); } catch { return { n, first, last }; }
  for (const d of dates) {
    let t = [];
    try { t = fs.readdirSync(path.join(fdir, d)).filter(x => HHMM_RE.test(x)).sort(); } catch { continue; }
    if (!t.length) continue;
    n += t.length;
    if (!first) first = { date: d, hhmm: t[0] };
    last = { date: d, hhmm: t[t.length - 1] };
  }
  return { n, first, last };
}
// Snapshot keys from folder names (no frame.json parsing): [{ date, hhmm }] in time order.
function frameKeys(id) {
  const fdir = path.join(dir(id), 'frames');
  const out = [];
  let dates = [];
  try { dates = fs.readdirSync(fdir).filter(d => DATE_RE.test(d)).sort(); } catch { return out; }
  for (const d of dates) {
    let t = [];
    try { t = fs.readdirSync(path.join(fdir, d)).filter(x => HHMM_RE.test(x)).sort(); } catch { continue; }
    for (const h of t) if (fs.existsSync(path.join(fdir, d, h, 'frame.json'))) out.push({ date: d, hhmm: h });
  }
  return out;
}
function outlineOf(geom, maxPts = 90) {
  // Simplified exterior rings for a small preview drawing: [[lon, lat], ...] per polygon.
  const polys = aoi.polygonsOf(geom).slice(0, 60);
  const total = polys.reduce((s, p) => s + p[0].length, 0) || 1;
  return polys.map(p => {
    const ring = p[0];
    const keep = Math.max(4, Math.round(maxPts * 3 * ring.length / total));
    const step = Math.max(1, Math.ceil(ring.length / keep));
    const out = [];
    for (let i = 0; i < ring.length; i += step) out.push([+ring[i][0].toFixed(5), +ring[i][1].toFixed(5)]);
    return out;
  });
}
function summary(p) {
  const id = p.id;
  if (p.unreadable) return { id, name: p.name, missing: false, unreadable: true, external: p.external, folder: p.folder, error: `project.json in ${p.folder} is damaged and cannot be read. The snapshots and travel times beside it are untouched. Restore project.json from a backup or an archive of the project.` };
  if (p.missing) return { id, name: p.name, missing: true, external: p.external };
  const fc = countFrames(id);
  const sa = aoi.studyAreaOf(normalize(p));
  let areaKm2 = null, outline = null, wardCount = 0;
  if (sa) { try { areaKm2 = aoi.area(sa.geometry) / 1e6; outline = outlineOf(sa.geometry); } catch { /* invalid geometry */ } }
  const wm = readJSON(path.join(dir(id), 'wards', 'meta.json'));
  if (wm && wm.count) wardCount = wm.count;
  let thumb = null;
  if (fc.last) {
    const rel = `frames/${fc.last.date}/${fc.last.hhmm}/preview.jpg`;
    if (fs.existsSync(path.join(dir(id), rel))) thumb = rel;
  }
  if (!thumb && fs.existsSync(path.join(dir(id), 'base', 'normal_preview.jpg'))) thumb = 'base/normal_preview.jpg';
  return {
    id, name: p.name, city: p.city || '', created: p.created || null, updated: p.updated || null, provider: p.provider,
    snapshots: fc.n, firstSnapshot: fc.first, lastSnapshot: fc.last, areaKm2, outline, wards: wardCount, thumb,
    capturing: !!(p.schedule && p.schedule.enabled), schemaVersion: p.schemaVersion || 1, folder: dir(id), external: EXTERNAL.has(id) ? dir(id) : null,
    timezone: p.timezone || null, areaIssue: (areacheck.check(p) || {}).text || null,
  };
}
function summaries() { return list().map(p => { try { return summary(p); } catch (e) { return { id: p.id, name: p.name, error: e.message }; } }); }

// A folder that holds an Argus project (project.json with a study area or bounding box).
function isProjectFolder(folder) {
  const p = readJSON(path.join(folder, 'project.json'));
  return !!(p && (p.bbox || p.studyArea));
}
function freeId(base) {
  let id = slug(base), n = 2;
  while (fs.existsSync(path.join(ROOT, id)) || EXTERNAL.has(id)) id = slug(base) + '-' + n++;
  return id;
}
function create(spec) {
  const id = freeId(spec.name);
  const p = Object.assign({
    id, created: new Date().toISOString(), provider: 'google', zoom: 15, labels: 'en',
    schedule: { intervalMin: 15, start: '08:00', end: '20:00', fromDate: null, toDate: null, enabled: false },
    detection: { sensitivity: 'normal' }, timezone: localTimezone(),
  }, spec, { id });
  delete p.wards;
  if (!p.studyArea && p.bbox) p.studyArea = { kind: 'rectangle', geometry: aoi.fromBbox(p.bbox), source: 'preset', mask: true, updated: p.created };
  J.inside(needRoot(), id, 'frames');
  return save(p);
}

function framePath(id, date, hhmm) { return path.join(dir(id), 'frames', date, hhmm); }

// Frame index: every frame.json summarised (time + KPIs + spot count), sorted by time.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, HHMM_RE = /^\d{4}$/;
// Every folder of a snapshot: [date, HHMM, frame.json], in the order of time.
function frameFiles(id) {
  const fdir = path.join(dir(id), 'frames');
  if (!fs.existsSync(fdir)) return [];
  const out = [];
  for (const date of fs.readdirSync(fdir).sort()) {
    if (!DATE_RE.test(date)) continue;
    const ddir = path.join(fdir, date);
    if (!fs.statSync(ddir).isDirectory()) continue;
    for (const hhmm of fs.readdirSync(ddir).sort()) if (HHMM_RE.test(hhmm)) out.push([date, hhmm, path.join(ddir, hhmm, 'frame.json')]); // skips "<HHMM>.partial" of a capture in progress
  }
  return out;
}
function frames(id) {
  const out = [], qa = readQa(id), files = frameFiles(id);
  frameIndex.trim(path.join(dir(id), 'frames') + path.sep, files.length);
  for (const [date, hhmm, file] of files) {
    const f = framePart(file);
    if (!f) continue;
    const r = f.row, k = date + ' ' + hhmm, ex = qa.excluded && qa.excluded[k];
    out.push({
      date, hhmm, key: k, takenAt: r.takenAt, stats: r.stats, spots: r.spots, missing: r.missing, links: r.links, masked: r.masked, simulated: r.simulated,
      excluded: !!ex, wardsMatched: r.wardsMatched,
      // Snapshot review (Snapshots screen) and what the capture-quality checks need.
      review: ex ? 'invalid' : qa.valid && qa.valid[k] ? 'valid' : null, reason: ex ? ex.reason || '' : '',
      provider: r.provider, zoom: r.zoom, grid: r.grid, width: r.width, height: r.height, captureMs: r.captureMs, analysedAt: r.analysedAt, matchedAt: r.matchedAt,
      view: r.view,   // it has display tiles (modules/trafficmap/lib/view.js)
    });
  }
  return out;
}
const framePart = file => frameIndex.get(file);
// Reads the snapshots that are new since the last call, one after the other, so that the window and the captures go on
// meanwhile. Called before the lists and rankings of a project; without it they read the same files in one go.
const warming = new Map();
function warm(id) {
  if (!warming.has(id)) warming.set(id, frameIndex.warm(frameFiles(id).map(f => f[2])).finally(() => warming.delete(id)));
  return warming.get(id);
}
function frame(id, date, hhmm) { return readJSON(path.join(framePath(id, date, hhmm), 'frame.json')); }
// The part of a snapshot that rankings need (frameindex.js): congested sections by road, spots with a junction.
function frameRoads(id, date, hhmm) { return framePart(path.join(framePath(id, date, hhmm), 'frame.json')); }
// The whole snapshot without the geometry of its stretches.
function frameLite(id, date, hhmm) { return frameIndex.lite(path.join(framePath(id, date, hhmm), 'frame.json')); }
// Analysis frames: every stored snapshot except those marked invalid on the Snapshots screen.
function analysisFrames(id) { return frames(id).filter(f => !f.excluded); }

// ---------- snapshot validation flags (qa.json) ----------
// { excluded: { "<date> <HHMM>": { at, reason, by } }, valid: { "<date> <HHMM>": { at, by } } }. The images themselves
// are never modified; excluded snapshots stay on disk and can be restored. v0.2 reads the same file.
const KEY_RE = /^\d{4}-\d{2}-\d{2} \d{4}$/;
function readQa(id) { return readJSON(path.join(dir(id), 'qa.json'), {}) || {}; }
// state: 'valid' | 'invalid' (excluded from analysis) | 'clear' (unreviewed). Every change is also written to the
// audit trail unless opts.log === false (a deletion logs its own entry).
function setQa(id, keys, state, reason, opts = {}) {
  if (!['valid', 'invalid', 'clear'].includes(state)) throw new Error('Unknown snapshot state');
  keys = [...new Set(keys)].filter(k => KEY_RE.test(k));
  const qa = readQa(id);
  qa.excluded = qa.excluded || {}; qa.valid = qa.valid || {};
  const at = new Date().toISOString();
  const from = {};
  for (const k of keys) {
    from[k] = qa.excluded[k] ? 'invalid' : qa.valid[k] ? 'valid' : 'clear';
    if (state === 'invalid') { qa.excluded[k] = { at, reason: reason || '', by: opts.by || '' }; delete qa.valid[k]; }
    else if (state === 'valid') { qa.valid[k] = { at, by: opts.by || '' }; delete qa.excluded[k]; }
    else { delete qa.valid[k]; delete qa.excluded[k]; }
  }
  writeJSON(path.join(folder(id), 'qa.json'), qa);
  const changed = keys.filter(k => from[k] !== state);
  if (opts.log !== false && changed.length) qaLog(id, { action: state, keys: changed, reason: reason || '', by: opts.by || '', detail: { from: Object.fromEntries(changed.map(k => [k, from[k]])) } });
  return qa;
}
// ---------- snapshot audit trail (qa/audit.json) ----------
// Every review change, reprocessing and deletion of a snapshot, in order: { version: 1, entries: [{ seq, at, action,
// keys, reason, by, detail }] }. Entries are only ever appended.
function qaAudit(id) { return readJSON(path.join(dir(id), 'qa', 'audit.json'), null) || { version: 1, entries: [] }; }
function qaLog(id, e) {
  const doc = qaAudit(id);
  const entry = Object.assign({ seq: doc.entries.length + 1, at: new Date().toISOString() }, e);
  doc.entries.push(entry);
  J.subfolder(path.join(dir(id), 'qa'));
  writeJSON(path.join(dir(id), 'qa', 'audit.json'), doc);
  return entry;
}
function deleteFrame(id, date, hhmm) {
  if (!DATE_RE.test(date) || !HHMM_RE.test(hhmm)) throw new Error('Bad snapshot key');
  const fdir = framePath(id, date, hhmm);
  if (!fs.existsSync(fdir)) return false;
  fs.rmSync(fdir, { recursive: true, force: true });
  try { if (!fs.readdirSync(path.dirname(fdir)).length) fs.rmdirSync(path.dirname(fdir)); } catch { /* ignore */ }
  const qa = readQa(id);
  const k = date + ' ' + hhmm;
  if ((qa.excluded && qa.excluded[k]) || (qa.valid && qa.valid[k])) setQa(id, [k], 'clear', '', { log: false });
  for (const f of [path.join(dir(id), 'cache', 'thumbs', `${date}_${hhmm}.jpg`)]) { try { fs.unlinkSync(f); } catch { /* none */ } }
  return true;
}

function log(id, line) {
  const stamp = new Date().toLocaleString('en-GB', { hour12: false });
  try { fs.appendFileSync(path.join(dir(id), 'capture.log'), `[${stamp}] ${line}\n`); } catch { /* ignore */ }
}
function readLog(id, maxLines = 200) {
  try {
    const t = fs.readFileSync(path.join(dir(id), 'capture.log'), 'utf8').trim().split('\n');
    return t.slice(-maxLines);
  } catch { return []; }
}

module.exports = { need, frameKeys, setRoot, needRoot, root, setExternal, external, isExternal, summaries, summary, rename, isProjectFolder, freeId, localTimezone, analysisFrames, readQa, setQa, qaAudit, qaLog, deleteFrame, countFrames, backupBeforeMigration, dir, list, load, save, create, framePath, frames, frame, frameRoads, frameLite, warm, readJSON, writeJSON, log, readLog, slug, commitDir, recoverPartials, normalize, APP_VERSION, SCHEMA_VERSION };
