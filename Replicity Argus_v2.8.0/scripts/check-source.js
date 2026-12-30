#!/usr/bin/env node
'use strict';
// Checks that the source is complete: every file the application loads must exist, with exactly the same
// upper and lower case (Windows ignores case, Linux does not).
//   node scripts/check-source.js          files needed to run ARGUS
//   node scripts/check-source.js --full   also tests, licences and generated documents (used before packaging)
// Exit code 1 when something is missing.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const listing = new Map();
function names(dir) {
  if (!listing.has(dir)) { let n = []; try { n = fs.readdirSync(dir); } catch { /* missing folder */ } listing.set(dir, new Set(n)); }
  return listing.get(dir);
}
// Exact-case test of a path below ROOT.
function exists(file) {
  let dir = ROOT;
  for (const part of path.relative(ROOT, file).split(path.sep)) { if (!names(dir).has(part)) return false; dir = path.join(dir, part); }
  return true;
}
function walk(dir, ext, out = []) {
  for (const n of names(dir)) {
    if (n === 'node_modules' || n === '.runtime' || n === 'dist') continue;
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) walk(p, ext, out); else if (n.endsWith(ext)) out.push(p);
  }
  return out;
}

function check({ full = false } = {}) {
  const missing = new Map(); // file → first place that needs it
  const need = (file, by) => {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (!exists(file) && !missing.has(rel)) missing.set(rel, by);
  };
  const app = path.join(ROOT, 'app');
  const strip = p => p.replace(/[?#].*$/, '');

  // 1. what index.html and the style sheets load
  const html = path.join(app, 'index.html');
  need(html, 'app/main.js');
  if (exists(html)) {
    for (const m of fs.readFileSync(html, 'utf8').matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) {
      if (!/^([a-z]+:|\/\/|node_modules\/)/i.test(m[1])) need(path.join(app, strip(m[1])), 'app/index.html');
    }
  }
  for (const f of walk(app, '.css')) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:url\(|@import\s+)\s*["']?([^"')\s;]+)/g)) {
      if (/^([a-z]+:|\/\/|#|url\()/i.test(m[1])) continue;
      const t = path.join(path.dirname(f), strip(m[1]));
      // Installed by setup and not part of the source; the way to it must be right all the same.
      if (m[1].includes('node_modules/')) { if (!t.startsWith(path.join(app, 'node_modules') + path.sep)) missing.set(path.relative(ROOT, t).split(path.sep).join('/'), path.relative(ROOT, f)); } else need(t, path.relative(ROOT, f));
    }
  }
  // 2. relative require() calls
  const js = [path.join(app, 'main.js'), path.join(app, 'preload.js'), ...walk(path.join(app, 'core'), '.js'), ...walk(path.join(app, 'modules'), '.js'), ...walk(path.join(ROOT, 'scripts'), '.js')];
  // what the modules list for the window (core/ui/loader.js loads it)
  for (const f of walk(path.join(app, 'modules'), 'module.json')) {
    const ui = JSON.parse(fs.readFileSync(f, 'utf8')).ui || {};
    for (const x of [...(ui.scripts || []), ...(ui.styles || [])]) need(path.join(path.dirname(f), x), path.relative(ROOT, f));
  }
  if (full) js.push(...walk(path.join(ROOT, 'test'), '.js'));
  for (const f of js) {
    if (!exists(f)) { need(f, 'the application'); continue; }
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/\brequire\(\s*'(\.{1,2}\/[^']+)'\s*\)/g)) {
      if ((text.slice(text.lastIndexOf('\n', m.index) + 1, m.index).match(/"/g) || []).length % 2) continue; // program text inside a string (tests)
      if (m[1].includes('node_modules/')) continue; // installed by setup, not part of the source
      const t = path.resolve(path.dirname(f), m[1]);
      if (![t, t + '.js', t + '.json', path.join(t, 'index.js')].some(c => exists(c) && fs.statSync(c).isFile())) need(/\.[a-z]+$/.test(t) ? t : names(path.dirname(t)).has(path.basename(t)) ? path.join(t, 'index.js') : t + '.js', path.relative(ROOT, f));
    }
  }
  // 3. files opened by name
  for (const n of ['icon.ico', 'icon.png', 'tray.png']) need(path.join(app, 'assets', n), 'app/core/lib/platform.js');
  for (const n of ['package.json', 'package-lock.json', 'app/package.json', 'app/package-lock.json', 'scripts/install-app-deps.js', 'scripts/fetch-electron.js', 'scripts/launch.js', 'scripts/lib/argus.env.example']) need(path.join(ROOT, n), 'setup');
  // 4. not needed to run, but part of a complete source package
  if (full) {
    for (const n of ['README.md', 'setup.sh', 'setup.bat', 'setup.ps1', 'start-argus.sh', 'start-argus.bat']) need(path.join(ROOT, n), 'the package');
    for (const n of ['test/integration/main.js', 'test/e2e/run-e2e.js', 'test/e2e/run-e2e-subpaths.js', 'test/e2e/run-e2e-first-steps.js']) need(path.join(ROOT, n), 'package.json');
    if (!walk(path.join(ROOT, 'test', 'unit'), '.test.js').length) missing.set('test/unit/<module>/*.test.js', 'package.json');
    if (!names(path.join(ROOT, 'build', 'licenses')).size) missing.set('build/licenses/*', 'electron-builder.yml');
    need(path.join(ROOT, 'build', 'bin', 'win', 'ffmpeg.exe'), 'electron-builder.yml');
    need(path.join(ROOT, 'docs', 'manuals', 'METHODOLOGY_REFERENCE_REGISTER.md'), 'scripts/gen-metric-docs.js');
  }
  return [...missing].map(([file, by]) => ({ file, by })).sort((a, b) => a.file.localeCompare(b.file));
}

module.exports = { check };
if (require.main === module) {
  const full = process.argv.includes('--full');
  const list = check({ full });
  if (!list.length) console.log(`Source check: complete${full ? ' (including tests, licences and documents)' : ''}.`);
  else {
    console.error(`Source check: ${list.length} file(s) missing.`);
    for (const m of list) console.error(`  ${m.file}   (needed by ${m.by.split(path.sep).join('/')})`);
    process.exit(1);
  }
}
