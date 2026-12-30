'use strict';
/* Captures of all projects run in the main process, independent of the window: the schedule, the tray icon, and what the user
   is told about them. What is captured comes from the modules that offer a source (lib/captures.js). */
const P = require('../../core/lib/projects');
const { createCaptures } = require('./lib/captures');

function register(ctx) {
  const { logger } = ctx, at = t => new Date(t).toLocaleString('en-GB', Object.assign({ hour: '2-digit', minute: '2-digit' }, t - Date.now() > 12 * 3600000 ? { day: '2-digit', month: 'short' } : {}));
  // Tray menu, tray text and staying awake: while a capture is running or its next round is less than a day away.
  function background(st) {
    const run = st.active.filter(j => j.state === 'active'), next = run.map(j => j.next).filter(Boolean).sort((a, b) => a - b)[0], r = captures.runner;
    ctx.setBackground({
      count: st.active.length, awake: run.some(j => j.busy || (j.next && j.next - Date.now() < 24 * 3600000)),
      tip: run.length ? `${run.length === 1 ? run[0].projectName : `${run.length} captures`}${next ? ', next ' + at(next) : ''}` : '',
      items: st.active.map(j => ({
        label: `${j.projectName} · ${j.name.slice(0, 60)} · ${j.label}${j.next ? `, next ${at(j.next)}` : ''}`,
        menu: [j.state === 'paused' ? { label: 'Resume', click: () => r.resume(j.projectId, j.id) } : { label: 'Pause', click: () => r.pause(j.projectId, j.id) }, { label: 'Stop', click: () => r.stop(j.projectId, j.id) }],
      })),
    });
  }
  const captures = createCaptures({
    P, sources: () => ctx.provided('capture-source'), send: ctx.send, log: m => logger.info(m), retryMs: +process.env.ARGUS_RETRY_MS || undefined,
    onStarted: id => { ctx.tell('capture-started', id); }, onChange: background,
    onEnded: e => {
      logger.info(`Capture ${e.job} of ${e.projectId}: ${e.state}. ${e.message || ''}`);
      if (!ctx.windowVisible()) ctx.notify(`Replicity Argus: capture ${e.state}`, `${(P.load(e.projectId) || {}).name || e.projectId} · ${e.name}. ${e.message || ''}`);
      else ctx.notice(e.state === 'failed' ? 'err' : 'ok', e.state === 'failed' ? `The capture "${e.name}" stopped: ${e.message}` : `The capture "${e.name}" is completed. ${e.message || ''}`, { projectId: e.projectId });
    },
    // A project folder that cannot be reached or written, and when that is over.
    onProblem: e => { if (!ctx.windowVisible()) ctx.notify('Replicity Argus: capture', e.message); else ctx.notice(e.solved ? 'ok' : 'err', e.message, { projectId: e.projectId }); },
    // Folders that were missing at the start are back.
    onBack: (ids, root) => {
      const n = captures.status().active.filter(j => ids.includes(j.projectId) && j.state === 'active').length;
      const message = `${root ? `The projects folder ${root}` : ids.map(captures.nameOf).join(', ')} can be reached again.${n ? ` ${n} capture${n === 1 ? ' goes' : 's go'} on.` : ''}`;
      logger.info(message);
      if (ctx.windowVisible()) ctx.notice('ok', message); else if (n) ctx.notify('Replicity Argus: capture', message);
    },
  });
  captures.register(ctx.handle);

  ctx.on('summary', s => { const cs = s.missing || s.error ? 'not_started' : captures.projectStatus(s.id); return { captureStatus: cs, capturingNow: cs === 'running' || cs === 'initializing', capturing: cs === 'scheduled' || cs === 'paused' }; });
  ctx.on('may-leave', captures.objection);
  ctx.on('may-change-root', () => {
    const on = [...new Set(captures.status().active.filter(j => !P.isExternal(j.projectId)).map(j => j.projectName))];
    return on.length ? `Captures are scheduled, running or paused in: ${on.join(', ')}. Stop them before changing the projects folder.` : null;
  });
  ctx.on('project-left', id => captures.runner.detach(id));
  // Captures that were scheduled, running or paused when Argus last closed go on (also after a restart or a crash).
  ctx.on('start', () => { if (!ctx.flag('no-resume')) captures.start(); });
  ctx.on('resume', () => captures.runner.tick());
  ctx.on('quit', () => captures.shutdown());

  // --argus-capture=<project>: the captures of one project without a window, with --now one snapshot at once. Ends when no
  // capture is left.
  ctx.cli('argus-capture', async id => {
    const { runner } = captures;
    if (!P.load(id)) { console.log(`No project was found in ${P.dir(id)}.`); setTimeout(() => ctx.exit(1), 100); return 'stay'; }
    runner.on('problem', e => console.log('problem', e.solved ? 'solved' : e.message || e.why));
    runner.on('round', e => console.log('captured', e.source, new Date(e.t).toISOString(), e.st, `${e.ok} ok, ${e.failed} failed`));
    runner.on('ended', e => { console.log(`${e.job} ${e.state}: ${e.message || ''}`); setTimeout(() => { if (!runner.active().length) ctx.exit(e.state === 'failed' ? 1 : 0); }, 500); });
    captures.start([id]);
    if (ctx.flag('now')) await captures.snapshotNow(id).catch(e => console.log('error', e.message));
    const act = runner.active();
    if (!act.length) { console.log('Nothing left to capture in this project.'); setTimeout(() => ctx.exit(0), 500); } else for (const j of act) console.log(`Headless capture for ${id}: ${j.id} ${j.name}, ${j.label}, next ${j.next ? new Date(j.next).toISOString() : '-'}`);
    return 'stay';
  });
  return { activeIn: captures.activeIn, status: captures.status };
}
module.exports = { register };
