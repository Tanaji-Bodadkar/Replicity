#!/usr/bin/env node
'use strict';
// Starts ARGUS in the background and reports when it fails to start. Used by start-argus.sh and start-argus.bat.
//   --foreground    stay attached and show the application log (for finding problems)
// Other arguments go to the application.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const E = require('./lib/env');

const isWin = E.isWin;
const SETUP = isWin ? 'setup.bat' : './setup.sh';
function fail(...lines) { console.error(''); for (const l of lines) console.error(l); process.exit(1); }

E.loadEnvFile();
const bin = E.electronBinary();
let state = null;
try { state = JSON.parse(fs.readFileSync(path.join(E.ROOT, 'node_modules', '.argus-setup.json'), 'utf8')); } catch { /* setup has not finished */ }
if (!bin || !state) fail('ARGUS is not set up on this computer yet.', `Run ${SETUP} in this folder first: ${E.ROOT}`);
if (state.version !== require('../app/package.json').version) fail('ARGUS was updated. Your projects and settings are safe.', `Run ${SETUP} once to finish the update: ${E.ROOT}`);

const argv = process.argv.slice(2);
const foreground = argv.includes('--foreground');
const args = [path.join(E.ROOT, 'app'), ...argv.filter(a => a !== '--foreground')];
if (process.platform === 'linux' && !args.includes('--no-sandbox') && !E.linuxSandboxUsable(bin)) args.unshift('--no-sandbox');
const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE;

if (foreground) {
  env.ARGUS_LOG_STDOUT = '1';
  const child = spawn(bin, args, { stdio: 'inherit', cwd: E.ROOT, env });
  child.on('error', e => fail(`ARGUS could not be started: ${e.message}`));
  child.on('exit', (code, signal) => process.exit(signal ? 1 : code == null ? 1 : code));
} else {
  const logs = path.join(E.userDataDir(), 'logs');
  const log = path.join(logs, 'launcher.log');
  let out = 'ignore';
  try { fs.mkdirSync(logs, { recursive: true }); out = fs.openSync(log, 'w'); } catch { /* start without a log */ }
  const child = spawn(bin, args, { detached: true, stdio: ['ignore', out, out], cwd: E.ROOT, env });
  child.on('error', e => fail(`ARGUS could not be started: ${e.message}`));
  // Exit code 0 at once is normal: ARGUS was already running and its window was brought to the front.
  child.on('exit', (code, signal) => {
    if (code === 0) {
      try { const m = /^Replicity Argus \S+ is still running\..*$/m.exec(fs.readFileSync(log, 'utf8')); if (m) console.log(m[0]); } catch { /* no log */ }
      process.exit(0);
    }
    let tail = '';
    try { tail = fs.readFileSync(log, 'utf8').trim().split('\n').slice(-8).join('\n'); } catch { /* no log */ }
    fail(`ARGUS closed right after starting (${signal || 'exit code ' + code}).`, tail, '', `Full log: ${log}`, `Run ${SETUP} again to repair the installation. See "Troubleshooting" in README.md.`);
  });
  console.log('Starting ARGUS …');
  setTimeout(() => { child.unref(); process.exit(0); }, 4000);
}
