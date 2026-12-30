'use strict';
/* Captures in the main process: the runner (capturerunner.js) with its sources, the bridge to the daily schedule of Argus 2.6
   and earlier (project.schedule), and the commands of the screens (IPC "captures:*").

   What is captured comes from other modules (ctx.provide('capture-source', source)): the traffic map ("tiles") and the Mapbox
   travel times ("mapbox"). A source: { key, round(ctx), context(project, job), stored?(project, job, slot), options?(job), last? }.
   When the module of a source is not working, its captures stay as they are; their rounds are recorded as failed, with the
   reason, and they go on when the module works again. */
const fs = require('fs');
const path = require('path');
const CJ = require('../../../core/lib/capturejob');
const SCH = require('../../../core/lib/schedule');
const J = require('../../../core/lib/jsonfile');
const { CaptureRunner } = require('./capturerunner');

const NAMES = { tiles: 'Traffic map', mapbox: 'Travel times' };

/* o: { P, sources() → list of sources, send(channel, payload), log(text), onStarted(id), onChange(status), onEnded(e),
        onProblem({ projectId, message, solved }), onBack(ids, root), retryMs, lookMs } */
function createCaptures(o) {
  const { P } = o;
  const tzOf = p => (p && SCH.validTz(p.timezone) ? p.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

  // ---------- the sources ----------
  function source(key) {
    const s = o.sources().find(x => x.key === key);
    if (s) return s;
    const why = `The part "${NAMES[key] || key}" of Argus is not working. The capture goes on when it works again.`;
    return { key, missing: why, round: async () => ({ ok: 0, failed: 1, requests: 0, error: why, retry: null }), context: () => ({ sourceError: why }), last: {} };
  }
  const options = job => { const s = source('mapbox'); return s.options ? s.options(job) : {}; };
  // What a capture would collect, for its checks and texts.
  const context = (project, job) => source(job.source).context(project, job);
  const round = key => c => source(key).round(c);

  // ---------- daily schedule of earlier versions ----------
  // The capture as a daily schedule when it is exactly that (every day, one window on the interval grid), else null.
  function asLegacy(j) {
    if (j.mode !== 'recurring' || j.plan.dateRanges.length !== 1 || j.plan.windows.length !== 1) return null;
    const [r] = j.plan.dateRanges, [w] = j.plan.windows;
    if (!r.enabled || !w.enabled || r.days.length !== 7 || r.excluded.length || w.days || SCH.overnight(w) || SCH.hm(w.start) % w.intervalMin) return null;
    return { intervalMin: w.intervalMin, start: w.start, end: w.end, fromDate: r.from, toDate: r.openEnd ? null : r.to };
  }
  // Keeps project.schedule in step, so that an older Argus opening this project goes on with the same daily schedule,
  // or shows it as switched off when it cannot express this capture.
  function sync(project, jobs) {
    if (!project) return;
    const act = jobs.find(j => j.source === 'tiles' && j.state === 'active' && asLegacy(j)), was = project.schedule || {};
    const next = act ? Object.assign({}, was, asLegacy(act), { enabled: true }) : Object.assign({}, was, { enabled: false });
    if (JSON.stringify(next) !== JSON.stringify(was)) { project.schedule = next; P.save(project); }
  }
  // A daily schedule that was running in an earlier version goes on as a capture, from its last snapshot.
  function adoptLegacy(pid) {
    const p = P.load(pid), sc = p && p.schedule, book = runner.book(pid);
    const mine = book.jobs.find(j => j.source === 'tiles' && j.state === 'active' && asLegacy(j));
    if (mine) { if (sc && sc.enabled === false) { runner.end(pid, mine, 'stopped'); P.log(pid, `[${mine.id}] Stopped: the schedule was switched off in an earlier Argus version.`); } return null; }
    if (!sc || !sc.enabled || book.jobs.some(j => j.source === 'tiles' && j.state === 'active')) return null;
    const tz = tzOf(p);
    // Over since then: switched off, so that it is not tried again at every start.
    if (CJ.nextSlot(CJ.fromLegacy(sc, tz, sc.fromDate || SCH.todayIn(tz)), Date.now() - 60000) == null) {
      p.schedule = Object.assign({}, sc, { enabled: false }); P.save(p);
      P.log(pid, 'The daily schedule of the earlier version is over and was switched off.');
      return null;
    }
    const fr = P.frameKeys(pid), f = fr[fr.length - 1];
    const at = f ? SCH.instant(f.date, +f.hhmm.slice(0, 2) * 60 + +f.hhmm.slice(2), tz) : null;
    return startLegacy(pid, { cursor: at != null && at < Date.now() ? at : null });
  }
  function startLegacy(pid, extra = {}) {
    const p = P.need(pid);
    const tz = tzOf(p), sc = p.schedule || {};
    return runner.create(pid, CJ.fromLegacy(sc, tz, sc.fromDate || SCH.todayIn(tz)), extra);
  }

  const runner = new CaptureRunner({
    projects: { ids: () => P.list().filter(p => !p.missing).map(p => p.id), load: id => P.load(id), dir: id => P.dir(id), log: (id, m) => P.log(id, m) },
    exec: { tiles: round('tiles'), mapbox: round('mapbox') },
    context, sync, stored: (project, job, slot) => { const s = source(job.source); return s.stored ? s.stored(project, job, slot) : null; }, retryMs: o.retryMs,
  });

  // A project whose drive is not connected keeps the name it had.
  const names = new Map();
  function nameOf(id) { const p = runner.stuck.has(id) ? null : P.load(id); if (p) names.set(id, p.name); return names.get(id) || id; }
  // Something the user should know while the captures go on: at once in the window or as a notification.
  runner.on('problem', e => {
    const lead = nameOf(e.projectId), why = e.why ? e.why[0].toLowerCase() + e.why.slice(1) : '';
    const message = `${lead}: ` + (e.message || (e.solved ? `the project folder can be written again${e.missed ? `, ${e.missed} round${e.missed === 1 ? ' was' : 's were'} missed` : ''}. Captures go on.`
      : `${why} (${P.dir(e.projectId)}).${e.active ? ' Rounds are missed until this is solved; the captures then go on by themselves.' : ''}`));
    o.log(message);
    if (o.onProblem) o.onProblem({ projectId: e.projectId, message, solved: !!e.solved });
  });

  // ---------- status for the title bar, the tray and the project list ----------
  function status() {
    const act = runner.active(), run = act.filter(j => j.state === 'active' && !j.held).sort((a, b) => (b.busy ? 1 : 0) - (a.busy ? 1 : 0) || (a.next || Infinity) - (b.next || Infinity));
    const f = run[0] || null;
    return { active: act.map(j => Object.assign(j, { projectName: nameOf(j.projectId) })), running: !!f, projectId: f && f.projectId, next: f && f.next ? new Date(f.next).toISOString() : null, busy: act.some(j => j.busy) || runner.busy('tiles') || runner.busy('mapbox'), progress: f && f.progress, last: source('tiles').last || {} };
  }
  let timer = null, pending = null;
  function push(e) {
    pending = Object.assign(pending || {}, e.progress ? {} : { [e.projectId]: true });
    if (timer) return;
    timer = setTimeout(() => { timer = null; const p = pending; pending = null; const st = status(); o.send('capture:status', st); for (const id of Object.keys(p || {})) o.send('captures:changed', { projectId: id }); o.onChange(st); }, e.progress ? 200 : 20);
  }
  runner.on('change', push);
  runner.on('round', e => { if (e.source === 'mapbox') o.send('traveltimes:changed', { projectId: e.projectId, job: e.job, slot: e.t }); });
  runner.on('ended', e => o.onEnded(e));

  // One snapshot now, outside any schedule.
  async function snapshotNow(pid) {
    const p = P.need(pid);
    const c = context(p, { source: 'tiles' });
    if (c.sourceError) throw new Error(c.sourceError);
    let progress = null;
    const beat = () => { const st = status(); o.send('capture:status', Object.assign(st, { busy: true, progress, projectId: st.projectId || pid, extra: pid })); };
    const r = await runner.takeNow(pid, 'tiles', room => source('tiles').round({ project: p, slot: Date.now(), room, onProgress: x => { progress = x; beat(); } }));
    push({ projectId: pid });
    if (!r.ok) throw new Error(r.error);
    return r.frame;
  }

  function start(ids) {
    const all = ids || runner.P.ids();
    runner.start(all);
    for (const id of all) { try { if (adoptLegacy(id)) o.log(`The daily schedule of ${id} goes on as a capture`); } catch (e) { P.log(id, 'The daily schedule could not be resumed: ' + e.message); } }
    push({ projectId: null, progress: true });
    if (!ids) lookFor(P.list().filter(p => p.missing).map(p => p.id), fs.existsSync(P.root()) ? null : P.root());
  }
  // Projects whose folder did not answer at the start (a drive that is not connected yet) are looked for every 10 s. When
  // they are back, their captures go on as they would have at the start.
  let looking = null;
  function lookFor(ids, root) {
    clearTimeout(looking);
    if (!ids.length && !root) return;
    looking = setTimeout(async () => {
      const back = [], there = root === P.root() && await J.answers(root);
      for (const id of ids) if (await J.answers(path.join(P.dir(id), 'project.json')) && P.load(id)) back.push(id);
      if (there) back.push(...P.list().filter(p => !p.missing && !p.external).map(p => p.id));
      if (back.length || there) {
        for (const id of back) for (const j of runner.book(id).jobs) runner.rt(id, j.id).held = false; // opened in the last seconds
        start(back);
        if (o.onBack) o.onBack(back, there ? root : null);
      }
      lookFor(ids.filter(id => !back.includes(id)), root === P.root() && !there ? root : null);
    }, o.lookMs || 10000);
  }
  const activeIn = pid => runner.book(pid).jobs.filter(j => j.state === 'active' || j.state === 'paused');
  // The reason against moving a project folder away, or null.
  function objection(pid, what) { if (activeIn(pid).length || (runner.current.tiles && runner.current.tiles.pid === pid) || (runner.current.mapbox && runner.current.mapbox.pid === pid)) return `This project has a capture that is scheduled, running or paused. Stop it before ${what}.`; return null; }

  function register(handle) {
    handle('captures:list', pid => runner.list(pid));
    handle('captures:create', (pid, spec) => { const v = runner.create(pid, spec); o.onStarted(pid); return v; });
    handle('captures:update', (pid, id, patch) => runner.update(pid, id, patch));
    for (const k of ['pause', 'resume', 'stop', 'remove']) handle('captures:' + k, (pid, id) => runner[k](pid, id));
    handle('captures:restart', (pid, id, patch) => runner.restart(pid, id, patch));
    // Errors, warnings, counts and texts of a capture before it is created. Errors come back as data, for their fields.
    handle('captures:check', (pid, spec) => {
      const p = P.need(pid);
      const v = runner.validate(pid, spec), ctx = Object.assign({ now: Date.now() }, context(p, v.job));
      const est = v.errors.some(e => /^(start|end|intervalMin|dateRanges|windows|timezone)/.test(e.field)) ? null : CJ.estimate(v.job, ctx);
      return { ok: v.ok, errors: v.errors, warnings: v.warnings, text: est ? CJ.describe(v.job, ctx) : null, estimate: est, spacings: est ? CJ.spacings(v.job, ctx) : null, context: ctx };
    });
    handle('captures:sessions', (pid, id) => runner.sessions(pid, id));
    handle('captures:rounds', (pid, q = {}) => {
      const rows = runner.history(pid).filter(r => (!q.job || r.job === q.job) && (!q.key || r.key === q.key)).reverse(), at = q.offset | 0;
      return { total: rows.length, rows: rows.slice(at, at + Math.min(500, q.limit || 100)) };
    });
    handle('captures:log', (pid, id) => P.readLog(pid, 2000).filter(l => !id || l.includes(`[${id}]`)).slice(-300));
    handle('captures:defaults', () => options(null));
    // Names of earlier versions (also used by automated tests).
    handle('capture:start', pid => { startLegacy(pid); o.onStarted(pid); return status(); });
    handle('capture:stop', () => { for (const j of runner.active()) if (j.source === 'tiles') runner.stop(j.projectId, j.id); return status(); });
    handle('capture:now', pid => snapshotNow(pid));
    handle('capture:status', () => status());
    handle('capture:log', pid => P.readLog(pid, 300));
  }
  return { runner, status, start, register, objection, activeIn, snapshotNow, startLegacy, options, nameOf, shutdown: () => { clearTimeout(looking); runner.shutdown(); }, projectStatus: pid => runner.projectStatus(pid) };
}

module.exports = { createCaptures };
