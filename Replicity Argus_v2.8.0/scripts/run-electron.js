#!/usr/bin/env node
'use strict';
// Cross-platform development launcher: `node scripts/run-electron.js <entry> [electron args…]`.
//
// Linux note: Chromium's sandbox needs either a SUID-root chrome-sandbox helper or unprivileged user
// namespaces. Ubuntu 23.10+ (including 24.04) restricts unprivileged user namespaces through AppArmor
// (kernel.apparmor_restrict_unprivileged_userns=1), and the chrome-sandbox inside node_modules is not
// SUID root, so Electron aborts at start-up. In that case this launcher adds --no-sandbox and says so.
// Installed .deb builds do not need this: their post-install script installs an AppArmor profile or
// sets the SUID bit. Force a mode with ARGUS_SANDBOX=1 (keep the sandbox) or ARGUS_NO_SANDBOX=1.
const { spawn } = require('child_process');
const path = require('path');
const { linuxSandboxUsable } = require('./lib/env');

const root = path.join(__dirname, '..');
const electronBin = require(path.join(root, 'node_modules', 'electron'));
const [entry = 'app', ...rest] = process.argv.slice(2);

const args = [path.resolve(root, entry), ...rest];
if (process.platform === 'linux' && !args.includes('--no-sandbox') && !linuxSandboxUsable(electronBin)) {
  console.log('[argus] Unprivileged user namespaces are restricted on this system (Ubuntu 23.10+ AppArmor policy) and the');
  console.log('[argus] development copy of chrome-sandbox is not SUID root, so Electron is started with --no-sandbox.');
  args.unshift('--no-sandbox');
}
const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electronBin, args, { stdio: ['inherit', 'inherit', 'pipe'], env, cwd: root });
// A script that fails to load (syntax error, missing module) leaves Electron waiting on its error dialog: stop it
// and fail, so a broken test or app file does not hang a test run.
let loadFailed = false;
child.stderr.on('data', d => {
  process.stderr.write(d);
  if (!loadFailed && /\n\s+at (wrapSafe|Module\._compile|Module\._load|Function\.Module\._resolveFilename) \(node:internal\/modules\/cjs\/loader/.test(String(d))) {
    loadFailed = true;
    console.error('[argus] A script failed to load; stopping Electron.');
    setTimeout(() => child.kill('SIGTERM'), 300);
  }
});
child.on('exit', (code, signal) => process.exit(loadFailed || signal ? 1 : code == null ? 1 : code));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s));
