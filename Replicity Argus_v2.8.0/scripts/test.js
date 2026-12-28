#!/usr/bin/env node
'use strict';
// Unit tests. The tests of a module are in test/unit/<module>/, those of the core in test/unit/core/.
//   node scripts/test.js                all of them                          (npm run test:unit)
//   node scripts/test.js links roads    these modules, and the module rules  (npm run test:module -- links roads)
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..'), UNIT = path.join(ROOT, 'test', 'unit'), want = process.argv.slice(2);
const folders = fs.readdirSync(UNIT, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort();
const modules = fs.readdirSync(path.join(ROOT, 'app', 'modules'), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
const files = d => fs.readdirSync(path.join(UNIT, d)).filter(f => f.endsWith('.test.js')).sort().map(f => path.join('test', 'unit', d, f));

const wrong = want.filter(w => !folders.includes(w) && !modules.includes(w));
if (wrong.length) { console.error(`There is no module "${wrong[0]}". Modules: core, ${modules.join(', ')}.`); process.exit(1); }
for (const w of want) if (!folders.includes(w)) console.log(`The module "${w}" has no unit tests of its own yet (test/unit/${w}/).`);
const list = want.length ? [...new Set([...want.filter(w => folders.includes(w)).flatMap(files), path.join('test', 'unit', 'app', 'modules.test.js')])] : folders.flatMap(files);
const r = spawnSync(process.execPath, ['--test', ...list], { cwd: ROOT, stdio: 'inherit' });
process.exit(r.status == null ? 1 : r.status);
