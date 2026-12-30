'use strict';
/* The frame of the window: top bar, the rail with the screens (they come from the module.json files), keyboard, layout. */
(function () {
  const { el, $, $$, clear, icon, fmt, toast, menu, modal } = A;
  const S = A.S;

  // ---------- top bar ----------
  function renderProjectButton() {
    const b = $('#projBtn');
    clear(b);
    if (!S.project) { b.append(icon('folder', 's16'), el('span.pname', 'Open or create a project')); return; }
    // Native append() turns null into the text "null": pass only real nodes.
    b.append(...[icon('map', 's16'), el('span.pname', S.project.name), S.project.city ? el('span.pcity', S.project.city.split(',')[0]) : null, icon('down', 's14')].filter(Boolean));
  }
  async function projectMenu() {
    await A.loadProjects();
    // Quick switch between the most recent projects; the project screen has the full list.
    const recent = (S.settings.recentProjects || []).map(r => r.id);
    const ordered = S.projects.slice().sort((a, b) => ((recent.indexOf(a.id) + 1) || 99) - ((recent.indexOf(b.id) + 1) || 99)).slice(0, 8);
    const items = ordered.map(p => ({ label: p.name, sub: p.city || '', checked: S.project && p.id === S.project.id, onClick: () => A.openProject(p.id).catch(err => toast(err.message, 'err')) }));
    items.push('-', { label: 'All projects…', icon: 'grid', onClick: () => A.showHome() }, { label: 'New project…', icon: 'plus', onClick: () => A.newProject() });
    if (S.project) items.push({ label: 'Open project folder', icon: 'folder', onClick: async () => argus.openPath(await argus.projects.dir(S.project.id)) });
    menu($('#projBtn'), items);   // not event.currentTarget: that is null after the await
  }
  A.renderProjectButton = renderProjectButton;

  // ---------- rail and screens ----------
  const views = () => A.parts.list.flatMap(p => (p.views || []).map(v => Object.assign({ part: p }, v))).sort((a, b) => a.place - b.place);
  const viewOf = id => views().find(v => v.id === id) || null;
  function renderRail() {
    const r = clear($('#rail'));
    for (const v of views()) {
      const off = v.part.state !== 'on';
      r.append(el('button.rail-btn' + (S.view === v.id ? '.on' : '') + (off ? '.part-off' : ''), { 'data-view': v.id, title: (v.title || (v.key ? `${v.label} (${v.key})` : v.label)) + (off ? ': not working' : ''), onclick: () => setView(v.id) }, icon(v.icon), v.label));
    }
    r.append(el('div.rail-sp'));
    const man = A.parts.ok('manual');
    r.append(el('button.rail-btn' + (man ? '' : '.part-off'), { 'data-part': 'manual', title: man ? 'Manual (F1)' : 'Manual: not working', onclick: () => A.openManual() }, icon('book'), 'Manual'));
  }
  function buildViews() { $('#main').replaceChildren(...views().map(v => el('section.view', { id: 'view-' + v.id }))); }
  function setView(v) {
    if (!viewOf(v)) { toast('This screen is not available: its part of Argus is missing.', 'err'); return; }
    S.view = v;
    $$('.view').forEach(x => x.classList.toggle('on', x.id === 'view-' + v));
    document.body.classList.toggle('no-player', viewOf(v).player === false);   // no snapshots there to play
    renderRail();
    A.bus.emit('view', v);
  }
  A.setView = setView;

  // ---------- keyboard ----------
  document.addEventListener('keydown', e => {
    if (e.key === 'F1') { e.preventDefault(); if (!document.querySelector('.manual')) A.openManual(); return; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'H' || e.key === 'h')) { e.preventDefault(); A.showHome(); return; }
    if (A.homeVisible()) return; // the project screen has its own keys
    const tag = (e.target.tagName || '').toLowerCase();
    // A ticked box keeps the focus: letters and digits still work there, Space and the arrows belong to the box.
    const box = tag === 'input' && /^(checkbox|radio)$/.test(e.target.type);
    if ((tag === 'input' && !box) || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if (box && !/^[a-z0-9]$/i.test(e.key)) return;
    if (document.querySelector('.overlay')) return; // modals handle their own keys
    // Screens with their own list navigation (Snapshots, Validation) use the arrows, Space, Home and End themselves.
    if ((viewOf(S.view) || {}).ownKeys && /^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End| )$/.test(e.key)) return;
    if (e.key === ' ') { A.play(); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { A.setIdx(S.idx + 1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { A.setIdx(S.idx - 1); e.preventDefault(); }
    else if (e.key === 'Home') A.setIdx(0);
    else if (e.key === 'End') A.setIdx(S.dayFrames.length - 1);
    else if (e.ctrlKey || e.altKey || e.metaKey) return;
    else if (/^[1-9]$/.test(e.key)) { const v = views().find(x => x.key === e.key); if (v) setView(v.id); }
    else if (e.key === 't' || e.key === 'T') setMode('traffic');
    else if (e.key === 'n' || e.key === 'N') setMode('normal');
    else if (e.key === 'c' || e.key === 'C') setMode('marked');
    else if (e.key === 'r' || e.key === 'R') { S.rings = !S.rings; A.bus.emit('mode'); }
  });
  function setMode(m) { S.mode = m; A.bus.emit('mode', m); }
  A.setMode = setMode;

  // ---------- layout ----------
  // The chat panel starts closed on narrow windows (laptops at 1366 × 768) unless the user opened it.
  function setChat(open, byUser) {
    S.chatOpen = open;
    $('#chat').classList.toggle('closed', !open);
    $('#chatToggle').classList.toggle('off', !open);
    if (byUser) localStorage.setItem('argus.chatOpen', open ? '1' : '0');
    A.bus.emit('layout');
  }
  let wasNarrow = null;
  function onResize() {
    const narrow = innerWidth < 1280;
    if (narrow !== wasNarrow) {
      document.body.classList.toggle('narrow', narrow);
      if (narrow && S.chatOpen && wasNarrow !== null) setChat(false);
      wasNarrow = narrow;
    }
  }

  // Without the start screen (its part is not working) a plain list still opens projects.
  async function basicHome(why) {
    await A.loadProjects();
    const m = modal({
      title: 'Projects', sub: S.projects.length ? fmt.count(S.projects.length, 'project') : 'No projects', cls: 'basic-home',
      body: el('div', el('div.notice.err', icon('warn', 's16'), el('div', why)), el('div.parts-list', S.projects.map(p => el('button.btn', { 'data-project': p.id, onclick: () => { m.close(); A.openProject(p.id).catch(e => toast(e.message, 'err')); } }, icon('folder', 's16'), p.name)))),
      footer: [el('button.btn', { onclick: () => A.parts.dialog() }, 'Parts of the program'), el('div.spacer'), el('button.btn', { onclick: () => m.close() }, 'Close')],
    });
  }

  function build() {
    document.title = `Replicity Argus ${S.settings.version}`;
    $('#chatToggle').replaceChildren(icon('chat', 's16'), el('span', 'Ask Argus'));
    $('#settingsBtn').replaceChildren(icon('gear'));
    $('#exportBtn').replaceChildren(icon('download', 's16'), el('span', 'Export'));
    $('#homeBtn').replaceChildren(icon('home'));
    $('#projBtn').addEventListener('click', projectMenu);
    $('#homeBtn').addEventListener('click', () => A.showHome());
    $('#capPill').addEventListener('click', () => setView('capture'));
    $('#settingsBtn').addEventListener('click', () => A.openSettings());
    $('#exportBtn').addEventListener('click', e => A.exports.menu(e.currentTarget));
    $('#chatToggle').addEventListener('click', () => setChat(!S.chatOpen, true));
    const pref = localStorage.getItem('argus.chatOpen');
    S.chatOpen = pref != null ? pref === '1' : innerWidth >= 1360;
    setChat(S.chatOpen && (pref === '1' || innerWidth >= 1280));
    onResize();
    addEventListener('resize', onResize);
    buildViews();
    renderRail();
  }
  A.shell = { build, rail: renderRail, projectButton: renderProjectButton, basicHome, views };
})();
