#!/usr/bin/env node
'use strict';
// Sets ARGUS up on this computer. Started by setup.sh (Linux) and setup.bat / setup.ps1 (Windows), which first
// make sure that Node.js is there. Safe to run again at any time: it repairs and updates what is needed.
//   --yes           answer yes to every question (system packages, ffmpeg)
//   --no-shortcut   no menu or desktop shortcut
//   --dev           also install the build tools (electron-builder)
//   --force         install the components again even when they look complete
//   --uninstall     remove the shortcuts and installed components; projects and settings stay
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const E = require('./lib/env');

const { ROOT, isWin } = E;
const isLinux = process.platform === 'linux';
const has = f => process.argv.includes(f);
const YES = has('--yes') || has('-y'), DEV = has('--dev');
const STATE = path.join(ROOT, 'node_modules', '.argus-setup.json');
const VERSION = require('../app/package.json').version;
const SETUP = isWin ? 'setup.bat' : './setup.sh', START = isWin ? 'start-argus.bat' : './start-argus.sh';

const step = s => console.log(`\n== ${s}`);
const ok = s => console.log(`   OK    ${s}`);
const info = s => console.log(`         ${s}`);
const warnings = [];
const warn = s => { warnings.push(s); console.log(`   NOTE  ${s}`); };
function fail(msg, ...help) {
  console.error(`\n   ERROR ${msg}`);
  for (const h of help) console.error(`         ${h}`);
  process.exit(1);
}
function ask(q) {
  if (YES) return Promise.resolve(true);
  if (!process.stdin.isTTY) return Promise.resolve(false);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(r => rl.question(`   ${q} [Y/n] `, a => { rl.close(); r(/^\s*(y|yes)?\s*$/i.test(a)); }));
}
const onPath = cmd => (process.env.PATH || '').split(path.delimiter).some(d => { try { fs.accessSync(path.join(d, cmd), fs.constants.X_OK); return true; } catch { return false; } });

// ------------------------------------------------------------------ checks
function checkSystem() {
  step('Checking this computer');
  if (!isWin && !isLinux) fail(`This setup supports Windows and Linux, not ${process.platform}.`);
  if (!['x64', 'arm64'].includes(process.arch)) fail(`ARGUS needs a 64-bit system; this Node.js is ${process.arch}.`);
  if (isWin && +os.release().split('.')[0] < 10) fail('ARGUS needs Windows 10 or 11.');
  if (isLinux && !process.report.getReport().header.glibcVersionRuntime) fail('This Linux distribution does not use glibc (Alpine and similar). Electron does not run on it.');
  ok(`${isWin ? 'Windows' : 'Linux'} ${os.release()}, ${process.arch}, Node.js ${process.versions.node}`);

  const missing = require('./check-source').check();
  if (missing.length) {
    fail(`This copy of ARGUS is incomplete: ${missing.length} file(s) are missing.`, ...missing.slice(0, 8).map(m => m.file), ...(missing.length > 8 ? [`… and ${missing.length - 8} more`] : []),
      'Download the ZIP file again and extract all of it into a new folder.');
  }
  ok('Source files complete');

  const probe = path.join(ROOT, `.write-test-${process.pid}`);
  try { fs.writeFileSync(probe, ''); fs.unlinkSync(probe); } catch { fail(`This folder cannot be written to: ${ROOT}`, 'Move the ARGUS folder into your home folder, for example, and run setup there.'); }
  if (isWin && ROOT.length > 110) warn(`The path of this folder is long (${ROOT.length} characters). If the installation fails, move it to a short one such as C:\\ARGUS.`);
  if (isWin && /\\OneDrive/i.test(ROOT)) warn('This folder is inside OneDrive, which will upload several hundred MB of program files. A folder outside it is better.');
  try {
    const s = fs.statfsSync(ROOT), mb = Math.round(s.bavail * s.bsize / 2 ** 20);
    if (mb < 700 && !installed()) fail(`Only ${mb} MB free on this drive; setup needs about 700 MB.`);
  } catch { /* unknown free space: go on */ }
}

