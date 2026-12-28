'use strict';
/* Replicity | Argus - start of the main process (Windows, Linux and macOS): command line, settings, modules, window.
   What Argus can do is in the modules (app/modules/); this folder only starts them and keeps their faults apart. */
const path = require('path');
const { app, protocol, net, dialog, ipcMain, powerMonitor, session } = require('electron');
const { pathToFileURL } = require('url');
const fs = require('fs');
const platform = require('../lib/platform');
const logger = require('../lib/logger');
const P = require('../lib/projects');
const J = require('../lib/jsonfile');
const aoi = require('../lib/aoi');
const masks = require('../lib/masks');
const analytics = require('../lib/analytics');
const settings = require('./settings');
const windows = require('./window');
const { Modules, command } = require('./modules');

const APP = path.join(__dirname, '..', '..');
const VERSION = require('../../package.json').version;
const argv = process.argv.slice(1);
const flag = name => { const a = argv.find(s => s === '--' + name || s.startsWith('--' + name + '=')); return a ? (a.includes('=') ? a.slice(a.indexOf('=') + 1) : true) : null; };
const TEST_MODE = !!process.env.ARGUS_SAVE_DIR || !!flag('drive');

// Isolated settings folder (automated tests, portable use): --user-data=<folder>.
if (flag('user-data')) app.setPath('userData', path.resolve(String(flag('user-data'))));
// Dates and times in native inputs follow the UI locale: en-GB gives DD/MM/YYYY and 24-hour time on every OS.
// Values stay ISO 8601 (YYYY-MM-DD, HH:MM) internally.
app.commandLine.appendSwitch('lang', 'en-GB');
protocol.registerSchemesAsPrivileged([{ scheme: 'argus', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
if (platform.isWin) app.setAppUserModelId('com.replicity.argus');
settings.graphics();
process.on('uncaughtException', e => { logger.error('Uncaught exception', e); });
process.on('unhandledRejection', e => { logger.error('Unhandled rejection', e); });

// ---------- modules ----------
// What the analytics worker must know of a project: folder, extent, boundary and what modules add (wards). Null as long as
// the road network has not been downloaded.
function scope(id) {
  const p = P.need(id);
  if (!fs.existsSync(path.join(P.dir(id), 'context', 'network.json'))) return null;
  const sa = aoi.studyAreaOf(p);
  return Object.assign({ pdir: P.dir(id), project: { id: p.id, bbox: p.bbox, studyArea: p.studyArea || null }, wards: null, masked: !!(sa && sa.mask) }, modules.gather('scope', id));
}
// The memory limits changed (start, settings).
function tellMemory() { const m = memory(); masks.setMemoryProfile(m); modules.tell('memory', m); return m; }
const core = (() => { const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'commands.json'), 'utf8')); return { commands: Object.entries(c.commands).map(([s, ch]) => command(s, ch)), events: c.events }; })();
const memory = () => platform.memoryProfile(settings.all().lowMemory);
const modules = new Modules({
  ipcMain, logger, projects: P,
  // What every module gets beside its own functions (core/main/modules.js, context()).
  api: {
    version: VERSION, testMode: TEST_MODE, settings: settings.all, setting: settings.define, getKey: settings.getKey, onKey: settings.onKey, memory,
    send: windows.send, notice: windows.notice, notify: platform.notify, window: windows.get, windowVisible: windows.visible, setBackground: windows.setBackground,
    saveTarget: windows.saveTarget, openTarget: windows.openTarget, htmlToPdf: windows.htmlToPdf, analytics, scope, flag, userData: () => app.getPath('userData'), exit: code => app.exit(code),
    checkStudyArea: sa => require('./projects').checkStudyArea(sa),
  },
});
const cliFlags = modules.list.flatMap(m => m.manifest.cli), cliMode = cliFlags.some(f => flag(f));

// ---------- argus://app/... (program files) and argus://app/data/<project>/... (project files) ----------
// One origin for both, so that canvases stay untainted for the video export.
function registerProtocol() {
  protocol.handle('argus', async req => {
    const u = new URL(req.url);
    let base, rel;
    const pn = decodeURIComponent(u.pathname);
    if (u.host !== 'app') return new Response('not found', { status: 404 });
    if (pn.startsWith('/data/')) {
      // argus://app/data/<project id>/<path inside the project folder>; the project may live in another folder.
      const m = /^\/data\/([^/]+)(\/.*)?$/.exec(pn);
      if (!m || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(m[1]) || m[1].includes('..')) return new Response('forbidden', { status: 403 });
      base = P.dir(m[1]); rel = m[2] || '/';
    } else { base = APP; rel = pn; }
    const root = path.normalize(base);
    const file = path.normalize(path.join(root, rel));
    // The file must be inside the base folder (not a sibling folder whose name starts the same way).
    if (file !== root && !file.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) return new Response('forbidden', { status: 403 });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('not found', { status: 404 });
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    if (base !== APP) headers.set('Cache-Control', 'no-cache');
    return new Response(res.body, { status: 200, headers });
  });
}

