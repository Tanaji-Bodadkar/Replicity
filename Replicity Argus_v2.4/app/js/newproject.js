'use strict';
/* New project: one dialog with a preview map.
   Where is the study?  · Search a place and draw (rectangle or polygon, editable), or
                        · Import a boundary file (KML, KMZ, GeoJSON, Argus project.json): every valid polygon
                          becomes a ward; the study area is their combined boundary.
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

  // Review of an imported boundary file: summary, skipped features, optional per-feature choice, map layer.
  // Returns { el, selected(), layer, fit(), destroy() }. All valid polygons are selected.
  A.wardReview = function (r, map, opts = {}) {
    const cands = r.candidates;
    const on = cands.map(c => c.valid !== false);
    const layer = L.featureGroup().addTo(map);
    const shapes = cands.map((c, i) => {
      const g = L.geoJSON(c.geometry, { style: () => style(i), bubblingMouseEvents: false });
      g.bindTooltip(`<b>${A.esc(c.name)}</b>${c.number != null ? ` · no. ${c.number}` : ''}<br>${km2(c.areaKm2)}${c.valid === false ? '<br>⚠ ' + A.esc((c.problems || [])[0] || 'invalid outline') : ''}`, { sticky: true, className: 'argus-tt' });
      g.on('click', () => { if (!cands[i] || cands[i].valid === false) return; on[i] = !on[i]; sync(); });
      g.addTo(layer);
      return g;
    });
    function style(i) {
      const bad = cands[i].valid === false;
      return on[i] ? { color: '#E8952B', weight: 1.6, fillColor: '#E8952B', fillOpacity: 0.12 } : { color: bad ? '#B42318' : '#8595A6', weight: 1, dashArray: '4 4', fillOpacity: 0.02 };
    }
    const sumEl = el('div.wr-sum');
    const listEl = el('div.wr-list');
    const filt = el('input.input.wr-filter', { type: 'search', placeholder: 'Filter by name or number', 'aria-label': 'Filter features' });
    filt.addEventListener('input', () => renderList());
    const details = el('details.wr-adv', el('summary', `Choose features (${cands.length})`),
      el('div.row', { style: { gap: '6px', margin: '8px 0' } }, filt,
        el('button.btn.sm', { onclick: () => { cands.forEach((c, i) => { if (c.valid !== false) on[i] = true; }); sync(); } }, 'All'),
        el('button.btn.sm', { onclick: () => { on.fill(false); sync(); } }, 'None')),
      listEl);
    details.addEventListener('toggle', () => { if (details.open) renderList(); });
    const box = el('div.wr', sumEl, cands.length > 1 ? details : null);
    function renderList() {
      if (!details.open) return;
      const t = filt.value.trim().toLowerCase();
      clear(listEl);
      cands.forEach((c, i) => {
        if (t && !(`${c.name} ${c.number != null ? c.number : ''}`.toLowerCase().includes(t))) return;
        const cb = el('input', { type: 'checkbox', disabled: c.valid === false });
        cb.checked = on[i];
        cb.addEventListener('change', () => { on[i] = cb.checked; sync(false); });
        listEl.append(el('label.wr-row' + (c.valid === false ? '.bad' : ''), cb,
          el('span.wr-n', c.name), el('span.wr-no', c.number != null ? `#${c.number}` : ''), el('span.wr-a', km2(c.areaKm2)),
          c.valid === false ? el('span.wr-w', { title: (c.problems || []).join('; ') }, icon('warn', 's14')) : null));
        const row = listEl.lastChild;
        row.addEventListener('mouseenter', () => shapes[i].setStyle({ weight: 3 }));
        row.addEventListener('mouseleave', () => shapes[i].setStyle(style(i)));
      });
    }
    function sync(relist = true) {
      shapes.forEach((g, i) => g.setStyle(style(i)));
      const sel = cands.filter((_, i) => on[i]);
      const area = sel.reduce((s, c) => s + c.areaKm2, 0);
      const bad = cands.filter(c => c.valid === false);
      const skipped = r.skippedFeatures || [];
      const sk = r.skipped || {};
      const nonPoly = (sk.points || 0) + (sk.lines || 0) + (sk.other || 0);
      const kinds = [sk.points && `${sk.points} point${sk.points > 1 ? 's' : ''}`, sk.lines && `${sk.lines} line${sk.lines > 1 ? 's' : ''}`, sk.other && `${sk.other} other`].filter(Boolean).join(', ');
      clear(sumEl).append(...[
        el('div.wr-file', icon('file', 's16'), el('b', r.file), el('span.faint', r.format)),
        el('div.wr-big', sel.length > 1 ? `${sel.length} wards` : sel.length === 1 ? '1 polygon' : 'Nothing selected', el('span', sel.length ? ` · ${km2(area)}` : '')),
        el('div.wr-note', sel.length > 1 ? 'Each polygon is kept as a ward, with its name, number and attributes, for ward-level analysis. The study area is their combined boundary.'
          : sel.length === 1 ? 'This polygon becomes the study area.' : 'Select at least one polygon.'),
        sel.length < cands.length && sel.length ? el('div.wr-note', `${cands.length - sel.length} of ${cands.length} polygons not selected.`) : null,
        bad.length ? el('div.notice.warn', icon('warn', 's16'), el('span', `${bad.length} polygon${bad.length > 1 ? 's have' : ' has'} an invalid outline and ${bad.length > 1 ? 'are' : 'is'} not included: ${bad.slice(0, 3).map(c => `${c.name} (${(c.problems || [])[0] || 'invalid'})`).join('; ')}${bad.length > 3 ? '…' : ''}`)) : null,
        skipped.length ? el('div.notice', icon('info', 's16'), el('span', `${skipped.length} polygon feature${skipped.length > 1 ? 's' : ''} could not be used: ${skipped.slice(0, 4).map(s => `${s.name} – ${s.reason}`).join('; ')}${skipped.length > 4 ? '…' : ''}.`)) : null,
        nonPoly ? el('div.notice', icon('info', 's16'), el('span', `${nonPoly} feature${nonPoly > 1 ? 's' : ''} skipped because ${nonPoly > 1 ? 'they are' : 'it is'} not a polygon (${kinds}).`)) : null,
        ...(r.warnings || []).slice(0, 3).map(w => el('div.notice', icon('info', 's16'), el('span', w)))].filter(Boolean));
      if (relist) renderList();
      if (opts.onChange) opts.onChange(sel);
    }
    sync();
    return {
      el: box, layer,
      selected: () => cands.filter((_, i) => on[i]),
      fit: () => { const b = layer.getBounds(); if (b.isValid()) { map.invalidateSize(); map.fitBounds(b, { padding: [24, 24] }); } },
      destroy: () => layer.remove(),
    };
  };
  if (!A.esc) A.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  A.newProject = function (preset = {}) {
    let mode = preset.mode || 'draw', chosen = null, imported = null, review = null, map = null, editor = null, picked = [];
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
        clear(impBody).append(el('div.notice.err', icon('warn', 's16'), el('span', `${r.file}: no polygons were found${(r.skippedFeatures || []).length ? ` (${r.skippedFeatures.length} features skipped: ${r.skippedFeatures.slice(0, 3).map(s => s.reason).join(', ')})` : ''}.`)));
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
    // ----- mode -----
    const segBtns = [];
    const seg = el('div.seg.np-seg', { role: 'tablist' },
      ...[['draw', 'search', 'Search and draw'], ['import', 'upload', 'Import boundary file']].map(([k, ic, l]) => {
        const b = el('button', { role: 'tab', 'data-mode': k, onclick: () => setMode(k) }, icon(ic, 's14'), l);
        segBtns.push(b);
        return b;
      }));
    function setMode(k) {
      mode = k;
      segBtns.forEach(b => b.classList.toggle('on', b.dataset.mode === k));
      drawPane.classList.toggle('hidden', k !== 'draw');
      importPane.classList.toggle('hidden', k !== 'import');
      if (editor) { editor.cancelDraw(); editor.shape.eachLayer(l => l.setStyle && l.setStyle({ opacity: k === 'draw' ? 1 : 0.25, fillOpacity: k === 'draw' ? 0.07 : 0 })); editor.setEditing(k === 'draw'); if (k !== 'draw') editor.handles.clearLayers(); }
      if (review) { if (k === 'import') { review.layer.addTo(map); } else review.layer.remove(); }
      renderBoxActs();
      renderStatus();
    }
    // ----- time zone (advanced) -----
    const localTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
    let zones = [];
    try { zones = Intl.supportedValuesOf('timeZone'); } catch { zones = [localTz]; }
    if (!zones.includes(localTz)) zones.unshift(localTz);
    const tz = el('select.input', { 'aria-label': 'Time zone', id: 'npTz' }, zones.map(z => el('option', { value: z, selected: z === localTz }, z.replace(/_/g, ' '))));
    const adv = el('details.np-adv', el('summary', 'Advanced'),
      el('div.field', { style: { marginTop: '8px' } }, el('label', { for: 'npTz' }, 'Project time zone'), tz,
        el('div.faint.np-hint', 'Capture times, schedules and reports use this time zone. Dates are shown as DD/MM/YYYY with 24-hour times.')));
    // ----- status line -----
    const status = el('div.np-status');
    function current() {
      if (mode === 'draw') {
        const g = editor && editor.get();
        if (!g) return { error: 'Search for the place, then draw or adjust the study area on the map.' };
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
      if (c.error) { status.append(icon('info', 's14'), el('span', c.error)); status.className = 'np-status'; create.disabled = true; return; }
      create.disabled = false;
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
    const create = el('button.btn.primary', { id: 'npCreate', onclick: e => A.busy(e.currentTarget, doCreate, 'Creating…') }, 'Create project');
    async function doCreate() {
      const c = current();
      if (c.error) { toast(c.error, 'err'); return; }
      const nm = name.value.trim() || name.placeholder.replace(/^e\.g\. .*/, '') || (chosen && chosen.name) || 'New study';
      const spec = { name: nm, city: chosen ? (chosen.context ? `${chosen.name}, ${chosen.context}` : chosen.name) : '', timezone: tz.value };
      if (c.geometry) spec.studyArea = { kind: c.kind, geometry: c.geometry, source: chosen ? 'search' : 'drawn', name: chosen ? chosen.name : '', mask: true };
      else if (c.wards.length === 1) spec.studyArea = { kind: 'imported', geometry: c.wards[0].geometry, source: `imported: ${imported.file}`, name: c.wards[0].name, mask: true };
      else {
        spec.wards = c.wards.map(w => ({ index: w.index, name: w.name, number: w.number, props: w.props, geometry: w.geometry }));
        spec.wardSource = { file: imported.file, format: imported.format, skippedCounts: imported.skipped || null, skipped: (imported.skippedFeatures || []).concat(imported.candidates.filter(x => !c.wards.includes(x)).map(x => ({ name: x.name, reason: x.valid === false ? 'invalid outline' : 'not selected' }))), warnings: imported.warnings || [] };
      }
      const p = await argus.projects.create(spec);
      m.close();
      await A.openProject(p.id);
      A.hideHome && A.hideHome();
      A.setView('capture');
      toast(spec.wards ? `Project created with ${spec.wards.length} wards. Set the capture schedule, then start capturing.` : 'Project created. Set the capture schedule, then start capturing.');
    }
    // ----- dialog -----
    const mapBox = el('div.np-map');
    const left = el('div.np-form',
      el('div.field', el('label', { for: 'npName' }, 'Project name'), name),
      el('div.field', el('label', 'Where is the study?'), seg),
      drawPane, importPane, adv);
    const m = modal({
      title: 'New project', sub: 'Name the study and set its boundary. You can refine it later on the Capture screen.', cls: 'npm', sticky: true,
      body: el('div.np-body', left, el('div.np-right', mapBox, status)),
      footer: [el('div.np-foot-l.faint', 'Boundaries stay on this computer.'), el('button.btn', { onclick: () => m.close() }, 'Cancel'), create],
      onClose: () => { if (editor) editor.destroy(); if (map) map.remove(); },
    });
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
    setTimeout(() => { map.invalidateSize(); (mode === 'draw' ? q : name).focus(); }, 60);
    if (preset.importNow) setTimeout(() => doImport().catch(e => toast(e.message, 'err')), 80);
    return m;
  };
})();
