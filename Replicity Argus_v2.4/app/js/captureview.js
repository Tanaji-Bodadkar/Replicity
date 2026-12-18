'use strict';
/* Capture view: find a place, draw and adjust the study area, confirm it, configure source and schedule,
   preview and start the capture; context data and log. New-project dialog. Video export. */
(function () {
  const { el, $, clear, icon, fmt, toast, modal } = A;
  const S = A.S;
  const Aoi = window.ArgusAoi;

  const CITIES = [
    ['Chh. Sambhajinagar', 'Chhatrapati Sambhajinagar, Maharashtra', { s: 19.835, w: 75.255, n: 19.935, e: 75.425 }],
    ['Bhopal', 'Bhopal, Madhya Pradesh', { s: 23.180, w: 77.340, n: 23.300, e: 77.490 }],
    ['Indore', 'Indore, Madhya Pradesh', { s: 22.660, w: 75.800, n: 22.790, e: 75.950 }],
    ['Ujjain', 'Ujjain, Madhya Pradesh', { s: 23.140, w: 75.745, n: 23.215, e: 75.825 }],
    ['Jabalpur', 'Jabalpur, Madhya Pradesh', { s: 23.120, w: 79.880, n: 23.215, e: 80.000 }],
    ['Lucknow', 'Lucknow, Uttar Pradesh', { s: 26.790, w: 80.880, n: 26.930, e: 81.050 }],
    ['Pune', 'Pune, Maharashtra', { s: 18.460, w: 73.780, n: 18.600, e: 73.960 }],
    ['Nagpur', 'Nagpur, Maharashtra', { s: 21.090, w: 79.010, n: 21.200, e: 79.140 }],
    ['Nashik', 'Nashik, Maharashtra', { s: 19.950, w: 73.720, n: 20.050, e: 73.850 }],
    ['Mumbai (city)', 'Mumbai, Maharashtra', { s: 18.900, w: 72.800, n: 19.080, e: 72.960 }],
    ['Delhi (central)', 'New Delhi, Delhi', { s: 28.540, w: 77.140, n: 28.680, e: 77.300 }],
    ['Bengaluru (core)', 'Bengaluru, Karnataka', { s: 12.900, w: 77.520, n: 13.040, e: 77.700 }],
    ['Hyderabad (core)', 'Hyderabad, Telangana', { s: 17.340, w: 78.400, n: 17.470, e: 78.560 }],
  ];
  A.CITIES = CITIES;

  let map, editor, search, extentLayer, wardsLayer, form = {}, draft = null, area = null, logTimer = null, estTimer = null, lastEst = null;
  // area = { geometry, kind, source, name, dirty }

  A.initCapture = function () {
    const v = $('#view-capture');
    v.append(el('div.vhead', el('h1', 'Capture'), el('span#capSub.sub', ''), el('div.spacer'),
      el('button.btn', { title: 'Export data, boundary, video or the whole project', onclick: e => A.exportMenu && A.exportMenu(e.currentTarget) }, icon('download', 's16'), 'Export', icon('down', 's14')),
      el('button.btn', { onclick: () => A.newProject() }, icon('plus', 's16'), 'New project')));
    const side = el('div#capSide.cap-side');
    const toolbar = el('div#aoiTools.aoi-tools');
    const hint = el('div#aoiHint.aoi-hint.hidden');
    v.append(el('div.cap-grid', el('div.cap-map', el('div#capLeaf', { style: { position: 'absolute', inset: 0 } }), toolbar, hint), side));
    map = L.map($('#capLeaf'), { zoomControl: false, attributionControl: true, zoomSnap: 0.25, wheelPxPerZoomLevel: 90 });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
    A.basemap(map);
    map.setView([20.6, 78.9], 5);
    extentLayer = L.layerGroup().addTo(map);
    wardsLayer = L.layerGroup().addTo(map);
    editor = new A.AoiEditor(map);
    editor.setEditing(true);
    editor.on((g, st) => onAreaChange(g, st));
    search = A.MapSearch(map, { onSelect: r => onPlace(r), placeholder: 'Search a city, locality, road, junction or lat, lon' });
    buildToolbar();
    new ResizeObserver(() => map.invalidateSize()).observe($('#capLeaf'));
    A.bus.on('view', vw => { if (vw === 'capture') { setTimeout(() => { map.invalidateSize(); render(); }, 30); startLog(); } else { stopLog(); editor.cancelDraw(); } });
    A.bus.on('project', () => { draft = null; area = null; wardsLayer.clearLayers(); if (S.view === 'capture') render(); });
    A.bus.on('wards', () => { if (S.view === 'capture') renderAreaWards(); });
    A.bus.on('capture', () => { if (S.view === 'capture') renderStatus(); });
    argus.on.contextJob(u => {
      if (!S.project || u.projectId !== S.project.id) return;
      if (u.state === 'running' && $('#ctxBar') && $('.ctx-msg')) {
        // Progress inside the running state: update in place.
        $('.ctx-msg').textContent = u.message;
        const bar = $('#ctxBar'); bar.classList.toggle('indet', !u.total); bar.firstChild.style.width = (u.total ? 100 * u.done / u.total : 35) + '%';
      } else if (S.view === 'capture') renderContextCard();
      if (u.state === 'done' || u.state === 'partial') {
        A.layersCache = null;
        A.reloadFrames(false).then(() => A.bus.emit('contextReady', u));
        toast(u.state === 'done' ? 'Context data ready: roads, junctions, land use and land cover.' : `OpenStreetMap data ready; land cover failed (${u.error}).`, u.state === 'done' ? 'ok' : 'warn');
      } else if (u.state === 'failed') toast(`Context data could not be fetched: ${u.error}`, 'err', { actions: [{ label: 'Retry', onClick: () => argus.context.fetch(u.projectId, {}).catch(e => toast(e.message, 'err')) }] });
      else if (u.state === 'running' && u.attempts === 1 && u.stage === 'osm' && u.done === 0) toast(`Fetching OpenStreetMap and land cover for ${S.project.name} in the background (${u.reason}).`, 'info');
    });
  };
  A.captureMap = () => map;
  A.captureEditor = () => editor; // used by the automated UI tests
  A.capturePx = (lat, lon) => { const r = map.getContainer().getBoundingClientRect(), p = map.latLngToContainerPoint([lat, lon]); return { x: Math.round(r.left + p.x), y: Math.round(r.top + p.y) }; };

  // ---------- toolbar ----------
  function buildToolbar() {
    const tb = $('#aoiTools');
    const b = (id, ic, label, title, fn) => el('button.atb#' + id, { title, onclick: fn }, icon(ic, 's16'), el('span', label));
    tb.append(
      el('div.atb-group', b('aoiRect', 'rect', 'Rectangle', 'Draw a rectangle: press and drag on the map', () => drawMode('rect')),
        b('aoiPoly', 'polygon', 'Polygon', 'Draw a polygon: click each corner; Enter or double-click to finish', () => drawMode('poly'))),
      el('div.atb-group', b('aoiImport', 'upload', 'Import', 'Import a GeoJSON, KML or KMZ boundary', importBoundary),
        b('aoiExport', 'download', 'Export', 'Save the study boundary as GeoJSON, KML, CSV or WKT', e => boundaryMenu(e.currentTarget))),
      el('div.atb-group', b('aoiUndo', 'undo', 'Undo', 'Undo the last change (Ctrl+Z)', () => { if (!editor.undo()) toast('Nothing to undo', 'info'); }),
        b('aoiReset', 'refresh', 'Reset', 'Back to the saved study area', resetArea),
        b('aoiClear', 'trash', 'Clear', 'Remove the boundary and draw a new one', () => { editor.clear(); }),
        b('aoiFit', 'fit', 'Fit area', 'Zoom the map to the study area', () => editor.fit())));
  }
  function drawMode(kind) {
    if (editor.mode !== 'view') { editor.cancelDraw(); return; }
    if (kind === 'rect') editor.startRect(); else editor.startPolygon();
  }
  function syncToolbar() {
    const m = editor.mode;
    $('#aoiRect').classList.toggle('on', m === 'draw-rect');
    $('#aoiPoly').classList.toggle('on', m === 'draw-poly');
    const h = $('#aoiHint');
    clear(h);
    if (m === 'draw-rect') h.append(icon('rect', 's16'), el('span', 'Press and drag across the area (or click two opposite corners). Esc cancels.'));
    else if (m === 'draw-poly') {
      const n = editor.drawingPoints();
      h.append(icon('polygon', 's16'), el('span', n < 3 ? `Click to place corners (${n} placed). Backspace removes the last one; Esc cancels.` : `${n} corners. Press Enter, double-click or click the first corner to finish.`),
        n >= 3 ? el('button.btn.sm.accent', { onclick: () => editor.finishPolygon() }, 'Finish') : null);
    } else if (editor.tooManyCorners()) h.append(icon('info', 's16'), el('span', 'This boundary has many corners: drag the centre handle to move it, or simplify it to edit corners.'));
    h.classList.toggle('hidden', !h.childNodes.length);
  }

  // ---------- study area state ----------
  function savedArea(p) {
    const sa = Aoi.studyAreaOf(p);
    return sa ? { geometry: sa.geometry, kind: sa.kind, source: sa.source, name: sa.name, legacy: sa.legacy, dirty: false } : null;
  }
  function onAreaChange(g, st) {
    syncToolbar();
    if (st.reason === 'mode' || st.reason === 'point' || st.reason === 'editing') return;
    if (!S.project) return;
    area = g ? { geometry: g, kind: st.kind === 'imported' ? 'imported' : st.kind, source: (area && st.reason !== 'draw' ? area.source : 'drawn'), name: area && area.name, dirty: true } : null;
    if (st.reason === 'set-saved') area.dirty = false;
    renderArea(); renderSteps(); scheduleEstimate();
  }
  function onPlace(r) {
    renderSteps(r);
    if (!S.project) return;
    // Quick ways to turn the found place into a study area.
    const pa = el('div.place-acts', el('div.pa-t', icon('pin', 's14'), el('b', r.name), el('span', r.context || '')),
      el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
        r.bbox ? el('button.btn.sm.accent', { onclick: () => { useBox(r); pa.remove(); } }, icon('rect', 's14'), r.kind === 'preset' ? 'Use the preset study box' : 'Use this place\'s extent') : null,
        el('button.btn.sm', { onclick: () => { useBox(r, 3); pa.remove(); } }, icon('target', 's14'), '6 km box around it'),
        el('button.btn.sm', { onclick: () => { pa.remove(); drawMode('rect'); } }, icon('rect', 's14'), 'Draw rectangle'),
        el('button.btn.sm', { onclick: () => { pa.remove(); drawMode('poly'); } }, icon('polygon', 's14'), 'Draw polygon')));
    const old = $('.place-acts'); if (old) old.remove();
    if ($('#areaCard')) $('#areaCard').prepend(pa);
  }
  // Study box from a search result: its extent (clipped to 30 km) or a box of halfKm around it.
  function useBox(r, halfKm) {
    let b;
    if (!halfKm && r.bbox) {
      b = Object.assign({}, r.bbox);
      const kmLat = (b.n - b.s) * 110.57, kmLon = (b.e - b.w) * 111.32 * Math.cos((b.s + b.n) / 2 * Math.PI / 180);
      if (kmLat > 30 || kmLon > 30) { toast('That place is very large; a 20 km box around its centre is used instead. Adjust it as needed.', 'info'); halfKm = 10; }
    }
    if (halfKm) {
      const dLat = halfKm / 110.57, dLon = halfKm / (111.32 * Math.cos(r.lat * Math.PI / 180));
      b = { s: r.lat - dLat, n: r.lat + dLat, w: r.lon - dLon, e: r.lon + dLon };
    }
    editor.set(Aoi.fromBbox(b), 'rectangle', { fit: true, reason: 'draw' });
    if (area) { area.source = r.kind === 'preset' ? 'preset' : 'search'; area.name = r.name; }
    if (!S.project.city && r.context) draft.city = r.context;
  }
  function resetArea() {
    if (!S.project) return;
    const sa = savedArea(S.project);
    if (!sa) return;
    editor.set(sa.geometry, sa.kind, { fit: true, reason: 'set-saved' });
    area = sa;
    renderArea(); renderSteps(); scheduleEstimate();
    toast('Study area reset to the saved boundary', 'info');
  }

  // ---------- workflow steps ----------
  function renderSteps(place) {
    const box = $('#capSteps'); if (!box) return;
    const st = S.capture || {};
    const mine = st.running && st.projectId === (S.project && S.project.id);
    const has = !!(area && area.geometry);
    const confirmed = has && !area.dirty;
    const configured = confirmed && S.project && S.project.schedule && S.project.schedule.fromDate;
    const steps = [
      ['Find place', !!(place || has)], ['Draw area', has], ['Adjust', has], ['Confirm', confirmed], ['Configure', !!configured], ['Start', mine],
    ];
    const cur = steps.findIndex(s => !s[1]);
    clear(box);
    steps.forEach(([label, done], i) => box.append(el('div.step' + (done ? '.done' : '') + (i === cur ? '.cur' : ''), el('i', done ? icon('check', 's14') : String(i + 1)), el('span', label))));
  }

  // ---------- render ----------
  async function render() {
    const side = $('#capSide');
    clear(side);
    if (!S.project) { side.append(el('div.card', el('div.card-b', 'Create a project to set up capture.', el('div', { style: { marginTop: '10px' } }, el('button.btn.accent', { onclick: () => A.newProject() }, icon('plus', 's16'), 'New project'))))); return; }
    const p = S.project;
    if (!draft || draft.id !== p.id) {
      draft = JSON.parse(JSON.stringify(p));
      area = savedArea(p);
      if (area) editor.set(area.geometry, area.kind, { record: false, reason: 'set-saved' }); else editor.clear({ record: false });
      editor.history.length = 0;
      area = savedArea(p);
      editor.fit();
    }
    $('#capSub').textContent = `${p.name}${p.city ? ' · ' + p.city : ''}`;
    side.append(el('div#capSteps.steps'));
    side.append(el('div#capStatus.card'));
    renderStatus();
    side.append(el('div#areaCard.card'));
    renderArea();

    // Source
    form.provider = el('select.input', Object.entries(S.info.providers).map(([k, v]) => el('option', { value: k, selected: draft.provider === k }, v.label)));
    form.zoom = el('select.input', [[14, '14 · city overview (fewest tiles)'], [15, '15 · recommended'], [16, '16 · street detail (4× tiles)']].map(([z, l]) => el('option', { value: z, selected: draft.zoom === z }, l)));
    form.labels = el('select.input', [['en', 'English'], ['mr', 'Marathi'], ['hi', 'Hindi'], ['local', 'Local default']].map(([k, l]) => el('option', { value: k, selected: (draft.labels || 'en') === k }, l)));
    form.provider.addEventListener('change', () => { renderProvNote(); scheduleEstimate(); });
    form.zoom.addEventListener('change', scheduleEstimate);
    side.append(el('div.card', el('div.card-h', el('h3', 'Traffic source')), el('div.card-b', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      el('div.field', el('label', 'Traffic source'), form.provider), el('div#provNote'),
      el('div.grid2', el('div.field', el('label', 'Capture zoom'), form.zoom), el('div.field', el('label', 'Map labels'), form.labels)),
      el('div#capEst.est'))));
    renderProvNote();

    // Schedule
    const sc = draft.schedule || {};
    form.interval = el('select.input', (S.info.testMode ? [1, 5, 10, 15, 20, 30, 60] : [5, 10, 15, 20, 30, 60]).map(m => el('option', { value: m, selected: sc.intervalMin === m }, `Every ${m} min`)));
    form.start = el('input.input', { type: 'time', value: sc.start || '08:00' });
    form.end = el('input.input', { type: 'time', value: sc.end || '20:00' });
    const today = new Date(); const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    form.from = el('input.input', { type: 'date', value: sc.fromDate || iso(today) });
    form.to = el('input.input', { type: 'date', value: sc.toDate || iso(new Date(today.getTime() + 2 * 864e5)) });
    form.sens = el('select.input', [['low', 'Low (only long queues)'], ['normal', 'Normal'], ['high', 'High (short slow patches too)']].map(([k, l]) => el('option', { value: k, selected: ((draft.detection || {}).sensitivity || 'normal') === k }, l)));
    [form.interval, form.start, form.end, form.from, form.to].forEach(x => x.addEventListener('change', scheduleEstimate));
    side.append(el('div.card', el('div.card-h', el('h3', 'Schedule')), el('div.card-b', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      el('div.grid3', el('div.field', el('label', 'Frequency'), form.interval), el('div.field', el('label', 'Daily from'), form.start), el('div.field', el('label', 'Daily to'), form.end)),
      el('div.grid2', el('div.field', el('label', 'First day'), form.from), el('div.field', el('label', 'Last day'), form.to)),
      el('div.field', el('label', 'Spot detection sensitivity'), form.sens),
      el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
        el('button.btn.primary', { onclick: e => A.busy(e.currentTarget, () => save()) }, icon('check', 's16'), 'Save'),
        el('button#startBtn.btn.accent', { onclick: startStop }, icon('rec', 's16'), 'Start capture'),
        el('button#nowBtn.btn', { onclick: captureNow }, icon('radar', 's16'), 'Snapshot now'),
        el('button.btn.ghost', { title: 'Re-run spot detection (and the study-area mask) on every stored snapshot', onclick: reanalyse }, icon('refresh', 's16'), 'Re-analyse')))));

    side.append(el('div#ctxCard.card'));
    renderContextCard();
    side.append(el('div.card', el('div.card-h', el('h3', 'Capture log'), el('div.spacer'), el('button.btn.sm.ghost', { onclick: async () => argus.openPath(await argus.projects.dir(S.project.id)) }, icon('folder', 's14'), 'Folder')), el('div.card-b', el('div#capLog.log', '…'))));
    renderSteps();
    scheduleEstimate(0);
    refreshLog();
    syncToolbar();
  }

  function renderArea() {
    const c = $('#areaCard'); if (!c) return;
    const keep = c.querySelector('.place-acts');
    clear(c);
    if (keep) c.append(keep);
    c.append(el('div.card-h', el('h3', 'Study area'), el('div.spacer'), area && area.dirty ? el('span.badge.warn', 'Not saved') : area ? el('span.badge.ok', area.legacy ? 'Saved (v0.1 box)' : 'Saved') : null));
    const b = el('div.card-b', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });
    c.append(b);
    if (!area || !area.geometry) {
      b.append(el('div.empty-area', icon('polygon', 's20'), el('div', el('b', 'No study area yet'), el('div.faint', 'Search for a city above the map, then draw a rectangle or a polygon, or import a GeoJSON / KML boundary.'))));
      return;
    }
    const d = Aoi.describe(area.geometry);
    const v = Aoi.validate(area.geometry);
    const bb = d.bbox;
    const kind = area.kind === 'imported' ? `Imported${d.polygons > 1 ? ` (${d.polygons} parts)` : ''}` : area.kind === 'rectangle' ? 'Rectangle' : `Polygon${d.polygons > 1 ? ` (${d.polygons} parts)` : ''}`;
    const km2 = d.areaM2 / 1e6;
    b.append(el('div.area-big', el('div', el('div.lab', 'Area'), el('div.val', km2 >= 100 ? km2.toFixed(0) : km2 >= 10 ? km2.toFixed(1) : km2.toFixed(2), el('small', 'km²'))),
      el('div', el('div.lab', 'Perimeter'), el('div.val', (d.perimeterM / 1000).toFixed(1), el('small', 'km'))),
      el('div', el('div.lab', 'Shape'), el('div.val.sm', kind), el('div.faint', `${d.vertices} corners${d.holes ? ` · ${d.holes} hole${d.holes > 1 ? 's' : ''}` : ''}`))));
    const coord = (k, v2) => el('div.bb', el('span', k), el('b.selectable', v2.toFixed(6) + '°'));
    b.append(el('div.bbox', coord('North', bb.n), coord('South', bb.s), coord('East', bb.e), coord('West', bb.w)),
      el('div.kv', el('div.k', 'Centroid'), el('div.selectable', `${d.centroid.lat.toFixed(5)}, ${d.centroid.lon.toFixed(5)}`),
        el('div.k', 'Analysis'), el('div', area.legacy ? 'v0.1 box: the whole captured extent is analysed. Save the area to apply the exact boundary.' : 'Pixels outside the boundary are excluded from statistics, spots, hotspots and exports.'),
        el('div.k', 'Source'), el('div', area.source || 'drawn')),
      el('div#areaExt.faint', { style: { fontSize: '12px' } }, ''),
      el('div#areaWards'));
    renderAreaWards();
    for (const e of v.errors) b.append(el('div.notice.err', icon('warn', 's16'), el('div', e)));
    for (const w of v.warnings) b.append(el('div.notice', icon('info', 's16'), el('div', w)));
    if (S.capture && S.capture.running && S.capture.projectId === S.project.id && area.dirty) b.append(el('div.notice', icon('info', 's16'), el('div', 'Capture is running: a saved change applies from the next snapshot.')));
    b.append(el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
      el('button#areaConfirm.btn.accent', { disabled: !v.ok || (!area.dirty && !area.legacy), onclick: e => A.busy(e.currentTarget, confirmArea) }, icon('check', 's16'), area.dirty || area.legacy ? 'Confirm study area' : 'Confirmed'),
      area.dirty ? el('button.btn', { onclick: resetArea }, icon('undo', 's16'), 'Discard changes') : null,
      editor.tooManyCorners() ? el('button.btn', { onclick: simplifyArea }, icon('edit', 's16'), 'Simplify to edit corners') : null));
    if (lastEst) renderExtentNote(lastEst);
  }
  // Wards of the project: drawn on the map (thin dashed outlines) and summarised in the area card.
  let wardSeq = 0;
  async function renderAreaWards() {
    if (!S.project) return;
    const my = ++wardSeq;
    const d = await A.wardsData(true);
    if (my !== wardSeq) return;
    A.drawWards(wardsLayer, d, map, { interactive: false });
    const box = $('#areaWards'); if (!box) return;
    clear(box);
    if (d && d.features.length) {
      const m = d.meta || {};
      box.append(el('div.kv', el('div.k', 'Wards'), el('div', `${d.features.length} wards${m.source && m.source.file ? ` from ${m.source.file}` : ''}${m.source && m.source.importedAt ? ` (${fmt.dmy(m.source.importedAt)})` : ''}${m.combined ? ` · combined boundary: ${m.combined.method === 'dissolve' ? 'one outline' : `${m.combined.parts} parts`}` : ''}`)));
      if (m.skipped && m.skipped.length) box.append(el('div.faint', { style: { fontSize: '12px' } }, `${m.skipped.length} feature${m.skipped.length > 1 ? 's' : ''} of the file not imported: ${m.skipped.slice(0, 3).map(x => `${x.name} (${x.reason})`).join(', ')}${m.skipped.length > 3 ? '…' : ''}`));
    } else if (area && !area.dirty) {
      const offer = A.wardPartsOffer(S.project, () => renderAreaWards());
      if (offer) box.append(offer);
    }
  }
  async function confirmArea() {
    if (!area || !area.geometry) return;
    const ok = await save(false, { onlyArea: true });
    if (ok) { toast('Study area confirmed and saved with the project'); renderSteps(); }
  }
  async function simplifyArea() {
    const r = await argus.aoi.simplify(area.geometry, 300);
    editor.set(r.geom, area.kind, { reason: 'simplify' });
    toast(`Simplified to ${Aoi.vertexCount(r.geom)} corners (tolerance ${r.tolM} m)`, 'info');
  }

  function renderProvNote() {
    const n = $('#provNote'); if (!n) return;
    clear(n);
    const k = form.provider.value;
    if (k === 'google') n.append(el('div.notice', icon('warn', 's16'), el('div', 'Google traffic tiles: for research and internal studies only. Use a licensed source (TomTom) before offering this commercially.')));
    if (k === 'tomtom' && !S.info.settings.hasKey.tomtom) n.append(el('div.notice', icon('info', 's16'), el('div', 'Add your TomTom API key in Settings first.')));
    if (S.info.providers[k] && S.info.providers[k].simulated) n.append(el('div.notice.err', icon('warn', 's16'), el('div', 'Simulated test tiles: development only. Snapshots are marked as simulated in every export.')));
  }
  function estSpec() {
    const g = area && area.geometry;
    return { geometry: g || null, bbox: g ? null : (draft && draft.bbox), zoom: +form.zoom.value, intervalMin: +form.interval.value, start: form.start.value, end: form.end.value, fromDate: form.from.value || null, toDate: form.to.value || null };
  }
  function scheduleEstimate(ms = 300) { clearTimeout(estTimer); estTimer = setTimeout(estimate, ms); }
  async function estimate() {
    const box = $('#capEst'); if (!box || !form.zoom) return;
    if (!area && !(draft && draft.bbox)) { clear(box); return; }
    let e;
    try { e = await argus.capture.estimate(estSpec()); } catch (err) { clear(box); box.append(el('div', { style: { gridColumn: '1 / -1' } }, el('div.notice.err', icon('warn', 's16'), err.message))); return; }
    lastEst = e;
    clear(box);
    const items = [['Tiles per snapshot', fmt.n(e.tiles)], ['Image size', `${e.widthPx} × ${e.heightPx}`], ['Analysed share', e.insideShare != null ? fmt.pct(e.insideShare) : '100%'],
      ['Snapshots per day', String(e.framesPerDay)], ['Disk per snapshot', `≈ ${e.mbPerFrame} MB`], ['Disk per day', e.mbPerDay > 1024 ? `≈ ${(e.mbPerDay / 1024).toFixed(1)} GB` : `≈ ${e.mbPerDay} MB`]];
    for (const [l, v] of items) box.append(el('div', el('div.l', l), el('div.v', v)));
    if (e.tiles > 700) box.append(el('div', { style: { gridColumn: '1 / -1', color: '#B42318', fontSize: '12px' } }, 'Large area: consider zoom 14 or a smaller boundary (slow captures, more requests).'));
    // Captured extent: the enclosing map tiles that are downloaded for every snapshot.
    extentLayer.clearLayers();
    const bd = e.bounds;
    L.rectangle([[bd.s, bd.w], [bd.n, bd.e]], { color: '#566779', weight: 1.2, dashArray: '4 5', fill: false, interactive: false }).addTo(extentLayer);
    renderExtentNote(e);
  }
  function renderExtentNote(e) {
    const n = $('#areaExt'); if (!n) return;
    n.textContent = `Captured extent (dashed): ${e.nx} × ${e.ny} map tiles at zoom ${+form.zoom.value}${e.insideShare != null ? ` · ${fmt.pct(e.insideShare)} of it lies inside the boundary and is analysed` : ''}.`;
  }

  function collect() {
    const patch = {
      provider: form.provider.value, zoom: +form.zoom.value, labels: form.labels.value, city: draft.city || S.project.city,
      schedule: Object.assign({}, S.project.schedule, { intervalMin: +form.interval.value, start: form.start.value, end: form.end.value, fromDate: form.from.value || null, toDate: form.to.value || null }),
      detection: { sensitivity: form.sens.value },
    };
    if (area && area.geometry && (area.dirty || !S.project.studyArea)) patch.studyArea = { kind: area.kind, geometry: area.geometry, source: area.source || 'drawn', name: area.name || '', mask: true };
    return patch;
  }
  async function save(quiet, opts = {}) {
    if (!S.project) return false;
    if (!area || !area.geometry) { toast('Draw or import a study area first.', 'err'); return false; }
    const v = Aoi.validate(area.geometry);
    if (!v.ok) { toast(v.errors[0], 'err'); return false; }
    const patch = opts.onlyArea ? { studyArea: collect().studyArea || { kind: area.kind, geometry: area.geometry, source: area.source, name: area.name || '', mask: true } } : collect();
    const changedArea = !!patch.studyArea && S.project.studyArea && Aoi.hash(patch.studyArea.geometry) !== Aoi.hash(S.project.studyArea.geometry);
    const changedZoom = patch.zoom != null && patch.zoom !== S.project.zoom;
    if ((changedArea || changedZoom || (patch.studyArea && !S.project.studyArea)) && S.frames.length && quiet !== true) {
      const ok = await A.confirmBox('Change the study area?', 'Existing snapshots keep their analysis. New snapshots are analysed inside the new boundary (a new base map is fetched if the captured extent changes). Use Re-analyse to apply the boundary to stored snapshots of the same extent, and refresh the OSM context if the area grew.', 'Save the new area');
      if (!ok) return false;
    }
    S.project = await argus.projects.update(S.project.id, patch);
    draft = JSON.parse(JSON.stringify(S.project));
    area = savedArea(S.project);
    renderArea(); renderSteps(); renderContextCard();
    A.bus.emit('studyArea', S.project);
    if (quiet !== true && !opts.onlyArea) toast('Project saved');
    return true;
  }

  async function startStop() {
    const st = S.capture || {};
    if (st.running && st.projectId === S.project.id) { await argus.capture.stop(); toast('Capture stopped'); return; }
    if (st.running) { const ok = await A.confirmBox('Stop the other capture?', 'Another project is being captured. Argus captures one project at a time.', 'Stop it and continue'); if (!ok) return; await argus.capture.stop(); }
    await confirmStart();
  }
  // Confirmation preview: area, extent, schedule, volume and checks before a scheduled capture starts.
  async function confirmStart() {
    if (!area || !area.geometry) { toast('Draw or import a study area first.', 'err'); return; }
    const v = Aoi.validate(area.geometry);
    if (!v.ok) { toast(v.errors[0], 'err'); return; }
    const spec = estSpec();
    if (A.hm(spec.end.replace(':', '')) <= A.hm(spec.start.replace(':', ''))) { toast('The daily end time must be after the start time.', 'err'); return; }
    if (spec.fromDate && spec.toDate && spec.toDate < spec.fromDate) { toast('The last day is before the first day.', 'err'); return; }
    const e = await argus.capture.estimate(spec);
    const ctx = await argus.context.status(S.project.id).catch(() => ({}));
    const d = Aoi.describe(area.geometry);
    const prov = S.info.providers[form.provider.value] || {};
    const warn = [];
    if (form.provider.value === 'google') warn.push('Google traffic tiles are for research and internal studies only.');
    if (prov.needsKey && !S.info.settings.hasKey.tomtom) warn.push('The TomTom API key is missing: add it in Settings.');
    if (prov.simulated) warn.push('Simulated test tiles: development only.');
    if (!ctx.osm) warn.push('OSM context is not fetched yet: snapshots are captured, but corridors and junctions appear only after you fetch it (Context data, below).');
    else if (ctx.osmCovers === false) warn.push('The study area extends beyond the fetched OSM context: refresh it after starting.');
    if (e.totalMb != null && e.freeMb != null && e.totalMb > e.freeMb * 0.9) warn.push(`The schedule needs about ${fmtMb(e.totalMb)} but only ${fmtMb(e.freeMb)} is free.`);
    if (!e.next) warn.push('No snapshot is left in this schedule: check the days and times.');
    const mini = el('div.confirm-map');
    const rows = [
      ['Study area', `${(d.areaM2 / 1e6).toFixed(2)} km² ${area.kind === 'rectangle' ? 'rectangle' : 'polygon'} · ${d.vertices} corners`],
      ['Bounding box', `N ${d.bbox.n.toFixed(5)} · S ${d.bbox.s.toFixed(5)} · E ${d.bbox.e.toFixed(5)} · W ${d.bbox.w.toFixed(5)}`],
      ['Captured extent', `${e.tiles} map tiles at zoom ${spec.zoom} (${e.widthPx} × ${e.heightPx} px)${e.insideShare != null ? `, ${fmt.pct(e.insideShare)} analysed` : ''}`],
      ['Traffic source', prov.label || form.provider.value],
      ['Schedule', `every ${spec.intervalMin} min, ${spec.start}–${spec.end}, ${spec.fromDate || 'today'} to ${spec.toDate || 'open-ended'}`],
      ['Snapshots', `${e.framesPerDay} per day${e.totalFrames != null ? ` · ${fmt.n(e.totalFrames)} in total` : ''}`],
      ['Disk space', `≈ ${fmtMb(e.mbPerDay)} per day${e.totalMb != null ? ` · ≈ ${fmtMb(e.totalMb)} in total` : ''}${e.freeMb != null ? ` · ${fmtMb(e.freeMb)} free` : ''}`],
      ['Each snapshot', `about ${e.secondsPerFrame} s to download and analyse`],
      ['First snapshot', e.next ? new Date(e.next).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–'],
      ['Detection', `${form.sens.selectedOptions[0].textContent} sensitivity`],
    ];
    const body = el('div.confirm', mini, el('div.confirm-r',
      el('table.kvt', rows.map(([k, v2]) => el('tr', el('th', k), el('td', v2)))),
      warn.length ? el('div.confirm-warn', warn.map(w => el('div.notice', icon('warn', 's16'), el('div', w)))) : el('div.notice.ok', icon('check', 's16'), el('div', 'Everything is ready.')),
      el('div.faint', { style: { fontSize: '12px', marginTop: '8px' } }, 'Keep this computer on and online. Closing the window keeps capturing in the background (tray); Argus prevents app suspension but not sleep on lid close.')));
    const m = modal({
      title: 'Start capture?', sub: `${S.project.name} · check the study area and schedule`, cls: 'confirmm', body,
      footer: [el('button.btn', { onclick: () => m.close() }, 'Back'), el('button#confirmGo.btn.accent', {
        onclick: e => A.busy(e.currentTarget, async () => {
          if (!(await save(true))) return;
          await argus.capture.start(S.project.id);
          m.close();
          toast(`Capture scheduled: first snapshot ${e.next ? new Date(e.next).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}`);
          renderSteps();
        }),
      }, icon('rec', 's16'), 'Start capture')],
    });
    requestAnimationFrame(() => {
      const mm = L.map(mini, { zoomControl: false, attributionControl: false, dragging: true, scrollWheelZoom: true });
      A.basemap(mm);
      const ll = Aoi.toLatLngs(area.geometry);
      const poly = L.polygon(ll, { color: '#E8952B', weight: 2.5, fillOpacity: 0.1 }).addTo(mm);
      L.rectangle([[e.bounds.s, e.bounds.w], [e.bounds.n, e.bounds.e]], { color: '#566779', weight: 1.2, dashArray: '4 5', fill: false }).addTo(mm);
      mm.fitBounds(L.latLngBounds([[e.bounds.s, e.bounds.w], [e.bounds.n, e.bounds.e]]).extend(poly.getBounds()), { padding: [14, 14] });
    });
  }
  const fmtMb = mb => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

  async function captureNow() {
    if (!(await save(true))) return;
    const b = $('#nowBtn');
    await A.busy(b, async () => { await argus.capture.now(S.project.id); toast('Snapshot captured'); await A.reloadFrames(true); }, 'Capturing…');
    refreshLog();
  }
  async function reanalyse() {
    if (!(await save(true))) return;
    toast('Re-analysing all snapshots…', 'info');
    try { const n = await argus.analysis.reanalyse(S.project.id); toast(`Re-analysed ${n} snapshots`); } catch (e) { toast(e.message, 'err'); }
  }
  function renderStatus() {
    const c = $('#capStatus'); if (!c || !S.project) return;
    clear(c);
    const st = S.capture || {};
    const mine = st.projectId === (S.project && S.project.id);
    const sc = S.project.schedule;
    const nx = st.next ? new Date(st.next) : null;
    const last = S.frames[S.frames.length - 1];
    const body = el('div.card-b', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      el('div.statline', el('span.dot' + (st.running && mine ? '.on' : '')), el('b', st.running && mine ? `Capturing every ${sc.intervalMin} min, ${sc.start}–${sc.end}` : st.running ? 'Capturing another project' : 'Not capturing')),
      st.running && mine && nx ? el('div.muted', `Next snapshot ${nx.toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${st.retryPending ? ' · retry pending' : ''}`) : null);
    if (st.busy && st.progress && mine) {
      const stages = ['Base map', 'Traffic tiles', 'Analysing', 'Matching roads'];
      const at = Math.max(0, stages.indexOf(st.progress.stage));
      const pct = st.progress.total ? 100 * st.progress.done / st.progress.total : 0;
      const el2 = st.progress.startedAt ? Math.round((Date.now() - st.progress.startedAt) / 1000) : null;
      body.append(el('div.stages', stages.map((s, i) => el('span.stg' + (i < at ? '.done' : i === at ? '.cur' : ''), s))),
        el('div', el('div.muted', { style: { fontSize: '12px', marginBottom: '4px' } }, `${st.progress.stage}${st.progress.total > 1 ? ` ${st.progress.done} / ${st.progress.total}` : ''}${el2 != null ? ` · ${el2} s` : ''}`), el('div.progress', el('i', { style: { width: pct + '%' } }))));
    }
    if (st.last && mine && !st.busy) body.append(el('div.muted', { style: { fontSize: '12px', color: st.last.ok ? undefined : '#B42318' } }, st.last.ok ? `Last snapshot ${st.last.date} ${fmt.hhmm(st.last.hhmm)} · ${st.last.spots} spots` : `Last attempt failed: ${st.last.error}`));
    body.append(el('div.muted', { style: { fontSize: '12px' } }, last ? `${S.frames.length} snapshots stored · last ${fmt.dShort(last.date)} ${fmt.hhmm(last.hhmm)}` : 'No snapshots stored yet'));
    c.append(body);
    const sb = $('#startBtn');
    if (sb) { clear(sb); sb.append(icon(st.running && mine ? 'stop' : 'rec', 's16'), st.running && mine ? 'Stop capture' : 'Start capture…'); sb.className = 'btn ' + (st.running && mine ? 'danger' : 'accent'); }
    renderSteps();
  }
  // Context data: fetched automatically in the background (see src/contextjobs.js); this card shows the state.
  let ctxSeq = 0;
  async function renderContextCard() {
    const c = $('#ctxCard'); if (!c || !S.project) return;
    const my = ++ctxSeq;
    let st = {}, js = null;
    try { [st, js] = await Promise.all([argus.context.status(S.project.id), argus.context.job(S.project.id)]); } catch { /* shown as not fetched */ }
    if (my !== ctxSeq || !S.project) return;
    const o = st.osm, lc = st.landcover;
    const cache = (js && js.cache) || {};
    const j = js && js.job, active = !!(js && js.active);
    const ago = iso => { if (!iso) return ''; const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return d <= 0 ? '' : ` (${d} day${d > 1 ? 's' : ''} ago)`; };
    const pid = S.project.id;
    const act = (label, fn, cls = '') => el('button.btn.sm' + cls, { onclick: e => A.busy(e.currentTarget, fn) }, label);
    let statusEl = null;
    if (active && j.state === 'running') {
      statusEl = el('div.ctx-job',
        el('div.row', { style: { gap: '8px' } }, el('span.spin'), el('span.ctx-msg', j.message || 'Fetching…'), el('div.spacer'), act('Cancel', () => argus.context.cancel(pid))),
        el('div#ctxBar.progress' + (j.total ? '' : '.indet'), el('i', { style: { width: (j.total ? 100 * j.done / j.total : 35) + '%' } })));
    } else if (active && j.state === 'queued') {
      statusEl = el('div.ctx-job', el('div.row', { style: { gap: '8px' } }, icon('clock', 's16'), el('span.ctx-msg', j.queuePos > 1 ? `Waiting: ${j.queuePos - 1} other project${j.queuePos > 2 ? 's' : ''} first…` : 'Starting…'), el('div.spacer'), act('Cancel', () => argus.context.cancel(pid))));
    } else if (active && j.state === 'waiting') {
      statusEl = el('div.notice', icon('warn', 's16'), el('div', el('div', `The fetch failed (${j.error}). It is retried automatically at ${fmt.hm24(j.nextRetryAt)}.`),
        el('div.row', { style: { gap: '6px', marginTop: '6px' } }, act('Retry now', () => argus.context.fetch(pid, partsOf(j))), act('Cancel', () => argus.context.cancel(pid)))));
    } else if (j && j.state === 'failed') {
      statusEl = el('div.notice.err', icon('warn', 's16'), el('div', el('div', `The last fetch failed: ${j.error}`), el('div.row', { style: { marginTop: '6px' } }, act('Retry', () => argus.context.fetch(pid, {})))));
    } else if (j && j.state === 'partial') {
      statusEl = el('div.notice', icon('warn', 's16'), el('div', el('div', `OpenStreetMap is ready; land cover failed (${j.error}).`), el('div.row', { style: { marginTop: '6px' } }, act('Retry land cover', () => argus.context.fetch(pid, { osm: false })))));
    } else if (cache.needed && cache.needed.length) {
      const why = cache.needed.map(k => `${k === 'osm' ? 'OpenStreetMap' : 'land cover'}: ${cache.reasons[k]}`).join('; ');
      statusEl = el('div.notice', icon('info', 's16'), el('div', el('div', `Needed: ${why}.`), el('div.row', { style: { marginTop: '6px' } }, act('Fetch now', () => argus.context.fetch(pid, { osm: cache.needed.includes('osm'), landcover: cache.needed.includes('landcover') }), '.accent'))));
    } else if (o) statusEl = el('div.ctx-ok', icon('check', 's16'), 'Up to date for this study area');
    const adv = el('details.ctx-adv', el('summary', 'Advanced'),
      el('div.faint', { style: { fontSize: '12px', margin: '6px 0 8px' } }, 'Roads, junctions, land use and land cover are fetched automatically when a project is created, its boundary is confirmed or changed, or a capture starts and the data are missing or outdated. Cached data are reused while they still cover the study area.'),
      el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
        el('button#ctxBtn.btn.sm', { disabled: active, onclick: e => A.busy(e.currentTarget, () => argus.context.fetch(pid, {})) }, icon('refresh', 's14'), 'Refresh OSM and land cover now'),
        el('button.btn.sm', { disabled: active, onclick: e => A.busy(e.currentTarget, () => argus.context.fetch(pid, { landcover: false })) }, 'OSM only')));
    clear(c).append(el('div.card-h', el('h3', 'Context data')), el('div.card-b', { style: { display: 'flex', flexDirection: 'column', gap: '9px' } },
      el('div.kv',
        el('div.k', 'OpenStreetMap'), el('div', o ? `${fmt.n(o.roads)} roads · ${fmt.n(o.junctions)} junctions · ${fmt.n(o.landuse)} land-use areas · ${fmt.n(o.pois)} places` : 'Not fetched'),
        el('div.k', 'Updated'), el('div', cache.osm && cache.osm.fetchedAt ? `${fmt.dmyhm(cache.osm.fetchedAt)}${ago(cache.osm.fetchedAt)}` : '–'),
        el('div.k', 'Land cover'), el('div', lc ? `ESA WorldCover 10 m · ${lc.width} × ${lc.height} cells` : 'Not fetched'),
        el('div.k', 'Updated'), el('div', cache.landcover && cache.landcover.fetchedAt ? fmt.dmyhm(cache.landcover.fetchedAt) : '–')),
      statusEl, adv, el('div#ctxProg.faint.hidden')));
  }
  const partsOf = j => ({ osm: j.parts.includes('osm'), landcover: j.parts.includes('landcover') });
  async function refreshLog() {
    const box = $('#capLog'); if (!box || !S.project) return;
    const lines = await argus.capture.log(S.project.id);
    box.textContent = lines.slice(-60).reverse().join('\n') || 'Nothing logged yet.';
  }
  function startLog() { stopLog(); logTimer = setInterval(() => { refreshLog(); renderStatus(); }, 8000); }
  function stopLog() { clearInterval(logTimer); logTimer = null; }

  // ---------- boundary import / export ----------
  async function importBoundary() {
    if (!S.project) { toast('Create a project first.', 'err'); return; }
    let r;
    try { r = await argus.aoi.import(); } catch (e) { toast(e.message, 'err'); return; }
    if (!r) return;
    for (const w of r.warnings || []) toast(w, 'info');
    const apply = async (geom, name) => {
      let g = geom;
      if (Aoi.vertexCount(g) > 400) {
        const ok = await A.confirmBox('Simplify the boundary?', `${name} has ${Aoi.vertexCount(g)} corners. Simplify it to about 300 corners so that corners can be edited? (The outline changes by a few metres.) Choose Cancel to keep full detail: you can still move it and capture with it.`, 'Simplify');
        if (ok) g = (await argus.aoi.simplify(g, 300)).geom;
      }
      editor.set(g, 'imported', { fit: true, reason: 'import' });
      if (area) { area.kind = 'imported'; area.source = `imported: ${r.file}`; area.name = name; }
      renderArea();
      toast(`Imported ${name} (${(Aoi.area(g) / 1e6).toFixed(2)} km²). Check it, then confirm the study area.`);
    };
    if (!r.candidates.length) { toast(`${r.file}: no polygons were found.`, 'err'); return; }
    if (r.candidates.length === 1) return apply(r.candidates[0].geometry, r.candidates[0].name);
    // Several polygons: all valid ones become wards (the study area is their combined boundary).
    const mapBox = el('div.np-map');
    let mm = null, review = null;
    const useBtn = el('button.btn.primary', {
      onclick: e => A.busy(e.currentTarget, async () => {
        const sel = review.selected();
        if (!sel.length) { toast('Select at least one polygon.', 'err'); return; }
        if (sel.length === 1) { m.close(); return apply(sel[0].geometry, sel[0].name); }
        const res = await argus.wards.save(S.project.id, sel.map(w => ({ index: w.index, name: w.name, number: w.number, props: w.props, geometry: w.geometry })),
          { file: r.file, format: r.format, skippedCounts: r.skipped || null, skipped: (r.skippedFeatures || []).concat(r.candidates.filter(x => !sel.includes(x)).map(x => ({ name: x.name, reason: x.valid === false ? 'invalid outline' : 'not selected' }))), warnings: r.warnings || [] },
          { setStudyArea: true });
        m.close();
        S.project = res.project;
        draft = JSON.parse(JSON.stringify(S.project));
        area = savedArea(S.project);
        editor.set(area.geometry, area.kind, { fit: true, reason: 'set-saved' });
        renderArea(); renderSteps(); renderContextCard();
        A.bus.emit('studyArea', S.project);
        A.bus.emit('wards', res.summary);
        toast(`Imported ${sel.length} wards (${res.summary ? res.summary.combined && res.summary.combined.method === 'dissolve' ? 'combined into one boundary' : 'kept as separate parts' : ''}). The study area is their combined boundary.`);
      }, 'Importing…'),
    }, 'Import wards');
    const m = modal({
      title: 'Import ward boundaries', sub: `${r.file}: ${r.candidates.length} polygons (${r.format})`, cls: 'npm.wim', sticky: true,
      body: el('div.np-body', el('div.np-form', el('div.wim-review')), el('div.np-right', mapBox)),
      footer: [el('div.np-foot-l.faint', S.frames.length ? 'Existing snapshots keep their analysis; new snapshots use the new boundary.' : 'The study area becomes the combined boundary of the wards.'), el('button.btn', { onclick: () => m.close() }, 'Cancel'), useBtn],
      onClose: () => { if (mm) mm.remove(); },
    });
    mm = L.map(mapBox, { zoomControl: true });
    A.basemap(mm);
    review = A.wardReview(r, mm, { onChange: sel => { useBtn.disabled = !sel.length; useBtn.textContent = sel.length > 1 ? `Import ${sel.length} wards` : sel.length === 1 ? 'Use this polygon' : 'Import wards'; } });
    m.el.querySelector('.wim-review').append(review.el);
    setTimeout(() => review.fit(), 50);
  }
  function boundaryMenu(anchor) {
    if (!S.project || !S.project.studyArea) { toast('Confirm the study area first, then export it.', 'err'); return; }
    const run = fmt2 => A.runExport({ format: 'boundary', options: { boundaryFormat: fmt2 } });
    A.menu(anchor, [
      { label: 'GeoJSON (.geojson)', sub: 'QGIS, ArcGIS, web maps', icon: 'file', onClick: () => run('geojson') },
      { label: 'KML (.kml)', sub: 'Google Earth', icon: 'globe', onClick: () => run('kml') },
      { label: 'Corner list (.csv)', sub: 'latitude, longitude per corner', icon: 'table', onClick: () => run('csv') },
      { label: 'WKT (.txt)', sub: 'Well-known text for databases', icon: 'file', onClick: () => run('wkt') },
    ]);
  }

  // New project: js/newproject.js

  // ---------- video export ----------
  A.exportVideo = async function (preset = {}) {
    if (!S.project || !S.frames.length) return toast('No snapshots to export', 'err');
    let vi = null;
    try { vi = await argus.video.info(); } catch { vi = { ok: false }; }
    if (!vi.ok) return toast(S.info.platform === 'linux' ? 'Video export needs ffmpeg. Install it (sudo apt install ffmpeg) or choose an ffmpeg program in Settings.' : 'Video encoder (ffmpeg) not found. Choose an ffmpeg program in Settings.', 'err', { actions: [{ label: 'Settings', onClick: () => A.openSettings() }] });
    const mode = el('select.input', [['traffic', 'Traffic view'], ['marked', 'Congested roads marked']].map(([k, l]) => el('option', { value: k, selected: S.mode === k }, l)));
    const fps = el('select.input', [2, 4, 6, 8, 12].map(v => el('option', { value: v, selected: v === 4 }, v + ' snapshots / second')));
    const rings = el('input', { type: 'checkbox', checked: true });
    const daysSel = el('select.input', el('option', { value: 'day' }, `Selected day (${fmt.dShort(S.day)}, ${S.dayFrames.length} snapshots)`), S.days.length > 1 ? el('option', { value: 'all' }, `All days (${S.frames.length} snapshots)`) : null,
      preset.frames ? el('option', { value: 'filter', selected: true }, `Export filter (${preset.frames.length} snapshots)`) : null);
    const prog = el('div.progress', el('i'));
    const ptxt = el('div.faint', { style: { fontSize: '12px' } }, `Encoder: ${vi.encoder} (${vi.source} ffmpeg ${vi.version || ''})`);
    let cancel = false, token = null;
    const m = modal({
      title: 'Export time-lapse video', body: el('div', { style: { padding: '16px 18px', width: '520px', display: 'flex', flexDirection: 'column', gap: '12px' } },
        el('div.grid2', el('div.field', el('label', 'Snapshots'), daysSel), el('div.field', el('label', 'Speed'), fps)),
        el('div.field', el('label', 'Map'), mode), el('label.chk', rings, el('span', 'Ring congested spots')), prog, ptxt),
      footer: [el('button.btn', { onclick: () => { cancel = true; if (!token) m.close(); } }, 'Cancel'), el('button#vidGo.btn.primary', { onclick: go }, icon('video', 's16'), 'Export MP4')],
    });
    async function go() {
      $('#vidGo').disabled = true;
      const frames = daysSel.value === 'all' ? S.frames : daysSel.value === 'filter' ? preset.frames : S.dayFrames;
      let r;
      try { r = await argus.video.begin({ fps: +fps.value, name: `${S.project.name} ${daysSel.value === 'all' ? 'all days' : daysSel.value === 'filter' ? 'selection' : S.day} timelapse.mp4` }); } catch (e) { toast(e.message, 'err'); $('#vidGo').disabled = false; return; }
      if (!r) { $('#vidGo').disabled = false; return; }
      token = r.token;
      const W = 1920, H = 1080;
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d');
      const logo = await A.loadImage('assets/wordmark-white.png');
      try { await document.fonts.load('600 30px Inter'); } catch { /* fallback font */ }
      try {
        for (let i = 0; i < frames.length; i++) {
          if (cancel) break;
          const f = frames[i];
          const fr = await A.getFrame(f.date, f.hhmm);
          const im = await A.imageFor(f.date, f.hhmm, mode.value);
          drawVideoFrame(ctx, W, H, im, fr, logo, rings.checked, mode.value);
          const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.92));
          await argus.video.frame(token, new Uint8Array(await blob.arrayBuffer()));
          prog.firstChild.style.width = (100 * (i + 1) / frames.length) + '%';
          ptxt.textContent = `Frame ${i + 1} of ${frames.length} · ${fmt.dShort(f.date)} ${fmt.hhmm(f.hhmm)}`;
        }
        ptxt.textContent = 'Finishing the video…';
        const file = await argus.video.end(token, cancel);
        m.close();
        if (file) toast('Video saved: ' + file, 'ok', { actions: [{ label: 'Open', onClick: () => argus.openPath(file) }, { label: 'Show in folder', onClick: () => argus.showItem(file) }] });
      } catch (e) { toast(e.message, 'err'); try { await argus.video.end(token, true); } catch { /* already closed */ } m.close(); }
    }
  };
  function drawVideoFrame(ctx, W, H, im, fr, logo, rings, mode) {
    ctx.fillStyle = '#12263A'; ctx.fillRect(0, 0, W, H);
    const top = 84, bottom = 56;
    const aw = W - 40, ah = H - top - bottom;
    const s = Math.min(aw / fr.width, ah / fr.height);
    const dw = fr.width * s, dh = fr.height * s, ox = (W - dw) / 2, oy = top + (ah - dh) / 2;
    ctx.drawImage(im, ox, oy, dw, dh);
    if (A.drawAoi) A.drawAoi(ctx, fr, s, ox, oy, { dim: 0.35 });
    if (rings) A.drawRings(ctx, fr.spots, s, ox, oy, null, false);
    // header
    const lh = 26, lw = logo.naturalWidth * lh / logo.naturalHeight;
    ctx.drawImage(logo, 28, 29, lw, lh);
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(28 + lw + 18, 26, 1, 32);
    ctx.fillStyle = '#fff'; ctx.font = '700 22px Inter, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText('ARGUS', 28 + lw + 36, 43);
    ctx.font = '500 18px Inter, sans-serif'; ctx.fillStyle = '#C9D5E2';
    ctx.fillText(`${S.project.name} · ${mode === 'marked' ? 'congested roads' : 'live traffic'}${fr.simulated ? ' · SIMULATED' : ''}`, 28 + lw + 136, 43);
    ctx.textAlign = 'right'; ctx.fillStyle = '#fff'; ctx.font = '600 30px Inter, sans-serif';
    ctx.fillText(fmt.ampm(fr.hhmm), W - 28, 36);
    ctx.font = '500 16px Inter, sans-serif'; ctx.fillStyle = '#C9D5E2';
    ctx.fillText(fmt.dateLong(fr.date), W - 28, 64);
    // footer KPIs + legend
    ctx.textAlign = 'left'; ctx.font = '500 17px Inter, sans-serif'; ctx.fillStyle = '#fff';
    const km = fr.linkSummary ? `${fmt.km(fr.linkSummary.congKm)} km congested · ` : '';
    ctx.fillText(`${km}${fr.spots.length} congested spots · congestion index ${fr.stats.ci.toFixed(2)} / 3`, 28, H - 28);
    let x = W - 28; ctx.textAlign = 'right'; ctx.font = '500 15px Inter, sans-serif';
    for (const [t, c] of [['Severe', '#8C1C1C'], ['Heavy', '#E5483B'], ['Slow', '#F5B731']].concat(mode === 'marked' ? [] : [['Free', '#1DB97A']])) {
      ctx.fillStyle = '#C9D5E2'; ctx.fillText(t, x, H - 28); x -= ctx.measureText(t).width + 10;
      ctx.fillStyle = c; ctx.fillRect(x - 22, H - 31, 22, 6); x -= 40;
    }
  }
})();