async function start() {
  logger.init(app.getPath('logs'), { echo: !!process.env.ARGUS_LOG_STDOUT });
  J.onBroken = x => { logger.error(`Unreadable file: ${x.message} (${x.file})`); windows.notice('err', x.project ? `Project ${x.project}: ${x.message}` : x.message, { sticky: true }); };
  settings.load(flag('projects-root') ? { projectsRoot: flag('projects-root') } : {});
  const st = settings.all();
  windows.init({ closeToTray: () => st.closeToTray, test: TEST_MODE, maximize: !flag('no-maximize') });
  // A drive that is not connected: the window opens all the same, the start screen says so, and the folder is looked for.
  try { P.setRoot(st.projectsRoot, !!flag('projects-root') || st.projectsRoot === platform.defaultProjectsRoot()); } catch (e) { logger.error('The projects folder cannot be reached', e); }
  P.setExternal(st.externalProjects);
  const sys = platform.describe(), mem = memory();
  logger.info(`Replicity Argus ${VERSION} starting on ${sys.os} (${sys.arch}, ${sys.session || process.platform}${sys.appImage ? ', AppImage' : ''}${sys.sandboxDisabled ? ', sandbox off' : ''}); Electron ${sys.versions.electron}; ${mem.totalGiB} GiB RAM${mem.low ? ' (low-memory mode)' : ''}; projects in ${st.projectsRoot}`);

  const handlers = new Map(), handle = (ch, fn) => handlers.set(ch, fn);
  require('./projects').register({
    handle, handleFrames: (ch, fn) => handle(ch, async (id, ...args) => { await P.warm(id); return fn(id, ...args); }),
    modules, version: VERSION, testMode: TEST_MODE, onMemory: tellMemory,
  });
  for (const [ch, fn] of handlers) {
    ipcMain.handle(ch, async (_e, ...args) => {
      try { return { ok: true, data: await fn(...args) }; } catch (err) { logger.warn(`IPC ${ch} failed: ${err && err.message}`); return { ok: false, error: (err && err.message) || String(err) }; }
    });
  }
  ipcMain.on('app:bridge', e => { e.returnValue = modules.bridge(core); });
  modules.load();
  settings.migrateKeys();
  tellMemory();
  const off = modules.list.filter(m => m.state !== 'on');
  if (off.length) windows.notice('err', off.length === 1 ? `The part "${off[0].manifest.name}" of Argus is not working: ${off[0].error}. Everything else can be used. Settings → Parts of the program shows the details.`
    : `${off.length} parts of Argus are not working: ${off.map(m => m.manifest.name).join(', ')}. Everything else can be used. Settings → Parts of the program shows the details.`, { sticky: true });

  // Command-line modes (tools, tests): run without a window.
  for (const f of cliFlags) if (flag(f)) {
    const mode = modules.cliModes.get(f);
    if (!mode) { console.log(modules.message(modules.list.find(m => m.manifest.cli.includes(f)).id)); app.exit(1); return; }
    if (await mode.run(flag(f)) !== 'stay') app.quit();
    return;
  }

  registerProtocol();
  // OpenStreetMap's tile policy asks clients to identify the application.
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://tile.openstreetmap.org/*'] }, (d, cb) => {
    d.requestHeaders['User-Agent'] = `ReplicityArgus/${VERSION} (desktop traffic analytics; Electron)`;
    cb({ requestHeaders: d.requestHeaders });
  });
  // Up to 2.6.0 tile addresses with an API key were kept in the web cache. It is emptied once; it holds only map tiles.
  if (!st.webCacheCleared) session.defaultSession.clearCache().then(() => { st.webCacheCleared = true; settings.save(); }).catch(e => logger.warn('The web cache could not be emptied', e));
  app.on('child-process-gone', (_e, d) => { if (d.reason !== 'clean-exit') logger.warn(`Child process gone: ${d.type} ${d.reason}`); });
  windows.create();
  windows.createTray();
  modules.tell('start');
  powerMonitor.on('resume', () => modules.tell('resume'));
  if (flag('drive')) require('./driver').run(windows.get(), flag('drive'));
}

/* Argus runs once: a second start brings the window of the first one to the front. When another version is running, that has to
   be said, or its window is taken for the one of this version. */
if (!cliMode && !app.requestSingleInstanceLock()) {
  const other = logger.lastStart(app.getPath('logs'));
  if (!other || other === VERSION) app.quit();
  else app.whenReady().then(() => {
    const what = `Replicity Argus ${other} is still running`, how = `Its window was brought to the front. To use version ${VERSION}, quit version ${other} first: right-click its icon in the system tray and choose Quit (without a tray icon: pause its captures and close its window). Then start Argus again. Projects, settings and captures go on in the new version.`;
    console.log(`${what}. ${how}`);
    if (!TEST_MODE) dialog.showMessageBoxSync({ type: 'info', title: 'Replicity Argus', message: what, detail: how, buttons: ['OK'] });
    app.quit();
  });
} else {
  app.on('second-instance', () => windows.show());
  app.whenReady().then(start).catch(e => {
    // Never a program that runs without a window and without a word (settings that cannot be read, for example).
    logger.error('Argus could not start', e);
    console.error(`Argus could not start: ${e.message}`);
    if (!TEST_MODE && !cliMode) dialog.showErrorBox('Replicity Argus could not start', `${e.message}\n\nMore details are in the log file:\n${logger.file() || logger.dir() || ''}`);
    app.exit(1);
  });
  app.on('before-quit', () => { windows.quit(); modules.tell('quit'); analytics.stop(); });
  app.on('window-all-closed', () => { if (!windows.busy() || windows.quitting()) app.quit(); });
}