// ------------------------------------------------------------------ components (npm)
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
const fingerprint = () => [sha(path.join(ROOT, 'package-lock.json')), sha(path.join(ROOT, 'app', 'package-lock.json'))].join(':');
const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return null; } };
function installed() {
  const s = readState();
  return !!(s && s.fingerprint === fingerprint() && s.platform === process.platform && s.arch === process.arch && (!DEV || s.dev)
    && E.electronBinary() && fs.existsSync(path.join(ROOT, 'app', 'node_modules', '.package-lock.json')));
}
function npmCli() {
  const bin = path.dirname(process.execPath);
  return [process.env.npm_execpath, path.join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    '/usr/share/nodejs/npm/bin/npm-cli.js', '/usr/lib/node_modules/npm/bin/npm-cli.js'].find(p => p && /npm-cli\.js$/.test(p) && fs.existsSync(p));
}
function run(args, extra = {}) {
  const env = Object.assign({}, process.env, { PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH, npm_config_update_notifier: 'false' }, extra);
  if (env.HTTPS_PROXY || env.https_proxy) env.ELECTRON_GET_USE_PROXY = '1'; // npm uses the proxy by itself, the Electron download only when told to
  if (isWin) for (const k of Object.keys(env)) if (k !== 'PATH' && k.toUpperCase() === 'PATH') delete env[k]; // Windows: "Path" and "PATH" are the same variable
  return spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env }).status === 0;
}
function installComponents() {
  step('Installing components (Electron and libraries)');
  if (!has('--force') && installed()) { ok('Already installed and up to date'); return; }
  const cli = npmCli();
  if (!cli) fail('npm was not found next to Node.js.', `Unset ARGUS_USE_SYSTEM_NODE and run ${SETUP} again: it then uses its own copy of Node.js.`);
  info('About 120 MB is downloaded the first time. This can take several minutes.');
  try { fs.rmSync(STATE, { force: true }); } catch { /* replaced below */ }
  // Without bin links (symbolic links) the folder also works on drives that do not support them.
  const args = [cli, 'ci', '--no-audit', '--no-fund', '--loglevel=error', ...(DEV ? [] : ['--omit=dev', '--no-bin-links'])];
  const later = { ELECTRON_SKIP_BINARY_DOWNLOAD: '1' }; // Electron itself is fetched in the next step
  if (!run(args, later)) {
    info('The installation did not finish. Trying once more …');
    if (!run(args, later)) {
      fail('The components could not be installed.',
        'Check the internet connection (registry.npmjs.org must be reachable) and close ARGUS if it is open.',
        `Behind a proxy, set HTTPS_PROXY in ${E.envFile()}`, `Then run ${SETUP} again.`);
    }
  }
  if (!E.electronBinary() && run([path.join(ROOT, 'scripts', 'fetch-electron.js')])) run([path.join(ROOT, 'node_modules', 'electron', 'install.js')], { ELECTRON_SKIP_BINARY_DOWNLOAD: '' });
  if (!E.electronBinary()) {
    fail('The Electron program could not be downloaded or unpacked.', 'Check the internet connection (github.com must be reachable) and the antivirus program.',
      `Then run ${SETUP} again: the download continues where it stopped.`);
  }
  // npm can be configured to skip install scripts: do their work here.
  if (!run([path.join(ROOT, 'scripts', 'install-app-deps.js')], { npm_execpath: cli })) fail('The application libraries could not be installed.', `Run ${SETUP} again.`);
  ok('Components installed');
}

