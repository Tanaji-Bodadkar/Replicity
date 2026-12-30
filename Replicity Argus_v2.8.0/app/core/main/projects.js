'use strict';
/* Commands of the core: program information, settings, dialogs, the project store and the stored snapshots. Modules take part
   through events: "summary" (fields for the start screen), "may-leave" / "may-change-root" (a reason against it),
   "project-leaving" (end background work, awaited), "project-left", "project-opened", "area-changed". */
const fs = require('fs');
const path = require('path');
const { app, dialog, shell, nativeImage } = require('electron');
const P = require('../lib/projects');
const J = require('../lib/jsonfile');
const aoi = require('../lib/aoi');
const SCH = require('../lib/schedule');
const obsf = require('../lib/obs');
const frameset = require('../lib/frameset');
const logger = require('../lib/logger');
const platform = require('../lib/platform');
const projectio = require('../lib/projectio');
const { PROVIDERS } = require('../lib/providers');
const settings = require('./settings');
const windows = require('./window');

const TEST = () => !!process.env.ARGUS_SAVE_DIR;
const validTimezone = tz => { try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return true; } catch { return false; } };
// Parts of a new project that a module checks and stores: module → its fields of the specification, the deciding one first.
const FIELDS = { wards: ['wards', 'wardSource'] };

// Validates and normalises a study area sent by the window.
function checkStudyArea(sa) {
  if (!sa || !sa.geometry) throw new Error('No study area');
  const g = aoi.orient(sa.geometry);
  const v = aoi.validate(g);
  if (!v.ok) throw new Error(v.errors[0]);
  return { kind: aoi.isRectangle(g) ? 'rectangle' : (sa.kind === 'imported' ? 'imported' : 'polygon'), geometry: g, source: sa.source || 'drawn', name: sa.name || '', mask: sa.mask !== false, updated: new Date().toISOString() };
}
// Small cached JPEG for the start screen (latest snapshot preview, else the base map).
function hubThumb(id) {
  const p = P.load(id);
  if (!p) return null;
  const s = P.summary(p);
  if (!s.thumb) return null;
  const src = path.join(P.dir(id), s.thumb);
  const rel = 'cache/hub-thumb.jpg', out = path.join(P.dir(id), rel);
  try {
    const ss = fs.statSync(src);
    try { if (fs.statSync(out).mtimeMs >= ss.mtimeMs) return { rel, v: Math.round(fs.statSync(out).mtimeMs) }; } catch { /* not made yet */ }
    const im = nativeImage.createFromPath(src);
    if (im.isEmpty()) return null;
    const sz = im.getSize();
    const w = Math.min(420, sz.width), h = Math.max(1, Math.round(sz.height * w / sz.width));
    J.subfolder(path.dirname(out));
    fs.writeFileSync(out, im.resize({ width: w, height: h, quality: 'good' }).toJPEG(78));
    return { rel, v: Math.round(fs.statSync(out).mtimeMs) };
  } catch (e) { logger.warn(`Thumbnail for ${id} failed: ${e.message}`); return null; }
}
// Projects stored in other folders: a project folder, or every project in a folder of projects.
function registerFolder(folder) {
  const st = settings.all(), abs = path.resolve(folder);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('That folder does not exist.');
  const found = [];
  if (P.isProjectFolder(abs)) found.push(abs);
  else for (const d of fs.readdirSync(abs, { withFileTypes: true })) if (d.isDirectory() && P.isProjectFolder(path.join(abs, d.name))) found.push(path.join(abs, d.name));
  if (!found.length) throw new Error('No Argus project was found in this folder. A project folder contains a project.json file.');
  const root = path.resolve(P.root());
  const out = [];
  for (const f of found) {
    if (path.dirname(f) === root) { out.push({ id: path.basename(f), existing: true, folder: f }); continue; }
    const known = Object.entries(st.externalProjects).find(([, d]) => path.resolve(d) === f);
    if (known) { out.push({ id: known[0], existing: true, folder: f }); continue; }
    const pj = P.readJSON(path.join(f, 'project.json')) || {};
    const id = P.freeId(pj.id || pj.name || path.basename(f));
    st.externalProjects[id] = f;
    out.push({ id, existing: false, folder: f });
  }
  P.setExternal(st.externalProjects);
  settings.save();
  logger.info(`Registered project folder(s): ${out.map(o => `${o.id} (${o.folder})`).join(', ')}`);
  return out;
}

