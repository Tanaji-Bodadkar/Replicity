'use strict';
// Replicity | Argus - main process (Windows, Linux and macOS).
const { app, BrowserWindow, ipcMain, protocol, net, dialog, shell, Tray, Menu, nativeImage, powerSaveBlocker, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const platform = require('./src/platform');
const logger = require('./src/logger');
const os = require('os');
const P = require('./src/projects');
const capture = require('./src/capture');
const ctxm = require('./src/context');
const analysis = require('./src/analysis');
const render = require('./src/render');
const geo = require('./src/geo');
const aoi = require('./src/aoi');
const geocode = require('./src/geocode');
const wards = require('./src/wards');
const geomops = require('./src/geomops');
const projectio = require('./src/projectio');
const { ContextJobs } = require('./src/contextjobs');
const analytics = require('./src/analytics');
const LA = require('./src/linkanalytics');
const LC = require('./src/linkcorrections');
const LINKS = require('./src/links');
const EX = require('./src/extlinks');
const localDate = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD on the computer's clock, for file names
const obsf = require('./src/obs');

const VERSION = require('./package.json').version;
const argv = process.argv.slice(1);
const flag = name => { const a = argv.find(s => s.startsWith('--' + name)); return a ? (a.includes('=') ? a.slice(a.indexOf('=') + 1) : true) : null; };
const TEST_MODE = !!process.env.ARGUS_SAVE_DIR || !!flag('drive');

// Isolated settings folder (automated tests, portable use): --user-data=<folder>.
if (flag('user-data')) app.setPath('userData', path.resolve(String(flag('user-data'))));

// Dates and times in native inputs follow the UI locale: en-GB gives DD/MM/YYYY and 24-hour time on every OS.
// Values stay ISO 8601 (YYYY-MM-DD, HH:MM) internally.
app.commandLine.appendSwitch('lang', 'en-GB');
protocol.registerSchemesAsPrivileged([{ scheme: 'argus', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
if (platform.isWin) app.setAppUserModelId('com.replicity.argus');

// ---------------- settings ----------------
let settings = {};
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const DEFAULTS = () => ({
  projectsRoot: platform.defaultProjectsRoot(), closeToTray: true, aiModel: 'claude-opus-5-5', lastProject: null, keys: {},
  ffmpegPath: '', geocoder: { provider: 'nominatim', url: '', autocomplete: false }, lowMemory: 'auto', hardwareAcceleration: true, csvBom: true,
  recentProjects: [], externalProjects: {},
  // OpenStreetMap + land cover are fetched automatically when a project needs them; refresh after N days.
  autoContext: true, contextMaxAgeDays: 365,
});
function loadSettings() {
  const saved = P.readJSON(settingsFile(), {});
  settings = Object.assign(DEFAULTS(), saved);
  settings.geocoder = Object.assign(DEFAULTS().geocoder, saved.geocoder || {});
  if (flag('projects-root')) settings.projectsRoot = flag('projects-root');
  if (!Array.isArray(settings.recentProjects)) settings.recentProjects = [];
  if (!settings.externalProjects || typeof settings.externalProjects !== 'object') settings.externalProjects = {};
}
// Recently opened projects (most recent first), shown on the project home screen.
function touchRecent(id) {
  settings.recentProjects = [{ id, at: new Date().toISOString() }].concat((settings.recentProjects || []).filter(r => r && r.id !== id)).slice(0, 12);
  settings.lastProject = id;
  saveSettings();
}
function forgetProject(id) {
  if (settings.externalProjects && settings.externalProjects[id]) { delete settings.externalProjects[id]; P.setExternal(settings.externalProjects); }
  settings.recentProjects = (settings.recentProjects || []).filter(r => r && r.id !== id);
  if (settings.lastProject === id) settings.lastProject = null;
  saveSettings();
}
function saveSettings() { P.writeJSON(settingsFile(), settings, { mode: 0o600 }); }
// Hardware acceleration must be decided before the app is ready (restart needed after a change).
(() => {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8'));
    if (s.hardwareAcceleration === false || process.env.ARGUS_DISABLE_GPU === '1') app.disableHardwareAcceleration();
  } catch { if (process.env.ARGUS_DISABLE_GPU === '1') app.disableHardwareAcceleration(); }
})();

// API keys. v0.2 stores { v: 2, enc: 'os' | 'basic', data } where 'os' is DPAPI (Windows), Keychain (macOS)
// or the Secret Service / KWallet (Linux) through safeStorage, and 'basic' is only obfuscation (Linux
// without a keyring; the Settings screen warns about it). v0.1 strings are still read and migrated on save.
// ARGUS_ANTHROPIC_API_KEY / ARGUS_TOMTOM_API_KEY override stored keys and are never written to disk.
const ENV_KEYS = { anthropic: 'ARGUS_ANTHROPIC_API_KEY', tomtom: 'ARGUS_TOMTOM_API_KEY' };
const secrets = require('./src/secrets');
const decodeKey = v => secrets.decode(safeStorage, v);
function getKey(name) {
  if (ENV_KEYS[name] && process.env[ENV_KEYS[name]]) return process.env[ENV_KEYS[name]].trim();
  return decodeKey(settings.keys && settings.keys[name]);
}
function setKey(name, value) {
  settings.keys = settings.keys || {};
  if (!value) delete settings.keys[name];
  else settings.keys[name] = secrets.encode(safeStorage, value, platform.keyStorageInfo());
  saveSettings();
  capture.setKeys({ tomtom: getKey('tomtom') });
}
function migrateKeys() {
  let changed = false;
  for (const [k, v] of Object.entries(settings.keys || {})) {
    if (typeof v !== 'string') continue;
    const plain = decodeKey(v);
    if (plain) { setKey(k, plain); changed = true; logger.info(`Migrated the stored ${k} key to the v0.2 format.`); }
  }
  return changed;
}
let ffCache = null;
function ffmpegInfo(refresh) { if (!ffCache || refresh) ffCache = platform.findFfmpeg(settings.ffmpegPath); return ffCache; }
function publicSettings() {
  const ks = platform.keyStorageInfo();
  const ff = ffmpegInfo();
  return {
    projectsRoot: settings.projectsRoot, closeToTray: settings.closeToTray, aiModel: settings.aiModel, lastProject: settings.lastProject, recentProjects: settings.recentProjects || [],
    hasKey: { tomtom: !!getKey('tomtom'), anthropic: !!getKey('anthropic') },
    keyFromEnv: { tomtom: !!process.env.ARGUS_TOMTOM_API_KEY, anthropic: !!process.env.ARGUS_ANTHROPIC_API_KEY },
    keyStorage: { label: ks.label, weak: ks.weak, backend: ks.backend }, version: VERSION,
    ffmpegPath: settings.ffmpegPath, ffmpeg: ff.ok ? { ok: true, path: ff.path, source: ff.source, version: ff.version, encoder: ff.encoder } : { ok: false, error: ff.error, tried: (ff.tried || []).slice(0, 4) },
    geocoder: settings.geocoder, lowMemory: settings.lowMemory, hardwareAcceleration: settings.hardwareAcceleration !== false, csvBom: settings.csvBom !== false,
    autoContext: settings.autoContext !== false, contextMaxAgeDays: settings.contextMaxAgeDays || 365, autoContextActive: autoContextOn(),
  };
}
function applyMemoryProfile() {
  const m = platform.memoryProfile(settings.lowMemory);
  capture.setMemoryProfile(m); render.setMemoryProfile(m); analysis.setMemoryProfile(m);
  return m;
}

// ---------------- window, tray ----------------
let win = null, tray = null, psbId = null, quitting = false, trayHintShown = false;
function send(ch, payload) { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }

// ---------------- context (OSM + land cover) jobs ----------------
// Re-matches stored snapshots after new context data arrived (cancellable, yields between snapshots).
async function rematchFrames(p, onProgress, signal) {
  const keys = P.frameKeys(p.id);
  for (let i = 0; i < keys.length; i++) {
    if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
    try { ctxm.matchStoredFrame(p, keys[i].date, keys[i].hhmm); } catch (e) { logger.warn(`Matching ${keys[i].date} ${keys[i].hhmm} failed: ${e.message}`); }
    onProgress(i + 1, keys.length);
    await new Promise(r => setImmediate(r));
  }
}
const ctxJobs = new ContextJobs({
  fetchOsm: (p, s, o) => require('./src/osm').fetchContext(p, s, o),
  fetchLandcover: (p, s, o) => require('./src/landcover').fetchLandcover(p, s, o),
  rematch: rematchFrames,
  log: m => logger.info(m),
  get maxAgeDays() { return settings && settings.contextMaxAgeDays; },
});
ctxJobs.on('update', u => {
  send('context:job', u);
  send('context:progress', { projectId: u.projectId, message: u.message, done: u.done, total: u.total, stage: u.state === 'running' ? u.stage : u.state });
  if (u.state === 'done' || u.state === 'partial') {
    send('frames:changed', { projectId: u.projectId });
    P.log(u.projectId, u.state === 'done' ? 'Context data (OpenStreetMap + land cover) updated.' : `OpenStreetMap updated; ${u.error ? 'land cover failed: ' + u.error : 'land cover pending'}.`);
  }
  if (u.state === 'failed') P.log(u.projectId, `Context fetch failed: ${u.error}`);
});
// ---------------- links / wards analytics helpers ----------------
function linkArgs(id) {
  const p = P.load(id);
  if (!p) throw new Error('Project not found');
  if (!fs.existsSync(path.join(P.dir(id), 'context', 'network.json'))) return null;
  const sa = aoi.studyAreaOf(p);
  return { pdir: P.dir(id), project: { id: p.id, bbox: p.bbox, studyArea: p.studyArea || null }, wards: wards.load(id), masked: !!(sa && sa.mask) };
}
const dowOf = d => new Date(d + 'T12:00:00Z').getUTCDay();
function linkFrames(id, q) {
  let fr = analysis.selectFrames(id, { dates: q.dates, from: q.from, to: q.to });
  if (q.dateFrom) fr = fr.filter(f => f.date >= q.dateFrom);
  if (q.dateTo) fr = fr.filter(f => f.date <= q.dateTo);
  if (Array.isArray(q.dows) && q.dows.length) fr = fr.filter(f => q.dows.includes(dowOf(f.date)));
  return fr;
}
// Ward / link analysis for exports and screen exports. q: { dates, dateFrom, dateTo, from, to, dows, classes }.
async function linkAnalysisFor(id, q, o = {}) {
  const a = linkArgs(id);
  if (!a) return { none: 'osm' };
  const frames = linkFrames(id, q);
  const corr = LC.state(P.dir(id));
  const r = await analytics.call('analyse', Object.assign({}, a, {
    frames: frames.map(f => ({ date: f.date, hhmm: f.hhmm })), settings: P.load(id).analysisSettings, excluded: [...corr.excluded], verified: [...corr.verified],
    classes: q.classes, intervalMin: analysis.intervalMin(frames),
  }));
  if (!r) return { none: 'osm' };
  r.wardFeatures = a.wards ? a.wards.features : null;
  r.corrections = LC.read(P.dir(id)).entries;
  if (o.geometry) { const g = await analytics.call('geometry', a); r.geometry = g ? g.links : null; }
  return r;
}
function exportLinkAnalysis(id, f, o) {
  const nf = require('./src/export/dataset').normFilters(Object.assign({}, f, { area: null }));
  const classes = Array.isArray(f.classes) && f.classes.length ? f.classes : null;
  return linkAnalysisFor(id, { dates: nf.dates, dateFrom: nf.dateFrom, dateTo: nf.dateTo, from: nf.timeFrom, to: nf.timeTo, dows: nf.dows || [], classes }, o);
}
// ---------------- Dashboard ----------------
// q: the query shared by the Dashboard, Wards and Links screens { dateFrom, dateTo, from, to, dows, classes }.
// The payload (src/dashboard.js) is built in the analytics worker: reading every selected snapshot never blocks here.
async function dashData(id, q) {
  q = q || {};
  if (!P.load(id)) throw new Error('Project not found');
  const a = linkArgs(id);
  let link = null;
  if (a) {
    const frames = linkFrames(id, q);
    const corr = LC.state(P.dir(id));
    link = Object.assign(a, { frames: frames.map(f => ({ date: f.date, hhmm: f.hhmm })), settings: P.load(id).analysisSettings, excluded: [...corr.excluded], verified: [...corr.verified], classes: q.classes && q.classes.length ? q.classes : null, intervalMin: analysis.intervalMin(frames) });
  }
  const filters = { dateFrom: q.dateFrom || null, dateTo: q.dateTo || null, timeFrom: q.from || null, timeTo: q.to || null, dows: q.dows || [], classes: q.classes || [] };
  const out = await analytics.call('dashboard', { root: P.root(), external: P.external(), id, filters, q, link });
  out.prepare = prepStatus(id);
  // The last validation run (Validation screen): capture quality, source consistency and independent accuracy.
  try { out.validation = JSON.parse(fs.readFileSync(path.join(P.dir(id), 'validation', 'summary.json'), 'utf8')); } catch { out.validation = null; }
  return out;
}
// The report document printed to PDF in a hidden window (no scripts, no preload, no navigation).
async function htmlToPdf(html) {
  const tmp = path.join(app.getPath('temp'), `argus-report-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, html);
  const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await w.loadFile(tmp);
    return await w.webContents.printToPDF({
      pageSize: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="font:8px Inter,system-ui,sans-serif;color:#8595A6;width:100%;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    w.destroy();
    try { fs.unlinkSync(tmp); } catch { /* already gone */ }
  }
}
function diffSettings(a, b) {
  const out = [];
  for (const k of Object.keys(b)) {
    const x = JSON.stringify(a[k]), y = JSON.stringify(b[k]);
    if (x !== y) out.push(`${k} ${x} → ${y}`);
  }
  return out.join('; ');
}
// Snapshot observation files (obs.bin) for link analysis: missing for snapshots taken before v0.3, stale after an
// interrupted re-match. Preparing re-matches those snapshots (local only, cancellable).
const prepJobs = new Map();
function prepStatus(id) { const j = prepJobs.get(id); return j ? { running: true, done: j.done, total: j.total } : { running: false }; }
function startPrepare(id) {
  if (prepJobs.has(id)) return prepStatus(id);
  const p = P.load(id);
  const head = require('./src/contextjobs').networkHeader(path.join(P.dir(id), 'context', 'network.json'));
  if (!head) throw new Error('This project has no OpenStreetMap network yet.');
  const job = { done: 0, total: 0, ctl: new AbortController() };
  prepJobs.set(id, job);
  (async () => {
    const keys = P.frameKeys(id).filter(k => { const h = obsf.header(P.framePath(id, k.date, k.hhmm)); return !h || h.net !== head.fetched; });
    job.total = keys.length;
    let last = 0, failed = 0;
    for (const k of keys) {
      if (job.ctl.signal.aborted) break;
      try { ctxm.matchStoredFrame(p, k.date, k.hhmm); } catch (e) { failed++; logger.warn(`Preparing ${k.date} ${k.hhmm} failed: ${e.message}`); }
      job.done++;
      if (Date.now() - last > 250) { last = Date.now(); send('links:prepare', { projectId: id, state: 'running', done: job.done, total: job.total }); }
      await new Promise(r => setImmediate(r));
    }
    prepJobs.delete(id);
    const cancelled = job.ctl.signal.aborted;
    if (job.total) P.log(id, `Link analysis: ${job.done} of ${job.total} snapshots prepared${failed ? ` (${failed} failed)` : ''}${cancelled ? ' (cancelled)' : ''}.`);
    send('links:prepare', { projectId: id, state: cancelled ? 'cancelled' : 'done', done: job.done, total: job.total, failed });
  })().catch(e => { prepJobs.delete(id); send('links:prepare', { projectId: id, state: 'failed', error: e.message }); });
  return { running: true, done: 0, total: 0 };
}

// Automatic fetching: on by default; off in automated tests unless ARGUS_AUTOFETCH=1 (tests stay offline).
function autoContextOn() { return settings.autoContext !== false && (!TEST_MODE || process.env.ARGUS_AUTOFETCH === '1'); }
function autoContext(id, reason) {
  if (!autoContextOn()) return null;
  try { return ctxJobs.ensure(id, reason); } catch (e) { logger.warn(`Context check for ${id} failed: ${e.message}`); return null; }
}
function notice(kind, message, extra) { send('app:notice', Object.assign({ kind, message }, extra || {})); }

function createWindow() {
  const bg = process.env.ARGUS_BG === '1';
  win = new BrowserWindow({
    width: 1680, height: 1000, minWidth: 1024, minHeight: 640, show: false,
    x: bg ? -4000 : undefined, y: bg ? 40 : undefined,
    backgroundColor: '#F3F5F8', title: 'Replicity Argus',
    icon: platform.appIcon(), autoHideMenuBar: true,
    // Background throttling saves CPU while the window is hidden in the tray; captures run in this
    // (main) process and are not affected. Automated tests keep the renderer fully active.
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: bg || TEST_MODE ? false : true, spellcheck: false },
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => { if (bg) win.showInactive(); else { win.show(); if (!flag('no-maximize')) win.maximize(); } });
  win.loadURL('argus://app/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('argus://')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  // Recovery: a crashed or killed renderer is reloaded; captures continue in the main process meanwhile.
  win.webContents.on('render-process-gone', (_e, d) => {
    logger.error(`Renderer gone: ${d.reason} (exit ${d.exitCode})`);
    if (d.reason !== 'clean-exit' && win && !win.isDestroyed()) setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.reload(); }, 1000);
  });
  win.webContents.on('unresponsive', () => logger.warn('Window unresponsive'));
  win.on('close', e => {
    if (!quitting && scheduler.status().running && settings.closeToTray) {
      e.preventDefault();
      win.hide();
      const title = 'Replicity Argus is still capturing';
      const body = tray ? 'Capture continues in the background. Use the tray icon to open or stop it.' : 'Capture continues in the background. Open Replicity Argus again from the applications menu to see it.';
      if (tray && tray.displayBalloon && platform.isWin) tray.displayBalloon({ title, content: body, iconType: 'info' });
      else if (!trayHintShown) platform.notify(title, body);
      trayHintShown = true;
    }
  });
  win.on('closed', () => { win = null; });
}
function showWindow() { if (!win) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }
function updateTray() {
  if (!tray) return;
  const st = scheduler.status();
  const p = st.projectId ? P.load(st.projectId) : null;
  const next = st.next ? new Date(st.next).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : null;
  tray.setToolTip(st.running ? `Replicity Argus - capturing ${p ? p.name : ''}${next ? ', next ' + next : ''}` : 'Replicity Argus');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Replicity Argus', click: showWindow },
    { type: 'separator' },
    { label: st.running ? `Capturing ${p ? p.name : ''}${next ? ' · next ' + next : ''}` : 'Not capturing', enabled: false },
    { label: 'Stop capture', enabled: st.running, click: () => stopCapture() },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

// ---------------- capture ----------------
const scheduler = new capture.Scheduler(id => P.load(id), status => {
  send('capture:status', status); updateTray();
  if (status.error && win && !win.isVisible()) platform.notify('Replicity Argus: capture failed', status.error);
});
scheduler.onCaptured = async (project, r) => {
  try { ctxm.matchStoredFrame(project, r.frame.date, r.frame.hhmm); } catch (e) { P.log(project.id, 'Road matching failed: ' + e.message); }
  send('frames:changed', { projectId: project.id, date: r.frame.date, hhmm: r.frame.hhmm });
};
function startCapture(id) {
  const p = P.load(id);
  if (!p) throw new Error('project not found');
  p.schedule.enabled = true; P.save(p);
  scheduler.start(id);
  autoContext(id, 'capture started');
  if (psbId == null) psbId = powerSaveBlocker.start('prevent-app-suspension');
  P.log(id, `Capture started: every ${p.schedule.intervalMin} min, ${p.schedule.start}-${p.schedule.end}${p.schedule.fromDate ? ', ' + p.schedule.fromDate : ''}${p.schedule.toDate ? ' to ' + p.schedule.toDate : ''}`);
  return scheduler.status();
}
function stopCapture() {
  const id = scheduler.projectId;
  scheduler.stop();
  scheduler.projectId = null;
  if (id) { const p = P.load(id); if (p) { p.schedule.enabled = false; P.save(p); } P.log(id, 'Capture stopped.'); }
  if (psbId != null) { powerSaveBlocker.stop(psbId); psbId = null; }
  send('capture:status', scheduler.status()); updateTray();
  return scheduler.status();
}

// ---------------- video export (ffmpeg) ----------------
const videos = new Map();

// ---------------- dialogs (bypassed in automated tests) ----------------
// ARGUS_SAVE_DIR: save there without a dialog. ARGUS_OPEN_FILE: open that file without a dialog.
async function saveTarget(name, filters, folder) {
  if (process.env.ARGUS_SAVE_DIR) { fs.mkdirSync(process.env.ARGUS_SAVE_DIR, { recursive: true }); return path.join(process.env.ARGUS_SAVE_DIR, name); }
  if (folder) {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for the export', defaultPath: platform.documentsDir(), properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : path.join(r.filePaths[0], name);
  }
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(platform.documentsDir(), name), filters: filters || [{ name: 'All files', extensions: ['*'] }] });
  return r.canceled ? null : r.filePath;
}

// ---------------- IPC ----------------
function handle(ch, fn) {
  ipcMain.handle(ch, async (e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; } catch (err) {
      logger.warn(`IPC ${ch} failed: ${err && err.message}`);
      return { ok: false, error: err.message || String(err) };
    }
  });
}
function hmMin(s) { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); }
function daysBetween(a, b) { if (!a || !b) return null; return Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 864e5) + 1; }

function registerIpc() {
  handle('app:info', () => {
    const ff = ffmpegInfo();
    return {
      settings: publicSettings(),
      providers: Object.fromEntries(Object.entries(capture.PROVIDERS).map(([k, v]) => [k, { label: v.label, needsKey: v.needsKey, simulated: !!v.simulated }])),
      ffmpeg: !!ff.ok, encoder: ff.ok ? ff.encoder : null, platform: process.platform, system: platform.describe(), memory: platform.memoryProfile(settings.lowMemory),
      geocoder: geocode.publicInfo(), logFile: logger.file(), testMode: TEST_MODE,
    };
  });
  handle('settings:set', patch => {
    for (const k of ['closeToTray', 'aiModel', 'lastProject', 'lowMemory', 'hardwareAcceleration', 'csvBom', 'autoContext']) if (k in patch) settings[k] = patch[k];
    if ('contextMaxAgeDays' in patch) { const d = Math.round(+patch.contextMaxAgeDays); if (!(d >= 7 && d <= 3650)) throw new Error('Refresh age must be between 7 and 3650 days.'); settings.contextMaxAgeDays = d; }
    if (patch.projectsRoot && patch.projectsRoot !== settings.projectsRoot) { settings.projectsRoot = patch.projectsRoot; P.setRoot(settings.projectsRoot); }
    if ('ffmpegPath' in patch) { settings.ffmpegPath = patch.ffmpegPath || ''; ffmpegInfo(true); }
    if (patch.geocoder) {
      const g = Object.assign({}, settings.geocoder, patch.geocoder);
      if (g.provider === 'custom' && g.url && !/^https?:\/\//i.test(g.url)) throw new Error('The search server address must start with https:// or http://');
      settings.geocoder = g; geocode.configure(g);
    }
    if (patch.keys) for (const [k, v] of Object.entries(patch.keys)) setKey(k, v);
    saveSettings();
    applyMemoryProfile();
    return publicSettings();
  });
  handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('dialog:file', async opts => {
    const r = await dialog.showOpenDialog(win, { title: (opts && opts.title) || 'Choose a file', properties: ['openFile'], filters: opts && opts.filters });
    return r.canceled ? null : r.filePaths[0];
  });
  handle('shell:open', p => (process.env.ARGUS_SAVE_DIR ? '' : shell.openPath(p)));   // test runs: never open files on screen
  handle('shell:showItem', p => { if (!process.env.ARGUS_SAVE_DIR) shell.showItemInFolder(p); return true; });
  handle('shell:external', u => { if (/^https?:\/\//.test(u)) shell.openExternal(u); });
  handle('log:open', () => (process.env.ARGUS_SAVE_DIR ? logger.dir() : shell.openPath(logger.dir() || app.getPath('logs'))));

  handle('projects:list', () => P.list().filter(p => !p.missing).map(p => Object.assign({}, p, { frames: undefined })));
  // Project home screen: one summary per project (counted from folder names, no snapshot parsing).
  handle('projects:summaries', () => {
    const st = scheduler.status();
    const recent = settings.recentProjects || [];
    return {
      root: settings.projectsRoot,
      projects: P.summaries().map(s => Object.assign(s, { capturingNow: !!(st.running && st.projectId === s.id), openedAt: (recent.find(r => r && r.id === s.id) || {}).at || null })),
      recent: recent.filter(r => r && r.id).map(r => r.id),
    };
  });
  handle('projects:thumb', id => hubThumb(id));
  handle('projects:opened', id => {
    const p = P.load(id);
    if (!p) throw new Error('Project not found');
    touchRecent(id);
    // Missing context is fetched when the project is opened; outdated context waits for a capture or a refresh.
    if (p.studyArea || p.bbox) { const c = ctxJobs.status(id).cache; if (c && (!c.osm.present || !c.landcover.present)) autoContext(id, 'project opened without context data'); }
    return true;
  });
  handle('projects:rename', (id, name) => {
    const before = (P.load(id) || {}).name;
    const p = P.rename(id, name);
    P.log(id, `Project renamed from "${before}" to "${p.name}".`);
    return p;
  });
  // Delete: the folder goes to the system trash (recoverable). If the trash is unavailable it is moved to
  // <projects>/.deleted/; nothing is erased outright.
  handle('projects:delete', async id => {
    const st = scheduler.status();
    if (st.running && st.projectId === id) throw new Error('This project is capturing. Stop the capture before deleting it.');
    const folder = P.dir(id);
    if (!fs.existsSync(path.join(folder, 'project.json'))) throw new Error('The project folder was not found.');
    let where = null;
    if (!TEST_MODE) { try { await shell.trashItem(folder); where = 'trash'; } catch (e) { logger.warn(`Moving ${folder} to the trash failed: ${e.message}`); } }
    if (!where) {
      const dest = path.join(P.root(), '.deleted', `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      try { fs.renameSync(folder, dest); } catch (e) { throw new Error(`The project could not be moved out of the way (${e.code || e.message}). Delete the folder ${folder} manually if you are sure.`); }
      where = dest;
    }
    forgetProject(id);
    logger.info(`Project ${id} deleted (${where === 'trash' ? 'moved to the trash' : 'moved to ' + where}).`);
    return { where };
  });
  // Projects stored in other folders: register a project folder (or every project in a folder of projects).
  handle('projects:addFolder', async folder => {
    if (!folder) {
      if (process.env.ARGUS_OPEN_FOLDER) folder = process.env.ARGUS_OPEN_FOLDER;
      else {
        const r = await dialog.showOpenDialog(win, { title: 'Open an Argus project folder (or a folder that contains projects)', properties: ['openDirectory'] });
        if (r.canceled) return null;
        folder = r.filePaths[0];
      }
    }
    return registerFolder(folder);
  });
  handle('projects:forget', id => { forgetProject(id); return true; });
  // Import a project archive (.zip): a complete project (with snapshots) or an Argus project package.
  handle('projects:importArchive', async file => {
    if (!file) {
      if (process.env.ARGUS_OPEN_ARCHIVE) file = process.env.ARGUS_OPEN_ARCHIVE;
      else {
        const r = await dialog.showOpenDialog(win, { title: 'Import an Argus project archive', properties: ['openFile'], filters: [{ name: 'Argus project archive (.zip)', extensions: ['zip'] }] });
        if (r.canceled) return null;
        file = r.filePaths[0];
      }
    }
    const res = await projectio.importArchive(file, (done, total) => send('task:progress', { id: 'import', message: `Importing the project… ${done} / ${total} files`, done, total }));
    logger.info(`Imported project archive ${path.basename(file)} as ${res.id} (${res.files} files).`);
    return res;
  });
  // ---- wards ----
  handle('wards:get', id => {
    const w = wards.load(id);
    return w ? { meta: w.meta, features: w.features } : null;
  });
  handle('wards:summary', id => wards.summary(id));
  handle('wards:history', id => wards.history(id));
  // Save imported wards for a project; with setStudyArea the study area becomes their combined boundary.
  handle('wards:save', (id, cands, source = {}, opts = {}) => {
    const p = P.load(id);
    if (!p) throw new Error('Project not found');
    if (!Array.isArray(cands) || cands.length < 2) throw new Error('Import at least two polygons as wards.');
    const st = scheduler.status();
    const b = wards.save(id, cands, source);
    P.log(id, `Imported ${cands.length} wards from ${source.file || 'a boundary file'} (${b.meta.totalKm2} km²; combined boundary: ${b.combined ? b.combined.method : 'none'}).`);
    if (opts.setStudyArea && b.combined) {
      p.studyArea = checkStudyArea({ kind: 'imported', geometry: b.combined.geometry, source: `imported: ${source.file || 'boundary file'}`, name: `${cands.length} wards`, mask: true });
      P.save(p);
      if (st.running && st.projectId === id) logger.info('Study area changed while capturing: the next snapshot uses the new boundary.');
      autoContext(id, 'ward boundaries imported');
    }
    return { project: P.load(id), summary: wards.summary(id) };
  });
  // Turns the separate parts of a merged study area into wards ("Part 1…n").
  handle('wards:fromParts', id => {
    const p = P.load(id);
    if (!p) throw new Error('Project not found');
    const parts = wards.partsOf(p);
    if (parts.length < 2) throw new Error('The study area has only one part.');
    wards.save(id, parts, { file: 'study area parts', format: 'study area' });
    P.log(id, `Created ${parts.length} wards from the parts of the study area.`);
    return wards.summary(id);
  });
  handle('projects:create', spec => {
    spec = Object.assign({}, spec || {});
    const wardCands = Array.isArray(spec.wards) && spec.wards.length >= 2 ? spec.wards : null;
    const wardSource = spec.wardSource || {};
    delete spec.wards; delete spec.wardSource;
    let built = null;
    if (wardCands) {
      built = wards.build(wardCands, wardSource);
      if (!built.combined) throw new Error('The imported wards have no usable polygon.');
      spec.studyArea = { kind: 'imported', geometry: built.combined.geometry, source: `imported: ${wardSource.file || 'boundary file'}`, name: `${wardCands.length} wards`, mask: true };
    }
    if (spec.studyArea) spec.studyArea = checkStudyArea(spec.studyArea);
    if (spec.timezone && !validTimezone(spec.timezone)) throw new Error('Unknown time zone: ' + spec.timezone);
    const p = P.create(spec);
    if (wardCands) {
      wards.save(p.id, wardCands, wardSource);
      P.log(p.id, `Imported ${wardCands.length} wards from ${wardSource.file || 'a boundary file'} (${built.meta.totalKm2} km²; combined boundary: ${built.combined.method}).`);
    }
    if (p.studyArea) P.log(p.id, `Project created: ${p.studyArea.kind} study area, ${(aoi.area(p.studyArea.geometry) / 1e6).toFixed(3)} km² (${p.studyArea.source}).`);
    autoContext(p.id, 'project created');
    return P.load(p.id);
  });
  handle('projects:update', (id, patch) => {
    const p = P.load(id);
    if (!p) throw new Error('project not found');
    for (const k of ['name', 'city', 'bbox', 'zoom', 'provider', 'labels', 'schedule', 'detection', 'notes']) if (k in patch) p[k] = patch[k];
    if (patch.studyArea) {
      const before = p.studyArea ? aoi.hash(p.studyArea.geometry) : null;
      p.studyArea = checkStudyArea(patch.studyArea);
      const after = aoi.hash(p.studyArea.geometry);
      if (before !== after) P.log(id, `Study area set: ${p.studyArea.kind}, ${(aoi.area(p.studyArea.geometry) / 1e6).toFixed(3)} km², ${aoi.vertexCount(p.studyArea.geometry)} corners (${p.studyArea.source}).`);
    } else if (patch.bbox && p.studyArea && aoi.isRectangle(p.studyArea.geometry)) {
      p.studyArea = Object.assign({}, p.studyArea, { geometry: aoi.fromBbox(patch.bbox), updated: new Date().toISOString() });
    }
    const saved = P.save(p);
    // A confirmed or changed boundary: fetch what the cache does not cover (nothing when it still covers it).
    if (patch.studyArea || patch.bbox) autoContext(id, 'study area confirmed');
    return saved;
  });
  handle('projects:get', id => P.load(id));
  handle('projects:dir', id => P.dir(id));

  handle('frames:list', id => P.frames(id));
  handle('frames:days', id => analysis.days(id));
  handle('frame:get', (id, date, hhmm) => P.frame(id, date, hhmm));
  handle('frame:crop', async (id, q) => render.crop(P.load(id), q));
  handle('capture:start', id => startCapture(id));
  handle('capture:stop', () => stopCapture());
  handle('capture:now', async id => {
    if (scheduler.busy) throw new Error('A capture is already running');
    const prevId = scheduler.projectId;
    if (!prevId) scheduler.projectId = id;
    const f = await scheduler.runOnce(new Date(), { manual: true });
    if (!prevId) scheduler.projectId = null;
    send('capture:status', scheduler.status());
    if (!f) throw new Error('Capture failed: ' + ((scheduler.last && scheduler.last.error) || 'see the capture log'));
    return f;
  });
  handle('capture:status', () => scheduler.status());
  handle('capture:log', id => P.readLog(id, 300));
  // Estimate for the study area, capture extent and schedule (also used by the start confirmation).
  handle('capture:estimate', spec => {
    let bbox = spec.bbox, info = null;
    if (spec.geometry) {
      const g = aoi.orient(spec.geometry);
      const v = aoi.validate(g);
      info = Object.assign(aoi.describe(g), { valid: v.ok, errors: v.errors, warnings: v.warnings });
      bbox = info.bbox;
    }
    const g = geo.gridFor(bbox, spec.zoom);
    const tiles = g.nx * g.ny;
    const perDay = Math.max(0, Math.floor((hmMin(spec.end) - Math.ceil(hmMin(spec.start) / spec.intervalMin) * spec.intervalMin) / spec.intervalMin) + 1);
    const days = daysBetween(spec.fromDate, spec.toDate);
    const mb = capture.mbPerFrame(tiles);
    let insideShare = null;
    if (spec.geometry && info && info.valid) {
      const W = g.nx * 256, H = g.ny * 256;
      const ras = aoi.rasterSpans(aoi.orient(spec.geometry), W, H, (lon, lat) => { const p = geo.latLonToPx(g, lat, lon); return [p.x, p.y]; });
      insideShare = aoi.insidePixels(ras) / (W * H);
    }
    const root = settings.projectsRoot;
    const next = spec.intervalMin ? capture.nextSlot({ intervalMin: spec.intervalMin, start: spec.start, end: spec.end, fromDate: spec.fromDate, toDate: spec.toDate }) : null;
    return {
      nx: g.nx, ny: g.ny, tiles, widthPx: g.nx * 256, heightPx: g.ny * 256, framesPerDay: perDay, mbPerFrame: +mb.toFixed(1), mbPerDay: Math.round(mb * perDay),
      bounds: geo.gridBounds(g), area: info, insideShare, days, totalFrames: days != null ? days * perDay : null, totalMb: days != null ? Math.round(mb * perDay * days) : null,
      freeMb: (() => { const f = platform.freeBytes(root); return f == null ? null : Math.round(f / 2 ** 20); })(), secondsPerFrame: Math.round(5 + tiles / 8 * 0.35),
      next: next ? next.toISOString() : null,
    };
  });

  handle('context:status', id => {
    const p = P.load(id);
    const cdir = path.join(P.dir(id), 'context');
    const nj = fs.existsSync(path.join(cdir, 'network.json')) ? fs.statSync(path.join(cdir, 'network.json')) : null;
    const lcm = P.readJSON(path.join(cdir, 'landcover.json'));
    let counts = null;
    if (nj) { const c = ctxm.get(p); counts = { roads: c.net.roads.length, junctions: c.net.junctions.length, landuse: c.net.landuse.length, pois: c.net.pois.length, fetched: c.net.fetched, bbox: c.net.bbox }; }
    // Context covers the study area when the fetched box contains its bounding box.
    const covers = b => !!b && b.s <= p.bbox.s + 1e-6 && b.n >= p.bbox.n - 1e-6 && b.w <= p.bbox.w + 1e-6 && b.e >= p.bbox.e - 1e-6;
    return { osm: counts, landcover: lcm ? { fetched: lcm.fetched, width: lcm.width, height: lcm.height } : null, osmCovers: counts ? covers(counts.bbox) : null, landcoverCovers: lcm ? covers(lcm.bbox) : null };
  });
  // Manual refresh (Advanced): fetches again even when the cache is valid; resolves when the job ends.
  handle('context:fetch', async (id, what = {}) => {
    const parts = ['osm', 'landcover'].filter(k => what[k] !== false);
    const j = ctxJobs.ensure(id, 'manual refresh', { force: true, parts, front: true });
    if (!j) return true;
    await j.promise;
    return true;
  });
  handle('context:job', id => ctxJobs.status(id));
  handle('context:ensure', (id, reason) => { const j = ctxJobs.ensure(id, reason || 'requested'); return ctxJobs.status(id) && Object.assign(ctxJobs.status(id), { started: !!j }); });
  handle('context:cancel', id => ctxJobs.cancel(id));
  handle('context:layers', id => {
    const p = P.load(id);
    const c = ctxm.get(p);
    const sa = aoi.studyAreaOf(p);
    if (!c.hasOsm) return { studyArea: sa, none: true };
    const round = g => g.map(q => [Math.round(q[0] * 1e5) / 1e5, Math.round(q[1] * 1e5) / 1e5]);
    return {
      roads: c.net.roads.filter(r => r.rank >= 1).map(r => ({ id: r.id, n: r.name || r.ref, hw: r.hw, k: r.rank, g: round(r.geom) })),
      junctions: c.net.junctions.map(j => ({ id: j.id, lat: j.lat, lon: j.lon, label: j.label, shape: j.shape, control: j.control, legs: j.legs, flyover: j.flyover, maxRank: j.maxRank })),
      landuse: c.net.landuse.map(l => ({ cls: l.cls, name: l.name, tag: l.tag, rings: l.rings.map(round) })),
      pois: c.net.pois,
      controls: c.net.controls,
      landcover: c.lcMeta ? { bbox: c.lcMeta.bbox, url: `argus://app/data/${encodeURIComponent(id)}/context/landcover.png` } : null,
      LU: require('./src/osm').LU, POI: require('./src/osm').POI, LC: require('./src/landcover').CLASSES,
      studyArea: sa,
    };
  });
  handle('context:profile', (id, lat, lon, radius, opts) => ctxm.get(P.load(id)).profile(lat, lon, radius, opts || {}));

  handle('analysis:hotspots', (id, q) => analysis.hotspots(id, q));
  handle('analysis:recurrence', (id, q) => {
    const p = P.load(id);
    const c = ctxm.get(p);
    const r = analysis.recurrence(id, q);
    if (!c.hasOsm || !r.n) return { n: r.n, stretches: [] };
    const out = [];
    for (const [rid, bins] of r.bins) {
      const ri = c.roadById.get(rid);
      if (ri == null) continue;
      const keys = [...bins.keys()].sort((a, b) => a - b);
      let i = 0;
      while (i < keys.length) {
        let j = i; let sum = bins.get(keys[i]);
        while (j + 1 < keys.length && keys[j + 1] === keys[j] + 1 && Math.abs(bins.get(keys[j + 1]) - bins.get(keys[i])) <= Math.max(1, r.n * 0.1)) { j++; sum += bins.get(keys[j]); }
        const share = sum / (j - i + 1) / r.n;
        if (share >= (q.minShare || 0.05)) {
          out.push({ rid, name: r.meta.get(rid).name, hw: r.meta.get(rid).hw, share: +share.toFixed(3), a: keys[i] * ctxm.BIN, b: (keys[j] + 1) * ctxm.BIN, g: c.stretchGeom(ri, keys[i] * ctxm.BIN, Math.min(c.net.roads[ri].length, (keys[j] + 1) * ctxm.BIN)) });
        }
        i = j + 1;
      }
    }
    return { n: r.n, stretches: out.sort((a, b) => a.share - b.share) };
  });
  handle('analysis:boxTimeline', (id, q, box) => analysis.boxTimeline(id, q, box));

  // ---------- links and wards (analytics worker) ----------
  handle('links:summary', async id => {
    const a = linkArgs(id);
    if (!a) return { none: 'osm' };
    const s = await analytics.call('summary', a);
    return Object.assign({ prepare: prepStatus(id), settings: LA.settingsOf(P.load(id).analysisSettings), defaults: LA.DEFAULTS }, s || { none: 'osm' });
  });
  handle('links:analyse', async (id, q) => {
    const a = linkArgs(id);
    if (!a) return { none: 'osm' };
    const frames = linkFrames(id, q || {});
    const corr = LC.state(P.dir(id));
    const r = await analytics.call('analyse', Object.assign(a, {
      frames: frames.map(f => ({ date: f.date, hhmm: f.hhmm })), settings: P.load(id).analysisSettings, excluded: [...corr.excluded], verified: [...corr.verified],
      classes: q && q.classes, intervalMin: analysis.intervalMin(frames),
    }));
    if (r) { r.prepare = prepStatus(id); r.query = q || {}; }
    return r;
  });
  handle('links:geometry', async id => { const a = linkArgs(id); return a ? analytics.call('geometry', a) : null; });
  const snapIpc = require('./src/snapshots-ipc').register({ handle, send, logger, testMode: TEST_MODE });
  require('./src/validation-ipc').register({ handle, send, logger, testMode: TEST_MODE, linkArgs, qa: snapIpc, htmlToPdf, saveTarget });
  handle('dash:data', (id, q) => dashData(id, q));
  // Report of the dashboard selection: o = { format: 'html' | 'pdf', compare: query B | null, labels: { a, b } }.
  handle('dash:report', async (id, q, o) => {
    o = o || {};
    const kind = o.format === 'pdf' ? 'pdf' : 'html';
    const p = P.load(id);
    if (!p) throw new Error('Project not found');
    const target = await saveTarget(`${P.slug(p.name)}_dashboard_${localDate()}.${kind}`, [{ name: kind === 'pdf' ? 'PDF document' : 'Web page (HTML)', extensions: [kind] }]);
    if (!target) return null;
    const t0 = Date.now();
    const d = await dashData(id, q);
    const cmp = o.compare ? await dashData(id, o.compare) : null;
    const html = require('./src/export/report').html(d, { compare: cmp, labels: o.labels || {}, print: kind === 'pdf' });
    if (kind === 'html') fs.writeFileSync(target, html);
    else fs.writeFileSync(target, await htmlToPdf(html));
    P.log(id, `Exported dashboard report (${kind.toUpperCase()}): ${path.basename(target)}`);
    logger.info(`Dashboard report ${kind} for ${id} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    return { target, bytes: fs.statSync(target).size };
  });
  handle('links:series', async (id, linkId, q) => {
    const a = linkArgs(id);
    if (!a) return null;
    return analytics.call('series', Object.assign(a, { linkId, frames: linkFrames(id, q || {}).map(f => ({ date: f.date, hhmm: f.hhmm })), settings: P.load(id).analysisSettings }));
  });
  handle('links:registry', async (id, linkId) => { const a = linkArgs(id); return a ? analytics.call('registry', Object.assign(a, { linkId })) : null; });
  handle('links:corrections', (id, linkId) => LC.list(P.dir(id), linkId));
  handle('links:correct', (id, c) => {
    const reg = LINKS.readRegistry(P.dir(id));   // the network generation the corrected link IDs belong to
    const e = LC.apply(P.dir(id), c, { app: P.APP_VERSION, by: os.userInfo().username, generation: reg && reg.generation });
    const what = { exclude: 'excluded from analysis', include: 'included again', verify: 'marked as verified', unverify: 'verification removed', note: 'note added' }[e.action];
    P.log(id, `Link correction #${e.seq}: ${e.ids.length === 1 ? e.ids[0] : e.ids.length + ' links'} ${what}${e.reason ? ` (${e.reason})` : ''}.`);
    return LC.list(P.dir(id), e.ids.length === 1 ? e.ids[0] : undefined);
  });
  handle('links:settings', (id, s) => {
    const p = P.load(id);
    if (s === undefined || s === null) return { settings: LA.settingsOf(p.analysisSettings), defaults: LA.DEFAULTS };
    const next = s === 'defaults' ? null : LA.settingsOf(s);
    const prev = LA.settingsOf(p.analysisSettings);
    p.analysisSettings = next;
    P.save(p);
    P.log(id, next ? `Analysis settings changed: ${diffSettings(prev, next) || 'no change'}.` : 'Analysis settings reset to the defaults.');
    return { settings: LA.settingsOf(p.analysisSettings), defaults: LA.DEFAULTS };
  });
  handle('links:prepare', id => startPrepare(id));
  // Exports of the Wards / Links screens: kind wards-csv|wards-xlsx|wards-geojson|wards-kml|links-…; q: screen query.
  handle('links:export', async (id, kind, q, opts) => {
    if (!/^(wards|links)-(csv|xlsx|geojson|kml)$/.test(kind)) throw new Error('Unknown export');
    const [what, fmt] = kind.split('-');
    const p = P.load(id);
    const la = await linkAnalysisFor(id, q || {}, { geometry: what === 'links' && (fmt === 'geojson' || fmt === 'kml') });
    if (!la || la.none) throw new Error('No ward or link analysis yet: the project needs the OpenStreetMap network and snapshots.');
    const ds = require('./src/export/dataset');
    const ex = exporter();
    const d = { meta: ds.metaOnly(id, { dates: q && q.dates, dateFrom: q && q.dateFrom, dateTo: q && q.dateTo, timeFrom: q && q.from, timeTo: q && q.to }) };
    ex.attachLinks(d, la);
    if (q && q.classes && q.classes.length) d.meta.filterText += ` · road classes: ${q.classes.join(', ')}`;
    if (q && q.dows && q.dows.length) d.meta.filterText += ` · days: ${q.dows.map(x => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][x]).join(', ')}`;
    if (opts && opts.ids) { const keep = new Set(opts.ids); d.links = d.links.filter(l => keep.has(l.id)); }
    const out = require('./src/export/linkexport').build(kind, d, { metric: opts && opts.metric });
    const label = { csv: 'CSV', xlsx: 'Excel workbook', geojson: 'GeoJSON', kml: 'KML' }[fmt];
    const target = await saveTarget(`${P.slug(p.name)}_${what}_${localDate()}.${out.ext}`, [{ name: label, extensions: [out.ext] }]);
    if (!target) return null;
    fs.writeFileSync(target, out.data);
    P.log(id, `Exported ${what} (${label}): ${path.basename(target)}`);
    return { target, wards: d.wards.length, links: d.links.length };
  });
  handle('links:prepareCancel', id => { const j = prepJobs.get(id); if (j) j.ctl.abort(); return !!j; });

  // ---------- external link sets (a city GIS layer, a model network…) crosswalked to Argus links ----------
  const extPending = new Map();   // token -> { id, parsed, file }: a chosen file waiting for the user's confirmation
  async function extEnsure(id, setId) {
    const a = linkArgs(id);
    if (!a) throw new Error('External links are matched to Argus links, which need the OpenStreetMap road network first.');
    const src = EX.readSource(a.pdir, setId);
    if (!src) throw new Error('Unknown link set');
    let m = EX.readMatches(a.pdir, setId);
    const sum = await analytics.call('summary', a);
    if (sum && EX.needsMatch(m, sum.generation)) {   // first match, or the Argus network changed since
      const r = await analytics.call('extMatch', Object.assign({}, a, { setId, tol: src.tolerance }));
      m = EX.storeAuto(a.pdir, setId, r.auto, { generation: r.generation, net: r.net, tolerance: src.tolerance });
      P.log(id, `External links ${src.label} (${setId}) matched to Argus links of network generation ${r.generation} (${r.ms} ms).`);
    }
    return { a, src, m };
  }
  handle('extlinks:pick', async (id, opts) => {
    let file = (opts && opts.file) || process.env.ARGUS_OPEN_FILE || null;
    if (!file) {
      const r = await dialog.showOpenDialog(win, { title: 'Import external links (lines)', properties: ['openFile'], filters: [{ name: 'Link networks (GeoJSON, KML, KMZ)', extensions: ['geojson', 'json', 'kml', 'kmz'] }, { name: 'All files', extensions: ['*'] }] });
      if (r.canceled || !r.filePaths.length) return null;
      file = r.filePaths[0];
    }
    const parsed = EX.parse(fs.readFileSync(file), file);
    const p = P.load(id);
    const token = require('crypto').randomBytes(8).toString('hex');
    extPending.clear();
    extPending.set(token, { id, parsed, file });
    return {
      token, file: path.basename(file), format: parsed.format, features: parsed.features.length, lengthKm: parsed.lengthKm, keys: parsed.keys,
      idFields: parsed.idFields, nameFields: parsed.nameFields, idDefault: parsed.idDefault, nameDefault: parsed.nameDefault, skipped: parsed.skipped, warnings: parsed.warnings,
      inBbox: p && p.bbox ? +EX.shareInBbox(parsed.features, p.bbox).toFixed(3) : null, sample: parsed.features.slice(0, 3).map(f => f.props),
    };
  });
  handle('extlinks:import', async (id, token, opts) => {
    const pend = extPending.get(token);
    if (!pend || pend.id !== id) throw new Error('Choose the file again');
    const pdir = P.dir(id);
    const src = EX.save(pdir, pend.parsed, opts || {}, { fileName: pend.file, by: os.userInfo().username, app: P.APP_VERSION });
    extPending.delete(token);
    P.log(id, `Imported external links ${src.label} (${src.id}) from ${src.file}: ${src.features} lines, ${src.lengthKm} km. Source and permission: ${src.source}`);
    const { m } = await extEnsure(id, src.id);
    return { set: src, counts: EX.counts(EX.effective(m, EX.readFeatures(pdir, src.id))) };
  });
  handle('extlinks:list', id => {
    const pdir = P.dir(id);
    const reg = LINKS.readRegistry(pdir);
    return EX.setIds(pdir).map(setId => {
      const src = EX.readSource(pdir, setId), m = EX.readMatches(pdir, setId);
      const feats = m ? EX.readFeatures(pdir, setId) : null;
      return Object.assign({}, src, { matched: !!m, outdated: !!(m && reg && m.generation !== reg.generation), counts: m && feats ? EX.counts(EX.effective(m, feats)) : null, edits: m ? m.edits.length : 0 });
    });
  });
  handle('extlinks:get', async (id, setId, q) => {
    const { a, src, m } = await extEnsure(id, setId);
    const feats = EX.readFeatures(a.pdir, setId);
    const ids = new Set(await analytics.call('linkIds', a));
    const eff = EX.effective(m, feats, ids);
    const la = await linkAnalysisFor(id, q || {});
    const rows = EX.rowsOf(feats, eff, la && la.links ? new Map(la.links.map(r => [r.id, r])) : null);
    return { set: src, generation: m.generation, matchedAt: m.matchedAt, counts: EX.counts(eff), rows, edits: m.edits.slice(-500), history: m.history || [], geometry: feats.map(f => ({ id: f.id, parts: f.parts.map(p => p.flatMap(([lon, lat]) => [lat, lon])) })) };
  });
  handle('extlinks:edit', async (id, setId, e) => {
    const { a, src } = await extEnsure(id, setId);
    let to = [];
    if (e && e.action === 'set') {
      const ids = [...new Set((e.ids || []).map(x => String(x).trim().toUpperCase()).filter(Boolean))];
      const bad = ids.filter(x => !/^LK\d{6,}$/.test(x));
      if (bad.length) throw new Error(`Not an Argus link ID: ${bad.slice(0, 5).join(', ')} (IDs look like LK000123)`);
      const r = await analytics.call('extOverlap', Object.assign({}, a, { setId, extId: e.extId, ids }));
      if (r.unknown.length) throw new Error(`No such Argus link in the current network: ${r.unknown.slice(0, 5).join(', ')}`);
      to = r.to;
    }
    const entry = EX.addEdit(a.pdir, setId, { extId: e.extId, action: e.action, to, reason: e.reason }, { by: os.userInfo().username, app: P.APP_VERSION });
    const what = { set: `matched by hand to ${to.map(t => t[0]).join(', ')}`, none: 'marked as having no Argus counterpart', auto: 'returned to the automatic match' }[entry.action];
    P.log(id, `External link ${e.extId} of ${src.label} (${setId}) ${what}${entry.reason ? ` (${entry.reason})` : ''}; edit #${entry.seq}.`);
    return entry;
  });
  handle('extlinks:remove', (id, setId) => {
    const src = EX.readSource(P.dir(id), setId);
    const to = EX.remove(P.dir(id), setId);
    P.log(id, `Removed external link set ${src ? src.label : ''} (${setId}); kept in ${path.relative(P.dir(id), to)}.`);
    return true;
  });
  handle('extlinks:export', async (id, setId, kind, q) => {
    if (!['crosswalk-csv', 'metrics-csv', 'geojson'].includes(kind)) throw new Error('Unknown export');
    const { a, src, m } = await extEnsure(id, setId);
    const feats = EX.readFeatures(a.pdir, setId);
    const eff = EX.effective(m, feats, new Set(await analytics.call('linkIds', a)));
    let data, ext;
    if (kind === 'crosswalk-csv') { data = EX.crosswalkCsv(src, feats, eff, m.edits); ext = 'csv'; }
    else {
      const la = await linkAnalysisFor(id, q || {});
      const rows = EX.rowsOf(feats, eff, la && la.links ? new Map(la.links.map(r => [r.id, r])) : null);
      const ds = require('./src/export/dataset');
      const meta = ds.metaOnly(id, { dates: q && q.dates, dateFrom: q && q.dateFrom, dateTo: q && q.dateTo, timeFrom: q && q.from, timeTo: q && q.to });
      if (kind === 'metrics-csv') { data = EX.metricsCsv(src, rows); ext = 'csv'; }
      else { data = EX.geojson(src, feats, rows, { filters: meta.filterText, argus_network_generation: m.generation, generated_at: new Date().toISOString() }); ext = 'geojson'; }
    }
    const p = P.load(id);
    const name = `${P.slug(p.name)}_${P.slug(src.label)}_${kind === 'crosswalk-csv' ? 'crosswalk' : 'metrics'}_${localDate()}.${ext}`;
    const target = await saveTarget(name, [{ name: ext === 'csv' ? 'CSV' : 'GeoJSON', extensions: [ext] }]);
    if (!target) return null;
    fs.writeFileSync(target, data);
    P.log(id, `Exported external links ${src.label} (${setId}, ${kind}): ${path.basename(target)}`);
    return { target };
  });
  handle('analysis:reanalyse', async id => {
    const p = P.load(id);
    const fr = P.frames(id);
    if (!fr.length) return 0;
    analysis.clearCaches();
    // Snapshots are compared with the stored base map, which exists for one capture extent. Snapshots
    // taken with another extent (before the study area was moved) are left as they were and reported.
    const bmeta = P.readJSON(path.join(P.dir(id), 'base', 'meta.json'));
    const gk = g => g && `${g.z}|${g.x0}|${g.y0}|${g.nx}|${g.ny}`;
    const baseGrid = (bmeta && bmeta.grid) || P.frame(id, fr[0].date, fr[0].hhmm).grid;
    const base = await capture.ensureBase(p, baseGrid);
    let done = 0, skipped = 0;
    for (let i = 0; i < fr.length; i++) {
      const f = fr[i];
      const meta = P.frame(id, f.date, f.hhmm);
      if (gk(meta.grid) !== gk(baseGrid)) { skipped++; continue; }
      capture.analyseFrameFiles(p, P.framePath(id, f.date, f.hhmm), base, meta);
      try { ctxm.matchStoredFrame(p, f.date, f.hhmm); } catch { /* no context yet */ }
      done++;
      send('context:progress', { projectId: id, message: `Re-analysing snapshots… ${i + 1} / ${fr.length}`, done: i + 1, total: fr.length, stage: 'reanalyse' });
    }
    P.log(id, `Re-analysed ${done} snapshots${skipped ? `; ${skipped} taken with an earlier capture extent were left unchanged` : ''}.`);
    if (skipped) notice('warn', `${skipped} snapshot${skipped === 1 ? ' was' : 's were'} taken with an earlier study-area extent and kept their original analysis.`);
    send('frames:changed', { projectId: id });
    return done;
  });

  // ---------- place search ----------
  handle('geocode:search', (q, opts) => geocode.search(q, opts || {}));
  handle('geocode:info', () => geocode.publicInfo());

  // ---------- study boundary import / export ----------
  handle('aoi:import', async (opts = {}) => {
    let file = (opts && opts.file) || process.env.ARGUS_OPEN_FILE || null;
    if (!file) {
      const r = await dialog.showOpenDialog(win, { title: (opts && opts.title) || 'Import a study boundary or ward boundaries', properties: ['openFile'], filters: [{ name: 'Boundaries (KML, KMZ, GeoJSON, Argus project.json)', extensions: ['kml', 'kmz', 'geojson', 'json'] }, { name: 'All files', extensions: ['*'] }] });
      if (r.canceled) return null;
      file = r.filePaths[0];
    }
    const st = fs.statSync(file);
    if (st.size > 64 * 1024 * 1024) throw new Error('The file is larger than 64 MB.');
    const buf = fs.readFileSync(file);
    const res = argusProjectBoundary(file, buf) || require('./src/boundary-import').importBoundary(buf, file);
    logger.info(`Imported boundary ${path.basename(file)}: ${res.candidates.length} polygon(s), ${res.format}${res.skippedFeatures && res.skippedFeatures.length ? `, ${res.skippedFeatures.length} skipped` : ''}`);
    return Object.assign(res, { file: path.basename(file) });
  });
  handle('aoi:merge', candidates => require('./src/boundary-import').merge(candidates));
  // Combined boundary of several polygons (adjacent wards dissolve into one outline).
  handle('aoi:dissolve', geoms => { const r = geomops.dissolve(geoms || []); return r && { geometry: r.geometry, method: r.method, reason: r.reason, parts: r.parts, holes: r.holes, areaKm2: r.areaM2 / 1e6 }; });
  handle('aoi:simplify', (geometry, maxVertices) => aoi.simplifyTo(aoi.orient(geometry), maxVertices || 400));

  // ---------- exports ----------
  const exporter = () => require('./src/export');
  handle('export:preview', (id, filters) => exporter().preview(id, filters));
  handle('export:run', async (id, spec) => {
    const ex = exporter();
    const o = spec.options || {};
    const name = ex.suggestName(id, spec.format, o);
    const isFolder = (spec.format === 'csv' && ((o.datasets || []).length !== 1)) || (spec.format === 'geojson' && o.mode === 'split') || (spec.format === 'project' && o.container === 'folder');
    const ext = { xlsx: ['Excel workbook', 'xlsx'], geojson: ['GeoJSON', 'geojson'], csv: ['CSV', 'csv'], project: ['ZIP archive', 'zip'] }[spec.format];
    const bext = { geojson: ['GeoJSON', 'geojson'], kml: ['KML', 'kml'], csv: ['CSV', 'csv'], wkt: ['WKT text', 'txt'] }[o.boundaryFormat || 'geojson'];
    const filters = spec.format === 'boundary' ? [{ name: bext[0], extensions: [bext[1]] }] : ext ? [{ name: ext[0], extensions: [ext[1]] }] : undefined;
    const target = await saveTarget(name, filters, isFolder);
    if (!target) return null;
    if (isFolder) {
      if (fs.existsSync(target) && fs.readdirSync(target).length) throw new Error(`The folder ${path.basename(target)} already exists and is not empty.`);
      fs.mkdirSync(target, { recursive: true });
    }
    const token = 'x' + Date.now();
    const t0 = Date.now();
    const res = await ex.run(id, spec, target, (message, done, total) => send('export:progress', { token, projectId: id, message, done, total }), { linkAnalysis: (f, o) => exportLinkAnalysis(id, f, o) });
    logger.info(`Export ${spec.format} for ${id}: ${res.files.length} file(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    P.log(id, `Exported ${spec.format.toUpperCase()}: ${isFolder ? target : path.basename(target)}`);
    return Object.assign(res, { target, folder: isFolder });
  });
  handle('export:save', async (name, data, filters) => {
    const target = await saveTarget(name, filters);
    if (!target) return null;
    fs.writeFileSync(target, typeof data === 'string' ? data : Buffer.from(data));
    return target;
  });

  // ---------- MP4 time-lapse ----------
  handle('video:info', () => { const ff = ffmpegInfo(true); return ff.ok ? { ok: true, encoder: ff.encoder, path: ff.path, source: ff.source, version: ff.version } : { ok: false, error: ff.error, tried: ff.tried }; });
  handle('video:begin', async opts => {
    const ff = ffmpegInfo();
    if (!ff.ok) throw new Error(platform.isLinux ? 'Video export needs ffmpeg. Install it (for example: sudo apt install ffmpeg) or choose an ffmpeg program in Settings.' : 'Video encoder (ffmpeg) not found. Choose an ffmpeg program in Settings.');
    const name = opts.name || 'Argus timelapse.mp4';
    const r = process.env.ARGUS_SAVE_DIR
      ? { canceled: false, filePath: path.join(process.env.ARGUS_SAVE_DIR, name) }
      : await dialog.showSaveDialog(win, { defaultPath: path.join(platform.videosDir(), name), filters: [{ name: 'MP4 video', extensions: ['mp4'] }] });
    if (r.canceled) return null;
    const fps = Math.max(1, Math.min(30, +opts.fps || 4));
    const mem = platform.memoryProfile(settings.lowMemory);
    const args = ['-hide_banner', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      ...platform.encoderArgs(ff.encoder, { lowPower: mem.low || mem.cpus <= 4 }), '-movflags', '+faststart', '-r', String(Math.max(fps, 24)), r.filePath];
    const proc = spawn(ff.path, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let err = '', spawnError = null;
    proc.on('error', e => { spawnError = e; });
    proc.stdin.on('error', e => { spawnError = spawnError || e; }); // EPIPE when ffmpeg exits early: reported at the end
    proc.stderr.on('data', d => { err = (err + d.toString()).slice(-4000); });
    const token = 'v' + Date.now();
    const done = new Promise(res => proc.on('close', code => res({ code, err })));
    videos.set(token, { proc, done, file: r.filePath, getError: () => spawnError });
    logger.info(`Video export started with ${ff.encoder} (${ff.source}) → ${r.filePath}`);
    return { token, file: r.filePath, encoder: ff.encoder };
  });
  handle('video:frame', async (token, buf) => {
    const v = videos.get(token);
    if (!v) throw new Error('no video in progress');
    if (v.getError()) throw new Error('The video encoder stopped: ' + v.getError().message);
    const b = Buffer.from(buf);
    if (!v.proc.stdin.write(b)) await new Promise(res => { v.proc.stdin.once('drain', res); v.proc.once('close', res); });
    return true;
  });
  handle('video:end', async (token, cancel) => {
    const v = videos.get(token);
    if (!v) return null;
    if (cancel) v.proc.kill(); else v.proc.stdin.end();
    const r = await v.done;
    videos.delete(token);
    if (cancel) { try { fs.unlinkSync(v.file); } catch { /* ignore */ } return null; }
    if (r.code !== 0 || v.getError()) {
      logger.error(`Video encoder failed (code ${r.code}): ${r.err.split('\n').slice(-6).join(' | ')}`);
      throw new Error('Encoder failed: ' + (v.getError() ? v.getError().message : r.err.split('\n').filter(Boolean).slice(-2).join(' ')));
    }
    return v.file;
  });

  handle('ai:ask', async (payload) => require('./src/ai').ask(getKey('anthropic'), settings.aiModel, payload));
}
// An Argus project.json picked as a boundary: its wards (wards/wards.geojson next to it) or its study area.
function argusProjectBoundary(file, buf) {
  if (!/\.json$/i.test(file) || /\.geojson$/i.test(file)) return null;
  let pj;
  try { pj = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')); } catch { return null; }
  if (!pj || typeof pj !== 'object' || pj.type || !pj.schedule || !(pj.studyArea || pj.bbox)) return null;
  const bi = require('./src/boundary-import');
  const wf = path.join(path.dirname(file), 'wards', 'wards.geojson');
  if (fs.existsSync(wf)) return Object.assign(bi.importBoundary(fs.readFileSync(wf), wf), { format: 'Argus project (wards)' });
  const sa = aoi.studyAreaOf(pj);
  const fc = JSON.stringify({ type: 'Feature', properties: { name: pj.name ? `${pj.name} study area` : 'Study area' }, geometry: sa.geometry });
  return Object.assign(bi.importBoundary(Buffer.from(fc), 'study.geojson'), { format: 'Argus project (study area)' });
}
function validTimezone(tz) { try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return true; } catch { return false; } }
// Small cached JPEG for the project home screen (latest snapshot preview, else the base map).
function hubThumb(id) {
  const p = P.load(id);
  if (!p) return null;
  const s = P.summary(p);
  if (!s.thumb) return null;
  const src = path.join(P.dir(id), s.thumb);
  const rel = 'cache/hub-thumb.jpg', out = path.join(P.dir(id), rel);
  try {
    const ss = fs.statSync(src);
    try { if (fs.statSync(out).mtimeMs >= ss.mtimeMs) return { rel, v: Math.round(fs.statSync(out).mtimeMs) }; } catch { /* not made yet */ }
    const im = nativeImage.createFromPath(src);
    if (im.isEmpty()) return null;
    const sz = im.getSize();
    const w = Math.min(420, sz.width), h = Math.max(1, Math.round(sz.height * w / sz.width));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, im.resize({ width: w, height: h, quality: 'good' }).toJPEG(78));
    return { rel, v: Math.round(fs.statSync(out).mtimeMs) };
  } catch (e) { logger.warn(`Thumbnail for ${id} failed: ${e.message}`); return null; }
}
function registerFolder(folder) {
  const abs = path.resolve(folder);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('That folder does not exist.');
  const found = [];
  if (P.isProjectFolder(abs)) found.push(abs);
  else for (const d of fs.readdirSync(abs, { withFileTypes: true })) if (d.isDirectory() && P.isProjectFolder(path.join(abs, d.name))) found.push(path.join(abs, d.name));
  if (!found.length) throw new Error('No Argus project was found in this folder. A project folder contains a project.json file.');
  const root = path.resolve(P.root());
  const out = [];
  for (const f of found) {
    if (path.dirname(f) === root) { out.push({ id: path.basename(f), existing: true, folder: f }); continue; }
    const known = Object.entries(settings.externalProjects || {}).find(([, d]) => path.resolve(d) === f);
    if (known) { out.push({ id: known[0], existing: true, folder: f }); continue; }
    const pj = P.readJSON(path.join(f, 'project.json')) || {};
    const id = P.freeId(pj.id || pj.name || path.basename(f));
    settings.externalProjects[id] = f;
    out.push({ id, existing: false, folder: f });
  }
  P.setExternal(settings.externalProjects);
  saveSettings();
  logger.info(`Registered project folder(s): ${out.map(o => `${o.id} (${o.folder})`).join(', ')}`);
  return out;
}

// Validates and normalises a study area sent by the renderer.
function checkStudyArea(sa) {
  if (!sa || !sa.geometry) throw new Error('No study area');
  const g = aoi.orient(sa.geometry);
  const v = aoi.validate(g);
  if (!v.ok) throw new Error(v.errors[0]);
  return { kind: aoi.isRectangle(g) ? 'rectangle' : (sa.kind === 'imported' ? 'imported' : 'polygon'), geometry: g, source: sa.source || 'drawn', name: sa.name || '', mask: sa.mask !== false, updated: new Date().toISOString() };
}

// ---------------- protocol ----------------
function registerProtocol() {
  protocol.handle('argus', async req => {
    const u = new URL(req.url);
    // argus://app/...        app files
    // argus://app/data/...   project data (same origin, so canvases stay untainted for video export)
    let base, rel;
    const pn = decodeURIComponent(u.pathname);
    if (u.host !== 'app') return new Response('not found', { status: 404 });
    if (pn.startsWith('/data/')) {
      // argus://app/data/<project id>/<path inside the project folder>; the project may live in another folder.
      const m = /^\/data\/([^/]+)(\/.*)?$/.exec(pn);
      if (!m || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(m[1]) || m[1].includes('..')) return new Response('forbidden', { status: 403 });
      base = P.dir(m[1]); rel = m[2] || '/';
    } else { base = __dirname; rel = pn; }
    const root = path.normalize(base);
    const file = path.normalize(path.join(root, rel));
    // The file must be inside the base folder (not a sibling folder whose name starts the same way).
    if (file !== root && !file.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) return new Response('forbidden', { status: 403 });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('not found', { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    if (base !== __dirname) headers.set('Cache-Control', 'no-cache');
    return new Response(res.body, { status: 200, headers });
  });
}

// ---------------- CLI modes (tools / tests) ----------------
async function runCli() {
  const re = flag('reanalyse');
  if (re) {
    const p = P.load(re);
    const grid = geo.gridFor(p.bbox, p.zoom);
    const base = await capture.ensureBase(p, grid);
    for (const f of P.frames(re)) {
      const meta = P.frame(re, f.date, f.hhmm);
      const r = capture.analyseFrameFiles(p, P.framePath(re, f.date, f.hhmm), base, meta);
      let m = null;
      try { m = ctxm.matchStoredFrame(p, f.date, f.hhmm); } catch (e) { console.log('match failed', e.message); }
      console.log(f.key, 'spots', r.frame.spots.length, 'ci', r.frame.stats.ci, 'slow', r.frame.stats.slowShare, m ? 'congKm ' + m.linkSummary.congKm : '');
    }
    return true;
  }
  const fc = flag('fetch-context');
  if (fc) {
    const p = P.load(fc);
    try {
      if (!flag('skip-osm')) await require('./src/osm').fetchContext(p, s => console.log('osm:', s));
      if (!flag('skip-lc')) await require('./src/landcover').fetchLandcover(p, s => console.log('lc:', s));
      for (const f of P.frames(fc)) { const fr = ctxm.matchStoredFrame(p, f.date, f.hhmm); console.log('matched', f.key, fr && JSON.stringify(fr.linkSummary)); }
    } catch (e) { console.log('ERROR', e.stack); }
    return true;
  }
  const headless = flag('argus-capture');
  if (headless) {
    let armed = false;
    const sched = new capture.Scheduler(id => P.load(id), s => {
      if (s.captured) console.log('captured', s.captured.date, s.captured.hhmm);
      if (s.error) console.log('error', s.error);
      // Exit once the schedule has no slot left (after start-up, not on the initial stop()).
      if (armed && !s.running && !s.next && !s.retryPending) { console.log('Schedule finished; exiting.'); setTimeout(() => app.exit(0), 500); }
    });
    sched.onCaptured = async (project, r) => { try { ctxm.matchStoredFrame(project, r.frame.date, r.frame.hhmm); } catch (e) { console.log('match failed', e.message); } };
    sched.start(headless);
    armed = true;
    if (!sched.status().next) { console.log('Nothing left to capture in this schedule.'); setTimeout(() => app.exit(0), 500); return 'stay'; }
    if (flag('now')) sched.runOnce(new Date());
    console.log('Headless capture for', headless, 'next', sched.status().next);
    return 'stay';
  }
  return false;
}

// ---------------- boot ----------------
process.on('uncaughtException', e => { logger.error('Uncaught exception', e); });
process.on('unhandledRejection', e => { logger.error('Unhandled rejection', e); });

const cliMode = ['reanalyse', 'fetch-context', 'argus-capture'].some(f => flag(f));
if (!cliMode && !app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(async () => {
    logger.init(app.getPath('logs'), { echo: !!process.env.ARGUS_LOG_STDOUT });
    loadSettings();
    P.setRoot(settings.projectsRoot);
    P.setExternal(settings.externalProjects);
    migrateKeys();
    capture.setKeys({ tomtom: getKey('tomtom') });
    const mem = applyMemoryProfile();
    geocode.configure(settings.geocoder, app.getPath('userData'));
    const sys = platform.describe();
    logger.info(`Replicity Argus ${VERSION} starting on ${sys.os} (${sys.arch}, ${sys.session || process.platform}${sys.appImage ? ', AppImage' : ''}${sys.sandboxDisabled ? ', sandbox off' : ''}); Electron ${sys.versions.electron}; ${mem.totalGiB} GiB RAM${mem.low ? ' (low-memory mode)' : ''}; projects in ${settings.projectsRoot}`);
    const cli = await runCli();
    if (cli === true) { app.quit(); return; }
    if (cli === 'stay') return;
    registerProtocol();
    registerIpc();
    // OpenStreetMap's tile policy asks clients to identify the application.
    require('electron').session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://tile.openstreetmap.org/*'] }, (d, cb) => {
      d.requestHeaders['User-Agent'] = `ReplicityArgus/${VERSION} (desktop traffic analytics; Electron)`;
      cb({ requestHeaders: d.requestHeaders });
    });
    app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') logger.warn(`Child process gone: ${d.type} ${d.reason}`); });
    createWindow();
    try {
      tray = new Tray(nativeImage.createFromPath(platform.trayIcon()));
      tray.on('click', showWindow);
      updateTray();
    } catch (e) { tray = null; logger.warn('No tray icon available', e); }
    // Resume a schedule that was running when Argus last closed (e.g. after a restart or a crash).
    if (!flag('no-resume')) {
      const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const p = P.list().find(x => x.schedule && x.schedule.enabled && (!x.schedule.toDate || x.schedule.toDate >= today));
      if (p) { try { startCapture(p.id); P.log(p.id, 'Capture resumed on start-up.'); logger.info(`Resumed capture for ${p.id}`); } catch (e) { P.log(p.id, 'Could not resume capture: ' + e.message); } }
    }
    if (flag('drive')) require('./src/driver').run(win, flag('drive'));
  });
  app.on('before-quit', () => { quitting = true; ctxJobs.cancelAll(); for (const j of prepJobs.values()) j.ctl.abort(); analytics.stop(); });
  app.on('window-all-closed', () => { if (!scheduler.status().running || quitting) app.quit(); });
}
