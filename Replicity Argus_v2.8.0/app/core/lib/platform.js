'use strict';
// Platform integration: where files live, which video encoder to use, how secrets are protected and
// how much memory to spend. Everything that differs between Windows, Linux and macOS is decided here.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const isWin = process.platform === 'win32';
const isLinux = process.platform === 'linux';
const isMac = process.platform === 'darwin';
const APP_DIR = path.join(__dirname, '..', '..');

let electron = null;
function E() { if (!electron) electron = require('electron'); return electron; }

// ---------- folders ----------
function getPath(name, fallback) { try { return E().app.getPath(name); } catch { return fallback; } }
function documentsDir() { return getPath('documents', path.join(os.homedir(), 'Documents')); }
function videosDir() { return getPath('videos', documentsDir()); }
// v0.1 always used <home>/Documents/Replicity Argus/Projects. Keep using it when it exists so no
// existing study disappears; otherwise follow the OS documents folder (XDG_DOCUMENTS_DIR on Linux,
// known-folder redirection such as OneDrive on Windows).
function defaultProjectsRoot() {
  const legacy = path.join(os.homedir(), 'Documents', 'Replicity Argus', 'Projects');
  if (fs.existsSync(legacy)) return legacy;
  return path.join(documentsDir(), 'Replicity Argus', 'Projects');
}

// ---------- icons ----------
// Windows windows and shortcuts use the .ico; Linux and macOS need PNG (nativeImage cannot read .ico there).
function appIcon() { return path.join(APP_DIR, 'assets', isWin ? 'icon.ico' : 'icon.png'); }
function trayIcon() { return path.join(APP_DIR, 'assets', 'tray.png'); }