// o: { handle, handleFrames, modules, version, testMode, onMemory() }
function register({ handle, handleFrames, modules, version, testMode, onMemory }) {
  const mayLeave = (id, what) => { const why = modules.objection('may-leave', id, what); if (why) throw new Error(why); };
  const forget = id => { settings.forgetProject(id); P.setExternal(settings.all().externalProjects); };

  // ---------- program ----------
  handle('app:listening', () => windows.listen());
  handle('app:parts', () => modules.parts());
  handle('app:partFault', (id, where, message) => modules.uiFault(String(id), String(where).slice(0, 80), String(message).slice(0, 2000)));
  handle('app:info', () => Object.assign({
    settings: settings.visible(version),
    providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, needsKey: v.needsKey, simulated: !!v.simulated, view: !!v.view }])),
    platform: process.platform, system: platform.describe(), memory: platform.memoryProfile(settings.all().lowMemory), logFile: logger.file(), testMode,
  }, modules.gather('info')));
  handle('settings:set', async patch => {
    const st = settings.all(), moved = patch.projectsRoot && patch.projectsRoot !== st.projectsRoot;
    if (moved) {
      // The background work of the old folder would go on without its projects: refused before anything is changed.
      const why = modules.objection('may-change-root');
      if (why) throw new Error(why);
      try { fs.mkdirSync(patch.projectsRoot, { recursive: true }); } catch (e) { throw new Error(`The folder ${patch.projectsRoot} cannot be used (${e.code || e.message}). Nothing was changed.`); }
    }
    settings.change(patch);
    if (moved) {
      for (const p of P.list()) if (!p.external) { await modules.tell('project-leaving', p.id); modules.tell('project-left', p.id); }
      st.projectsRoot = patch.projectsRoot;
      P.setRoot(st.projectsRoot);
      settings.save();
    }
    onMemory();
    return settings.visible(version);
  });
  handle('dialog:folder', () => windows.openTarget({ folder: 'new' }));
  handle('dialog:file', opts => windows.openTarget({ title: (opts && opts.title) || 'Choose a file', filters: opts && opts.filters }));
  handle('shell:open', p => (TEST() ? '' : shell.openPath(p)));   // test runs: never open files on screen
  handle('shell:showItem', p => { if (!TEST()) shell.showItemInFolder(p); return true; });
  handle('shell:external', u => { if (/^https?:\/\//.test(u)) shell.openExternal(u); });
  handle('log:open', () => (TEST() ? logger.dir() : shell.openPath(logger.dir() || app.getPath('logs'))));
  handle('file:save', async (name, data, filters) => {
    const target = await windows.saveTarget(name, filters);
    if (!target) return null;
    fs.writeFileSync(target, typeof data === 'string' ? data : Buffer.from(data));
    return target;
  });

  // ---------- projects ----------
  handle('projects:list', () => P.list().filter(p => !p.missing).map(p => Object.assign({}, p, { frames: undefined })));
  // Start screen: one summary per project (counted from folder names, no snapshot parsing).
  handle('projects:summaries', () => {
    const st = settings.all(), recent = st.recentProjects || [];
    return {
      root: st.projectsRoot, rootMissing: !fs.existsSync(st.projectsRoot),
      projects: P.summaries().map(s => Object.assign(s, { captureStatus: 'not_started', capturingNow: false, capturing: false, travelTimes: null }, modules.gather('summary', s), { openedAt: (recent.find(r => r && r.id === s.id) || {}).at || null })),
      recent: recent.filter(r => r && r.id).map(r => r.id),
    };
  });
  // Which of the missing folders are back (the start screen asks every 10 s while one is missing).
  handle('projects:back', async ids => {
    const back = await Promise.all((ids || []).map(async id => (await J.answers(path.join(P.dir(id), 'project.json'))) && !!P.load(id)));
    return { root: await J.answers(settings.all().projectsRoot), ids: ids.filter((_, i) => back[i]) };
  });
  handle('projects:thumb', id => hubThumb(id));
  handle('projects:opened', id => { const p = P.need(id); settings.touchRecent(id); modules.tell('project-opened', p); return true; });
  handle('projects:rename', (id, name) => {
    const before = (P.load(id) || {}).name;
    const p = P.rename(id, name);
    P.log(id, `Project renamed from "${before}" to "${p.name}".`);
    return p;
  });
  // Delete: the folder goes to the system trash (recoverable). If the trash is unavailable it is moved to
  // <projects>/.deleted/; nothing is erased outright.
  handle('projects:delete', async id => {
    mayLeave(id, 'deleting the project');
    const folder = P.dir(id);
    if (!fs.existsSync(path.join(folder, 'project.json'))) throw new Error('The project folder was not found.');
    await modules.tell('project-leaving', id);
    let where = null;
    if (!testMode) { try { await shell.trashItem(folder); where = 'trash'; } catch (e) { logger.warn(`Moving ${folder} to the trash failed: ${e.message}`); } }
    if (!where) {
      const dest = path.join(J.inside(P.needRoot(), '.deleted'), `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
      try { fs.renameSync(folder, dest); } catch (e) { throw new Error(`The project could not be moved out of the way (${e.code || e.message}). Delete the folder ${folder} manually if you are sure.`); }
      where = dest;
    }
    modules.tell('project-left', id);
    forget(id);
    logger.info(`Project ${id} deleted (${where === 'trash' ? 'moved to the trash' : 'moved to ' + where}).`);
    return { where };
  });
  handle('projects:addFolder', async folder => {
    const f = folder || await windows.openTarget({ title: 'Open an Argus project folder (or a folder that contains projects)', folder: true, env: 'ARGUS_OPEN_FOLDER' });
    return f ? registerFolder(f) : null;
  });
  handle('projects:forget', async id => { mayLeave(id, 'removing it from the list'); await modules.tell('project-leaving', id); modules.tell('project-left', id); forget(id); return true; });
  // Import a project archive (.zip): a complete project (with snapshots) or an Argus project package.
  handle('projects:importArchive', async given => {
    const file = given || await windows.openTarget({ title: 'Import an Argus project archive', filters: [{ name: 'Argus project archive (.zip)', extensions: ['zip'] }], env: 'ARGUS_OPEN_ARCHIVE' });
    if (!file) return null;
    const res = await projectio.importArchive(file, (done, total) => windows.send('task:progress', { id: 'import', message: `Importing the project… ${done} / ${total} files`, done, total }));
    logger.info(`Imported project archive ${path.basename(file)} as ${res.id} (${res.files} files).`);
    return res;
  });
  handle('projects:create', spec => {
    spec = Object.assign({}, spec || {});
    const steps = [];
    for (const [id, fields] of Object.entries(FIELDS)) {
      if (spec[fields[0]] && spec[fields[0]].length) steps.push(modules.service(id).newProject(spec)); // checks, may set the study area
      for (const f of fields) delete spec[f];
    }
    if (spec.studyArea) spec.studyArea = checkStudyArea(spec.studyArea);
    if (spec.timezone && !validTimezone(spec.timezone)) throw new Error('Unknown time zone: ' + spec.timezone);
    const p = P.create(spec);
    for (const s of steps) if (s) s.store(p);
    if (p.studyArea) P.log(p.id, `Project created: ${p.studyArea.kind} study area, ${(aoi.area(p.studyArea.geometry) / 1e6).toFixed(3)} km² (${p.studyArea.source}).`);
    modules.tell('area-changed', p.id, 'project created');
    return P.load(p.id);
  });
  handle('projects:update', (id, patch) => {
    const p = P.load(id);
    if (!p) throw new Error('project not found');
    if (patch.timezone && !validTimezone(patch.timezone)) throw new Error('Unknown time zone: ' + patch.timezone);
    if (patch.timezone && !SCH.sameTz(patch.timezone, p.timezone)) mayLeave(id, 'changing the time zone');
    if (typeof patch.description === 'string') patch.description = patch.description.trim().slice(0, 2000);
    for (const k of ['name', 'description', 'city', 'bbox', 'zoom', 'provider', 'labels', 'schedule', 'detection', 'notes', 'areaOk', 'timezone', 'display']) if (k in patch) p[k] = patch[k];
    if (patch.areaOk) P.log(id, 'Study area confirmed as right by the user, although it did not match the project name.');
    if (patch.studyArea) {
      const before = p.studyArea ? aoi.hash(p.studyArea.geometry) : null;
      p.studyArea = checkStudyArea(patch.studyArea);
      const after = aoi.hash(p.studyArea.geometry);
      if (before !== after) P.log(id, `Study area set: ${p.studyArea.kind}, ${(aoi.area(p.studyArea.geometry) / 1e6).toFixed(3)} km², ${aoi.vertexCount(p.studyArea.geometry)} corners (${p.studyArea.source}).`);
    } else if (patch.bbox && p.studyArea && aoi.isRectangle(p.studyArea.geometry)) {
      p.studyArea = Object.assign({}, p.studyArea, { geometry: aoi.fromBbox(patch.bbox), updated: new Date().toISOString() });
    }
    const saved = P.save(p);
    // A confirmed or changed boundary: modules fetch what their stored data does not cover.
    if (patch.studyArea || patch.bbox || patch.areaOk) modules.tell('area-changed', id, 'study area confirmed');
    return saved;
  });
  handle('projects:get', id => P.need(id));
  handle('projects:dir', id => P.dir(id));

  // ---------- stored snapshots ----------
  handleFrames('frames:list', id => P.frames(id));
  handleFrames('frames:days', id => frameset.days(id));
  handle('frame:get', (id, date, hhmm) => P.frame(id, date, hhmm));
  // The 20 m road sections of a snapshot by colour: the values its road lengths are counted from.
  handle('frame:sections', (id, date, hhmm) => {
    const o = obsf.read(P.framePath(id, date, hhmm));
    if (!o) return null;
    const n = [0, 0, 0, 0, 0];
    for (const b of o.ways.values()) for (let i = 0; i < b.length; i++) n[b[i]]++;
    return { free: n[1], slow: n[2], heavy: n[3], severe: n[4] };
  });
}
module.exports = { register, checkStudyArea };
