'use strict';
/* The pill in the top bar: the captures of all projects, the round in progress or else the next one. */
(function () {
  const { el, $, clear } = A;
  const S = A.S;
  function renderCapture(st) {
    S.capture = st;
    const pill = $('#capPill'), act = (st && st.active) || [], on = act.filter(j => j.state === 'active' && !j.held), busy = act.find(j => j.busy), first = busy || on[0] || act[0];
    clear(pill);
    const bad = !!(first && first.warning && first.lastOk && first.warning.at > first.lastOk);
    // Capturing = a session is under way. Between sessions, and before the first one, a capture is only scheduled.
    const live = on.filter(j => j.busy || j.status === 'running');
    pill.className = 'cap-pill' + (live.length ? ' on' : on.length ? ' wait' : '') + (busy || (st && st.busy) ? ' busy' : '') + (bad ? ' err' : '');
    pill.title = act.length ? act.map(j => `${j.projectName} · ${j.name}: ${j.label}${j.next && !j.held ? `, next ${A.captureAt(j.next, j.timezone)}` : ''}`).join('\n') : 'No capture is active. Open Capture to start one.';
    pill.append(el('span.dot'));
    const pg = st && st.busy ? st.progress : null;
    if (st && st.busy) {
      const pct = pg && pg.total ? Math.round(pg.done / pg.total * 100) : 0;
      pill.append(el('span', `${(pg && pg.stage) || 'Collecting'}…${pg && pg.total > 1 ? ` ${pct}%` : ''}`), el('span.bar', el('i', { style: { width: pct + '%' } })));
    } else if (on.length) {
      const nj = on.filter(j => j.next).sort((a, b) => a.next - b.next)[0], nx = nj && nj.next, nt = nx && A.captureAt(nx, nj.timezone);
      const say = live.length ? (live.length === 1 ? `Capturing ${live[0].projectName}` : `${live.length} captures running`) : on.length === 1 ? `Scheduled: ${on[0].projectName}` : `${on.length} captures scheduled`;
      pill.append(...[el('span', say), nx ? el('span', { style: { color: '#C9D5E2' } }, `· next ${nx - Date.now() > 12 * 36e5 ? nt : nt.replace(/^today /, '')}`) : null].filter(Boolean));
    } else pill.append(el('span', act.length ? 'Capture paused' : 'Capture off'));
    A.bus.emit('capture', st);
  }
  A.initPill = () => {
    argus.on.capture(st => renderCapture(st));
    argus.capture.status().then(renderCapture, e => A.parts.fault('captures', 'status', e));
  };
})();
