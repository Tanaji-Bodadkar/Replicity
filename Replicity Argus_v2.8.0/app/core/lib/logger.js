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
// API keys and access tokens never reach the log: Anthropic, Google (AIza…, AQ.…), ?key=…, ?access_token=… and Mapbox tokens (pk., sk., tk.).
function redact(s) { return String(s).replace(/sk-ant-[A-Za-z0-9_-]{6,}/g, 'sk-ant-…').replace(/\bAIza[A-Za-z0-9_-]{10,}/g, 'AIza…').replace(/\bAQ\.[A-Za-z0-9_-]{10,}/g, 'AQ.…').replace(/([?&](?:key|access_token)=)[^&\s]+/gi, '$1…').replace(/\b([pst]k)\.[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]+)?/g, '$1.…'); }
function write(level, msg, err) {
  const detail = err ? ` | ${err && err.stack ? err.stack : err}` : '';
  const line = `${new Date().toISOString()} [${level}] ${redact(msg)}${redact(detail)}\n`;
  if (echo) process.stdout.write(line);
  if (!file) return;
  try { rotate(); fs.appendFileSync(file, line); } catch { /* disk full or read-only: never crash on logging */ }
}
// The version of Argus that was started last with the logs in this folder, or null: while Argus runs, that is the running one.
function lastStart(dir) {
  for (const f of ['argus.log', ...Array.from({ length: KEEP }, (_, i) => `argus.log.${i + 1}`)]) {
    let t;
    try { t = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
    const all = [...t.matchAll(/^\S+ \[info\] Replicity Argus (\S+) starting on /gm)];
    if (all.length) return all[all.length - 1][1];
  }
  return null;
}
module.exports = {
  init, lastStart,
  info: m => write('info', m),
  warn: (m, e) => write('warn', m, e),
  error: (m, e) => write('error', m, e),
  file: () => file,
  dir: () => (file ? path.dirname(file) : null),
};
