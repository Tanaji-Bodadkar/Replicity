'use strict';
/* The window, the tray icon, messages for the user, and the dialogs for files. Knows nothing about modules: a module that
   works in the background says so with setBackground(). */
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, Tray, Menu, nativeImage, dialog, shell, powerSaveBlocker } = require('electron');
const platform = require('../lib/platform');
const logger = require('../lib/logger');

let o = { closeToTray: () => true, test: false, maximize: true };
let win = null, tray = null, psbId = null, quitting = false, hinted = false;
// Work that goes on without the window: { count, awake, tip, items: [{ label, menu: [{ label, click }] }] }.
let background = { count: 0, awake: false, tip: '', items: [], idle: 'No capture is active' };
const init = opts => { o = Object.assign(o, opts); };
function send(ch, payload) { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); }

// Messages for the window; those from before it listens (start-up) are kept until it does.
let listening = false;
const early = [];
function notice(kind, message, extra) { const n = Object.assign({ kind, message }, extra || {}); if (listening) send('app:notice', n); else early.push(n); }
function listen() { listening = true; for (const n of early.splice(0)) send('app:notice', n); return true; }
// In the window when it is on screen, else as a notification of the computer.
const visible = () => !!(win && win.isVisible());

function create() {
  const bg = process.env.ARGUS_BG === '1';
  win = new BrowserWindow({
    width: 1680, height: 1000, minWidth: 1024, minHeight: 640, show: false,
    x: bg ? -4000 : undefined, y: bg ? 40 : undefined,
    backgroundColor: '#F3F5F8', title: 'Replicity Argus',
    icon: platform.appIcon(), autoHideMenuBar: true,
    // Background throttling saves CPU while the window is hidden in the tray; captures run in this
    // (main) process and are not affected. Automated tests keep the renderer fully active.
    webPreferences: { preload: path.join(__dirname, '..', '..', 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: !(bg || o.test), spellcheck: false },
  });
  win.setMenuBarVisibility(false);
  win.once('ready-to-show', () => { if (bg) win.showInactive(); else { win.show(); if (o.maximize) win.maximize(); } });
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
    if (quitting || !background.count || !o.closeToTray()) return;
    e.preventDefault();
    win.hide();
    const title = 'Replicity Argus is still capturing';
    const body = tray ? 'Capture continues in the background. Use the tray icon to open or stop it.' : 'Capture continues in the background. Open Replicity Argus again from the applications menu to see it.';
    if (tray && tray.displayBalloon && platform.isWin) tray.displayBalloon({ title, content: body, iconType: 'info' });
    else if (!hinted) platform.notify(title, body);
    hinted = true;
  });
  win.on('closed', () => { win = null; });
  return win;
}
function show() { if (!win) create(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }

function createTray() {
  try { tray = new Tray(nativeImage.createFromPath(platform.trayIcon())); tray.on('click', show); drawTray(); } catch (e) { tray = null; logger.warn('No tray icon available', e); }
}
function drawTray() {
  if (!tray) return;
  const safe = fn => () => { try { fn(); } catch (e) { platform.notify('Replicity Argus', e.message); } }, items = background.items || [];
  tray.setToolTip(background.tip ? `Replicity Argus - ${background.tip}` : 'Replicity Argus');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Replicity Argus', click: show },
    { type: 'separator' },
    ...(items.length ? items.slice(0, 8).map(i => ({ label: i.label, submenu: i.menu.map(x => ({ label: x.label, click: safe(x.click) })) })) : [{ label: background.idle || 'No capture is active', enabled: false }]),
    ...(items.length > 8 ? [{ label: `${items.length - 8} more in Argus`, click: show }] : []),
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}
// The computer stays awake while the background work asks for it.
function setBackground(b) {
  background = Object.assign({ count: 0, awake: false, tip: '', items: [] }, b);
  drawTray();
  if (background.awake && psbId == null) psbId = powerSaveBlocker.start('prevent-app-suspension');
  else if (!background.awake && psbId != null) { powerSaveBlocker.stop(psbId); psbId = null; }
}

// ---------- files (dialogs are bypassed in automated tests) ----------
// ARGUS_SAVE_DIR: save there without a dialog.
async function saveTarget(name, filters, folder) {
  if (process.env.ARGUS_SAVE_DIR) { fs.mkdirSync(process.env.ARGUS_SAVE_DIR, { recursive: true }); return path.join(process.env.ARGUS_SAVE_DIR, path.isAbsolute(name) ? path.basename(name) : name); }
  if (folder) {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for the export', defaultPath: platform.documentsDir(), properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : path.join(r.filePaths[0], name);
  }
  const r = await dialog.showSaveDialog(win, { defaultPath: path.isAbsolute(name) ? name : path.join(platform.documentsDir(), name), filters: filters || [{ name: 'All files', extensions: ['*'] }] });
  return r.canceled ? null : r.filePath;
}
// One file (or folder) chosen by the user, or null. env: the variable that names it in automated tests.
async function openTarget({ title, filters, folder, env }) {
  if (env && process.env[env]) return process.env[env];
  const r = await dialog.showOpenDialog(win, { title, properties: folder ? ['openDirectory'].concat(folder === 'new' ? ['createDirectory'] : []) : ['openFile'], filters });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
}
// A document printed to PDF in a hidden window (no scripts, no preload, no navigation).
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
module.exports = { init, create, show, createTray, setBackground, send, notice, listen, visible, saveTarget, openTarget, htmlToPdf, get: () => win, busy: () => background.count > 0, quit: () => { quitting = true; }, quitting: () => quitting };
