'use strict';
/* JSON files with entries that cannot be made again: captures, subpaths, link corrections, reviews, link IDs, project
   settings.
   read   A missing file gives the default. A file that exists but holds no valid JSON (a power cut, a sync program) is
          put aside under another name before the default is used, so that the next save cannot overwrite it; the project
          log and `onBroken` say so. A file that is only locked for a moment is tried again and never taken for empty.
   write  Temporary file, written through to the disk, then renamed: a power cut leaves the old file or the new one.
   append Whole lines at the end of a file with one entry per line.
   A project folder is made when the project is created and by nobody else (subfolder, inside): work that ends after the
   project was deleted or its drive was unplugged must not bring an empty folder back. */
const fs = require('fs');
const path = require('path');

const LOCKED = /EPERM|EBUSY|EACCES|EMFILE/;   // Windows: an antivirus scanner or indexer holds the file for a moment
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function retry(fn) {
  for (let i = 0; ; i++) { try { return fn(); } catch (e) { if (i >= 6 || !LOCKED.test(e.code || '')) throw e; sleep(80 * (i + 1)); } }
}
// The project folder a file belongs to, or null.
function projectOf(file) {
  let d = path.dirname(file);
  for (let i = 0; i < 6; i++) { if (fs.existsSync(path.join(d, 'project.json'))) return d; const up = path.dirname(d); if (up === d) break; d = up; }
  return null;
}
const J = { onBroken: null };
J.read = function (file, dflt = null) {
  let text;
  try { text = retry(() => fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return dflt;
    throw new Error(`${path.basename(file)} cannot be read at the moment: ${e.message}`);
  }
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) {
    const aside = `${file}.unreadable-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    retry(() => fs.renameSync(file, aside));
    const pdir = projectOf(file), name = pdir ? path.relative(pdir, file).split(path.sep).join('/') : path.basename(file);
    const message = `${name} could not be read (${e.message}) and was put aside as ${path.basename(aside)}. Its entries are missing until it is repaired.`;
    if (pdir) { try { fs.appendFileSync(path.join(pdir, 'capture.log'), `[${new Date().toLocaleString('en-GB', { hour12: false })}] ${message}\n`); } catch { /* read-only folder */ } }
    if (J.onBroken) { try { J.onBroken({ file, aside, message, project: pdir ? path.basename(pdir) : null }); } catch { /* the caller's business */ } }
    return dflt;
  }
};
J.write = function (file, value, o = {}) {
  J.subfolder(path.dirname(file));
  const tmp = file + '.tmp', fd = fs.openSync(tmp, 'w', o.mode || 0o666);
  try {
    try { fs.writeFileSync(fd, JSON.stringify(value, null, o.space == null ? 1 : o.space)); J.flush(fd); } finally { fs.closeSync(fd); }
    if (o.mode && process.platform !== 'win32') { try { fs.chmodSync(tmp, o.mode); } catch { /* ignore */ } }
    retry(() => fs.renameSync(tmp, file));
  } catch (e) { try { fs.unlinkSync(tmp); } catch { /* gone */ } throw e; }
};
// Written through to the disk. Some network drives cannot do that; a full disk or a failing one is an error.
J.flush = function (fd) { try { fs.fsyncSync(fd); } catch (e) { if (/ENOSPC|EDQUOT|EIO/.test(e.code || '')) throw e; } };
// Opens a file with one entry per line for appending. A line that a crash or a full disk cut off is closed first, so that
// the next one starts on its own line.
J.openAppend = function (file) {
  const fd = retry(() => fs.openSync(file, 'a+'));
  try {
    const size = fs.fstatSync(fd).size, b = Buffer.alloc(1);
    if (size) { fs.readSync(fd, b, 0, 1, size - 1); if (b[0] !== 10) fs.appendFileSync(fd, '\n'); }
  } catch (e) { fs.closeSync(fd); throw e; }
  return fd;
};
J.append = function (file, text) { const fd = J.openAppend(file); try { fs.appendFileSync(fd, text); } finally { fs.closeSync(fd); } };
// Why a project cannot be opened, for the user: its folder is away, its project.json is missing, locked or damaged.
J.noProject = function (dir) {
  const f = path.join(dir, 'project.json');
  try { fs.accessSync(f, fs.constants.R_OK); return new Error(`The file ${f} is damaged and cannot be read. Restore it from a copy of the project${fs.existsSync(path.join(dir, 'backups')) ? '; the folder "backups" beside it holds the version of an earlier Argus' : ''}.`); } catch (e) {
    if (e.code !== 'ENOENT') return new Error(`The file ${f} cannot be read (${e.code}).`);
    return new Error(fs.existsSync(dir) ? `The folder ${dir} holds no Argus project: its project.json is missing.` : `The project folder ${dir} cannot be reached. Connect its drive, or check whether it was moved or deleted.`);
  }
};
// Whether a file or folder answers. Does not hold up the program, however long a network drive takes.
J.answers = function (file, mode, ms = 5000) {
  return new Promise(res => { const t = setTimeout(res, ms, false); fs.promises.access(file, mode).then(() => true, () => false).then(x => { clearTimeout(t); res(x); }); });
};
// <base>/<name>/<name>…, made level by level where it is missing; the base must exist.
J.inside = function (base, ...names) { return names.reduce((d, n) => J.subfolder(path.join(d, n)), base); };
// A folder whose parent exists.
J.subfolder = function (dir) {
  try { fs.mkdirSync(dir); } catch (e) {
    if (e.code === 'ENOENT') throw Object.assign(new Error('The project folder is no longer there.'), { code: 'ENOENT' });
    if (e.code !== 'EEXIST') throw e;
  }
  return dir;
};
module.exports = J;
