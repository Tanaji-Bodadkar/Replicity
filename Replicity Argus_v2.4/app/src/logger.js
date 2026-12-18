'use strict';
// Application log (separate from each project's capture.log): start-up, errors, crashes and recovery.
// Linux: ~/.config/Replicity Argus/logs/argus.log · Windows: %APPDATA%\Replicity Argus\logs\argus.log.
// Rotates at 2 MB, keeping three old files. Never logs API keys or request bodies.
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024;
const KEEP = 3;
let file = null;
let echo = !!process.env.ARGUS_LOG_STDOUT;

function init(dir, opts = {}) {
  try { fs.mkdirSync(dir, { recursive: true }); file = path.join(dir, 'argus.log'); } catch { file = null; }
  if (opts.echo != null) echo = opts.echo;
  return file;
}
function rotate() {
  try {
    if (fs.statSync(file).size < MAX_BYTES) return;
    for (let i = KEEP - 1; i >= 1; i--) { const a = `${file}.${i}`; if (fs.existsSync(a)) fs.renameSync(a, `${file}.${i + 1}`); }
    fs.renameSync(file, `${file}.1`);
  } catch { /* first write or rotation race: ignore */ }
}
function redact(s) { return String(s).replace(/sk-ant-[A-Za-z0-9_-]{6,}/g, 'sk-ant-…').replace(/([?&]key=)[^&\s]+/gi, '$1…'); }
function write(level, msg, err) {
  const detail = err ? ` | ${err && err.stack ? err.stack : err}` : '';
  const line = `${new Date().toISOString()} [${level}] ${redact(msg)}${redact(detail)}\n`;
  if (echo) process.stdout.write(line);
  if (!file) return;
  try { rotate(); fs.appendFileSync(file, line); } catch { /* disk full or read-only: never crash on logging */ }
}
module.exports = {
  init,
  info: m => write('info', m),
  warn: (m, e) => write('warn', m, e),
  error: (m, e) => write('error', m, e),
  file: () => file,
  dir: () => (file ? path.dirname(file) : null),
};
