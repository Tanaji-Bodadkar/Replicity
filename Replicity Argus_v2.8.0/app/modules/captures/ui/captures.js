'use strict';
/* Captures of the open project: status and counts of each capture, its management (pause, resume, stop, change, start
   again) and its history (sessions, rounds, log). Everything runs in the main process; this card only shows it.
   Data: argus.captures. */
(function () {
  const { el, clear, icon, fmt, toast, modal } = A;
  const S = A.S, CJ = window.ArgusCapture, SCH = window.ArgusSchedule;
  const { n0, plural } = A.captureParts;
  const at = A.captureAt;
  const unit = j => CJ.SOURCES[j.source].unit;
  const long = sec => (sec >= 172800 ? plural(Math.round(sec / 86400), 'day') : CJ.dur(sec));

  let box = null, jobs = [], timer = null, seq = 0;
  const showEnded = { on: false };
  A.captures = {
    mount(host) { box = host; draw(); A.captures.refresh(); clearInterval(timer); timer = setInterval(() => { if (box && box.isConnected) draw(); else clearInterval(timer); }, 15000); },
    async refresh() { const pid = S.project && S.project.id, my = ++seq; if (!pid) { jobs = []; return jobs; } const l = await argus.captures.list(pid); if (my === seq && S.project && S.project.id === pid) { jobs = l; draw(); A.bus.emit('captures', jobs); } return jobs; },
    list: () => jobs,
  };
  A.bus.on('project', () => { jobs = []; if (S.project) A.captures.refresh().catch(e => toast(e.message, 'err')); });
  // Progress of a running round comes with the status, everything else is read again after a change.
  A.bus.on('capture', st => { for (const a of (st && st.active) || []) { const j = S.project && a.projectId === S.project.id && jobs.find(x => x.id === a.id); if (j) Object.assign(j, { progress: a.progress, busy: a.busy, status: a.status, label: a.label, tone: a.tone }); } draw(); });
  A.initCaptures = () => argus.on.captures(e => { if (S.project && e.projectId === S.project.id) A.captures.refresh().catch(() => {}); });

  const run = (e, fn, msg) => A.busy(e.currentTarget, async () => { await fn(); if (msg) toast(msg); await A.captures.refresh(); });
  function progressOf(j) {
    const c = j.counts || {}, t = j.totals || {}, done = (c.rounds || 0) + (c.failedRounds || 0) + (c.missed || 0) + (c.skipped || 0);
    if (j.busy && j.progress && j.progress.total) return { pct: 100 * j.progress.done / j.progress.total, text: `${j.progress.stage || 'Collecting'}: ${n0(j.progress.done)} of ${n0(j.progress.total)}`, live: true };
    if (j.busy) return { pct: null, text: 'Collecting…', live: true };
    if (t.rounds) return { pct: Math.min(100, 100 * done / t.rounds), text: `${n0(done)} of ${plural(t.rounds, 'round')}`, done };
    return done ? { pct: null, text: `${plural(done, 'round')} so far, no end set`, done } : null;
  }
  function item(j) {
    const c = j.counts || {}, pid = S.project.id, live = j.state === 'active' || j.state === 'paused', p = progressOf(j), I = A.explain ? A.explain.icon : () => null;
    const fact = (k, v, info) => el('div', el('span', k, info ? I(info) : null), el('b', v));
    const when = j.session ? `This session: ${at(j.session.start)} to ${j.session.end ? at(j.session.end) : 'when you stop it'}` : null;
    const b = (id, ic, label, fn, cls = '') => el('button.btn.sm' + cls, { type: 'button', 'data-act': id, onclick: fn }, icon(ic, 's14'), label);
    const acts = [];
    if (j.state === 'active' && !j.held) acts.push(b('pause', 'pause', 'Pause', e => run(e, () => argus.captures.pause(pid, j.id), 'Paused. Rounds are skipped until you resume.')));
    if (j.state === 'paused' || j.held) acts.push(b('resume', 'play', 'Resume', e => run(e, () => argus.captures.resume(pid, j.id), 'The capture goes on.'), '.accent'));
    if (live) acts.push(b('stop', 'stop', 'Stop', async e => { const t = e.currentTarget; if (await A.confirmBox('Stop this capture?', `"${j.name}" collects nothing more. The ${plural(c.ok || 0, unit(j))} collected so far ${c.ok === 1 ? 'is' : 'are'} kept. You can start the capture again later.`, 'Stop capture')) run({ currentTarget: t }, () => argus.captures.stop(pid, j.id), 'Capture stopped. The collected data are kept.'); }, '.danger'), b('edit', 'edit', 'Change', () => A.captureWizard({ job: j, start: j.mode === 'recurring' ? 'dates' : 'times' }).then(() => A.captures.refresh())));
    if (!live) {
      if (j.state === 'failed') acts.push(b('resume', 'play', 'Go on', e => run(e, () => argus.captures.resume(pid, j.id), 'The capture goes on with the remaining rounds.'), '.accent'));
      acts.push(b('restart', 'refresh', 'Start again', () => again(j)), b('remove', 'trash', 'Remove from list', async e => { const t = e.currentTarget; if (await A.confirmBox('Remove this capture from the list?', 'Its readings and its history stay in the project.', 'Remove')) run({ currentTarget: t }, () => argus.captures.remove(pid, j.id)); }));
    }
    if (j.source === 'mapbox' && c.ok) acts.push(b('results', 'chart', 'Results', () => A.openTravelTimes()));
    acts.push(b('history', 'clock', 'History', () => history(j)));
    return el('div.cap-job.t-' + j.tone, { 'data-job': j.id, 'data-status': j.status },
      el('div.cap-job-h', el('span.cap-dot'), el('div', el('b', j.name), el('span', `${j.id} · ${CJ.SOURCES[j.source].label} · ${CJ.MODES[j.mode]}`)), el('span.cap-st', { title: j.statusText }, j.queued && !j.busy ? 'Waiting for another round' : j.label)),
      p ? el('div.cap-prog', p.pct == null ? null : el('div.progress' + (p.live ? '.live' : ''), el('i', { style: { width: p.pct + '%' } })), el('span', p.text, p.done != null ? I('col.expected', () => ({ fig: 'plan', job: j, est: j.totals, done: p.done })) : null)) : null,
      el('div.cap-facts', fact('Scheduled start', at(j.totals && j.totals.first != null ? j.totals.first : j.start)), fact('Actual start', at(j.startedAt)), fact('Last successful collection', at(j.lastOk)), fact('Next collection', j.state === 'active' && !j.held ? at(j.next) : '–'),
        fact(j.source === 'mapbox' ? 'Readings' : 'Snapshots', n0(c.ok || 0), 'cap.observations'), fact('Duration', j.startedAt ? long(j.durationMs / 1000) : '–', 'cap.duration'), fact('Failed', n0(c.failed || 0), 'cap.failed'), fact('Missed rounds', n0(c.missed || 0), 'cap.missed')),
      when ? el('div.faint.cap-when', when) : null,
      j.held ? el('div.notice', icon('info', 's16'), el('div', j.statusText)) : null,
      j.error ? el('div.notice.err', icon('warn', 's16'), el('div', el('b', at(j.error.at)), ' ', j.error.message)) : null,
      j.warning && !(j.error && j.error.message === j.warning.message) ? el('div.notice', icon('warn', 's16'), el('div', el('b', at(j.warning.at)), ' ', j.warning.message)) : null,
      j.retryAt ? el('div.faint.cap-when', `Failed requests are tried again at ${at(j.retryAt)}.`) : null,
      el('div.cap-acts', acts));
  }
  // The same capture as a new one. A single session starts now; dates that are over are chosen anew in the wizard.
  async function again(j) {
    const pid = S.project.id;
    if (j.mode === 'recurring') {
      const chk = await argus.captures.check(pid, { source: j.source, mode: 'recurring', name: j.name, timezone: j.timezone, plan: j.plan, subpaths: j.subpaths, options: j.options });
      if (!chk.ok) { toast(`${chk.errors[0].message} Choose new dates.`, 'info'); return A.captureWizard({ job: null, source: j.source, mode: 'recurring', from: j }).then(() => A.captures.refresh()); }
    }
    if (!(await A.confirmBox('Start this capture again?', `A new capture with the same settings ${j.mode === 'recurring' ? 'follows the same dates and times' : 'starts now'}. "${j.name}" and its data stay as they are.`, 'Start again'))) return;
    try { const r = await argus.captures.restart(pid, j.id); toast(r.status === 'scheduled' ? `Scheduled: first round ${at(r.next)}.` : 'Capture started.'); } catch (e) { toast(e.message, 'err'); }
    A.captures.refresh();
  }
  function draw() {
    if (!box || !box.isConnected) return;
    const live = jobs.filter(j => j.state === 'active' || j.state === 'paused'), ended = jobs.filter(j => !live.includes(j));
    const start = el('button#startBtn.btn.accent', { type: 'button', onclick: () => A.startCapture() }, icon('rec', 's16'), 'Start Capture');
    const open = box.querySelector('details.cap-ended'); if (open) showEnded.on = open.open;
    const focus = document.activeElement && box.contains(document.activeElement) ? [document.activeElement.closest('[data-job]') && document.activeElement.closest('[data-job]').dataset.job, document.activeElement.dataset.act] : null;
    clear(box).append(el('div.card-h', el('h3', 'Captures'), el('div.spacer'), el('button#nowBtn.btn.sm', { type: 'button', title: 'One snapshot of the traffic map at once, outside any schedule', onclick: () => A.snapshotNow() }, icon('radar', 's14'), 'Snapshot now'), start),
      el('div.card-b.cap-list', live.length ? live.map(item) : el('div.cap-empty', icon('rec', 's20'), el('div', el('b', jobs.length ? 'Nothing is being collected' : 'No captures yet'), el('div.faint', 'Start Capture collects travel times from Mapbox or snapshots of the traffic map: at once, at a later time, or repeatedly on chosen days and hours.'))),
        ended.length ? el('details.cap-ended', { open: showEnded.on || (!live.length && ended[0].state === 'failed') }, el('summary', `Earlier captures (${ended.length})`), ended.slice(0, 40).map(item)) : null));
    if (focus && focus[0]) { const b = box.querySelector(`[data-job="${focus[0]}"] [data-act="${focus[1]}"]`); if (b) b.focus(); }
  }

  // ---------- history ----------
  const ST = { ok: ['Complete', 'ok'], partial: ['Partial', 'warn'], failed: ['Failed', 'bad'], missed: ['Missed', 'warn'], skipped: ['Skipped', ''], interrupted: ['Interrupted', 'bad'] };
  function history(j) {
    const pid = S.project.id, body = el('div.cap-hist'), tabs = [['sessions', 'Sessions'], ['rounds', 'Rounds'], ['log', 'Log']];
    let tab = 'sessions', key = null, off = 0;
    const seg = el('div.seg', tabs.map(([k, l]) => el('button', { type: 'button', 'data-tab': k, onclick: () => { tab = k; key = null; off = 0; show(); } }, l)));
    const pane = el('div.cap-hpane');
    body.append(el('div.row', seg, el('div.spacer'), el('button.btn.sm', { type: 'button', onclick: () => show() }, icon('refresh', 's14'), 'Refresh')), pane);
    // head: titles, or [title, explanation, values for it].
    const table = (head, rows, none) => (rows.length ? el('table.tbl', el('thead', el('tr', head.map(h => (Array.isArray(h) ? el('th', h[0], A.explain.icon(h[1], h[2])) : el('th', h))))), el('tbody', rows)) : el('div.faint.cap-none', none));
    async function show() {
      seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
      clear(pane).append(el('div.faint.cap-none', 'Loading…'));
      try {
        if (tab === 'sessions') {
          const s = await argus.captures.sessions(pid, j.id);
          clear(pane).append(table(['Session', ['Rounds', 'col.status'], ['Failed', 'col.status'], ['Missed', 'cap.missed'], ['Skipped', 'col.status'], [j.source === 'mapbox' ? 'Readings' : 'Snapshots', 'cap.observations'], 'Messages'], s.map(x => el('tr.click', { tabindex: 0, title: 'Show the rounds of this session', onclick: () => { tab = 'rounds'; key = x.key; off = 0; show(); }, onkeydown: e => { if (e.key === 'Enter') { tab = 'rounds'; key = x.key; off = 0; show(); } } },
            el('td', `${at(x.start)} to ${at(x.end)}`), el('td', `${n0(x.rounds)}${x.partial ? ` (${n0(x.partial)} partial)` : ''}`), el('td', n0(x.failedRounds)), el('td', n0(x.missed)), el('td', n0(x.skipped)), el('td', `${n0(x.ok)}${x.failed ? `, ${n0(x.failed)} failed` : ''}`), el('td.wrap', x.errors.join(' · ') || '–'))), 'No session has started yet.'));
        } else if (tab === 'rounds') {
          const r = await argus.captures.rounds(pid, { job: j.id, key, offset: off, limit: 100 }), sec = t => { const z = fmt.inZone(t); return z ? `${z.dmy} ${z.hms}` : at(t); };
          const took = () => { const x = r.rows.find(q => q.at && q.end); return x ? { fig: 'snapshot', round: { planned: at(x.t), started: sec(x.at), ended: sec(x.end), at: x.at, end: x.end } } : null; };
          clear(pane).append(...[key ? el('div.row.cap-filter', el('span.badge', 'One session'), el('button.btn.sm.ghost', { type: 'button', onclick: () => { key = null; off = 0; show(); } }, 'Show all rounds')) : null,
            table(['Scheduled', 'Started', ['Took', 'col.duration', took], ['Result', 'col.status'], ['Complete', 'cap.observations'], ['Failed', 'cap.failed'], 'Message'], r.rows.map(x => el('tr', el('td', x.n > 1 && x.to ? `${at(x.t)} to ${at(x.to)}` : at(x.t)), el('td', x.at ? at(x.at) : '–'), el('td', x.at && x.end ? CJ.dur(Math.max(1, (x.end - x.at) / 1000)) : '–'), el('td', el('span.badge.' + (ST[x.st] || ['', ''])[1], (ST[x.st] || [x.st])[0] + (x.n > 1 && (x.st === 'missed' || x.st === 'skipped') ? ` × ${n0(x.n)}` : ''))), el('td', x.ok == null ? '–' : n0(x.ok)), el('td', x.failed == null ? '–' : n0(x.failed)), el('td.wrap', x.err || x.why || '–'))), 'No round has been collected yet.'),
            r.total > 100 ? el('div.row.cap-page', el('button.btn.sm', { type: 'button', disabled: !off, onclick: () => { off = Math.max(0, off - 100); show(); } }, 'Newer'), el('span.faint', `${n0(off + 1)}–${n0(Math.min(r.total, off + 100))} of ${n0(r.total)}`), el('button.btn.sm', { type: 'button', disabled: off + 100 >= r.total, onclick: () => { off += 100; show(); } }, 'Older')) : null].filter(Boolean));
        } else { const l = await argus.captures.log(pid, j.id); clear(pane).append(l.length ? el('pre.cap-log.selectable', l.slice().reverse().join('\n')) : el('div.faint.cap-none', 'Nothing logged for this capture yet.')); }
      } catch (e) { clear(pane).append(el('div.notice.err', icon('warn', 's16'), el('div', e.message))); }
    }
    modal({ title: j.name, sub: `${j.id} · ${CJ.describe(j, { subpaths: j.subpaths ? j.subpaths.length : null })}`, cls: 'cap-histm', body });
    show();
  }
  A.captureHistory = history;
})();