// ---------- ffmpeg (MP4 export) ----------
const FF_NAME = isWin ? 'ffmpeg.exe' : 'ffmpeg';
const PLATFORM_DIR = isWin ? 'win' : isMac ? 'mac' : 'linux';
function isExecutable(p) {
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return false;
    if (!isWin) fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch { return false; }
}
// Search order: Settings → ARGUS_FFMPEG → bundled with the app → PATH → well-known install locations.
function ffmpegCandidates(custom) {
  const c = [];
  if (custom) c.push({ path: custom, source: 'Settings' });
  if (process.env.ARGUS_FFMPEG) c.push({ path: process.env.ARGUS_FFMPEG, source: 'ARGUS_FFMPEG' });
  if (process.resourcesPath) c.push({ path: path.join(process.resourcesPath, 'bin', FF_NAME), source: 'bundled' });
  c.push({ path: path.join(APP_DIR, '..', 'build', 'bin', PLATFORM_DIR, FF_NAME), source: 'bundled (development)' });
  c.push({ path: path.join(APP_DIR, '..', 'bin', FF_NAME), source: 'bundled' }); // v0.1 folder layout
  for (const dir of (process.env.PATH || '').split(path.delimiter)) if (dir) c.push({ path: path.join(dir, FF_NAME), source: 'system PATH' });
  if (isLinux) for (const p of ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/snap/bin/ffmpeg', '/var/lib/flatpak/exports/bin/ffmpeg']) c.push({ path: p, source: 'system' });
  if (isMac) for (const p of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']) c.push({ path: p, source: 'system' });
  if (isWin) {
    const pf = process.env.ProgramFiles || 'C:\\Program Files', la = process.env.LOCALAPPDATA || '';
    for (const p of ['C:\\ffmpeg\\bin\\ffmpeg.exe', path.join(pf, 'ffmpeg', 'bin', 'ffmpeg.exe'), la && path.join(la, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe')]) if (p) c.push({ path: p, source: 'system' });
  }
  return c;
}
// H.264 encoders in order of preference; mpeg4 (MPEG-4 Part 2) is the universal fallback.
const ENCODERS = ['libx264', 'libopenh264', 'h264_mf', 'h264_videotoolbox', 'mpeg4'];
const probeCache = new Map();
function probeFfmpeg(p) {
  let st;
  try { st = fs.statSync(p); } catch { return { ok: false, path: p, error: 'not found' }; }
  const key = p + '|' + st.mtimeMs + '|' + st.size;
  if (probeCache.has(key)) return probeCache.get(key);
  const run = args => spawnSync(p, ['-hide_banner', ...args], { timeout: 8000, windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  let res;
  const v = run(['-version']);
  if (v.error || v.status !== 0) res = { ok: false, path: p, error: v.error ? (v.error.code === 'ENOEXEC' || v.error.code === 'EACCES' ? 'cannot run on this system' : v.error.message) : `exited with ${v.status}` };
  else {
    const version = ((v.stdout || '').split('\n')[0] || '').replace(/^ffmpeg version\s*/, '').split(' ')[0];
    const enc = run(['-encoders']);
    const list = new Set();
    for (const line of (enc.stdout || '').split('\n')) { const m = line.match(/^\s*V[.A-Z]{5}\s+(\S+)/); if (m) list.add(m[1]); }
    const encoder = ENCODERS.find(e => list.has(e)) || null;
    res = encoder ? { ok: true, path: p, version, encoder, encoders: [...list].filter(e => ENCODERS.includes(e)) } : { ok: false, path: p, version, error: 'no usable H.264 or MPEG-4 encoder in this ffmpeg build' };
  }
  probeCache.set(key, res);
  return res;
}
function findFfmpeg(custom) {
  const tried = [];
  const seen = new Set();
  for (const c of ffmpegCandidates(custom)) {
    const p = path.resolve(c.path);
    if (seen.has(p)) continue;
    seen.add(p);
    if (!isExecutable(p)) continue;
    const r = probeFfmpeg(p);
    if (r.ok) return Object.assign({ source: c.source }, r);
    tried.push(`${p}: ${r.error}`);
    if (c.source === 'Settings') return Object.assign({ source: c.source }, r); // an explicit choice that fails is reported, not skipped
  }
  return { ok: false, error: 'ffmpeg not found', tried };
}
// Encoder arguments. Colour handling matches v0.1: JPEG frames are full range, converted to TV range.
function encoderArgs(encoder, opts = {}) {
  const lowPower = !!opts.lowPower;
  const threads = Math.max(1, Math.min(os.cpus().length - 1, 8));
  const common = ['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2,scale=in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv'];
  switch (encoder) {
    case 'libx264': return [...common, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', lowPower ? 'faster' : 'medium', '-crf', '20', '-threads', String(threads)];
    case 'libopenh264': return [...common, '-c:v', 'libopenh264', '-pix_fmt', 'yuv420p', '-b:v', '8M'];
    case 'h264_mf': return [...common, '-c:v', 'h264_mf', '-pix_fmt', 'yuv420p', '-b:v', '8M'];
    case 'h264_videotoolbox': return [...common, '-c:v', 'h264_videotoolbox', '-pix_fmt', 'yuv420p', '-b:v', '8M'];
    default: return [...common, '-c:v', 'mpeg4', '-pix_fmt', 'yuv420p', '-q:v', '3', '-tag:v', 'mp4v', '-threads', String(threads)];
  }
}

// ---------- secrets ----------
function keyStorageInfo() {
  const { safeStorage } = E();
  let available = false, backend = null;
  try { available = safeStorage.isEncryptionAvailable(); } catch { available = false; }
  if (isLinux) { try { backend = safeStorage.getSelectedStorageBackend(); } catch { backend = 'unknown'; } }
  const weak = !available || (isLinux && (backend === 'basic_text' || backend === 'unknown'));
  let label;
  if (isWin) label = 'Windows Data Protection (DPAPI), tied to your Windows account';
  else if (isMac) label = 'the macOS Keychain';
  else if (backend === 'gnome_libsecret') label = 'the system keyring (GNOME Keyring / Secret Service)';
  else if (/^kwallet/.test(backend || '')) label = 'KDE Wallet';
  else label = 'no system keyring: keys are only obfuscated';
  return { available, backend, weak, label, envOverride: ['ARGUS_ANTHROPIC_API_KEY', 'ARGUS_GEMINI_API_KEY', 'ARGUS_TOMTOM_API_KEY'] };
}

// ---------- memory ----------
// Machines with 8 GB (which report about 7.6 GiB) get smaller caches; "on"/"off" force the mode.
function memoryProfile(setting) {
  const totalGiB = os.totalmem() / 2 ** 30;
  const low = setting === 'on' || (setting !== 'off' && totalGiB < 10);
  return {
    totalGiB: +totalGiB.toFixed(1), cpus: os.cpus().length, low,
    renderCacheEntries: low ? 2 : 4,        // full-resolution decoded images kept for spot crops
    maskCacheBytes: (low ? 96 : 320) * 2 ** 20, // decoded masks for "this area through the day"
    baseIdleMs: (low ? 4 : 30) * 60000,     // free the decoded base map after this much idle time
    renderIdleMs: (low ? 1 : 5) * 60000,
  };
}

// ---------- disk ----------
function freeBytes(dir) {
  try {
    let d = dir;
    while (d && !fs.existsSync(d)) d = path.dirname(d);
    const s = fs.statfsSync(d);
    return s.bavail * s.bsize;
  } catch { return null; }
}

// ---------- misc ----------
function notify(title, body) {
  try {
    const { Notification } = E();
    if (Notification && Notification.isSupported()) new Notification({ title, body, icon: isWin ? undefined : appIcon(), silent: false }).show();
  } catch { /* notifications are best effort */ }
}
function describe() {
  const mem = memoryProfile();
  let distro = '';
  if (isLinux) { try { distro = (fs.readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME="?([^"\n]+)/m) || [])[1] || ''; } catch { /* ignore */ } }
  return {
    platform: process.platform, arch: process.arch, os: isLinux ? distro || `Linux ${os.release()}` : `${os.type()} ${os.release()}`,
    session: isLinux ? (process.env.XDG_SESSION_TYPE || (process.env.WAYLAND_DISPLAY ? 'wayland' : process.env.DISPLAY ? 'x11' : 'unknown')) : null,
    appImage: !!process.env.APPIMAGE, sandboxDisabled: process.argv.includes('--no-sandbox'),
    memoryGiB: mem.totalGiB, cpus: mem.cpus, versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
  };
}

module.exports = {
  isWin, isLinux, isMac, documentsDir, videosDir, defaultProjectsRoot, appIcon, trayIcon,
  ffmpegCandidates, findFfmpeg, probeFfmpeg, encoderArgs, keyStorageInfo, memoryProfile, freeBytes, notify, describe,
};
