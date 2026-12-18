#!/usr/bin/env node
'use strict';
// Installs the application's runtime dependencies (app/package.json) into app/node_modules.
// Replicity Argus uses electron-builder's two-package.json layout: the root package.json holds the
// build and test tooling, app/package.json holds only what ships inside the application.
// All runtime dependencies are pure JavaScript, so no native rebuild for Electron is needed.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const appDir = path.join(__dirname, '..', 'app');
const lock = path.join(appDir, 'package-lock.json');
const marker = path.join(appDir, 'node_modules', '.package-lock.json');

if (process.env.ARGUS_SKIP_APP_DEPS === '1') process.exit(0);
const upToDate = fs.existsSync(marker) && fs.statSync(marker).mtimeMs >= fs.statSync(lock).mtimeMs;
if (upToDate && !process.argv.includes('--force')) {
  console.log('[argus] app/node_modules is up to date.');
  process.exit(0);
}
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
console.log('[argus] Installing application dependencies in app/ …');
const r = spawnSync(npm, ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: appDir, stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(r.status == null ? 1 : r.status);
