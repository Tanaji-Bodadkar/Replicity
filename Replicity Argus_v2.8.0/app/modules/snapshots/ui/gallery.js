'use strict';
/* Snapshots screen (key 8): every stored snapshot as a thumbnail with the result of its capture-quality checks
   (modules/snapshots/lib/snapqa.js), a detail panel with everything recorded about it, a full-size viewer (zoom, pan, play in time order,
   two snapshots side by side), and the review actions: mark valid, mark invalid (left out of every analysis until
   restored), reprocess from the original, delete (to the system trash) and open the storage folder.
   Quality problems are only flagged: a snapshot leaves the analysis only when a person marks it invalid.
   Thumbnails are made on demand (cache/thumbs) and loaded only when their card scrolls into view. */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S;
  const G = { data: null, sel: null, multi: new Set(), anchor: null, seq: 0, dseq: 0, job: null, checking: false, reproc: false,
    filt: { from: '', to: '', tFrom: '', tTo: '', status: 'all', sort: 'asc' }, mode: 'traffic', thumbs: new Map(), queue: [], loading: 0, io: null, viewer: null };
  A.gallery = G;
  // From other screens: show one snapshot full size (the Snapshots screen opens behind the viewer).
  A.openSnapshot = async function (key) {
    if (S.view !== 'gallery') A.setView('gallery');
    if (!G.data || !byKey(key)) await G.load();
    if (!byKey(key)) { toast('That snapshot is no longer stored', 'err'); return; }
    G.filt = { from: '', to: '', tFrom: '', tTo: '', status: 'all', sort: G.filt.sort };
    render(); select(key, true); openViewer(key);
  };

  const STATUS = { ok: { label: 'No issues', cls: 'ok' }, warning: { label: 'Warning', cls: 'warn' }, problem: { label: 'Problem', cls: 'bad' } };
  const REASONS = ['Blank or failed map render', 'Tiles missing', 'Repeat of an earlier snapshot', 'Wrong extent or zoom', 'Wrong capture time', 'Traffic colours look wrong', 'Other'];
  const SUGGEST = { colours: 0, original: 0, tiles: 1, duplicate: 2, extent: 3, zoom: 3, georef: 3, time: 4 };
  const size = b => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((b || 0) / 1024))} KB`);
  const when = s => `${fmt.dmy(s.date)} ${fmt.hhmm(s.hhmm)}`;
  const byKey = k => (G.data ? G.data.snapshots.find(s => s.key === k) : null);
  const issues = s => s.checks.filter(c => c.status === 'fail' || c.status === 'warn');
  const btn = (label, ic, fn, o = {}) => el('button.btn' + (o.cls || ''), { onclick: fn, disabled: !!o.disabled, title: o.title || '' }, ic ? icon(ic, 's16') : null, label);

  A.initGallery = function () {
    const v = $('#view-gallery');
    v.append(el('div.vhead', el('h1', 'Snapshots'), el('span#glSub.sub', ''), el('div.spacer'),
      el('button#glCmp.btn', { title: 'Compare two snapshots side by side (select two with Ctrl+click)', onclick: () => compareSelected() }, icon('columns', 's16'), 'Compare'),
      el('button#glPlay.btn', { title: 'Play the shown snapshots in time order', onclick: () => { const l = shown(); if (l.length) openViewer((G.sel && l.some(s => s.key === G.sel)) ? G.sel : l[0].key, { play: true }); } }, icon('play', 's16'), 'Play'),
      el('button.btn', { title: 'Open the folder where the snapshots are stored', onclick: () => openFolder() }, icon('folder', 's16'), 'Open folder'),
      el('button.btn.ghost.icon', { title: 'More actions', onclick: e => moreMenu(e.currentTarget) }, icon('more'))));
    v.append(el('div#glBar.gl-bar'), el('div#glQa.gl-qa'), el('div#glSelBar.gl-selbar'));
    v.append(el('div.gl-main', el('div#glGrid.gl-grid', { tabindex: '0', 'aria-label': 'Snapshots' }), el('aside#glSide.gl-side')));
    G.io = new IntersectionObserver(ents => { for (const e of ents) if (e.isIntersecting) { G.io.unobserve(e.target); wantThumb(e.target); } }, { root: $('#glGrid'), rootMargin: '600px 0px' });
    A.bus.on('view', vw => { if (vw === 'gallery') G.load(); });
    A.bus.on('project', () => { G.data = null; G.sel = null; G.multi.clear(); G.thumbs.clear(); G.queue = []; G.filt = { from: '', to: '', tFrom: '', tTo: '', status: 'all', sort: 'asc' }; if (S.view === 'gallery') G.load(); });
    A.bus.on('frames', () => { if (S.view === 'gallery') G.load(); });
    argus.on.snapshotsJob(u => {
      if (!S.project || u.projectId !== S.project.id) return;
      G.job = u.state === 'running' ? u : null;
      renderQa();
    });
    document.addEventListener('keydown', onKey);
  };

  // ---------------- data ----------------
  G.load = async function () {
    if (!S.project) return;
    const seq = ++G.seq;
    const grid = $('#glGrid');
    if (G.data) grid.classList.add('lv-loading');
    let d;
    try { d = await argus.snapshots.list(S.project.id); } catch (e) { toast(e.message, 'err'); return; } finally { if (seq === G.seq) grid.classList.remove('lv-loading'); }
    if (seq !== G.seq) return;
    G.data = d;
    if (G.sel && !byKey(G.sel)) G.sel = null;
    for (const k of [...G.multi]) if (!byKey(k)) G.multi.delete(k);
    render();
    if (d.summary.pending && !G.checking) runQa();
  };
  async function runQa() {
    const pid = S.project.id;
    G.checking = true; renderQa();
    try {
      const d = await argus.snapshots.qa(pid);
      if (S.project && S.project.id === pid) { G.data = d; render(); }
    } catch (e) { toast(`Quality check failed: ${e.message}`, 'err'); } finally { G.checking = false; G.job = null; renderQa(); }
  }
  function shown() {
    const f = G.filt;
    let a = G.data ? G.data.snapshots : [];
    const t0 = f.tFrom.replace(':', ''), t1 = f.tTo.replace(':', '');
    a = a.filter(s => (!f.from || s.date >= f.from) && (!f.to || s.date <= f.to) && (!t0 || s.hhmm >= t0) && (!t1 || s.hhmm <= t1));
    if (f.status === 'ok') a = a.filter(s => s.status === 'ok');
    else if (f.status === 'warning') a = a.filter(s => s.status === 'warning');
    else if (f.status === 'problem') a = a.filter(s => s.status === 'problem');
    else if (f.status === 'excluded') a = a.filter(s => s.excluded);
    else if (f.status === 'valid') a = a.filter(s => s.review === 'valid');
    return f.sort === 'desc' ? a.slice().reverse() : a;
  }

  // ---------------- rendering ----------------
  function render() {
    const d = G.data;
    $('#glSub').textContent = d ? `${fmt.n(d.snapshots.length)} snapshot${d.snapshots.length === 1 ? '' : 's'} · ${d.provider.label}` : '';
    renderBar(); renderQa(); renderSelBar(); renderGrid(); renderSide();
  }
  function renderBar() {
    const bar = $('#glBar');
    clear(bar);
    const d = G.data;
    if (!d || !d.snapshots.length) return;
    const f = G.filt;
    const days = d.snapshots.map(s => s.date), avail = ` (snapshots: ${fmt.dmy(days[0])}${days[days.length - 1] !== days[0] ? ` to ${fmt.dmy(days[days.length - 1])}` : ''})`;
    const inp = (type, val, set, o = {}) => el('input', Object.assign({ type, value: val, onchange: e => { set(e.target.value); renderGrid(); renderSelBar(); } }, o));
    const cnt = st => (st === 'all' ? d.snapshots.length : st === 'excluded' ? d.summary.excluded : st === 'valid' ? d.summary.valid : d.snapshots.filter(s => s.status === st).length);
    const seg = el('div.seg.sm', { role: 'group', 'aria-label': 'Quality' }, ...[['all', 'All'], ['ok', 'No issues'], ['warning', 'Warnings'], ['problem', 'Problems'], ['excluded', 'Excluded'], ['valid', 'Marked valid']]
      .map(([k, l]) => el('button' + (f.status === k ? '.on' : ''), { onclick: () => { f.status = k; renderBar(); renderGrid(); } }, `${l} ${fmt.n(cnt(k))}`)));
    bar.append(...[
      el('div.gl-f', el('span.lab', 'Days'), inp('date', f.from, v => { f.from = v; }, { title: 'First day' + avail }), '–', inp('date', f.to, v => { f.to = v; }, { title: 'Last day' + avail })),
      el('div.gl-f', el('span.lab', 'Time'), inp('time', f.tFrom, v => { f.tFrom = v; }), '–', inp('time', f.tTo, v => { f.tTo = v; })),
      seg,
      el('div.gl-f', el('select', { title: 'Order', onchange: e => { f.sort = e.target.value; renderGrid(); } }, el('option', { value: 'asc', selected: f.sort === 'asc' }, 'Oldest first'), el('option', { value: 'desc', selected: f.sort === 'desc' }, 'Newest first'))),
      (f.from || f.to || f.tFrom || f.tTo || f.status !== 'all') ? el('button.btn.ghost.sm', { onclick: () => { G.filt = { from: '', to: '', tFrom: '', tTo: '', status: 'all', sort: f.sort }; renderBar(); renderGrid(); } }, 'Clear filters') : null].filter(Boolean));
  }
  function renderQa() {
    const q = $('#glQa');
    if (!q) return;
    clear(q);
    const d = G.data;
    if (!d || !d.snapshots.length) return;
    const s = d.summary;
    if (G.job && G.job.total) {
      const what = G.job.kind === 'reprocess' ? 'Reprocessing' : 'Checking the original images';
      q.append(el('div.gl-prog', el('span', `${what}: ${fmt.n(G.job.done)} of ${fmt.n(G.job.total)}`), el('div.bar', el('i', { style: { width: `${Math.round(100 * G.job.done / G.job.total)}%` } })),
        G.job.kind === 'reprocess' ? el('button.btn.sm', { onclick: () => argus.snapshots.reprocessCancel(S.project.id) }, 'Stop') : null));
    } else if (G.checking) q.append(el('div.gl-prog', el('span', 'Checking the original images…')));
    const chip = (cls, n, label, status) => el('button.gl-chip.' + cls + (G.filt.status === status ? '.on' : ''), { onclick: () => { G.filt.status = G.filt.status === status ? 'all' : status; render(); }, title: `Show ${label.toLowerCase()}` }, el('b', fmt.n(n)), label);
    const top = Object.entries(s.byCheck).sort((a, b) => (b[1].fail + b[1].warn) - (a[1].fail + a[1].warn)).slice(0, 4);
    q.append(el('div.gl-sum', el('span.lab', 'Capture quality', A.explain.icon('dq.status', () => ({ fig: 'quality', c: Object.assign({ total: s.checked }, s) }))),
      chip('ok', s.ok, 'no issues', 'ok'), chip('warn', s.warning, s.warning === 1 ? 'warning' : 'warnings', 'warning'), chip('bad', s.problem, s.problem === 1 ? 'problem' : 'problems', 'problem'),
      chip('excl', s.excluded, 'excluded', 'excluded'),
      s.notInspected ? el('span.faint', `${fmt.n(s.notInspected)} not checked yet`) : null,
      top.length ? el('span.faint.gl-top', 'Most frequent: ' + top.map(([, b]) => `${b.label.toLowerCase()} ${b.fail + b.warn}`).join(' · ')) : null,
      el('div.spacer'),
      s.problem ? el('button.btn.sm', { title: 'Problems are only flagged; they stay in the analysis until marked invalid', onclick: () => bulkInvalid() }, icon('eyeoff', 's14'), 'Mark problems invalid…') : null));
    if (d.provider.simulated) q.append(el('div.notice.err', icon('warn', 's16'), el('div', el('b', 'Simulated test snapshots. '), 'The images come from the test tile server, not from a traffic provider.')));
  }
  function renderGrid() {
    const grid = $('#glGrid');
    clear(grid);
    const d = G.data;
    if (!d) return;
    if (!d.snapshots.length) { grid.append(A.kit.emptyMsg('No snapshots yet', 'Snapshots appear here as they are captured.', [el('button.btn.primary', { onclick: () => A.setView('capture') }, icon('radar', 's16'), 'Open Capture')])); return; }
    const list = shown();
    if (!list.length) { grid.append(A.kit.emptyMsg('No snapshots match these filters', 'Change the days, time or quality filter.', [el('button.btn', { onclick: () => { G.filt = { from: '', to: '', tFrom: '', tTo: '', status: 'all', sort: G.filt.sort }; render(); } }, 'Show every snapshot')])); return; }
    let day = null, sec = null;
    const perDay = new Map();
    for (const s of list) { const a = perDay.get(s.date) || { n: 0, bad: 0, ex: 0 }; a.n++; if (s.status === 'problem') a.bad++; if (s.excluded) a.ex++; perDay.set(s.date, a); }
    for (const s of list) {
      if (s.date !== day) {
        day = s.date;
        const a = perDay.get(day);
        grid.append(el('div.gl-day', el('b', `${fmt.dow(day)} ${fmt.dmy(day)}`), el('span.faint', `${fmt.n(a.n)} snapshot${a.n === 1 ? '' : 's'}${a.bad ? ` · ${a.bad} with problems` : ''}${a.ex ? ` · ${a.ex} excluded` : ''}`)));
        sec = el('div.gl-cards');
        grid.append(sec);
      }
      sec.append(card(s));
    }
  }
  function card(s) {
    const st = STATUS[s.status];
    const iss = issues(s);
    const img = el('img', { alt: '', draggable: false, decoding: 'async' });
    const t = G.thumbs.get(s.key);
    if (t) img.src = t;
    const c = el('button.gl-card' + (s.key === G.sel ? '.on' : '') + (G.multi.has(s.key) ? '.multi' : '') + (s.excluded ? '.excl' : ''), {
      'data-key': s.key, title: `${when(s)} · ${st.label}${iss.length ? '\n' + iss.map(i => `${i.label}: ${i.detail}`).join('\n') : ''}${s.excluded ? `\nExcluded from the analysis: ${s.reason || 'no reason given'}` : ''}`,
      onclick: e => onCard(e, s), ondblclick: () => openViewer(s.key),
    },
    el('div.gl-th', img,
      s.excluded ? el('span.gl-flag.excl', icon('eyeoff', 's14'), 'Excluded') : s.review === 'valid' ? el('span.gl-flag.valid', icon('check', 's14'), 'Valid') : null,
      G.multi.has(s.key) ? el('span.gl-tick', icon('check', 's14')) : null),
    el('div.gl-cap', el('span.gl-dot.' + st.cls, { title: st.label }), el('b', fmt.hhmm(s.hhmm)), el('span.gl-iss', iss.length ? iss.map(i => i.label).join(', ') : s.congKm != null ? `${fmt.km(s.congKm)} km congested` : fmt.pct(s.slowShare))));
    if (!t) G.io.observe(c);
    return c;
  }
  // Thumbnails: at most three requests at a time, newest wishes first.
  function wantThumb(cardEl) { G.queue.push(cardEl); pump(); }
  function pump() {
    while (G.loading < 3 && G.queue.length) {
      const c = G.queue.pop();
      if (!document.body.contains(c)) continue;
      const key = c.dataset.key, pid = S.project && S.project.id;
      if (!pid) return;
      G.loading++;
      argus.snapshots.thumb(pid, key).then(r => {
        if (!r || !S.project || S.project.id !== pid) return;
        const url = `${A.dataUrl(r.rel)}?v=${r.v}`;
        G.thumbs.set(key, url);
        const im = c.querySelector('img');
        if (im) im.src = url;
      }).catch(() => { /* no image: the card stays blank */ }).finally(() => { G.loading--; pump(); });
    }
  }
  function updateCards() {
    for (const c of document.querySelectorAll('#glGrid .gl-card')) {
      const k = c.dataset.key;
      c.classList.toggle('on', k === G.sel);
      c.classList.toggle('multi', G.multi.has(k));
      const tick = c.querySelector('.gl-tick');
      if (G.multi.has(k) && !tick) c.querySelector('.gl-th').append(el('span.gl-tick', icon('check', 's14')));
      else if (!G.multi.has(k) && tick) tick.remove();
    }
  }
  function onCard(e, s) {
    if (e.ctrlKey || e.metaKey) {
      if (G.multi.has(s.key)) G.multi.delete(s.key); else G.multi.add(s.key);
      if (G.sel && !G.multi.size) G.multi.add(G.sel);
      G.anchor = s.key;
    } else if (e.shiftKey && G.anchor) {
      const l = shown(), a = l.findIndex(x => x.key === G.anchor), b = l.findIndex(x => x.key === s.key);
      if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) G.multi.add(l[i].key);
    } else {
      G.multi.clear();
      G.anchor = s.key;
      select(s.key);
      return;
    }
    updateCards(); renderSelBar();
  }
  function select(key, scroll) {
    G.sel = key;
    updateCards(); renderSelBar(); renderSide();
    if (scroll) { const c = document.querySelector(`#glGrid .gl-card[data-key="${key}"]`); if (c) c.scrollIntoView({ block: 'nearest' }); }
  }
  const targets = () => (G.multi.size ? [...G.multi] : G.sel ? [G.sel] : []);
  function renderSelBar() {
    const bar = $('#glSelBar');
    clear(bar);
    bar.classList.toggle('on', G.multi.size > 0);
    if (!G.multi.size) return;
    const ks = [...G.multi];
    bar.append(el('b', `${ks.length} selected`),
      btn('Mark valid', 'check', () => setState(ks, 'valid'), { cls: '.sm' }),
      btn('Mark invalid…', 'eyeoff', () => markInvalid(ks), { cls: '.sm' }),
      btn('Restore', 'undo', () => setState(ks, 'clear'), { cls: '.sm', disabled: !ks.some(k => (byKey(k) || {}).review), title: 'Back to unreviewed (included in the analysis)' }),
      btn('Reprocess', 'refresh', () => reprocess(ks), { cls: '.sm' }),
      btn('Compare', 'columns', () => compareSelected(), { cls: '.sm', disabled: ks.length !== 2 }),
      btn('Delete…', 'trash', () => remove(ks), { cls: '.sm' }),
      el('div.spacer'),
      el('button.btn.ghost.sm', { onclick: () => { G.multi.clear(); updateCards(); renderSelBar(); } }, 'Select none'));
  }

  // ---------------- detail panel ----------------
  function renderSide() {
    const side = $('#glSide');
    const s = G.sel ? byKey(G.sel) : null;
    // The same snapshot again (the checks finished, or a new snapshot arrived): its details stay, and stand still on the
    // screen while they are read, although the list of checks above them grows or shrinks.
    const same = !!s && side.dataset.key === s.key, top = same ? side.scrollTop : 0, old = same ? side.querySelector('.gl-det') : null, y = old && old.offsetTop < top + side.clientHeight / 2 ? old.offsetTop - top : null;
    side.dataset.key = s ? s.key : '';
    side.classList.toggle('on', !!s);
    clear(side);
    if (!s) return;
    const l = shown(), i = l.findIndex(x => x.key === s.key);
    const st = STATUS[s.status];
    side.append(el('div.gl-side-h',
      el('div', { style: { minWidth: 0 } }, el('h3', `${fmt.dow(s.date)} ${when(s)}`), el('div.gl-st', el('span.gl-dot.' + st.cls), st.label, s.excluded ? ' · excluded from the analysis' : s.review === 'valid' ? ' · marked valid' : '')),
      el('div.spacer'),
      el('button.btn.ghost.icon', { title: 'Previous snapshot (←)', disabled: i <= 0, onclick: () => step(-1) }, icon('prev')),
      el('button.btn.ghost.icon', { title: 'Next snapshot (→)', disabled: i < 0 || i >= l.length - 1, onclick: () => step(1) }, icon('next')),
      el('button.btn.ghost.icon', { title: 'Close', onclick: () => { G.sel = null; updateCards(); renderSide(); } }, icon('close'))));
    const pv = el('div.gl-pv');
    const zp = zoomPan(pv);
    const setMode = m => { G.mode = m; zp.set(A.frameUrl(s.date, s.hhmm, m === 'processed' ? 'marked.jpg' : 'preview.jpg')); modeSeg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); cap.textContent = m === 'processed' ? 'Processed: the congestion Argus detected, on the base map' : 'Traffic map as captured (reduced; the full-size original opens with Full size)'; };
    const modeSeg = el('div.seg.sm', ...[['traffic', 'Traffic map'], ['processed', 'Processed']].map(([m, lab]) => el('button', { 'data-m': m, onclick: () => setMode(m) }, lab)));
    const cap = el('div.faint.gl-pvcap');
    side.append(pv, el('div.gl-pv-tools', modeSeg, el('div.spacer'), el('button.btn.sm', { title: 'Full-size viewer: zoom, pan, play, compare (Enter)', onclick: () => openViewer(s.key) }, icon('expand', 's14'), 'Full size')), cap);
    setMode(G.mode);
    side.append(reviewBlock(s));
    side.append(el('div.gl-sec', el('h4', 'Quality checks', A.explain.icon('dq.status', () => ({ fig: 'quality', s }))), el('ul.gl-checks', ...s.checks.map(c => el('li.' + c.status, el('span.gl-ci', icon(c.status === 'pass' ? 'check' : c.status === 'info' ? 'info' : 'warn', 's14')), el('div', el('b', c.label), el('div', c.detail)))))));
    const holder = old || el('div.gl-det', el('div.faint', 'Loading details…'));
    side.append(holder);
    side.scrollTop = y == null ? top : holder.offsetTop - y;
    const seq = ++G.dseq;
    argus.snapshots.detail(S.project.id, s.key).then(det => { if (seq === G.dseq) details(holder, det); }).catch(e => { if (seq === G.dseq) { clear(holder); holder.append(el('div.faint', e.message)); } });
  }
  function reviewBlock(s) {
    const state = s.excluded ? 'Invalid: left out of every analysis' : s.review === 'valid' ? 'Marked valid by a person' : 'Not reviewed';
    return el('div.gl-rev' + (s.excluded ? '.excl' : ''),
      el('div.gl-rev-s', icon(s.excluded ? 'eyeoff' : s.review === 'valid' ? 'check' : 'info', 's16'), el('div', el('b', state), s.excluded && s.reason ? el('div.faint', `Reason: ${s.reason}`) : null)),
      el('div.gl-rev-b',
        btn('Mark valid', 'check', () => setState([s.key], 'valid'), { cls: '.sm', disabled: s.review === 'valid', title: 'You checked this snapshot and it is usable (V)' }),
        s.excluded ? btn('Restore', 'undo', () => setState([s.key], 'clear'), { cls: '.sm', title: 'Put it back into the analysis' }) : btn('Mark invalid…', 'eyeoff', () => markInvalid([s.key]), { cls: '.sm', title: 'Leave it out of every analysis (I)' }),
        btn('Reprocess', 'refresh', () => reprocess([s.key]), { cls: '.sm', title: 'Analyse again from the original image with the current settings and road network' }),
        btn('Delete…', 'trash', () => remove([s.key]), { cls: '.sm' })),
      el('div.gl-rev-b',
        btn('Open on Network', 'network', () => { A.setView('network'); A.goTo(s.date, s.hhmm); }, { cls: '.sm.ghost' }),
        btn('Show in folder', 'folder', () => openFolder(s.key), { cls: '.sm.ghost' }),
        A.openValidation ? btn('Validate…', 'shield', () => A.openValidation({ snapshot: s.key }), { cls: '.sm.ghost', title: 'Review this snapshot on the Validation screen' }) : null));
  }
  function details(holder, d) {
    clear(holder);
    const tbl = rows => el('table.gl-kv', el('tbody', ...rows.filter(Boolean).map(([k, v, id]) => el('tr', el('th', k, id ? info(id) : null), el('td', v == null || v === '' ? '–' : v)))));
    const sec = (title, rows) => el('div.gl-sec', el('h4', title), tbl(rows));
    const p = d.processing, g = d.georef, r = d.results, c = d.capture;
    // The figures of this snapshot; its spots and road sections are read when a calculation is opened.
    const snap = { fig: 'snapshot', f: { date: d.date, hhmm: d.hhmm, stats: r.stats, linkSummary: r.links, spotCount: r.spots, captureMs: c.captureMs, missingTiles: c.missingTiles, grid: g && g.grid }, load: A.snapshotLoad(d.date, d.hhmm) };
    const info = id => A.explain.icon(id, () => (/^sa\./.test(id) ? { fig: 'area', geo: g, est: { nx: g && g.grid.nx, ny: g && g.grid.ny, tiles: g && g.grid.nx * g.grid.ny, zoom: g && g.zoom, insideShare: d.studyArea.insideShare } } : snap));
    const stale = p.netFetched && p.obsNet !== p.netFetched;
    holder.append(
      sec('Capture', [
        ['Scheduled slot', `${fmt.dmy(d.date)} ${fmt.hhmm(d.hhmm)}`],
        ['Taken', fmt.inZone(d.takenAt) ? `${fmt.inZone(d.takenAt).dmy} ${fmt.inZone(d.takenAt).hms}` : 'not recorded'],
        ['Traffic data source', d.source.label + (d.source.simulated ? ' (simulated)' : '')],
        ['Status', c.missingTiles ? `${fmt.n(c.missingTiles)} of ${fmt.n(c.tiles)} tiles missing` : `complete (${fmt.n(c.tiles)} tiles)`, 'col.missingTiles'],
        ['Capture time', c.captureMs ? `${Math.max(1, Math.round(c.captureMs / 1000))} s` : null, 'col.duration'],
        ['Captured by', c.appVersion ? `Replicity Argus ${c.appVersion}` : null]]),
      sec('Image', [
        ['Dimensions', d.image.width ? `${fmt.n(d.image.width)} × ${fmt.n(d.image.height)} px` : null],
        ['Original', d.files.original.missing ? `${d.files.original.name} — missing` : `${d.files.original.name}, ${size(d.files.original.size)} (as delivered by the provider; never modified)`],
        ['Map as its service shows it', d.shown && d.files.shown ? `zoom ${Math.min(...d.shown.zooms)}–${Math.max(...d.shown.zooms)}, ${fmt.count(d.shown.tiles, 'tile')}${d.shown.missing ? `, ${fmt.n(d.shown.missing)} missing` : ''}, ${size(d.files.shown.size)}` : 'not stored; shown from the original'],
        ['Derived files', d.files.derived.map(f => `${f.name} ${size(f.size)}`).join(' · ')],
        ['Total on disk', size(d.files.totalBytes)]]),
      g ? sec('Georeferencing', [
        ['Coordinate system', g.crs],
        ['Zoom and grid', `zoom ${g.zoom}; tiles x ${g.grid.x0}–${g.grid.x0 + g.grid.nx - 1}, y ${g.grid.y0}–${g.grid.y0 + g.grid.ny - 1}`, 'sa.tiles'],
        ['Extent', `${g.bounds.s.toFixed(5)}–${g.bounds.n.toFixed(5)} N, ${g.bounds.w.toFixed(5)}–${g.bounds.e.toFixed(5)} E`],
        ['Ground resolution', `${g.mpp.toFixed(2)} m per pixel`, 'sa.resolution']]) : sec('Georeferencing', [['Tile grid', 'not recorded']]),
      sec('Study area', [
        ['Shape', `${d.studyArea.kind}${d.studyArea.name ? ` (${d.studyArea.name})` : ''}`],
        ['Analysis', d.studyArea.masked ? `only inside the study area (${d.studyArea.insideShare != null ? fmt.pct(d.studyArea.insideShare) + ' of the image' : 'masked'})` : 'the whole image', d.studyArea.masked && g ? 'sa.insideShare' : null]]),
      sec('Processing', [
        ['Analysed', p.analysedAt ? `${fmt.dmyhm(p.analysedAt)}${p.sensitivity ? ` · detection sensitivity ${p.sensitivity}` : ''}` : 'not analysed'],
        ['Road matching', p.matchedAt ? fmt.dmyhm(p.matchedAt) : p.netFetched ? 'not matched yet' : 'no road network yet'],
        ['Link observations', p.obsNet ? `road network of ${fmt.dmy(p.obsNet)}${stale ? ' — older than the current network (reprocess or prepare)' : ''}` : p.netFetched ? 'none yet' : '–']]),
      sec('Analysis results', [
        ['Traffic-coloured pixels', r.stats ? fmt.n(r.stats.trafficPx) : null, 'px.traffic'],
        ['Congested share', !r.stats ? null : r.stats.trafficPx ? `${fmt.pct(r.stats.slowShare)} (slow, heavy or severe)` : 'no traffic data', 'slowShare'],
        ['Congestion index', !r.stats ? null : r.stats.trafficPx ? r.stats.ci.toFixed(2) : 'no traffic data', 'ci'],
        ['Congestion spots', fmt.n(r.spots), 'spots'],
        r.links ? ['Congested road length', `${fmt.km(r.links.congKm)} km of ${fmt.km(r.links.coveredKm)} km observed`, 'congKm'] : null,
        r.links && r.roads.length ? ['Most congested roads', r.roads.map(t => `${t.label} (${fmt.m(t.v)})`).join(', '), 'congKm'] : null]));
    if (d.audit.length) holder.append(el('div.gl-sec', el('h4', 'History'), el('ul.gl-audit', ...d.audit.slice(-8).reverse().map(e => el('li', el('b', `#${e.seq} ${ACT[e.action] || e.action}`), ` ${fmt.dmyhm(e.at)}${e.by ? ' · ' + e.by : ''}${e.reason ? ' · ' + e.reason : ''}`)))));
  }
  const ACT = { valid: 'marked valid', invalid: 'marked invalid', clear: 'restored', reprocess: 'reprocessed', delete: 'deleted' };
  function step(n) {
    const l = shown();
    const i = l.findIndex(x => x.key === G.sel);
    const j = Math.max(0, Math.min(l.length - 1, (i < 0 ? 0 : i + n)));
    if (l[j]) select(l[j].key, true);
  }

  // ---------------- actions ----------------
  async function setState(keys, state, reason) {
    if (!keys.length) return;
    try {
      await argus.snapshots.setState(S.project.id, keys, state, reason || '');
      const n = keys.length === 1 ? `The snapshot of ${when(byKey(keys[0]) || { date: keys[0].slice(0, 10), hhmm: keys[0].slice(11) })}` : `${keys.length} snapshots`;
      toast(state === 'invalid' ? `${n} left out of the analysis` : state === 'valid' ? `${n} marked valid` : `${n} back in the analysis`, 'ok');
    } catch (e) { toast(e.message, 'err'); }
  }
  function markInvalid(keys) {
    const ks = keys.map(byKey).filter(Boolean);
    if (!ks.length) return;
    const first = issues(ks[0]).map(c => SUGGEST[c.id]).find(v => v != null);
    const sel = el('select', ...REASONS.map((r, i) => el('option', { value: r, selected: i === (first != null ? first : 6) }, r)));
    const txt = el('input', { type: 'text', placeholder: 'Details (optional)', maxlength: 300 });
    const m = A.modal({
      title: ks.length > 1 ? `Mark ${ks.length} snapshots invalid?` : `Mark ${when(ks[0])} invalid?`,
      sub: 'Invalid snapshots stay on disk but are left out of every analysis, chart and export until you restore them.',
      body: el('div.gl-inv', el('div.field', el('label', 'Reason'), sel), el('div.field', el('label', 'Details'), txt), el('div.faint', 'The change is recorded in the snapshot history with your name and the time.')),
      footer: [el('div.spacer'), el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', { onclick: () => { m.close(); setState(ks.map(k => k.key), 'invalid', sel.value + (txt.value.trim() ? `: ${txt.value.trim()}` : '')); } }, 'Mark invalid')],
    });
  }
  function bulkInvalid() {
    const ks = G.data.snapshots.filter(s => s.status === 'problem' && !s.excluded);
    if (!ks.length) { toast('Every snapshot with a problem is already excluded.'); return; }
    G.filt.status = 'problem'; render();
    G.multi = new Set(ks.map(s => s.key)); updateCards(); renderSelBar();
    markInvalid(ks.map(s => s.key));
  }
  async function reprocess(keys) {
    if (!keys.length) return;
    if (keys.length > 1 && !(await A.confirmBox(`Reprocess ${keys.length} snapshots?`, `Each snapshot is analysed again from its original image with the current detection settings, study area and road network (about 1–3 s each). The original images are not changed; the change is recorded in the snapshot history.`, 'Reprocess'))) return;
    G.reproc = true;
    try {
      const r = await argus.snapshots.reprocess(S.project.id, keys);
      const parts = [`${r.done.length} reprocessed`];
      if (r.failed.length) parts.push(`${r.failed.length} failed (${r.failed[0].reason})`);
      if (r.skipped.length) parts.push(`${r.skipped.length} skipped (${r.skipped[0].reason})`);
      toast(parts.join(', '), r.failed.length || (r.skipped.length && !r.done.length) ? 'err' : 'ok');
      G.thumbs.clear();
    } catch (e) { toast(e.message, 'err'); } finally { G.reproc = false; }
  }
  async function remove(keys) {
    const ks = keys.map(byKey).filter(Boolean);
    if (!ks.length) return;
    const bytes = ks.reduce((a, s) => a + (s.bytes || 0), 0);
    const ok = await A.confirmBox(ks.length === 1 ? `Delete the snapshot of ${when(ks[0])}?` : `Delete ${ks.length} snapshots?`,
      `${ks.length === 1 ? 'Its folder' : 'Their folders'} (${size(bytes)}, original and derived files) ${ks.length === 1 ? 'is' : 'are'} moved to the system trash, from where ${ks.length === 1 ? 'it' : 'they'} can be restored. ${ks.length === 1 ? 'It leaves' : 'They leave'} every analysis. To keep ${ks.length === 1 ? 'it' : 'them'} on disk but out of the analysis, mark ${ks.length === 1 ? 'it' : 'them'} invalid instead.`, 'Move to trash');
    if (!ok) return;
    try {
      const l = shown(), i = l.findIndex(x => x.key === G.sel);
      const r = await argus.snapshots.remove(S.project.id, ks.map(s => s.key), '');
      if (r.length) toast(`${r.length} snapshot${r.length === 1 ? '' : 's'} moved to ${r[0].where === 'trash' ? 'the trash' : 'the project’s .deleted folder'}`, 'ok');
      if (G.sel && ks.some(s => s.key === G.sel)) { const nx = l.slice(i + 1).find(x => !ks.some(s => s.key === x.key)); G.sel = nx ? nx.key : null; }
      G.multi.clear();
    } catch (e) { toast(e.message, 'err'); }
  }
  async function openFolder(key) {
    try { await argus.snapshots.openFolder(S.project.id, key || null); } catch (e) { toast(e.message, 'err'); }
  }
  function moreMenu(anchor) {
    const d = G.data;
    A.menu(anchor, [
      { label: 'Check the originals again', icon: 'refresh', sub: 'Re-read every original image (integrity and repeats)', disabled: !d || !d.snapshots.length || G.checking, onClick: () => runQa() },
      { label: 'Reprocess shown snapshots…', icon: 'refresh', sub: 'Analyse again from the originals with the current settings', disabled: !shown().length, onClick: () => reprocess(shown().map(s => s.key)) },
      '-',
      { label: 'Snapshot history', icon: 'clock', sub: 'Every review, reprocessing and deletion', onClick: () => history() },
    ]);
  }
  async function history() {
    let a;
    try { a = await argus.snapshots.audit(S.project.id); } catch (e) { toast(e.message, 'err'); return; }
    A.modal({ title: 'Snapshot history', sub: 'Every review change, reprocessing and deletion, newest first. Entries are never removed.', cls: 'gl-histm',
      body: a.length ? el('table.db-tbl', el('thead', el('tr', el('th', '#'), el('th', 'When'), el('th', 'Action'), el('th', 'Snapshots'), el('th', 'Reason'), el('th', 'By'))),
        el('tbody', ...a.slice().reverse().map(e => el('tr', el('td', String(e.seq)), el('td', fmt.dmyhm(e.at)), el('td', ACT[e.action] || e.action),
          el('td', e.keys.length > 3 ? `${e.keys.slice(0, 3).map(k => `${fmt.dmy(k.slice(0, 10))} ${fmt.hhmm(k.slice(11))}`).join(', ')} and ${e.keys.length - 3} more` : e.keys.map(k => `${fmt.dmy(k.slice(0, 10))} ${fmt.hhmm(k.slice(11))}`).join(', ')),
          el('td', e.reason || ''), el('td', e.by || ''))))) : el('div.faint', { style: { padding: '16px' } }, 'Nothing has been reviewed, reprocessed or deleted yet.'),
    });
  }
  function compareSelected() {
    const ks = G.multi.size === 2 ? [...G.multi] : null;
    if (!ks) { toast('Select two snapshots with Ctrl+click, then Compare.'); return; }
    const [a, b] = ks.sort();
    openViewer(a, { compare: b });
  }

  // ---------------- keyboard ----------------
  function onKey(e) {
    if (S.view !== 'gallery' || G.viewer || document.querySelector('.overlay') || e.altKey) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const s = G.sel ? byKey(G.sel) : null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowDown' ? cols() : 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowUp' ? -cols() : -1); }
    else if (e.key === 'Enter' && s) { e.preventDefault(); openViewer(s.key); }
    else if (e.key === 'Escape' && (G.multi.size || G.sel)) { G.multi.clear(); if (!G.multi.size) G.sel = null; updateCards(); renderSelBar(); renderSide(); }
    else if ((e.key === 'v' || e.key === 'V') && targets().length && !e.ctrlKey) setState(targets(), 'valid');
    else if ((e.key === 'i' || e.key === 'I') && targets().length && !e.ctrlKey) markInvalid(targets());
    else if (e.key === 'Delete' && targets().length) remove(targets());
  }
  function cols() {
    const c = document.querySelector('#glGrid .gl-card');
    const sec = c && c.parentElement;
    return c && sec ? Math.max(1, Math.round(sec.clientWidth / (c.offsetWidth + 10))) : 1;
  }

  // ---------------- zoom and pan ----------------
  // An image that fits its box, zooms with the wheel around the pointer, pans by dragging; double-click switches
  // between fitted and 1:1. opts.onChange(t) reports the view ({ s, x, y } per natural pixel) for synchronised panes.
  function zoomPan(host, opts = {}) {
    const img = el('img.gl-zimg', { draggable: false, alt: '' });
    const box = el('div.gl-zp', img);
    host.append(box);
    let s = 1, x = 0, y = 0, nw = 0, nh = 0, fitted = true, drag = null;
    const apply = () => { img.style.transform = `translate(${x}px, ${y}px) scale(${s})`; };
    const emit = () => { if (opts.onChange) opts.onChange({ s, x, y, nw }); };
    const fit = () => {
      const r = box.getBoundingClientRect();
      if (!nw || !r.width) return;
      s = Math.min(r.width / nw, r.height / nh); x = (r.width - nw * s) / 2; y = (r.height - nh * s) / 2; fitted = true; apply();
    };
    const zoomAt = (f, cx, cy) => {
      const r = box.getBoundingClientRect();
      const fitS = Math.min(r.width / nw, r.height / nh);
      const ns = Math.max(fitS * 0.5, Math.min(8, s * f));
      if (cx == null) { cx = r.width / 2; cy = r.height / 2; }
      x = cx - (cx - x) * ns / s; y = cy - (cy - y) * ns / s; s = ns; fitted = false; apply(); emit();
    };
    img.addEventListener('load', () => {
      const same = nw === img.naturalWidth && nh === img.naturalHeight;
      const k = nw && !same ? nw / img.naturalWidth : 1;
      nw = img.naturalWidth; nh = img.naturalHeight;
      if (fitted || !k) fit(); else { s *= k; apply(); }
      box.classList.remove('loading');
    });
    img.addEventListener('error', () => box.classList.add('err'));
    box.addEventListener('wheel', e => { if (!nw) return; e.preventDefault(); const r = box.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    box.addEventListener('pointerdown', e => { if (e.button !== 0) return; drag = { px: e.clientX, py: e.clientY, x, y }; box.setPointerCapture(e.pointerId); box.classList.add('drag'); });
    box.addEventListener('pointermove', e => { if (!drag) return; x = drag.x + e.clientX - drag.px; y = drag.y + e.clientY - drag.py; fitted = false; apply(); emit(); });
    const end = () => { drag = null; box.classList.remove('drag'); };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    box.addEventListener('dblclick', e => { if (!nw) return; if (fitted) { const r = box.getBoundingClientRect(); zoomAt(1 / s, e.clientX - r.left, e.clientY - r.top); } else { fit(); emit(); } });
    new ResizeObserver(() => { if (fitted) fit(); }).observe(box);
    return {
      el: box,
      set(src) { if (img.getAttribute('src') !== src) { box.classList.add('loading'); box.classList.remove('err'); img.src = src; } },
      fit() { fit(); emit(); }, zoom(f) { if (nw) zoomAt(f); }, actual() { if (nw) zoomAt(1 / s); },
      view: () => ({ s, x, y, nw }),
      put(t) { if (!nw || !t.nw) return; const k = nw / t.nw; s = t.s / k; x = t.x; y = t.y; fitted = false; apply(); },
    };
  }

  // ---------------- full-size viewer ----------------
  /* One picture of the viewer in the modes "map" (the map as its service draws it at every zoom), "original" (the analysed image
     as it was delivered) and "processed" (what Argus found). Map and processed come from A.MapViewer; without the module that
     draws it, the stored images are shown. onChange: the user zoomed or moved it. */
  function bigPicture(host, onChange = () => {}) {
    const onMap = el('div.gl-vmap'), onImg = el('div.gl-vimg');
    host.append(onMap, onImg);
    const zp = zoomPan(onImg, { onChange: () => onChange() });
    const mv = new A.MapViewer(onMap, {
      onView: () => onChange(),
      overlay: (ctx, v, at) => A.drawAoi(ctx, v.fr, at.s, at.tx, at.ty, { dim: v.mode === 'marked' ? 0.3 : 0, size: v.size() }),
    });
    let map = false;
    return {
      hasMap: !mv.off, viewer: mv,
      async set(s, mode) {
        map = !mv.off && mode !== 'original';
        onMap.classList.toggle('hidden', !map); onImg.classList.toggle('hidden', map);
        if (!map) { zp.set(A.frameUrl(s.date, s.hhmm, mode === 'processed' ? 'marked.jpg' : 'traffic.png')); return; }
        onMap.classList.remove('err');
        try { await mv.show(await A.getFrame(s.date, s.hhmm), mode === 'processed' ? 'marked' : 'traffic'); } catch { mv.show(null); onMap.classList.add('err'); }
      },
      // The next picture of a time-lapse is read ahead.
      ahead(s, mode) { if (map) A.getFrame(s.date, s.hhmm).then(fr => mv.preload(fr, mode === 'processed' ? 'marked' : 'traffic')).catch(() => {}); else { const pre = new Image(); pre.src = A.frameUrl(s.date, s.hhmm, mode === 'processed' ? 'marked.jpg' : 'traffic.png'); } },
      zoom: f => (map ? mv.zoom(f) : zp.zoom(f)), fit: () => { (map ? mv : zp).fit(); onChange(); }, actual: () => { if (!map) { zp.actual(); return; } mv.to(1); onChange(); },
      view: () => (map ? { map, s: mv.s, tx: mv.tx, ty: mv.ty } : zp.view()),
      put(v) { if (!!v.map !== map) return; if (map) { if (mv.fr) mv.put(v); } else zp.put(v); },
      destroy() { mv.destroy(); },
    };
  }
  function openViewer(key, o = {}) {
    if (G.viewer) G.viewer.close();
    const list = shown();
    let i = Math.max(0, list.findIndex(s => s.key === key));
    if (!list.length) return;
    const V = { mode: 'map', cmp: o.compare || null, timer: null, fps: 2 };
    const ov = el('div.gl-viewer', { role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
    const title = el('div.gl-vt');
    const panes = el('div.gl-vpanes');
    const capA = el('div.gl-vcap'), capB = el('div.gl-vcap');
    const paneA = el('div.gl-vpane'), paneB = el('div.gl-vpane');
    let zb = null;
    // Side by side both show the same place: moving one moves the other.
    const za = bigPicture(paneA, () => { if (zb) zb.put(za.view()); });
    if (!za.hasMap) V.mode = 'original';
    paneA.append(capA);
    panes.append(paneA);
    const label = s => `${fmt.dow(s.date)} ${when(s)} · ${STATUS[s.status].label}${s.excluded ? ' · excluded' : ''}`;
    const playBtn = el('button.btn.ghost.icon', { title: 'Play / pause (Space)', onclick: () => toggle() }, icon('play'));
    const fpsSel = el('select', { title: 'Speed', onchange: e => { V.fps = +e.target.value; if (V.timer) { stop(); toggle(); } } }, ...[1, 2, 4, 8].map(f => el('option', { value: f, selected: f === V.fps }, `${f} per second`)));
    const modeSeg = el('div.seg.sm', ...[['map', 'Map'], ['original', 'Original'], ['processed', 'Processed']].slice(za.hasMap ? 0 : 1).map(([m, l]) => el('button' + (V.mode === m ? '.on' : ''), { 'data-m': m, onclick: () => { V.mode = m; modeSeg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); show(); } }, l)));
    const cmpSel = el('select', { title: 'Compare with another snapshot', onchange: e => { V.cmp = e.target.value || null; layout(); show(); } }, el('option', { value: '' }, 'Compare with…'), ...list.map(s => el('option', { value: s.key, selected: s.key === V.cmp }, when(s))));
    ov.append(el('div.gl-vbar',
      el('button.btn.ghost.icon', { title: 'Previous (←)', onclick: () => go(-1) }, icon('prev')), playBtn,
      el('button.btn.ghost.icon', { title: 'Next (→)', onclick: () => go(1) }, icon('next')), fpsSel, title, el('div.spacer'), modeSeg, cmpSel,
      el('button.btn.ghost.icon', { title: 'Zoom out (−)', onclick: () => za.zoom(1 / 1.4) }, icon('zoomout')),
      el('button.btn.ghost.icon', { title: 'Fit (0)', onclick: () => za.fit() }, icon('fit')),
      el('button.btn.ghost.sm', { title: 'The size at which the image was captured and analysed (1)', onclick: () => za.actual() }, '1:1'),
      el('button.btn.ghost.icon', { title: 'Zoom in (+)', onclick: () => za.zoom(1.4) }, icon('zoomin')),
      el('button.btn.ghost.icon', { title: 'Close (Esc)', onclick: () => close() }, icon('close'))), panes,
    el('div.gl-vfoot.faint', 'Map: the traffic map as its service draws it at each zoom. Original: the image that was analysed, as delivered by the provider (never modified). Processed: the congestion Argus detected, drawn on the base map. Wheel to zoom, drag to pan.'));
    function layout() {
      if (V.cmp && !paneB.isConnected) { panes.append(paneB); zb = bigPicture(paneB, () => { if (zb) za.put(zb.view()); }); paneB.append(capB); }
      if (!V.cmp && paneB.isConnected) { zb.destroy(); paneB.remove(); clear(paneB); zb = null; }
      panes.classList.toggle('two', !!V.cmp);
    }
    function show() {
      const s = list[i];
      title.textContent = `${label(s)}  (${i + 1} of ${list.length})`;
      za.set(s, V.mode);
      capA.textContent = V.cmp ? `A · ${when(s)}` : '';
      if (V.cmp && zb) { const b = byKey(V.cmp); if (b) { zb.set(b, V.mode); capB.textContent = `B · ${when(b)} · ${STATUS[b.status].label}`; } }
      const nx = list[i + 1];
      if (nx && V.timer) za.ahead(nx, V.mode);
      if (G.sel !== s.key) { G.sel = s.key; updateCards(); }
    }
    function go(n) { const j = i + n; if (j < 0 || j >= list.length) { stop(); return; } i = j; show(); }
    function stop() { if (V.timer) { clearInterval(V.timer); V.timer = null; } clear(playBtn); playBtn.append(icon('play')); }
    function toggle() {
      if (V.timer) { stop(); return; }
      if (i >= list.length - 1) i = -1;
      V.timer = setInterval(() => go(1), 1000 / V.fps);
      clear(playBtn); playBtn.append(icon('pause'));
      go(1);
    }
    function close() { stop(); za.destroy(); if (zb) zb.destroy(); ov.remove(); document.removeEventListener('keydown', onKey, true); G.viewer = null; renderSide(); }
    // The viewer covers the window: it takes every key (except Ctrl/Cmd shortcuts and F1) so nothing behind reacts.
    function onKey(e) {
      if (!G.viewer || e.ctrlKey || e.metaKey || e.key === 'F1') return;
      e.stopPropagation();
      const k = e.key;
      if (k === 'Escape') { e.preventDefault(); close(); }
      else if (k === 'ArrowRight') { e.preventDefault(); stop(); go(1); }
      else if (k === 'ArrowLeft') { e.preventDefault(); stop(); go(-1); }
      else if (k === ' ') { e.preventDefault(); toggle(); }
      else if (k === '+' || k === '=') za.zoom(1.4);
      else if (k === '-') za.zoom(1 / 1.4);
      else if (k === '0') za.fit();
      else if (k === '1') za.actual();
    }
    document.addEventListener('keydown', onKey, true);
    document.body.append(ov);
    ov.focus({ preventScroll: true });
    G.viewer = { close, pictures: () => [za, zb].filter(Boolean) };
    layout(); show();
    if (o.play) toggle();
  }
})();
