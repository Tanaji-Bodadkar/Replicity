#!/usr/bin/env node
'use strict';
// Installs the application's runtime dependencies (app/package.json) into app/node_modules.
// Replicity Argus uses electron-builder's two-package.json layout: the root package.json holds the
// build and test tooling, app/package.json holds only what ships inside the application.
// All runtime dependencies are pure JavaScript, so no native rebuild for Electron is needed.
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const appDir = path.join(__dirname, '..', 'app');
const lock = path.join(appDir, 'package-lock.json');
const npmMarker = path.join(appDir, 'node_modules', '.package-lock.json'); // npm writes it last, after a complete install
const marker = path.join(appDir, 'node_modules', '.argus-lock-sha256');

if (process.env.ARGUS_SKIP_APP_DEPS === '1') process.exit(0);
// Compared by content, not by date: a new version extracted over an old one brings files with older dates.
const want = crypto.createHash('sha256').update(fs.readFileSync(lock, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
let have = null;
try { have = fs.readFileSync(marker, 'utf8').trim(); } catch { /* not installed yet */ }
if (have === want && fs.existsSync(npmMarker) && !process.argv.includes('--force')) {
  console.log('[argus] app/node_modules is up to date.');
  process.exit(0);
}
console.log('[argus] Installing application dependencies in app/ …');
const args = ['ci', '--omit=dev', '--no-audit', '--no-fund'];
const opts = { cwd: appDir, stdio: 'inherit' };
// Inside an npm script npm gives its own path: run that one with this Node.js, without a shell.
const cli = process.env.npm_execpath;
const r = cli && /npm-cli\.js$/.test(cli) ? spawnSync(process.execPath, [cli, ...args], opts)
  : process.platform === 'win32' ? spawnSync('npm.cmd', args, Object.assign({ shell: true }, opts))
    : spawnSync('npm', args, opts);
if (r.status === 0) fs.writeFileSync(marker, want + '\n');
process.exit(r.status == null ? 1 : r.status);
