'use strict';
// Shared by setup.js, launch.js and run-electron.js: folders, the argus.env file and the Linux sandbox check.
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const isWin = process.platform === 'win32';
const APP_NAME = 'Replicity Argus'; // productName in app/package.json: Electron names its settings folder after it

// Same folder as app.getPath('userData') in the application.
function userDataDir() {
  if (isWin) return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), APP_NAME);
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', APP_NAME);
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), APP_NAME);
}
const envFile = () => path.join(userDataDir(), 'argus.env');

// KEY=VALUE lines. Variables that are already set win, so a terminal can always override the file.
const ALLOWED = /^(ARGUS_[A-Z0-9_]+|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|ELECTRON_MIRROR)$/;
function parseEnv(text) {
  const out = {};
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(raw);
    if (!m || !ALLOWED.test(m[1])) continue;
    const v = m[2].replace(/^(["'])(.*)\1$/, '$2');
    if (v) out[m[1]] = v;
  }
  return out;
}
function loadEnvFile(env = process.env, file = envFile()) {
  let vars = {};
  try { vars = parseEnv(fs.readFileSync(file, 'utf8')); } catch { return []; }
  const used = [];
  for (const [k, v] of Object.entries(vars)) if (env[k] == null || env[k] === '') { env[k] = v; used.push(k); }
  return used;
}

// Electron binary for this operating system, or null (not installed, or installed on another system).
function electronBinary() {
  const dist = path.join(ROOT, 'node_modules', 'electron', 'dist');
  const p = path.join(dist, isWin ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron');
  return fs.existsSync(p) ? p : null;
}

// Linux note: Chromium's sandbox needs either a SUID-root chrome-sandbox helper or unprivileged user
// namespaces. Ubuntu 23.10+ (including 24.04) restricts unprivileged user namespaces through AppArmor
// (kernel.apparmor_restrict_unprivileged_userns=1), and the chrome-sandbox inside node_modules is not
// SUID root, so Electron aborts at start-up; it also refuses to run as root with the sandbox on.
// Force a mode with ARGUS_SANDBOX=1 (keep the sandbox) or ARGUS_NO_SANDBOX=1.
function linuxSandboxUsable(binary) {
  if (process.env.ARGUS_SANDBOX === '1') return true;
  if (process.env.ARGUS_NO_SANDBOX === '1') return false;
  if (process.getuid && process.getuid() === 0) return false;
  try {
    const st = fs.statSync(path.join(path.dirname(binary), 'chrome-sandbox'));
    if (st.uid === 0 && (st.mode & 0o4000)) return true; // SUID-root helper: the setuid sandbox works
  } catch { /* no helper */ }
  const read = f => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return null; } };
  if (read('/proc/sys/kernel/apparmor_restrict_unprivileged_userns') === '1') return false;
  if (read('/proc/sys/kernel/unprivileged_userns_clone') === '0') return false;
  if (read('/proc/sys/user/max_user_namespaces') === '0') return false;
  return true;
}

module.exports = { ROOT, APP_NAME, isWin, userDataDir, envFile, parseEnv, loadEnvFile, electronBinary, linuxSandboxUsable };
