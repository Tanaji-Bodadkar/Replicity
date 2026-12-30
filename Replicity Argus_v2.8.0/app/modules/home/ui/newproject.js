'use strict';
/* New project: one dialog with a preview map, followed by the steps of Start Capture (modules/captures/ui/capturewizard.js): the project
   can be created alone, or together with its first capture.
   Where is the study?  · Search a place and draw (rectangle or polygon, editable), or
                        · Import a boundary file (KML, KMZ, GeoJSON, Argus project.json): every valid polygon
                          becomes a ward; the study area is their combined boundary, or
                        · Start from a subpath table (Excel, CSV): the study area is a box around its points, and the
                          subpaths are imported into the new project.
   The boundary seen on the map is the one saved: the project is created with a confirmed study area. */
(function () {
  const { el, $, clear, icon, fmt, toast, modal } = A;
  const Aoi = window.ArgusAoi;

  // Study box for a search result: the place's own extent when it is small, else a box around its centre.
  function placeBox(r, halfKm) {
    const b = r.bbox;
    if (!halfKm) {
      const small = b && (b.n - b.s) * 110.57 < 25 && (b.e - b.w) * 111.32 * Math.cos(r.lat * Math.PI / 180) < 25;
      if (small && b.n - b.s > 0.005) return { s: b.s, w: b.w, n: b.n, e: b.e };
      halfKm = r.kind === 'city' ? 6 : 3;
    }
    const dLat = halfKm / 110.57, dLon = halfKm / (111.32 * Math.cos(r.lat * Math.PI / 180));
    return { s: r.lat - dLat, n: r.lat + dLat, w: r.lon - dLon, e: r.lon + dLon };
  }
  const km2 = v => (v >= 100 ? fmt.n(Math.round(v)) : v.toFixed(v < 10 ? 2 : 1)) + ' km²';

  // Name, description, place and time zone of the open project.
  A.projectDetails = function () {
    const p = A.S.project;
    if (!p) return;
    const SCH = window.ArgusSchedule;
    const name = el('input.input', { value: p.name, maxlength: 120, id: 'pdName' }), city = el('input.input', { value: p.city || '', maxlength: 200, id: 'pdCity' });
    const desc = el('textarea.input', { rows: 4, maxlength: 2000, id: 'pdDesc' }); desc.value = p.description || '';
    const tz = el('select.input', { id: 'pdTz' }, SCH.zones(p.timezone).map(z => el('option', { value: z, selected: SCH.sameTz(z, p.timezone) }, z.replace(/_/g, ' '))));
    const m = modal({
      title: 'Project details', sub: `Folder name: ${p.id}`, cls: 'pdm',
      body: el('div.pd-body', el('div.field', el('label', { for: 'pdName' }, 'Project name'), name), el('div.field', el('label', { for: 'pdCity' }, 'Place'), city), el('div.field', el('label', { for: 'pdDesc' }, 'Description'), desc),
        el('div.field', el('label', { for: 'pdTz' }, 'Time zone', A.explain.icon('param.timezone')), tz, el('div.faint.np-hint', 'Used for schedules, dates and times of day. Times of stored snapshots and readings are not converted, so change it only before collecting. It cannot be changed while a capture is active.'))),
      footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button#pdSave.btn.primary', { onclick: e => A.busy(e.currentTarget, async () => {
        const n = name.value.trim(); if (!n) throw new Error('The project name cannot be empty.');
        A.S.project = await argus.projects.update(p.id, Object.assign({ name: n, city: city.value.trim(), description: desc.value }, SCH.sameTz(tz.value, p.timezone) ? {} : { timezone: tz.value }));
        A.S.projects = await argus.projects.list(); A.renderProjectButton(); A.bus.emit('project', A.S.project); m.close(); toast('Project details saved');
      }) }, 'Save')],
    });
    name.focus();
  };

  A.newProject = function (preset = {}) {
    if (!A.hasProjectsFolder()) return;
    let mode = preset.mode || 'draw', chosen = null, imported = null, review = null, map = null, editor = null, picked = [], table = null, F = null;
    const name = el('input.input', { placeholder: 'e.g. Chh. Sambhajinagar CBD study', maxlength: 120, 'aria-label': 'Project name', id: 'npName' });
    // ----- search -----
    const q = el('input.input', { type: 'search', placeholder: 'City, town, locality or lat, lon', autocomplete: 'off', spellcheck: false, 'aria-label': 'Search a place', id: 'npSearch' });
    const results = el('div.np-results');
    const doSearch = async () => {
      const t = q.value.trim(); if (!t) return;
      clear(results).append(el('div.faint', 'Searching…'));
      try {
        const r = await argus.geocode.search(t, { scope: 'world' });
        clear(results);
        if (!r.results.length) results.append(el('div.faint', 'No places found. Try adding the state or country.'));
        for (const x of r.results.slice(0, 6)) results.append(el('button.np-res', { onclick: () => pick(x) }, el('b', x.name), el('span', [x.kind, x.context].filter(Boolean).join(' · '))));
        if (r.provider && r.provider.attribution) results.append(el('div.ms-foot', r.provider.attribution));
      } catch (e) { clear(results).append(el('div.notice.err', icon('warn', 's16'), e.message)); }
    };
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } });
    function pick(r) {
      chosen = r;
      clear(results).append(el('div.np-chosen', icon('check', 's14'), el('div', el('b', r.name), el('div.faint', `${r.context || ''}`)),
        el('button.btn.ghost.icon.sm', { title: 'Choose another place', onclick: () => { chosen = null; clear(results); q.focus(); } }, icon('close', 's14'))));
      if (!name.value) name.placeholder = r.name;
      if (mode === 'draw') {
        editor.set(Aoi.fromBbox(placeBox(r)), 'rectangle', { fit: true, reason: 'draw' });
        renderBoxActs();
      } else if (r.bbox) map.fitBounds([[r.bbox.s, r.bbox.w], [r.bbox.n, r.bbox.e]], { padding: [30, 30], maxZoom: 13 }); else map.setView([r.lat, r.lon], 12);
    }
    const boxActs = el('div.np-boxacts');
    function renderBoxActs() {
      clear(boxActs);
      if (!chosen || mode !== 'draw') return;
      boxActs.append(el('span.faint', 'Study box:'),
        el('button.btn.sm', { onclick: () => editor.set(Aoi.fromBbox(placeBox(chosen)), 'rectangle', { fit: true, reason: 'draw' }) }, 'Place extent'),
        el('button.btn.sm', { onclick: () => editor.set(Aoi.fromBbox(placeBox(chosen, 3)), 'rectangle', { fit: true, reason: 'draw' }) }, '6 km'),
        el('button.btn.sm', { onclick: () => editor.set(Aoi.fromBbox(placeBox(chosen, 6)), 'rectangle', { fit: true, reason: 'draw' }) }, '12 km'));
    }
    // ----- draw tools -----
    const tool = (ic, label, title, fn) => el('button.btn.sm', { title, onclick: fn }, icon(ic, 's14'), label);
    const drawPane = el('div.np-pane',
      el('div.field', el('label', { for: 'npSearch' }, 'Find the place'), el('div.row', { style: { gap: '6px' } }, q, el('button.btn', { onclick: doSearch, title: 'Search (Enter)' }, icon('search', 's16')))),
      results, boxActs,
      el('div.field', el('label', 'Study area'),
        el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
          tool('rect', 'Rectangle', 'Draw a rectangle: press and drag on the map', () => { editor.startRect(); }),
          tool('polygon', 'Polygon', 'Draw a polygon: click the corners, double-click or press Enter to finish', () => { editor.startPolygon(); }),
          tool('undo', 'Undo', 'Undo the last change', () => editor.undo()),
          tool('trash', 'Clear', 'Remove the study area', () => editor.clear())),
        el('div.faint.np-hint', 'Drag the corners or edges to adjust the boundary. Right-click a polygon corner to delete it.')));
    // ----- import -----
    const impBody = el('div.np-imp');
    const importPane = el('div.np-pane.hidden',
      el('div.field', el('label', 'Boundary file'),
        el('button.btn.np-file', { onclick: e => A.busy(e.currentTarget, doImport) }, icon('upload', 's16'), 'Choose a KML, KMZ or GeoJSON file…'),
        el('div.faint.np-hint', 'Ward maps with many polygons are imported in full: each polygon becomes a ward. An Argus project.json can be used too (its wards or study area).')),
      impBody);
    async function doImport() {
      const r = await argus.aoi.import();
      if (!r) return;
      if (!r.candidates.length) {
        clear(impBody).append(el('div.notice.err', icon('warn', 's16'), el('span', `${r.file}: no polygons were found${(r.skippedFeatures || []).length ? ` (${fmt.count(r.skippedFeatures.length, 'feature')} skipped: ${r.skippedFeatures.slice(0, 3).map(s => s.reason).join(', ')})` : ''}.`)));
        return;
      }
      if (review) review.destroy();
      imported = r;
      review = A.wardReview(r, map, { onChange: sel => { picked = sel; renderStatus(); } });
      clear(impBody).append(review.el);
      review.fit();
      if (!name.value) name.placeholder = r.file.replace(/\.(kml|kmz|geojson|json)$/i, '').replace(/[_-]+/g, ' ');
      renderStatus();
    }
    // ----- subpath table -----
    const tabBody = el('div.np-imp');
    const tablePane = el('div.np-pane.hidden',
      el('div.field', el('label', 'Subpath table'),
        el('button.btn.np-file', { id: 'npTable', onclick: e => A.busy(e.currentTarget, chooseTable) }, icon('upload', 's16'), 'Choose an Excel or CSV table…'),
        el('div.faint.np-hint', 'One row per subpath with the coordinates of its start and end. The study area becomes a box around all points; adjust it on the map.')), tabBody);
    async function chooseTable() {
      const r = await A.subpaths.importFlow({ later: true });
      if (!r) return false;
      table = r; table.defs = r.preview.defs.map((d, i) => Object.assign({ id: String(i) }, d));
      const b = { s: 90, w: 180, n: -90, e: -180 };
      for (const d of table.defs) for (const p of [d.start, d.end]) { b.s = Math.min(b.s, p.lat); b.n = Math.max(b.n, p.lat); b.w = Math.min(b.w, p.lon); b.e = Math.max(b.e, p.lon); }
      const la = 0.5 / 110.57, lo = 0.5 / (111.32 * Math.cos((b.s + b.n) / 2 * Math.PI / 180));
      clear(tabBody).append(el('div.wr-sum', el('div.wr-file', icon('file', 's16'), el('b', r.preview.file)), el('div.wr-big', `${table.defs.length} subpath${table.defs.length === 1 ? '' : 's'}`), el('div.wr-note', 'They are imported when the project is created.'), r.preview.skippedCount ? el('div.notice', icon('info', 's16'), el('span', `${r.preview.skippedCount} row${r.preview.skippedCount === 1 ? ' was' : 's were'} skipped: ${r.preview.skipped.slice(0, 3).map(x => `row ${x.row}, ${x.reason}`).join('; ')}`)) : null));
      drawTable();
      if (mode === 'table' || !editor.get()) { editor.set(Aoi.fromBbox({ s: b.s - la, n: b.n + la, w: b.w - lo, e: b.e + lo }), 'rectangle', { fit: true, reason: 'draw' }); if (!name.value) name.placeholder = r.preview.file.replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' '); }
      if (F) { F.model.subpaths = null; F.reloadSubpaths(); }
      renderStatus();
      return true;
    }
    let tableLayer = null;
    function drawTable() {
      if (tableLayer) tableLayer.remove();
      tableLayer = L.layerGroup(table.defs.slice(0, 2000).map(d => L.polyline([[d.start.lat, d.start.lon], [d.end.lat, d.end.lon]], { color: '#257DE0', weight: 3, opacity: 0.8, interactive: false }))).addTo(map);
    }
    // ----- mode -----
    const segBtns = [];
    const seg = el('div.seg.np-seg', { role: 'tablist' },
      ...[['draw', 'search', 'Search and draw'], ['import', 'upload', 'Boundary file'], ['table', 'table', 'Subpath table']].map(([k, ic, l]) => {
        const b = el('button', { role: 'tab', 'data-mode': k, onclick: () => setMode(k) }, icon(ic, 's14'), l);
        segBtns.push(b);
        return b;
      }));
    function setMode(k) {
      mode = k;
      segBtns.forEach(b => b.classList.toggle('on', b.dataset.mode === k));
      drawPane.classList.toggle('hidden', k !== 'draw');
      importPane.classList.toggle('hidden', k !== 'import');
      tablePane.classList.toggle('hidden', k !== 'table');
      const edits = k !== 'import';
      if (editor) { editor.cancelDraw(); editor.shape.eachLayer(l => l.setStyle && l.setStyle({ opacity: edits ? 1 : 0.25, fillOpacity: edits ? 0.07 : 0 })); editor.setEditing(edits); if (!edits) editor.handles.clearLayers(); }
      if (review) { if (k === 'import') { review.layer.addTo(map); } else review.layer.remove(); }
      renderBoxActs();
      renderStatus();
    }
    // ----- time zone (advanced) -----
    const localTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
    const SCH = window.ArgusSchedule;
    const tz = el('select.input', { 'aria-label': 'Time zone', id: 'npTz' }, SCH.zones(localTz).map(z => el('option', { value: z, selected: z === SCH.tzName(localTz) }, z.replace(/_/g, ' '))));
    tz.addEventListener('change', () => { if (F) F.setTimezone(tz.value); });
    const desc = el('textarea.input', { id: 'npDesc', rows: 2, maxlength: 2000, placeholder: 'Purpose, client, survey notes (optional)' });
    const adv = el('details.np-adv', el('summary', 'Advanced'),
      el('div.field', { style: { marginTop: '8px' } }, el('label', { for: 'npTz' }, 'Project time zone', A.explain.icon('param.timezone')), tz,
        el('div.faint.np-hint', 'Capture times, schedules and reports use this time zone. Dates are shown as DD/MM/YYYY with 24-hour times.')));
    // ----- status line -----
    const status = el('div.np-status');
    function current() {
      if (mode !== 'import') {
        const g = editor && editor.get();
        if (!g) return { error: mode === 'table' ? 'Choose a table with the start and end coordinates of the subpaths.' : 'Search for the place, then draw or adjust the study area on the map.' };
        const v = Aoi.validate(g.geometry);
        return { geometry: g.geometry, kind: g.kind, error: v.ok ? null : v.errors[0], warnings: v.warnings || [] };
      }
      if (!imported || !review) return { error: 'Choose a boundary file to import.' };
      const sel = picked;
      if (!sel.length) return { error: 'Select at least one polygon.' };
      return { wards: sel, kind: 'imported' };
    }
    function renderStatus() {
      const c = current();
      clear(status);
      if (c.error) { status.append(icon('info', 's14'), el('span', c.error)); status.className = 'np-status'; sync(); return; }
      sync();
      status.className = 'np-status ok';
      if (c.geometry) {
        const a = Aoi.area(c.geometry) / 1e6;
        status.append(icon('check', 's14'), el('span', `Study area: ${km2(a)} · ${c.kind === 'rectangle' ? 'rectangle' : `polygon, ${Aoi.vertexCount(c.geometry)} corners`}`));
        if (a > 1500) status.append(el('span.np-warn', ' · very large: capture and analysis will be slow'));
      } else {
        const a = c.wards.reduce((s, w) => s + w.areaKm2, 0);
        status.append(icon('check', 's14'), el('span', c.wards.length > 1 ? `${c.wards.length} wards · ${km2(a)}` : `1 polygon · ${km2(a)}`));
      }
    }
    // ----- create -----
    const create = el('button.btn.pill', { id: 'npCreate', title: 'Create the project without a capture. You can start one at any time.', onclick: e => A.busy(e.currentTarget, () => doCreate(false), 'Creating…') }, 'Create project');
    async function doCreate(withCapture) {
      const c = current();
      if (c.error) { toast(c.error, 'err'); return; }
      let cap = null;
      if (withCapture) { const r = await F.refreshCheck(); if (!r.ok) { F.go(F.step); return; } cap = F.spec(); }
      const nm = name.value.trim() || name.placeholder.replace(/^e\.g\. .*/, '') || (chosen && chosen.name) || 'New study';
      // "Ujjain" + "Ujjain, Madhya Pradesh, India": a name repeated by its own context is written once.
      const city = chosen ? [chosen.name].concat((chosen.context || '').split(', ')).filter((x, i, a) => x && x !== a[i - 1]).join(', ') : '';
      const spec = Object.assign({ name: nm, city, timezone: F.model.timezone }, desc.value.trim() ? { description: desc.value.trim() } : {}, withCapture && cap.source === 'tiles' ? { provider: map2.provider, zoom: map2.zoom, labels: map2.labels } : {});
      if (c.geometry) spec.studyArea = { kind: c.kind, geometry: c.geometry, source: chosen ? 'search' : 'drawn', name: chosen ? chosen.name : '', mask: true };
      else if (c.wards.length === 1) spec.studyArea = { kind: 'imported', geometry: c.wards[0].geometry, source: `imported: ${imported.file}`, name: c.wards[0].name, mask: true };
      else {
        spec.wards = c.wards.map(w => ({ index: w.index, name: w.name, number: w.number, props: w.props, geometry: w.geometry }));
        spec.wardSource = { file: imported.file, format: imported.format, skippedCounts: imported.skipped || null, skipped: (imported.skippedFeatures || []).concat(imported.candidates.filter(x => !c.wards.includes(x)).map(x => ({ name: x.name, reason: x.valid === false ? 'invalid outline' : 'not selected' }))), warnings: imported.warnings || [] };
      }
      const p = await argus.projects.create(spec);
      let problem = null, job = null;
      try {
        if (table) {
          const r = await argus.subpaths.import(p.id, table.token, table.choice, table.mode);
          if (cap && cap.subpaths) { // the chosen rows, by ID and coordinates
            const key = d => [d.ref, d.start.lat, d.start.lon, d.end.lat, d.end.lon].join('|'), want = new Set(cap.subpaths.map(i => key(table.defs[+i])));
            const items = (await argus.subpaths.list(p.id)).items; cap.subpaths = items.filter(x => want.has(key(x))).map(x => x.id);
            if (!cap.subpaths.length) cap.subpaths = items.slice(-r.added).map(x => x.id);
          }
        }
        if (cap) job = await argus.captures.create(p.id, cap);
      } catch (e) { problem = e.message; }
      m.close();
      await A.openProject(p.id);
      A.hideHome && A.hideHome();
      A.setView('capture');
      const what = spec.wards ? `Project created with ${spec.wards.length} wards.` : 'Project created.';
      if (problem) toast(`${what} ${cap ? 'The capture was not started' : 'The subpaths were not imported'}: ${problem}`, 'err', { sticky: true, actions: [{ label: 'Start Capture', onClick: () => A.startCapture() }] });
      else if (job) toast(`${what} ${job.status === 'scheduled' ? `First round ${A.captureAt(job.next)}.` : 'The capture has started.'}`);
      else toast(`${what} Start Capture collects travel times or traffic snapshots.`, 'ok', { actions: [{ label: 'Start Capture', onClick: () => A.startCapture() }] });
    }
    // ----- dialog -----
    const mapBox = el('div.np-map');
    const left = el('div.np-form',
      el('div.field', el('label', { for: 'npName' }, 'Project name'), name),
      el('div.field', el('label', { for: 'npDesc' }, 'Description'), desc),
      el('div.field', el('label', 'Where is the study?'), seg),
      drawPane, importPane, tablePane, adv);
    // Traffic-map settings of the new project (step "Map area"); the size of a snapshot comes from the main process.
    const map2 = { provider: Object.keys(A.S.info.providers).includes('google') ? 'google' : Object.keys(A.S.info.providers)[0], zoom: 15, labels: 'en', est: null, key: '' };
    async function measure() {
      const c = current(), g = c.geometry || (c.wards && c.wards.length ? Aoi.fromBbox(c.wards.reduce((b, w) => { const x = Aoi.bboxOf ? Aoi.bboxOf(w.geometry) : Aoi.describe(w.geometry).bbox; return { s: Math.min(b.s, x.s), w: Math.min(b.w, x.w), n: Math.max(b.n, x.n), e: Math.max(b.e, x.e) }; }, { s: 90, w: 180, n: -90, e: -180 })) : null), key = g ? Aoi.hash(g) + map2.zoom : '';
      if (!g || key === map2.key) return;
      map2.key = key;
      try { map2.est = await argus.capture.estimate({ geometry: g, zoom: map2.zoom, provider: map2.provider }); if (F && F.model.source === 'tiles') F.refreshCheck(); } catch { map2.est = null; }
    }
    function areaPane(changed) {
      const sel = (list, v, fn, id) => { const x = el('select.input', { id }, list.map(([k, l]) => el('option', { value: k, selected: String(k) === String(v) }, l))); x.addEventListener('change', () => { fn(x.value); measure(); changed(); }); return x; };
      measure();
      return el('div.cw-sec', el('div.field', el('label', 'Traffic source', A.explain.icon('param.provider')), sel(Object.entries(A.S.info.providers).map(([k, v]) => [k, v.label]), map2.provider, v => { map2.provider = v; }, 'npProvider')),
        el('div.field', el('label', 'Capture zoom', A.explain.icon('param.zoom')), sel([[14, '14 · city overview (fewest tiles)'], [15, '15 · recommended'], [16, '16 · street detail (4× tiles)']], map2.zoom, v => { map2.zoom = +v; }, 'npZoom')),
        el('div.field', el('label', 'Map labels', A.explain.icon('param.labels')), sel([['en', 'English'], ['mr', 'Marathi'], ['hi', 'Hindi'], ['local', 'Local default']], map2.labels, v => { map2.labels = v; }, 'npLabels')),
        el('div.faint.np-hint', 'The whole study area is captured in every round. Google traffic tiles are for research and internal studies only.'));
    }
    const back = el('button.btn.pill', { onclick: () => F.back() }, 'Back');
    const next = el('button.btn.accent.pill', { id: 'npNext', onclick: () => F.forward() }, 'Next: Start Capture');
    const go = el('button.btn.accent.pill', { id: 'npGo', onclick: e => A.busy(e.currentTarget, () => doCreate(true)) }, 'Create project and start capture');
    const cancel = el('button.btn.pill', { onclick: () => m.close() }, 'Cancel'), foot = el('div.np-foot-l.faint', 'Boundaries stay on this computer.');
    function sync() {
      if (!F) return;
      const first = F.step === 'project', bad = !!current().error, sub = !!F.sub;
      create.disabled = bad; next.disabled = first && bad;
      create.classList.toggle('hidden', !first); cancel.classList.toggle('hidden', !first); foot.classList.toggle('hidden', !first); back.classList.toggle('hidden', first || sub);
      next.classList.toggle('hidden', F.isLast() || sub); next.textContent = first ? 'Next: Start Capture' : 'Next';
      go.classList.toggle('hidden', !F.isLast()); go.disabled = !F.check.ok; go.textContent = F.model.mode === 'now' ? 'Create project and start capture' : 'Create project and schedule capture';
    }
    F = A.CaptureForm({
      projectId: null, timezone: tz.value, lockTz: false, onTimezone: z => { tz.value = z; }, mode: preset.captureMode, source: preset.source || 'mapbox',
      getSubpaths: async () => (table ? table.defs : []), importSubpaths: chooseTable, areaPane, areaGeometry: () => current().geometry || null,
      localContext: spec => {
        const st = A.S.settings || {}, mb = st.mapbox || {};
        if (spec.source === 'mapbox') return { subpaths: spec.subpaths ? spec.subpaths.length : table ? table.defs.length : 0, hasToken: !!(st.hasKey && st.hasKey.mapbox), ratePerMin: mb.ratePerMin, requestLimit: mb.requestLimit, place: chosen && chosen.name, others: [] };
        const e = map2.est, p = A.S.info.providers[map2.provider] || {};
        measure();
        return { nx: e && e.nx, ny: e && e.ny, zoom: map2.zoom, tiles: e && e.tiles, viewTiles: e && e.viewTiles, viewLevels: e && e.viewLevels, captureSec: e && e.secondsPerFrame, needSec: e && e.secondsNeeded, mbPerRound: e && e.mbPerFrame, minInterval: p.minInterval || null, place: chosen && chosen.name, others: [], sourceError: p.needsKey && !(st.hasKey && st.hasKey[map2.provider]) ? `${p.label}: add the API key in Settings first.` : null };
      },
      leading: [{ id: 'project', label: 'Project', left, right: el('div.np-right', mapBox, status), ready: () => !current().error, why: () => current().error, shown: () => setTimeout(() => map && map.invalidateSize(), 0) }],
      onState: () => sync(),
    });
    const m = modal({
      title: 'New project', sub: 'Name the study, set its boundary, and start collecting traffic data.', cls: 'npm', sticky: true,
      body: F.el, footer: [foot, F.message, cancel, back, create, next, go],
      onClose: () => { F.destroy(); if (editor) editor.destroy(); if (map) map.remove(); },
    });
    F.go('project');
    // Map after the dialog is in the document (Leaflet needs a sized container).
    map = L.map(mapBox, { zoomControl: true, attributionControl: true, preferCanvas: false });
    A.basemap(map);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
    let start = null;
    try { start = JSON.parse(localStorage.getItem('argus.recentPlaces') || '[]')[0]; } catch { /* none */ }
    if (start && start.lat != null) map.setView([start.lat, start.lon], 11); else map.setView([20.6, 78.9], 5);
    editor = new A.AoiEditor(map);
    editor.setEditing(true);
    editor.on((g, st) => { if (st.reason !== 'mode' && st.reason !== 'point') renderStatus(); });
    A.npMap = () => map; A.npEditor = () => editor; // automated UI tests
    setMode(mode);
    // Opened for a known city (from the study-area warning): its name and box are filled in, ready to adjust.
    if (preset.place && preset.place.cityBbox) {
      const b = preset.place.cityBbox, [first, ...more] = preset.place.place.split(', ');
      name.value = preset.place.city; q.value = preset.place.city;
      setTimeout(() => pick({ name: first, context: more.join(', '), kind: 'preset', bbox: b, lat: (b.s + b.n) / 2, lon: (b.w + b.e) / 2 }), 70);
    }
    setTimeout(() => { map.invalidateSize(); (mode === 'draw' ? q : name).focus(); }, 60);
    if (preset.table) setTimeout(() => { setMode('table'); chooseTable().catch(e => toast(e.message, 'err')); }, 80);
    if (preset.importNow) setTimeout(() => doImport().catch(e => toast(e.message, 'err')), 80);
    return m;
  };
})();