// ------------------------------------------------------------------ Linux system packages
const PACKAGES = {
  apt: { base: [['libgtk-3-0t64', 'libgtk-3-0'], ['libasound2t64', 'libasound2'], ['libcups2t64', 'libcups2'], ['libatspi2.0-0t64', 'libatspi2.0-0'], 'libnss3', 'libgbm1', 'libdrm2', 'libxkbcommon0', 'libnotify4', 'libsecret-1-0', 'xdg-utils'], ffmpeg: ['ffmpeg'], install: ['apt-get', 'install', '-y'] },
  dnf: { base: ['gtk3', 'nss', 'alsa-lib', 'cups-libs', 'at-spi2-core', 'at-spi2-atk', 'mesa-libgbm', 'libdrm', 'libxkbcommon', 'libnotify', 'libsecret', 'xdg-utils'], ffmpeg: ['ffmpeg-free'], install: ['dnf', 'install', '-y'] },
  yum: { base: ['gtk3', 'nss', 'alsa-lib', 'cups-libs', 'at-spi2-core', 'at-spi2-atk', 'mesa-libgbm', 'libdrm', 'libxkbcommon', 'libnotify', 'libsecret', 'xdg-utils'], ffmpeg: ['ffmpeg-free'], install: ['yum', 'install', '-y'] },
  zypper: { base: ['libgtk-3-0', 'mozilla-nss', 'libasound2', 'libcups2', 'libatspi0', 'libgbm1', 'libdrm2', 'libxkbcommon0', 'libnotify4', 'libsecret-1-0', 'xdg-utils'], ffmpeg: ['ffmpeg'], install: ['zypper', '--non-interactive', 'install'] },
  pacman: { base: ['gtk3', 'nss', 'alsa-lib', 'libcups', 'at-spi2-core', 'mesa', 'libdrm', 'libxkbcommon', 'libnotify', 'libsecret', 'xdg-utils'], ffmpeg: ['ffmpeg'], install: ['pacman', '-S', '--needed', '--noconfirm'] },
};
const TOOL = { apt: 'apt-get' };
const FAMILY = { debian: ['apt'], ubuntu: ['apt'], fedora: ['dnf', 'yum'], rhel: ['dnf', 'yum'], centos: ['dnf', 'yum'], suse: ['zypper'], opensuse: ['zypper'], arch: ['pacman'] };
function packageManager() {
  let ids = [];
  try {
    const t = fs.readFileSync('/etc/os-release', 'utf8');
    ids = ['ID', 'ID_LIKE'].flatMap(k => ((new RegExp(`^${k}=(.*)$`, 'm').exec(t) || [])[1] || '').replace(/["']/g, '').split(/\s+/));
  } catch { /* unknown distribution */ }
  return [...ids.flatMap(i => FAMILY[i.replace(/-.*$/, '')] || []), ...Object.keys(PACKAGES)].find(k => onPath(TOOL[k] || k)) || null;
}
function aptName(n) {
  if (!Array.isArray(n)) return n;
  const known = p => { const r = spawnSync('apt-cache', ['policy', p], { encoding: 'utf8', env: Object.assign({}, process.env, { LC_ALL: 'C' }) }); return /Candidate: (?!\(none\))/.test(r.stdout || ''); };
  return n.find(known) || n[n.length - 1];
}
async function systemInstall(kind, why) {
  const pm = packageManager();
  if (!pm) return false;
  const names = PACKAGES[pm][kind].map(n => (pm === 'apt' ? aptName(n) : n));
  const cmd = [...PACKAGES[pm].install, ...names];
  const root = process.getuid() === 0;
  info(`${why}: ${names.join(' ')}`);
  if (!(root || onPath('sudo')) || !(await ask('Install them now? You may be asked for your password.'))) { info(`To do it yourself:  ${root ? '' : 'sudo '}${cmd.join(' ')}`); return false; }
  const sudo = c => spawnSync(root ? c[0] : 'sudo', root ? c.slice(1) : c, { stdio: 'inherit' }).status === 0;
  if (pm === 'apt') sudo(['apt-get', 'update']);
  return sudo(cmd);
}
function missingLibraries() {
  const r = spawnSync('ldd', [E.electronBinary()], { encoding: 'utf8', env: Object.assign({}, process.env, { LC_ALL: 'C' }) });
  if (r.error) return [];
  return [...(r.stdout || '').matchAll(/^\s*(\S+) => not found/gm)].map(m => m[1]);
}
async function linuxLibraries() {
  step('Checking system libraries');
  if (!missingLibraries().length) { ok('All libraries are present'); return; }
  info(`Missing: ${missingLibraries().join(', ')}`);
  await systemInstall('base', 'System packages needed');
  const still = missingLibraries();
  if (still.length) fail(`System libraries are missing: ${still.join(', ')}`, 'Install the packages named above (or the ones of your distribution that contain these files),', `then run ${SETUP} again.`);
  ok('Libraries installed');
}

// ------------------------------------------------------------------ ffmpeg (optional)
const findFfmpeg = () => require('../app/core/lib/platform').findFfmpeg('');
async function ffmpeg() {
  step('Checking ffmpeg (only needed for MP4 time-lapse export)');
  let f = findFfmpeg();
  if (!f.ok) {
    if (isLinux) await systemInstall('ffmpeg', 'Optional package');
    else if (onPath('winget.exe') && await ask('ffmpeg was not found. Install it with the Windows package manager (winget)?')) {
      spawnSync('winget.exe', ['install', '--id', 'Gyan.FFmpeg', '-e', '--accept-source-agreements', '--accept-package-agreements'], { stdio: 'inherit' });
    }
    f = findFfmpeg();
  }
  if (f.ok) ok(`ffmpeg ${f.version} (${f.source})`);
  else warn('No usable ffmpeg found. Everything works except MP4 export. See "MP4 export" in README.md.');
}

// ------------------------------------------------------------------ settings folder and shortcuts
function userFolder() {
  step('Preparing the settings folder');
  const dir = E.userDataDir(), f = E.envFile();
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(f)) {
    const text = fs.readFileSync(path.join(__dirname, 'lib', 'argus.env.example'), 'utf8').replace(/\r\n/g, '\n');
    fs.writeFileSync(f, isWin ? text.replace(/\n/g, '\r\n') : text, { mode: 0o600 });
  }
  ok(dir);
}
const desktopFile = () => path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'applications', 'argus-portable.desktop');
function powershell(script, env) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return spawnSync(exe, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', windowsHide: true, env: Object.assign({}, process.env, env) });
}
// Desktop Entry specification: a quoted argument escapes " ` $ \ with a backslash, the file format doubles backslashes, % is %%.
// The program itself is /bin/sh: desktops look it up before they turn %% back into %, and it needs no execute permission.
const execQuote = s => '"' + s.replace(/(["`$\\])/g, '\\$1').replace(/\\/g, '\\\\').replace(/%/g, '%%') + '"';
function shortcuts(remove = false) {
  if (isLinux) {
    const f = desktopFile();
    if (remove) { fs.rmSync(f, { force: true }); return false; }
    step('Creating the shortcut');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, ['[Desktop Entry]', 'Type=Application', 'Name=ARGUS', 'GenericName=Congestion intelligence', `Comment=Replicity ARGUS ${VERSION}`,
      `Exec=/bin/sh ${execQuote(path.join(ROOT, 'start-argus.sh'))}`, `Icon=${path.join(ROOT, 'app', 'assets', 'icon.png').replace(/\\/g, '\\\\')}`, 'Terminal=false', 'Categories=Science;Geography;', 'StartupWMClass=Replicity Argus', ''].join('\n'), { mode: 0o755 });
    if (onPath('update-desktop-database')) spawnSync('update-desktop-database', [path.dirname(f)], { stdio: 'ignore' });
    ok('"ARGUS" in the applications menu');
    return true;
  }
  if (!remove) step('Creating the shortcuts');
  const r = powershell(`
$ErrorActionPreference = 'Stop'
$sh = New-Object -ComObject WScript.Shell
foreach ($d in 'Desktop', 'Programs') {
  $f = Join-Path ([Environment]::GetFolderPath($d)) 'ARGUS.lnk'
  if ($env:ARGUS_LNK_REMOVE -eq '1') { if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f }; continue }
  $l = $sh.CreateShortcut($f)
  $l.TargetPath = Join-Path $env:ARGUS_LNK_ROOT 'start-argus.bat'
  $l.WorkingDirectory = $env:ARGUS_LNK_ROOT
  $l.IconLocation = (Join-Path $env:ARGUS_LNK_ROOT 'app\\assets\\icon.ico') + ',0'
  $l.Description = 'Replicity ARGUS'
  $l.Save()
  if (Test-Path -LiteralPath $f) { 'created' }
}`, { ARGUS_LNK_ROOT: ROOT, ARGUS_LNK_REMOVE: remove ? '1' : '' });
  if (remove) return false;
  const made = ((r.stdout || '').match(/created/g) || []).length;
  if (made === 2) ok('"ARGUS" on the desktop and in the Start menu');
  else warn(made ? 'Only the shortcut on the desktop could be created.' : 'The shortcuts could not be created.');
  return made > 0;
}

// ------------------------------------------------------------------ last check
// Runs the installed Electron without a window and loads the libraries the way the application does.
const PROBE = `require('./app/node_modules/@anthropic-ai/sdk');
import(require('url').pathToFileURL(require('path').resolve('app/node_modules/geotiff/dist-module/geotiff.js')).href)
  .then(() => process.stdout.write('electron ' + process.versions.electron), e => { console.error(String(e)); process.exit(1); });`;
function selfTest() {
  step('Testing the installation');
  const r = spawnSync(E.electronBinary(), ['-e', PROBE], { cwd: ROOT, encoding: 'utf8', timeout: 60000, windowsHide: true, env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }) });
  if (r.status !== 0 || !/electron \d/.test(r.stdout || '')) {
    const lines = ((r.error && r.error.message) || r.stderr || '').split('\n').map(l => l.trim().slice(0, 300)).filter(Boolean);
    fail('Electron does not run on this computer.', lines.find(l => /error/i.test(l)) || lines[0] || `It stopped with ${r.signal || 'exit code ' + r.status}.`, `Run ${SETUP} --force to install it again.`);
  }
  ok(`Electron ${r.stdout.replace('electron ', '')} runs`);
}

async function uninstall() {
  step('Removing ARGUS components');
  shortcuts(true);
  for (const d of ['node_modules', path.join('app', 'node_modules')]) {
    try { fs.rmSync(path.join(ROOT, d), { recursive: true, force: true, maxRetries: 3 }); } catch (e) { fail(`Could not remove ${d}: ${e.message}`, 'Close ARGUS (also in the system tray) and try again.'); }
  }
  ok('Shortcuts and components removed');
  info('Your projects and settings were NOT removed. Settings, stored keys and logs are in:');
  info(E.userDataDir());
  info('Projects are in "Replicity Argus" in your Documents folder, unless you chose another folder in Settings.');
  info(`You can now delete this folder: ${ROOT}`);
}

(async () => {
  E.loadEnvFile();
  console.log(`ARGUS ${VERSION} setup`);
  if (has('--uninstall')) return uninstall();
  checkSystem();
  userFolder();
  installComponents();
  if (isLinux) await linuxLibraries();
  selfTest();
  await ffmpeg();
  const shortcut = !has('--no-shortcut') && shortcuts();
  fs.writeFileSync(STATE, JSON.stringify({ version: VERSION, fingerprint: fingerprint(), platform: process.platform, arch: process.arch, dev: DEV, node: process.versions.node, at: new Date().toISOString() }, null, 2));
  console.log(`\nARGUS ${VERSION} is ready.${warnings.length ? ` ${warnings.length} note(s) above.` : ''}`);
  console.log(shortcut ? `Start it with the ARGUS shortcut or with ${START}` : `Start it with ${START} in ${ROOT}`);
})().catch(e => fail(e.message));
