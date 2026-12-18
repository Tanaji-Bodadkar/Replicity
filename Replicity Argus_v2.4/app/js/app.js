'use strict';
/* App shell: state, event bus, top bar, rail, time bar, settings, boot. */
(function () {
  const { el, $, $$, clear, icon, fmt, hm, toast, menu, modal } = A;

  // ---------- state + bus ----------
  const S = A.S = {
    info: null, settings: null, projects: [], project: null, frames: [], days: [], day: null, dayFrames: [], idx: -1, frame: null,
    mode: 'traffic', rings: true, labels: true, playing: false, fps: 4, view: 'network', capture: null, chatOpen: true,
  };
  const handlers = {};
  A.bus = {
    on: (e, fn) => { (handlers[e] = handlers[e] || []).push(fn); },
    emit: (e, d) => { for (const fn of handlers[e] || []) { try { fn(d); } catch (err) { console.error(e, err); } } },
  };
  const frameCache = new Map();
  A.getFrame = async (date, hhmm) => {
    const k = S.project.id + date + hhmm;
    if (frameCache.has(k)) return frameCache.get(k);
    const f = await argus.frames.get(S.project.id, date, hhmm);
    frameCache.set(k, f);
    if (frameCache.size > 400) frameCache.delete(frameCache.keys().next().value);
    return f;
  };
  A.dataUrl = rel => `argus://app/data/${encodeURIComponent(S.project.id)}/${rel}`;
  A.frameUrl = (date, hhmm, file) => A.dataUrl(`frames/${date}/${hhmm}/${file}`);
  A.baseUrl = () => A.dataUrl('base/normal_preview.jpg');

  // ---------- projects ----------
  async function loadProjects() { S.projects = await argus.projects.list(); }
  async function openProject(id) {
    const p = await argus.projects.get(id);
    if (!p) throw new Error('Project not found');
    if (S.playing) play();
    S.project = p;
    frameCache.clear();
    A.layersCache = null;
    await argus.projects.opened(id);
    S.settings.lastProject = id;
    renderProjectButton();
    await reloadFrames(true);
    A.bus.emit('project', S.project);
  }
  A.openProject = openProject;
  // Closes the open project (after it was deleted or removed from the list) and shows the project screen.
  A.closeProject = async () => {
    if (S.playing) play();
    S.project = null; S.frames = []; S.days = []; S.day = null; S.dayFrames = []; S.idx = -1; S.frame = null;
    frameCache.clear();
    A.layersCache = null;
    renderProjectButton();
    renderDays();
    drawTimeline();
    A.bus.emit('project', null);
    A.bus.emit('time', null);
    A.showHome();
  };
  async function reloadFrames(jumpToLatest) {
    if (!S.project) return;
    S.frames = await argus.frames.list(S.project.id);
    S.days = [...new Set(S.frames.map(f => f.date))];
    if (!S.day || !S.days.includes(S.day) || jumpToLatest) S.day = S.days[S.days.length - 1] || null;
    S.dayFrames = S.frames.filter(f => f.date === S.day);
    renderDays();
    A.bus.emit('frames', S.frames);
    if (jumpToLatest || S.idx < 0 || S.idx >= S.dayFrames.length) await setIdx(S.dayFrames.length - 1);
    else await setIdx(S.idx, true);
  }
  A.reloadFrames = reloadFrames;
  async function setDay(d, keepTime) {
    const prevT = S.dayFrames[S.idx] && S.dayFrames[S.idx].hhmm;
    S.day = d;
    S.dayFrames = S.frames.filter(f => f.date === d);
    renderDays();
    let i = S.dayFrames.length - 1;
    if (keepTime && prevT) i = nearestIdx(prevT);
    await setIdx(i);
  }
  A.setDay = setDay;
  function nearestIdx(hhmm) {
    let b = 0, bd = 1e9;
    S.dayFrames.forEach((f, i) => { const d = Math.abs(hm(f.hhmm) - hm(hhmm)); if (d < bd) { bd = d; b = i; } });
    return b;
  }
  let setSeq = 0;
  async function setIdx(i, force) {
    if (!S.dayFrames.length) { S.idx = -1; S.frame = null; A.bus.emit('time', null); drawTimeline(); return; }
    i = Math.max(0, Math.min(S.dayFrames.length - 1, i));
    if (i === S.idx && S.frame && !force) return;
    S.idx = i;
    const f = S.dayFrames[i];
    const seq = ++setSeq;
    const fr = await A.getFrame(f.date, f.hhmm);
    if (seq !== setSeq) return;
    S.frame = fr;
    renderNow();
    drawTimeline();
    A.bus.emit('time', fr);
  }
  A.setIdx = setIdx;
  A.goTo = async (date, hhmm) => {
    if (date && date !== S.day) { S.day = date; S.dayFrames = S.frames.filter(f => f.date === date); renderDays(); S.idx = -1; }
    await setIdx(nearestIdx(hhmm));
  };

  // ---------- top bar ----------
  function renderProjectButton() {
    const b = $('#projBtn');
    clear(b);
    if (!S.project) { b.append(icon('folder', 's16'), el('span.pname', 'Open or create a project')); return; }
    // Native append() turns null into the text "null": pass only real nodes.
    b.append(...[icon('map', 's16'), el('span.pname', S.project.name), S.project.city ? el('span.pcity', S.project.city.split(',')[0]) : null, icon('down', 's14')].filter(Boolean));
  }
  async function projectMenu(e) {
    await loadProjects();
    // Quick switch between the most recent projects; the project screen has the full list.
    const recent = (S.settings.recentProjects || []).map(r => r.id);
    const ordered = S.projects.slice().sort((a, b) => ((recent.indexOf(a.id) + 1) || 99) - ((recent.indexOf(b.id) + 1) || 99)).slice(0, 8);
    const items = ordered.map(p => ({ label: p.name, sub: p.city || '', checked: S.project && p.id === S.project.id, onClick: () => openProject(p.id).catch(err => toast(err.message, 'err')) }));
    items.push('-', { label: 'All projects…', icon: 'grid', onClick: () => A.showHome() }, { label: 'New project…', icon: 'plus', onClick: () => A.newProject() });
    if (S.project) items.push({ label: 'Open project folder', icon: 'folder', onClick: async () => argus.openPath(await argus.projects.dir(S.project.id)) });
    menu(e.currentTarget, items);
  }
  A.renderProjectButton = renderProjectButton;
  function renderCapture(st) {
    S.capture = st;
    const pill = $('#capPill');
    clear(pill);
    const failed = !!(st && st.running && st.last && !st.last.ok && !st.busy);
    pill.className = 'cap-pill' + (st && st.running ? ' on' : '') + (st && st.busy ? ' busy' : '') + (failed ? ' err' : '');
    pill.title = failed ? `Last capture failed: ${st.last.error}` : 'Capture status - open Capture';
    pill.append(el('span.dot'));
    if (st && st.busy && st.progress) {
      const pct = st.progress.total ? Math.round(st.progress.done / st.progress.total * 100) : 0;
      pill.append(el('span', `${st.progress.stage}…${st.progress.total > 1 ? ` ${pct}%` : ''}`), el('span.bar', el('i', { style: { width: pct + '%' } })));
    } else if (st && st.running) {
      const p = S.projects.find(x => x.id === st.projectId) || S.project;
      const nx = st.next ? new Date(st.next) : null;
      pill.append(...[el('span', `Capturing ${p ? p.name : ''}`), nx ? el('span', { style: { color: '#C9D5E2' } }, `· next ${String(nx.getHours()).padStart(2, '0')}:${String(nx.getMinutes()).padStart(2, '0')}`) : null].filter(Boolean));
    } else pill.append(el('span', 'Capture off'));
    A.bus.emit('capture', st);
  }

  // ---------- rail ----------
  const VIEWS = [
    { id: 'dashboard', label: 'Dashboard', icon: 'grid', key: '1' },
    { id: 'network', label: 'Network', icon: 'network', key: '2' },
    { id: 'map', label: 'Spatial', icon: 'map', key: '3' },
    { id: 'hotspots', label: 'Hotspots', icon: 'flame', key: '4' },
    { id: 'wards', label: 'Wards', icon: 'polygon', key: '5' },
    { id: 'links', label: 'Links', icon: 'road', key: '6' },
    { id: 'capture', label: 'Capture', icon: 'radar', key: '7' },
    { id: 'gallery', label: 'Snapshots', icon: 'image', key: '8' },
    { id: 'validation', label: 'Validation', icon: 'shield', key: '9' },
  ];
  function renderRail() {
    const r = $('#rail');
    clear(r);
    for (const v of VIEWS) r.append(el('button.rail-btn' + (S.view === v.id ? '.on' : ''), { title: `${v.label} (${v.key})`, onclick: () => setView(v.id) }, icon(v.icon), v.label));
    r.append(el('div.rail-sp'));
    r.append(el('button.rail-btn', { title: 'Manual (F1)', onclick: () => A.openManual() }, icon('book'), 'Manual'));
  }
  function setView(v) {
    S.view = v;
    $$('.view').forEach(x => x.classList.toggle('on', x.id === 'view-' + v));
    renderRail();
    A.bus.emit('view', v);
  }
  A.setView = setView;

  // ---------- time bar ----------
  let tl = null;
  function renderDays() {
    const box = $('#days');
    clear(box);
    for (const d of S.days) {
      const n = S.frames.filter(f => f.date === d).length;
      box.append(el('button.day' + (d === S.day ? '.on' : ''), { title: `${fmt.dateLong(d)} · ${n} snapshots`, onclick: () => setDay(d, true) }, el('div.dw', fmt.dow(d)), el('div.dd', fmt.dShort(d))));
    }
    if (!S.days.length) box.append(el('div.faint', { style: { fontSize: '12px', padding: '0 4px' } }, 'No snapshots yet'));
  }
  function seriesOf(frames) {
    const useKm = frames.some(f => f.links && f.links.congKm != null);
    return { useKm, pts: frames.map(f => ({ x: hm(f.hhmm), y: useKm ? (f.links ? f.links.congKm : 0) : f.stats.ci, f })) };
  }
  function drawTimeline() {
    const c = $('#tlCanvas');
    const { useKm, pts } = seriesOf(S.dayFrames);
    const cur = S.dayFrames[S.idx];
    const opts = {
      pad: { l: 34, r: 10, t: 8, b: 18 }, cursorX: cur ? hm(cur.hhmm) : null, color: '#257DE0',
      x0: pts.length ? Math.floor(Math.min(...pts.map(p => p.x)) / 60) * 60 : 0, x1: pts.length ? Math.ceil(Math.max(...pts.map(p => p.x)) / 60) * 60 : 60,
      yFmt: t => useKm ? (t >= 10 ? Math.round(t) : +t.toFixed(1)) : t.toFixed(2),
      tipFmt: p => el('span', el('b', useKm ? `${fmt.km(p.y)} km congested` : `CI ${p.y.toFixed(2)}`), el('span.t2', `  ${fmt.hhmm(p.f.hhmm)} · ${p.f.spots} spots`)),
      onPick: p => setIdx(S.dayFrames.indexOf(p.f)),
    };
    if (!tl) tl = A.lineChart(c, pts, opts); else tl.set(pts, opts);
  }
  function renderNow() {
    const f = S.dayFrames[S.idx];
    $('#tNow').textContent = f ? fmt.hhmm(f.hhmm) : '--:--';
    $('#tDate').textContent = f ? fmt.dateLong(f.date) : '';
  }
  let playTimer = null;
  function play(on) {
    S.playing = on == null ? !S.playing : on;
    const b = $('#ppBtn'); clear(b); b.append(icon(S.playing ? 'pause' : 'play', 's20'));
    clearTimeout(playTimer);
    if (S.playing) tick();
    A.bus.emit('playing', S.playing);
  }
  A.play = play;
  async function tick() {
    if (!S.playing) return;
    const t0 = performance.now();
    if (S.idx >= S.dayFrames.length - 1) await setIdx(0); else await setIdx(S.idx + 1);
    const wait = Math.max(0, 1000 / S.fps - (performance.now() - t0));
    playTimer = setTimeout(tick, wait);
  }
  function buildTimebar() {
    const tb = $('#timebar');
    clear(tb);
    tb.append(
      el('div#days.days'),
      el('div.play',
        el('button.btn.ghost.icon', { title: 'First snapshot (Home)', onclick: () => setIdx(0) }, icon('first', 's16')),
        el('button.btn.ghost.icon', { title: 'Previous snapshot (←)', onclick: () => setIdx(S.idx - 1) }, icon('prev', 's16')),
        el('button#ppBtn.pp', { title: 'Play / pause (Space)', onclick: () => play() }, icon('play', 's20')),
        el('button.btn.ghost.icon', { title: 'Next snapshot (→)', onclick: () => setIdx(S.idx + 1) }, icon('next', 's16')),
        el('button.btn.ghost.icon', { title: 'Latest snapshot (End)', onclick: () => setIdx(S.dayFrames.length - 1) }, icon('last', 's16'))),
      el('div.tl', el('canvas#tlCanvas')),
      el('select#fpsSel.input', { title: 'Playback speed', style: { width: '78px' }, onchange: e => { S.fps = +e.target.value; } },
        [1, 2, 4, 8, 12].map(v => el('option', { value: v, selected: v === S.fps }, v + ' fps'))),
      el('div.tnow', el('div#tNow.tt', '--:--'), el('div#tDate.td', '')),
    );
    new ResizeObserver(() => drawTimeline()).observe($('#timebar .tl'));
  }

  // ---------- keyboard ----------
  const OWN_KEYS = new Set(['gallery', 'validation']);
  document.addEventListener('keydown', e => {
    if (e.key === 'F1') { e.preventDefault(); if (!document.querySelector('.manual')) A.openManual(); return; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'H' || e.key === 'h')) { e.preventDefault(); A.showHome(); return; }
    if (A.homeVisible && A.homeVisible()) return; // the project screen has its own keys
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
    if (document.querySelector('.overlay')) return; // modals handle their own keys
    // Screens with their own list navigation (Snapshots, Validation) use the arrows, Space, Home and End themselves.
    if (OWN_KEYS.has(S.view) && /^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End| )$/.test(e.key)) return;
    if (e.key === ' ') { play(); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { setIdx(S.idx + 1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { setIdx(S.idx - 1); e.preventDefault(); }
    else if (e.key === 'Home') setIdx(0);
    else if (e.key === 'End') setIdx(S.dayFrames.length - 1);
    else if (e.key === 'F1') { A.openManual(); e.preventDefault(); }
    else if (e.ctrlKey || e.altKey || e.metaKey) return;
    else if (/^[1-9]$/.test(e.key) && VIEWS[+e.key - 1]) setView(VIEWS[+e.key - 1].id);
    else if (e.key === 't' || e.key === 'T') setMode('traffic');
    else if (e.key === 'n' || e.key === 'N') setMode('normal');
    else if (e.key === 'c' || e.key === 'C') setMode('marked');
    else if (e.key === 'r' || e.key === 'R') { S.rings = !S.rings; A.bus.emit('mode'); }
  });
  function setMode(m) { S.mode = m; A.bus.emit('mode', m); }
  A.setMode = setMode;

  // ---------- settings ----------
  A.openSettings = async function () {
    const info = await argus.info();
    const st = info.settings;
    const sys = info.system || {};
    const sect = (ic, title) => el('div.set-h', icon(ic, 's14'), title);
    const root = el('input.input', { value: st.projectsRoot, readonly: true, style: { flex: 1 } });
    const tray = el('input', { type: 'checkbox', checked: st.closeToTray });
    // API keys: stored with the OS secret store; ARGUS_* environment variables override them.
    const keyInput = (name, label, ph) => {
      const env = st.keyFromEnv && st.keyFromEnv[name];
      const inp = el('input.input', { type: 'password', disabled: env, placeholder: env ? 'Set by an environment variable' : st.hasKey[name] ? 'Saved (hidden) - type to replace' : ph, autocomplete: 'off' });
      return { inp, field: el('div.field', el('label', label), inp) };
    };
    const tom = keyInput('tomtom', 'TomTom Traffic API key (licensed traffic source)', 'Paste TomTom API key');
    const ant = keyInput('anthropic', 'Anthropic API key (Ask Argus AI mode)', 'Paste Anthropic API key (sk-ant-…)');
    const model = el('select.input', [['claude-opus-5-5', 'Claude Opus 5.5 (default)'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5']].map(([m, l]) => el('option', { value: m, selected: m === st.aiModel }, l)));
    const ks = st.keyStorage || {};
    const keyNote = ks.weak
      ? el('div.notice', icon('warn', 's16'), el('div', 'No system keyring was found, so keys are only obfuscated on disk. Install or unlock GNOME Keyring / KDE Wallet and restart Argus, or set ARGUS_ANTHROPIC_API_KEY / ARGUS_TOMTOM_API_KEY in the environment instead.'))
      : el('div.note', `Keys are encrypted with ${ks.label || 'the operating system'} and never leave this computer except in calls to their own service.`);
    const removeKey = name => el('button.btn.sm.danger', { onclick: async () => { S.settings = await argus.setSettings({ keys: { [name]: '' } }); S.info.settings = S.settings; toast(`${name === 'tomtom' ? 'TomTom' : 'Anthropic'} key removed`); m.close(); A.bus.emit('settings'); } }, `Remove ${name === 'tomtom' ? 'TomTom' : 'Anthropic'} key`);
    // Video encoder.
    let ffPath = st.ffmpegPath || '';
    const ffStatus = el('div.ff-status');
    const showFf = s2 => {
      clear(ffStatus);
      const ff = s2.ffmpeg || {};
      if (ff.ok) ffStatus.append(el('div.notice.ok', icon('check', 's16'), el('div', el('b', `ffmpeg ${ff.version || ''}`), ` · ${ff.encoder} encoder · ${ff.source}`, el('div.faint.selectable', ff.path))));
      else ffStatus.append(el('div.notice', icon('warn', 's16'), el('div', el('b', 'Video export unavailable: ffmpeg not found. '), info.platform === 'linux' ? 'Install it with: sudo apt install ffmpeg (Ubuntu/Debian) or your distribution\'s package, or choose an ffmpeg program.' : 'Choose an ffmpeg.exe program, or reinstall Argus with the bundled encoder.')));
    };
    showFf(st);
    const ffBtns = el('div.row', { style: { gap: '8px' } },
      el('button.btn.sm', { onclick: async () => { const f = await argus.pickFile({ title: 'Choose the ffmpeg program', filters: info.platform === 'win32' ? [{ name: 'ffmpeg', extensions: ['exe'] }] : undefined }); if (f) { ffPath = f; showFf(await argus.setSettings({ ffmpegPath: f })); } } }, icon('folder', 's14'), 'Choose ffmpeg…'),
      el('button.btn.sm.ghost', { onclick: async () => { ffPath = ''; showFf(await argus.setSettings({ ffmpegPath: '' })); } }, 'Find automatically'));
    // Place search.
    const g = Object.assign({ provider: 'nominatim', url: '', autocomplete: false }, st.geocoder || {});
    const gp = el('select.input', ((info.geocoder && info.geocoder.providers) || []).map(p => el('option', { value: p.id, selected: p.id === g.provider }, p.label)));
    const gUrl = el('input.input', { value: g.url || '', placeholder: 'https://nominatim.example.org' });
    const gAuto = el('input', { type: 'checkbox', checked: !!g.autocomplete });
    const gCustom = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, el('div.field', el('label', 'Server address (Nominatim-compatible)'), gUrl), el('label.chk', gAuto, el('span', 'Suggest places while typing (only if your server allows it)')));
    const gNote = el('div.note');
    const syncG = () => {
      gCustom.classList.toggle('hidden', gp.value !== 'custom');
      gNote.textContent = gp.value === 'nominatim' ? 'Public OpenStreetMap server: press Enter to search; one request per second; results are cached on this PC (OSMF usage policy).'
        : gp.value === 'photon' ? 'Komoot\'s free public Photon server suggests places as you type. Fair use only: heavy use is throttled.' : 'Requests go only to your server.';
    };
    gp.addEventListener('change', syncG); syncG();
    // Performance.
    const mem = info.memory || {};
    const memSel = el('select.input', [['auto', `Automatic (${mem.totalGiB || '?'} GiB detected: ${mem.low ? 'low-memory mode' : 'standard'})`], ['on', 'Low-memory mode (smaller caches)'], ['off', 'Standard caches']].map(([v, l]) => el('option', { value: v, selected: (st.lowMemory || 'auto') === v }, l)));
    const hw = el('input', { type: 'checkbox', checked: st.hardwareAcceleration !== false });
    const bom = el('input', { type: 'checkbox', checked: st.csvBom !== false });
    const autoCtx = el('input', { type: 'checkbox', checked: st.autoContext !== false });
    const ctxAge = el('input.input', { type: 'number', min: 7, max: 3650, step: 1, value: st.contextMaxAgeDays || 365, style: { width: '110px' } });
    const body = el('div.settings',
      sect('folder', 'Projects'),
      el('div.field', el('label', 'Projects folder'), el('div.row', root, el('button.btn', { onclick: async () => { const f = await argus.pickFolder(); if (f) root.value = f; } }, 'Change…'))),
      el('label.chk', tray, el('span', 'Keep capturing in the background (tray) when the window is closed')),
      sect('gear', 'API keys'),
      tom.field, el('div.grid2', ant.field, el('div.field', el('label', 'AI model'), model)), keyNote,
      st.hasKey.tomtom || st.hasKey.anthropic ? el('div.row', { style: { gap: '8px' } }, st.hasKey.tomtom && !st.keyFromEnv.tomtom ? removeKey('tomtom') : null, st.hasKey.anthropic && !st.keyFromEnv.anthropic ? removeKey('anthropic') : null) : null,
      sect('video', 'Video export (MP4)'), ffStatus, ffBtns,
      sect('search', 'Place search'), el('div.field', el('label', 'Search service'), gp), gCustom, gNote,
      sect('layers', 'Context data (OpenStreetMap and land cover)'),
      el('label.chk', autoCtx, el('span', 'Fetch automatically when a project is created, its boundary changes, it is opened without data, or a capture starts')),
      el('div.row', { style: { gap: '8px' } }, el('span', 'Refresh OpenStreetMap data when a capture starts and it is older than'), ctxAge, el('span', 'days')),
      el('div.faint', { style: { fontSize: '12px' } }, 'Data from the OpenStreetMap Overpass API (© OpenStreetMap contributors, ODbL) and ESA WorldCover 2021 (CC BY 4.0). Requests are queued one at a time and retried with back-off when a server is busy. Refresh manually on the Capture screen (Context data → Advanced).'),
      sect('sliders', 'Performance and exports'),
      el('div.field', el('label', 'Memory use'), memSel),
      el('label.chk', hw, el('span', 'Use graphics hardware acceleration (turn off if the window flickers or stays blank; restart needed)')),
      el('label.chk', bom, el('span', 'CSV files start with a UTF-8 byte-order mark (Excel on Windows reads non-English names correctly)')),
      el('div.about', el('div', el('b', `Replicity Argus ${st.version}`), ` · ${sys.os || info.platform}${sys.session ? ` (${sys.session})` : ''} · Electron ${sys.versions ? sys.versions.electron : ''}`),
        el('button.btn.sm.ghost', { onclick: () => argus.openLogs() }, icon('folder', 's14'), 'Open log folder')),
    );
    const m = modal({
      title: 'Settings', body, cls: 'settingsm',
      footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', {
        onclick: e => A.busy(e.currentTarget, async () => {
          const keys = {};
          if (!tom.inp.disabled && tom.inp.value.trim()) keys.tomtom = tom.inp.value.trim();
          if (!ant.inp.disabled && ant.inp.value.trim()) keys.anthropic = ant.inp.value.trim();
          const restart = hw.checked !== (st.hardwareAcceleration !== false);
          S.settings = await argus.setSettings({
            projectsRoot: root.value, closeToTray: tray.checked, aiModel: model.value, keys, ffmpegPath: ffPath,
            geocoder: { provider: gp.value, url: gUrl.value.trim(), autocomplete: gAuto.checked }, lowMemory: memSel.value, hardwareAcceleration: hw.checked, csvBom: bom.checked,
            autoContext: autoCtx.checked, contextMaxAgeDays: +ctxAge.value,
          });
          S.info = await argus.info();
          S.settings = S.info.settings;
          m.close(); toast('Settings saved'); A.bus.emit('settings');
          if (restart) toast('Restart Argus to apply the graphics setting.', 'info');
          if (root.value !== st.projectsRoot) { await loadProjects(); A.showHome(); }
        }),
      }, 'Save')],
    });
  };

  // ---------- responsive layout ----------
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

  // ---------- boot ----------
  async function boot() {
    S.info = await argus.info();
    S.settings = S.info.settings;
    $('#chatToggle').replaceChildren(icon('chat', 's16'), el('span', 'Ask Argus'));
    $('#settingsBtn').replaceChildren(icon('gear'));
    $('#exportBtn').replaceChildren(icon('download', 's16'), el('span', 'Export'));
    $('#projBtn').addEventListener('click', projectMenu);
    $('#homeBtn').replaceChildren(icon('home'));
    $('#homeBtn').addEventListener('click', () => A.showHome());
    $('#capPill').addEventListener('click', () => setView('capture'));
    $('#settingsBtn').addEventListener('click', () => A.openSettings());
    $('#exportBtn').addEventListener('click', e => A.exportMenu(e.currentTarget));
    $('#chatToggle').addEventListener('click', () => setChat(!S.chatOpen, true));
    const pref = localStorage.getItem('argus.chatOpen');
    S.chatOpen = pref != null ? pref === '1' : innerWidth >= 1360;
    setChat(S.chatOpen && (pref === '1' || innerWidth >= 1280));
    onResize();
    addEventListener('resize', onResize);
    argus.on.notice(n => toast(n.message, n.kind || 'info'));
    renderRail();
    buildTimebar();
    A.initNetwork && A.initNetwork();
    A.initMap && A.initMap();
    A.initHotspots && A.initHotspots();
    A.initWards && A.initWards();
    A.initDashboard && A.initDashboard();
    A.initGallery && A.initGallery();
    A.initValidation && A.initValidation();
    A.initLinks && A.initLinks();
    A.initCapture && A.initCapture();
    A.initChat && A.initChat();
    setView('network');
    argus.on.capture(st => renderCapture(st));
    argus.on.frames(async p => { if (S.project && p.projectId === S.project.id) { const atEnd = S.idx >= S.dayFrames.length - 1; frameCache.clear(); await reloadFrames(false); if (atEnd && !S.playing) await setIdx(S.dayFrames.length - 1); } });
    renderCapture(await argus.capture.status());
    // Start-up: the project screen. Nothing is opened until the user chooses a project.
    renderProjectButton();
    A.bus.emit('project', null);
    A.showHome();
  }
  window.addEventListener('DOMContentLoaded', () => boot().catch(e => { console.error(e); toast('Start-up error: ' + e.message, 'err'); }));
})();
