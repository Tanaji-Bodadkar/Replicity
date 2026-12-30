'use strict';
// Project archives: import of an Argus project .zip (complete archive with snapshots, or a project package).
const fs = require('fs');
const path = require('path');
const P = require('./projects');
const J = require('./jsonfile');
const platform = require('./platform');

// Project archive import: entries are checked (no paths outside the folder, CRC verified), extracted into a
// staging folder and renamed into place, so a failed import leaves nothing half-written.
async function importArchive(file, onProgress) {
  const { ZipFile, safeName } = require('./zip');
  const z = new ZipFile(file);
  try {
    const names = z.entries.map(e => e.name);
    // Where the project folder is inside the archive: project/ (complete archive), the root (package), or a folder.
    let prefix = null;
    if (names.includes('project/project.json')) prefix = 'project/';
    else if (names.includes('project.json')) prefix = '';
    else {
      const c = names.filter(n => /^[^/]+\/project\.json$/.test(n));
      if (c.length === 1) prefix = c[0].slice(0, -'project.json'.length);
    }
    if (prefix == null) throw new Error('This archive does not contain an Argus project (no project.json found).');
    const pj = JSON.parse(z.readEntry(z.entries.find(e => e.name === prefix + 'project.json'), 16 * 1024 * 1024).toString('utf8').replace(/^\uFEFF/, ''));
    if (!pj || !(pj.studyArea || pj.bbox)) throw new Error('The project.json in this archive has no study area.');
    const isPackage = prefix === '' && names.includes('metadata.json');
    // Packages (exports without raw snapshots) carry analysis tables too: only project data is imported.
    const keep = n => !isPackage || n === 'project.json' || n === 'capture.log' || /^(context|wards)\//.test(n);
    const todo = z.entries.filter(e => e.name.startsWith(prefix)).map(e => ({ e, rel: safeName(e.name.slice(prefix.length)) }))
      .filter(x => x.rel && keep(x.rel) && !/(^|\/)(capture|capture\/mapbox)\.lock$|\.partial(\/|$)|\.tmp$/.test(x.rel));
    const free = (platform.freeBytes && platform.freeBytes(P.root())) || null;
    const need = todo.reduce((s, x) => s + x.e.usize, 0);
    if (free != null && need > free - 200 * 1024 * 1024) throw new Error(`Not enough free disk space: the project needs ${(need / 1e9).toFixed(2)} GB.`);
    P.needRoot();
    const id = P.freeId(pj.id || pj.name || path.basename(file, '.zip'));
    const stage = J.inside(P.root(), '.importing', `${id}-${Date.now()}`);
    let n = 0;
    try {
      for (const x of todo) {
        z.extractTo(x.e, path.join(stage, x.rel));
        if (++n % 25 === 0) { onProgress && onProgress(n, todo.length); await new Promise(r => setImmediate(r)); }
      }
      const dest = path.join(P.root(), id);
      fs.renameSync(stage, dest);
    } catch (e) { fs.rmSync(stage, { recursive: true, force: true }); throw e; }
    const p = P.load(id);
    p.importedFrom = { file: path.basename(file), at: new Date().toISOString(), originalId: pj.id || null, package: isPackage };
    // A schedule from another computer does not start capturing here by itself.
    if (p.schedule) p.schedule.enabled = false;
    quietImported(P.dir(id));
    P.save(p);
    P.log(id, `Imported from ${path.basename(file)}${isPackage ? ' (project package: settings, context and wards; no snapshots)' : ''}.`);
    return { id, name: p.name, files: n, package: isPackage };
  } finally { z.close(); }
}

// Captures of a project that comes from another computer (archive) do not start here by themselves.
function quietImported(pdir) {
  const f = path.join(pdir, 'capture', 'jobs.json');
  let b; try { b = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return 0; }
  let n = 0;
  for (const j of b.jobs || []) if (j.state === 'active' || j.state === 'paused') { j.state = 'stopped'; j.endedAt = Date.now(); j.current = null; j.warning = { at: Date.now(), message: 'Stopped because the project was imported from an archive.' }; n++; }
  if (n) fs.writeFileSync(f, JSON.stringify(b, null, 1));
  return n;
}
module.exports = { importArchive, quietImported };
