'use strict';
/* Project home screen: shown at start-up and from the Home button in the top bar.
   Create, open (this PC or another folder), import an archive, search, filter, sort, rename and delete projects.
   Nothing opens until the user picks a project. */
(function () {
  const { el, $, clear, icon, fmt, toast, menu, modal } = A;
  const S = A.S;
  let data = null, q = '', filter = 'all', sort = localStorage.getItem('argus.homeSort') || 'modified';
  let root = null, grid = null, recentRow = null, countEl = null, backBtn = null, searchIn = null, footEl = null;
  let thumbObs = null, searchTimer = null, loading = null;

  const FILTERS = [['all', 'All'], ['capturing', 'Capturing'], ['snapshots', 'With data'], ['empty', 'No data yet'], ['other', 'Other folders']];
  const SORTS = [['modified', 'Last modified'], ['opened', 'Last opened'], ['name', 'Name (A–Z)'], ['created', 'Newest first'], ['snapshots', 'Most snapshots']];

  // ISO time of a snapshot folder ('YYYY-MM-DD', 'HHMM'), local time.
  const snapIso = s => (s ? `${s.date}T${s.hhmm.slice(0, 2)}:${s.hhmm.slice(2)}:00` : null);
  const ts = d => (d ? new Date(d).getTime() || 0 : 0);
  function modifiedOf(p) { return Math.max(ts(p.updated), ts(snapIso(p.lastSnapshot)), ts(p.created)); }

  function build() {
    root = el('div#home.home.hidden', { role: 'main', 'aria-label': 'Projects' });
    backBtn = el('button.btn.home-back.hidden', { onclick: () => hide() }, icon('prev', 's16'), el('span'));
    const top = el('header.home-top',
      el('div.brand', el('img', { src: 'assets/wordmark-white.png', alt: 'Replicity' }), el('span.sep'), el('span.product', 'ARGUS'), el('span.tag', 'Congestion intelligence')),
      el('div.spacer'), backBtn,
      el('button.tb-icon', { title: 'Help (F1)', onclick: () => A.openManual && A.openManual() }, icon('help')),
      el('button.tb-icon', { title: 'Settings', onclick: () => A.openSettings() }, icon('gear')));
    const act = (cls, ic, title, sub, fn, id) => el('button.hact' + cls, { onclick: fn, id }, el('span.hact-ic', icon(ic, 's20')), el('span.hact-t', el('b', title), el('span', sub)));
    const hero = el('section.home-hero',
      el('div.hh-text', el('h1', 'Projects'), el('p', 'Open a congestion study, or start a new one. A project opens only when you choose it.')),
      el('div.hh-acts',
        act('.primary', 'plus', 'New project', 'Search a place, draw or import ward boundaries', () => A.newProject(), 'homeNew'),
        act('', 'folder', 'Open project folder…', 'A project stored in another folder or drive', openFolder, 'homeOpen'),
        act('', 'archive', 'Import project archive…', 'An Argus project .zip from another computer', importArchive, 'homeImport')));
    recentRow = el('div.rec-row');
    const recent = el('section.home-recent.hidden', el('h2', 'Recently opened'), recentRow);
    searchIn = el('input.input.home-search', { type: 'search', placeholder: 'Search by name, city or folder', 'aria-label': 'Search projects', spellcheck: false });
    searchIn.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { q = searchIn.value.trim().toLowerCase(); renderGrid(); }, 120); });
    searchIn.addEventListener('keydown', e => { if (e.key === 'Enter') { const first = grid.querySelector('.pcard:not(.missing)'); if (first) first.click(); } });
    const seg = el('div.seg.home-filter', { role: 'tablist' }, FILTERS.map(([k, l]) => el('button', { 'data-k': k, class: k === filter ? 'on' : '', onclick: e => { filter = k; for (const b of seg.children) b.classList.toggle('on', b === e.currentTarget); renderGrid(); } }, l)));
    const sortSel = el('select.input.home-sort', { 'aria-label': 'Sort projects', title: 'Sort' }, SORTS.map(([k, l]) => el('option', { value: k, selected: k === sort }, l)));
    sortSel.addEventListener('change', () => { sort = sortSel.value; localStorage.setItem('argus.homeSort', sort); renderGrid(); });
    countEl = el('span.home-count');
    grid = el('div.home-grid');
    footEl = el('div.home-foot');
    const all = el('section.home-all',
      el('div.home-tools', el('h2', 'All projects ', countEl), el('div.spacer'), el('div.home-searchbox', icon('search', 's16'), searchIn), seg, el('div.home-sortbox', icon('sort', 's16'), sortSel)),
      grid, footEl);
    root.append(top, el('div.home-scroll', el('div.home-wrap', hero, recent, all)));
    document.body.append(root);
    thumbObs = new IntersectionObserver(entries => {
      for (const en of entries) if (en.isIntersecting) { thumbObs.unobserve(en.target); loadThumb(en.target); }
    }, { root: root.querySelector('.home-scroll'), rootMargin: '200px' });
  }

  // ---------- data ----------
  async function refresh() {
    if (loading) return loading;
    loading = (async () => {
      try { data = await argus.projects.summaries(); } catch (e) { data = { projects: [], recent: [], root: '' }; toast('Projects could not be listed: ' + e.message, 'err'); }
      loading = null;
      render();
      lookForFolders();
    })();
    return loading;
  }
  A.refreshHome = () => { if (root && !root.classList.contains('hidden')) refresh(); };
  // While a folder is missing (its drive is not connected), it is looked for every 10 s and shown when it is back.
  let awayTimer = null;
  function lookForFolders() {
    clearTimeout(awayTimer);
    const ids = data.projects.filter(p => p.missing).map(p => p.id);
    if (!data.rootMissing && !ids.length) return;
    awayTimer = setTimeout(async () => {
      if (!A.homeVisible()) return; // read again when this screen is shown
      let r = null; try { r = await argus.projects.back(ids); } catch { /* asked again */ }
      if (r && ((data.rootMissing && r.root) || r.ids.length)) refresh(); else lookForFolders();
    }, 10000);
  }
  // The cards show the state of the captures: read again when one starts, ends or is paused.
  let states = '';
  argus.on.capture(st => {
    const s = (st.active || []).map(j => `${j.projectId} ${j.status}`).sort().join();
    if (s !== states && A.homeVisible() && data) refresh();
    states = s;
  });
  const AWAY = 'The projects folder cannot be reached';
  // For commands that need the projects folder: false, and a message, while it is missing.
  A.hasProjectsFolder = () => { if (!data || !data.rootMissing) return true; toast(`${AWAY}: ${data.root}. Connect its drive, or choose another folder in Settings.`, 'err'); return false; };

  function matches(p) {
    if (q) {
      const hay = `${p.name} ${p.city || ''} ${p.id} ${p.folder || ''}`.toLowerCase();
      if (!q.split(/\s+/).every(t => hay.includes(t))) return false;
    }
    if (filter === 'capturing') return !!(p.capturing || p.capturingNow);
    if (filter === 'snapshots') return p.snapshots > 0 || !!p.travelTimes;
    if (filter === 'empty') return !p.missing && !p.snapshots && !p.travelTimes;
    if (filter === 'other') return !!p.external;
    return true;
  }
  function sorted(list) {
    const by = {
      modified: (a, b) => modifiedOf(b) - modifiedOf(a),
      opened: (a, b) => ts(b.openedAt) - ts(a.openedAt) || modifiedOf(b) - modifiedOf(a),
      name: (a, b) => String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base', numeric: true }),
      created: (a, b) => ts(b.created) - ts(a.created),
      snapshots: (a, b) => (b.snapshots || 0) - (a.snapshots || 0),
    }[sort];
    return list.slice().sort((a, b) => (a.missing ? 1 : 0) - (b.missing ? 1 : 0) || by(a, b));
  }

  // ---------- rendering ----------
  function render() {
    if (!root || !data) return;
    const cur = S.project;
    backBtn.classList.toggle('hidden', !cur);
    if (cur) backBtn.lastChild.textContent = `Back to ${cur.name}`;
    // Recently opened: up to six that still exist.
    const byId = new Map(data.projects.map(p => [p.id, p]));
    const rec = (data.recent || []).map(id => byId.get(id)).filter(p => p && !p.missing).slice(0, 6);
    clear(recentRow);
    for (const p of rec) {
      recentRow.append(el('button.rec-card', { title: `Open ${p.name}`, onclick: () => open(p.id), 'data-id': p.id },
        el('span.rc-ic', icon('map', 's16')),
        el('span.rc-t', el('b', p.name), el('span', [p.city ? p.city.split(',')[0] : null, p.openedAt ? `opened ${fmt.when(p.openedAt)}` : null].filter(Boolean).join(' · ')))));
    }
    recentRow.parentNode.classList.toggle('hidden', !rec.length || data.projects.length < 2);
    clear(footEl).append(icon('folder', 's14'), el('span', 'Projects folder: '), el('span.selectable.mono', data.root || ''),
      el('button.btn.sm.ghost', { onclick: () => argus.openPath(data.root) }, 'Open folder'),
      el('button.btn.sm.ghost', { onclick: () => A.openSettings() }, 'Change…'),
      el('div.spacer'), el('span.num', `Replicity Argus ${S.settings ? S.settings.version : ''}`));
    renderGrid();
  }
  function renderGrid() {
    if (!grid || !data) return;
    const list = sorted(data.projects.filter(matches));
    countEl.textContent = data.projects.length ? `${list.length === data.projects.length ? list.length : `${list.length} of ${data.projects.length}`}` : '';
    clear(grid);
    if (data.rootMissing) {
      grid.append(el('div.home-empty.home-away', { role: 'alert' },
        el('div.he-ic', icon('folder', 's20')),
        el('h3', AWAY),
        el('p.selectable.mono', data.root),
        el('p', 'If the folder is on a USB or network drive, connect it: Argus looks for it every 10 seconds, shows the projects as soon as it is back, and their captures go on. If the folder was moved, choose its new place. Nothing was changed or deleted by Argus.'),
        el('div.row', { style: { justifyContent: 'center' } },
          el('button.btn.accent', { onclick: e => A.busy(e.currentTarget, refresh) }, 'Look again'),
          el('button.btn', { onclick: () => A.openSettings() }, icon('gear', 's16'), 'Choose another folder…'))));
      if (!data.projects.length) return;
    }
    if (!data.projects.length) {
      grid.append(el('div.home-empty',
        el('div.he-ic', icon('map', 's20')),
        el('h3', 'No projects yet'),
        el('p', 'Create a project for the city or wards you want to study. You can search for a place and draw the study area, or import ward boundaries from a KML, KMZ or GeoJSON file.'),
        el('div.row', { style: { justifyContent: 'center' } },
          el('button.btn.accent', { onclick: () => A.newProject() }, icon('plus', 's16'), 'New project'),
          el('button.btn', { onclick: openFolder }, icon('folder', 's16'), 'Open project folder…'))));
      return;
    }
    if (!list.length) {
      grid.append(el('div.home-empty.small', el('h3', 'No projects match'), el('p', 'Change the search text or the filter.'),
        el('button.btn', { onclick: () => { searchIn.value = ''; q = ''; filter = 'all'; for (const b of root.querySelectorAll('.home-filter button')) b.classList.toggle('on', b.dataset.k === 'all'); renderGrid(); } }, 'Show all projects')));
      return;
    }
    for (const p of list) grid.append(card(p));
  }

  function outlineSvg(outline) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'pc-outline');
    if (!outline || !outline.length) return svg;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const ring of outline) for (const [x, y] of ring) { if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y; }
    const k = Math.cos((s + n) / 2 * Math.PI / 180);
    const W = Math.max(1e-9, (e - w) * k), H = Math.max(1e-9, n - s);
    const sc = Math.min(200 / W, 110 / H);
    const ox = (240 - W * sc) / 2, oy = (130 - H * sc) / 2;
    svg.setAttribute('viewBox', '0 0 240 130');
    const d = outline.map(ring => 'M' + ring.map(([x, y]) => `${(ox + (x - w) * k * sc).toFixed(1)},${(oy + (n - y) * sc).toFixed(1)}`).join('L') + 'Z').join('');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }
  function card(p) {
    if (p.missing || p.error) {
      return el('div.pcard.missing', { 'data-id': p.id },
        el('div.pc-thumb', el('div.pc-miss', icon('warn', 's20'), el('span', p.missing ? 'Folder not found' : 'Cannot be read'))),
        el('div.pc-body',
          el('div.pc-title', el('b', p.name || p.id)),
          el('div.pc-sub.selectable', p.error || p.external || ''),
          el('div.row', { style: { gap: '6px', marginTop: '6px' } },
            p.missing ? el('button.btn.sm', { onclick: () => openFolder() }, 'Locate…') : null,
            p.folder ? el('button.btn.sm', { onclick: () => argus.openPath(p.folder) }, 'Open folder') : null,
            p.external ? el('button.btn.sm', { onclick: async () => { await argus.projects.forget(p.id); refresh(); } }, 'Remove from list') : null)));
    }
    const thumb = el('div.pc-thumb', { 'data-id': p.id, 'data-thumb': p.thumb ? '1' : '' }, outlineSvg(p.outline));
    const badges = el('div.pc-badges');
    if (p.capturingNow) badges.append(el('span.badge.live', el('i'), 'Capturing'));
    else if (p.capturing) badges.append(el('span.badge', icon(p.captureStatus === 'paused' ? 'pause' : 'clock', 's14'), p.captureStatus === 'paused' ? 'Capture paused' : 'Capture scheduled'));
    else if (p.captureStatus === 'failed') badges.append(el('span.badge.warn', icon('warn', 's14'), 'Capture failed'));
    if (p.external) badges.append(el('span.badge', { title: p.folder }, icon('folder', 's14'), 'Other folder'));
    if (p.areaIssue) badges.append(el('span.badge.warn', { title: p.areaIssue }, icon('warn', 's14'), 'Check the area'));
    if (S.project && S.project.id === p.id) badges.append(el('span.badge.open', 'Open'));
    thumb.append(badges);
    const more = el('button.btn.ghost.icon.pc-more', { title: 'More actions', 'aria-label': `More actions for ${p.name}`, onclick: e => { e.stopPropagation(); cardMenu(e.currentTarget, p); } }, icon('more', 's16'));
    const facts = [
      p.snapshots || !p.travelTimes ? `${fmt.n(p.snapshots)} snapshot${p.snapshots === 1 ? '' : 's'}` : null,
      p.travelTimes ? `${fmt.n(p.travelTimes.readings)} travel-time reading${p.travelTimes.readings === 1 ? '' : 's'}` : null,
      p.areaKm2 != null ? `${p.areaKm2 >= 100 ? Math.round(p.areaKm2) : p.areaKm2.toFixed(p.areaKm2 < 10 ? 2 : 1)} km²` : null,
      p.wards ? `${p.wards} wards` : null,
    ].filter(Boolean);
    const days = [p.firstSnapshot && p.firstSnapshot.date, p.lastSnapshot && p.lastSnapshot.date, p.travelTimes && p.travelTimes.dateFrom, p.travelTimes && p.travelTimes.dateTo].filter(Boolean).sort();
    const range = days.length ? (days[0] === days[days.length - 1] ? fmt.dmy(days[0]) : `${fmt.dmy(days[0])} – ${fmt.dmy(days[days.length - 1])}`) : 'No snapshots yet';
    const c = el('div.pcard', { tabindex: 0, role: 'button', 'data-id': p.id, title: `Open ${p.name}`, 'aria-label': `Open project ${p.name}` },
      thumb,
      el('div.pc-body',
        el('div.pc-title', el('b', p.name), more),
        el('div.pc-sub', p.city || (p.external ? p.folder : '') || ' '),
        el('div.pc-facts', facts.join(' · ')),
        el('div.pc-dates',
          el('span', { title: 'Days with data' }, icon('calendar', 's14'), range),
          el('span', { title: `Created ${fmt.dmyhm(p.created)}` }, `Created ${fmt.dmy(p.created)}`),
          el('span', { title: 'Last change to the project or its snapshots' }, `Modified ${fmt.when(modifiedOf(p) ? new Date(modifiedOf(p)) : null)}`))));
    c.addEventListener('click', () => open(p.id));
    c.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(p.id); } });
    c.addEventListener('contextmenu', e => { e.preventDefault(); cardMenu(more, p); });
    if (p.thumb) thumbObs.observe(thumb);
    return c;
  }
  async function loadThumb(node) {
    const id = node.dataset.id;
    try {
      const t = await argus.projects.thumb(id);
      if (!t) return;
      const img = el('img.pc-img', { alt: '', draggable: 'false' });
      img.onload = () => { const o = node.querySelector('.pc-outline'); if (o) o.remove(); node.prepend(img); };
      img.src = `argus://app/data/${encodeURIComponent(id)}/${t.rel}?v=${t.v}`;
    } catch { /* outline stays */ }
  }
  function cardMenu(anchor, p) {
    const items = [
      { label: 'Open', icon: 'map', onClick: () => open(p.id) },
      { label: 'Rename…', icon: 'edit', onClick: () => rename(p) },
      { label: 'Show in folder', icon: 'folder', onClick: () => argus.openPath(p.folder) },
      '-',
    ];
    if (p.external) items.push({ label: 'Remove from list', sub: 'The folder is kept', icon: 'close', onClick: () => forget(p) });
    items.push({ label: 'Delete…', sub: 'Moves the folder to the trash', icon: 'trash', danger: true, onClick: () => remove(p) });
    menu(anchor, items);
  }

  // ---------- actions ----------
  async function open(id) {
    try {
      if (S.project && S.project.id === id) { hide(); return; }
      await A.openProject(id);
      hide();
    } catch (e) { toast(`The project could not be opened: ${e.message}`, 'err'); refresh(); }
  }
  A.renameProject = (p, done) => rename(p, done);
  function rename(p, done) {
    const inp = el('input.input', { value: p.name, maxlength: 120, 'aria-label': 'Project name' });
    const go = async () => {
      const v = inp.value.trim();
      if (!v) { toast('The name cannot be empty.', 'err'); return; }
      try {
        const np = await argus.projects.rename(p.id, v);
        m.close();
        if (S.project && S.project.id === p.id) { S.project = Object.assign(S.project, { name: np.name }); A.renderProjectButton && A.renderProjectButton(); }
        toast('Project renamed');
        refresh();
        if (done) done(np);
      } catch (e) { toast(e.message, 'err'); }
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    const m = modal({
      title: 'Rename project', sub: 'The folder name and project ID stay the same, so links and exports keep working.',
      body: el('div', { style: { padding: '16px 18px', width: '420px' } }, el('div.field', el('label', 'Project name'), inp)),
      footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', { onclick: go }, 'Rename')],
    });
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  }
  function remove(p) {
    if (p.capturingNow || p.capturing) { toast('This project has an active capture. Stop it on the Capture screen before deleting the project.', 'err'); return; }
    const m = modal({
      title: `Delete “${p.name}”?`,
      body: el('div', { style: { padding: '16px 18px', maxWidth: '480px', display: 'flex', flexDirection: 'column', gap: '8px' } },
        el('div', `The project folder, with ${fmt.n(p.snapshots)} snapshot${p.snapshots === 1 ? '' : 's'}${p.travelTimes ? `, ${fmt.n(p.travelTimes.readings)} travel-time readings` : ''}${p.wards ? `, ${p.wards} wards` : ''} and its analysis, is moved to the system trash. You can restore it from there.`),
        el('div.faint.selectable', { style: { fontSize: '12px', wordBreak: 'break-all' } }, p.folder)),
      footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary.danger-fill', {
        onclick: e => A.busy(e.currentTarget, async () => {
          try {
            const r = await argus.projects.remove(p.id);
            m.close();
            if (S.project && S.project.id === p.id) await A.closeProject();
            toast(r.where === 'trash' ? `“${p.name}” moved to the trash` : `“${p.name}” moved to ${r.where}`);
            refresh();
          } catch (err) { toast(err.message, 'err'); }
        }),
      }, icon('trash', 's16'), 'Move to trash')],
    });
  }
  async function forget(p) {
    await argus.projects.forget(p.id);
    if (S.project && S.project.id === p.id) await A.closeProject();
    toast(`“${p.name}” removed from the list. Its folder was not changed.`);
    refresh();
  }
  async function openFolder() {
    try {
      const r = await argus.projects.addFolder();
      if (!r || !r.length) return;
      await refresh();
      if (r.length === 1) { await open(r[0].id); return; }
      toast(`${fmt.count(r.length, 'project')} found in that folder${r.some(x => !x.existing) ? ' and added to the list' : ''}.`);
    } catch (e) { toast(e.message, 'err'); }
  }
  async function importArchive() {
    if (!argus.projects.importArchive) { toast('Importing project archives is not available in this build.', 'err'); return; }
    if (!A.hasProjectsFolder()) return;
    let prog = null;
    // The count comes from the main process while the files are unpacked; nothing is shown while the file is being chosen.
    const off = argus.on.task(t => {
      if (t.id !== 'import') return;
      if (!prog) prog = toast(t.message, 'info', { sticky: true }); else prog.text(t.message);
    });
    const done = () => { if (typeof off === 'function') off(); if (prog) prog.close(); prog = null; };
    try {
      const r = await argus.projects.importArchive();
      done();
      if (!r) return;
      await refresh();
      toast(`Imported “${r.name}”${r.files ? ` (${fmt.n(r.files)} files)` : ''}.`, 'ok', { actions: [{ label: 'Open', onClick: () => open(r.id) }] });
    } catch (e) { done(); toast(e.message, 'err'); }
  }

  // ---------- show / hide ----------
  function show() {
    if (!root) build();
    if (S.playing && A.play) A.play();
    document.body.classList.add('at-home');
    root.classList.remove('hidden');
    refresh();
    setTimeout(() => { if (searchIn && data && data.projects.length > 8) searchIn.focus({ preventScroll: true }); }, 60);
  }
  function hide() {
    if (!S.project || !root) return;
    root.classList.add('hidden');
    document.body.classList.remove('at-home');
    A.bus.emit('layout');
  }
  A.showHome = show;
  A.hideHome = hide;
  A.homeVisible = () => !!root && !root.classList.contains('hidden');
  document.addEventListener('keydown', e => {
    if (!A.homeVisible() || document.querySelector('.overlay') || e.defaultPrevented) return;
    if (e.key === 'Escape' && S.project) { hide(); e.preventDefault(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { searchIn.focus(); searchIn.select(); e.preventDefault(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { A.newProject(); e.preventDefault(); }
  });
})();
