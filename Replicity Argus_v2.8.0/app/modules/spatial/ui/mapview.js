'use strict';
/* Spatial view: Leaflet map with congestion, recurrence, OSM roads/junctions, land use, land cover, places;
   click anywhere for a buffer profile. */
(function () {
  const { el, $, clear, icon, fmt, hm, toast } = A;
  const S = A.S, esc = A.esc;
  let map, renderer, panelCtx, layerBox;
  const L_ = {}; // layer groups
  const on = { studyarea: true, wards: true, congestion: true, spots: true, recurrence: false, roads: true, junctions: true, landuse: false, landcover: false, places: false, snapshot: false };
  let poiCats = new Set(['education', 'health', 'religious', 'market', 'transit', 'tourism', 'events']);
  let probe = null, radius = 300, layersData = null, fittedFor = null;
  function fitProject() {
    if (!S.project) return;
    map.invalidateSize();
    const b = S.project.bbox;
    map.fitBounds([[b.s, b.w], [b.n, b.e]], { padding: [16, 16] });
    fittedFor = S.project.id;
  }

  const ROAD_STYLE = r => r.k >= 6 ? { color: '#2B3F55', weight: 3.2 } : r.k >= 5 ? { color: '#3E5670', weight: 2.6 } : r.k >= 4 ? { color: '#5F7790', weight: 2 } : r.k >= 3 ? { color: '#8FA3B6', weight: 1.4 } : { color: '#B9C6D2', weight: 0.8 };
  const SEVC = { 2: '#F5B731', 3: '#E5483B', 4: '#8C1C1C' };
  const JN = { signal: '#257DE0', roundabout: '#00B894', other: '#566779' };

  A.initMap = function () {
    const v = $('#view-map');
    const head = el('div.vhead', el('h1', 'Spatial context'), el('span#mapSub.sub', ''), el('div.spacer'),
      el('button.btn', { title: 'Export GIS layers, tables, the boundary or this snapshot', onclick: e => exportMenu(e.currentTarget) }, icon('download', 's16'), 'Export', icon('down', 's14')));
    const wrap = el('div.mapwrap', el('div#leaf', { style: { position: 'absolute', inset: 0 } }));
    layerBox = el('div.layers');
    panelCtx = el('div');
    const panel = el('div.panel', el('div.panel-scroll', el('div.sect', el('div.sect-h', icon('layers', 's14'), 'Layers'), layerBox), panelCtx));
    v.append(head, el('div.vbody', wrap, panel));
    map = L.map($('#leaf'), { zoomControl: false, preferCanvas: true, attributionControl: true, zoomSnap: 0.25 });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map);
    A.basemap(map);
    A.MapSearch(map, { placeholder: 'Search a place, road, junction or lat, lon' });
    new ResizeObserver(() => map.invalidateSize()).observe($('#leaf'));
    renderer = L.canvas({ padding: 0.4, tolerance: 6 });
    for (const k of Object.keys(on)) L_[k] = L.layerGroup();
    map.setView([20.59, 78.96], 5);
    map.on('click', e => probeAt(e.latlng.lat, e.latlng.lng));
    renderLayerList();
    renderCtxEmpty();
    // The map can only be fitted while its view is visible (Leaflet needs the container size).
    A.bus.on('view', vw => { if (vw === 'map') setTimeout(() => { map.invalidateSize(); if (S.project && fittedFor !== S.project.id) fitProject(); ensureLayers(); }, 30); });
    A.bus.on('layout', () => setTimeout(() => map.invalidateSize(), 40));
    A.bus.on('project', p => { layersData = null; fittedFor = null; for (const g of Object.values(L_)) g.clearLayers(); if (S.view === 'map') { fitProject(); ensureLayers(); } renderCtxEmpty(); });
    A.bus.on('studyArea', () => { drawStudyArea(); drawWards(); });
    A.bus.on('wards', () => drawWards());
    // New OSM / land-cover data arrived in the background: reload the layers.
    A.bus.on('contextReady', () => { layersData = null; for (const g of Object.values(L_)) g.clearLayers(); if (S.view === 'map') ensureLayers(); });
    A.bus.on('time', () => { if (S.view === 'map' || true) drawFrameLayers(); });
    A.bus.on('frames', () => { recurrenceKey = null; if (on.recurrence) drawRecurrence(); });
  };

  // The layers that show a figure: explained with the snapshot on the map, or with the recurrence of its day.
  let recurrence = null, wardN = null;
  const controls = () => { const c = {}; for (const j of layersData.junctions || []) c[j.control] = (c[j.control] || 0) + 1; return c; };
  const INFO = { wards: ['sa.wards', () => ({ fig: 'area', wards: wardN })], junctions: ['sa.junctions', () => ({ fig: 'area', junctions: layersData && layersData.junctions ? controls() : null })], landuse: ['sa.landuse'], landcover: ['sa.landcover'],
     congestion: ['congKm', () => (S.frame ? A.snapshotInfo(S.frame, null)() : null)], spots: ['spots', () => (S.frame ? A.snapshotInfo(S.frame, null)() : null)], recurrence: ['recurring.share', () => ({ fig: 'recurrence', r: on.recurrence ? recurrence : null })] };
  function renderLayerList() {
    clear(layerBox);
    const rows = [
      ['studyarea', 'Study area boundary', [['ln', '#E8952B']]],
      ['wards', 'Wards', [['ln', '#12263A']]],
      ['congestion', 'Congestion now (matched to roads)', [['ln', SEVC[2]], ['ln', SEVC[3]], ['ln', SEVC[4]]]],
      ['spots', 'Congested spots', [['', '#12263A']]],
      ['recurrence', 'Recurrence over the day', [['', A.rampColor(0.2)], ['', A.rampColor(0.5)], ['', A.rampColor(0.9)]]],
      ['snapshot', 'Captured traffic image', [['', '#16E098'], ['', '#F24E42']]],
      ['roads', 'Road hierarchy (OSM)', [['ln', '#2B3F55'], ['ln', '#8FA3B6']]],
      ['junctions', 'Junctions by control', [['', JN.signal], ['', JN.roundabout], ['', JN.other]]],
      ['landuse', 'Land use (OSM)', [['', '#F2C14E'], ['', '#E4572E'], ['', '#7B5EA7'], ['', '#3B82F6']]],
      ['landcover', 'Land cover (ESA WorldCover)', [['', '#FA0000'], ['', '#006400'], ['', '#F096FF']]],
      ['places', 'Places (OSM)', [['', '#12263A']]],
    ];
    for (const [k, label, sw] of rows) {
      const cb = el('input', { type: 'checkbox', checked: on[k] });
      const row = el('label.lyr', cb, el('span', label, INFO[k] ? A.explain.icon(...INFO[k]) : null), el('span.sw', sw.map(([c, col]) => el('i' + (c ? '.' + c : ''), { style: { background: col } }))));
      cb.addEventListener('change', () => { on[k] = cb.checked; apply(k); });
      layerBox.append(row);
      if (k === 'places') {
        const f = el('div.poi-filter');
        for (const [cat, lab] of Object.entries(A.POI_LABEL)) {
          const b = el('button' + (poiCats.has(cat) ? '.on' : ''), { title: lab, onclick: () => { poiCats.has(cat) ? poiCats.delete(cat) : poiCats.add(cat); b.classList.toggle('on'); if (on.places) drawPlaces(); } }, icon(A.POI_ICON[cat], 's14'), lab);
          f.append(b);
        }
        layerBox.append(f);
      }
    }
  }
  function apply(k) {
    const g = L_[k];
    if (on[k]) {
      g.addTo(map);
      if (k === 'recurrence') drawRecurrence();
      if (k === 'places') drawPlaces();
      if (k === 'landuse' && !g.getLayers().length) drawLanduse();
      if (k === 'landcover' && !g.getLayers().length) drawLandcover();
      if (k === 'snapshot' || k === 'congestion' || k === 'spots') drawFrameLayers();
    } else g.remove();
    order();
  }
  function order() {
    // Keep thematic layers under the congestion overlays.
    for (const k of ['landcover', 'landuse', 'snapshot', 'studyarea', 'roads', 'recurrence', 'junctions', 'places', 'congestion', 'spots']) if (on[k] && map.hasLayer(L_[k])) L_[k].eachLayer(l => l.bringToFront && l.bringToFront());
  }

  async function ensureLayers() {
    if (!S.project) return;
    if (!layersData) {
      try { layersData = await argus.context.layers(S.project.id); } catch (e) { toast(e.message, 'err'); return; }
      drawStudyArea();
      drawWards();
      if (!layersData || layersData.none) { layersData = null; $('#mapSub').textContent = 'Road network not downloaded yet'; drawFrameLayers(); if (on.studyarea) L_.studyarea.addTo(map); return; }
      drawRoads(); drawJunctions();
      if (on.landuse) drawLanduse();
      if (on.landcover) drawLandcover();
      if (on.places) drawPlaces();
      for (const k of Object.keys(on)) if (on[k]) L_[k].addTo(map);
    }
    drawFrameLayers();
    if (on.recurrence) drawRecurrence();
    order();
  }

  // Study-area outline with the area outside it dimmed (what the analysis excludes).
  async function drawWards() {
    const d = await A.wardsData();
    wardN = d ? d.features.length : null;
    A.drawWards(L_.wards, d, map, { renderer, labels: 14, onClick: f => wardInfo(f) });
    if (on.wards) L_.wards.addTo(map);
  }
  function wardInfo(f) {
    const p = f.properties || {};
    const attrs = Object.entries(p.attrs || {}).filter(([, v]) => v != null && v !== '').slice(0, 12);
    clear(panelCtx).append(el('div.sect', el('div.sect-h', icon('polygon', 's14'), 'Ward'),
      el('div', { style: { fontSize: '15px', fontWeight: 600 } }, p.name),
      el('div.kv', { style: { marginTop: '6px' } },
        el('div.k', 'Ward ID'), el('div.selectable', f.id),
        el('div.k', 'Number'), el('div', p.ward_no != null ? String(p.ward_no) : '–'),
        el('div.k', 'Area'), el('div', `${p.area_km2.toFixed(3)} km²`),
        ...attrs.flatMap(([k, v]) => [el('div.k', k), el('div.selectable', String(v))])),
      el('div.faint', { style: { fontSize: '12px', marginTop: '8px' } }, 'Ward-level congestion analysis is on the Wards screen.')));
  }
  function drawStudyArea() {
    const g = L_.studyarea; g.clearLayers();
    if (!S.project) return;
    const sa = window.ArgusAoi.studyAreaOf(S.project);
    if (!sa) return;
    const ll = window.ArgusAoi.toLatLngs(sa.geometry);
    if (sa.mask) {
      const world = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
      L.polygon([world, ...ll.map(poly => poly[0])], { renderer, stroke: false, fillColor: '#12263A', fillOpacity: 0.12, interactive: false }).addTo(g);
    }
    L.polygon(ll, { renderer, color: '#E8952B', weight: 2.2, fill: false, dashArray: sa.legacy ? '6 5' : null, interactive: false }).addTo(g);
    if (on.studyarea) g.addTo(map);
  }
  A.spatialBounds = () => { if (!map || !map.getSize().x) return null; const b = map.getBounds(); return { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }; };
  function exportMenu(anchor) {
    if (!S.project) return toast('Open a project first', 'err');
    A.menu(anchor, [
      { label: 'This snapshot as GeoJSON', sub: 'Congested stretches and spots at the time shown (quick)', icon: 'pin', onClick: exportGeo },
      { label: 'GIS layers (GeoJSON)…', sub: 'Study area, roads, corridors, junctions, hotspots', icon: 'layersplus', onClick: () => A.openExport('geojson') },
      { label: 'Visible area only…', sub: 'Any format, limited to the map view', icon: 'fit', onClick: () => A.openExport('xlsx', { areaMode: 'view' }) },
      '-',
      { label: 'All export options…', icon: 'download', onClick: () => A.openExport('xlsx') },
    ]);
  }

  function drawRoads() {
    const g = L_.roads; g.clearLayers();
    for (const r of layersData.roads) {
      if (r.k < 3) continue;
      const st = ROAD_STYLE(r);
      L.polyline(r.g, { renderer, color: st.color, weight: st.weight, opacity: 0.85, interactive: false }).addTo(g);
    }
  }
  function drawJunctions() {
    const g = L_.junctions; g.clearLayers();
    for (const j of layersData.junctions) {
      if (j.maxRank < 4 && !/Signal|Roundabout/.test(j.control)) continue;
      const col = /Signal/.test(j.control) ? JN.signal : /Roundabout/.test(j.control) ? JN.roundabout : JN.other;
      L.circleMarker([j.lat, j.lon], { renderer, radius: j.maxRank >= 5 ? 5 : 4, color: '#fff', weight: 1.5, fillColor: col, fillOpacity: 1 })
        .bindTooltip(`<b>${esc(j.label)}</b><br>${esc(j.shape)} · ${esc(j.control)}`, { className: 'argus-tt', direction: 'top', offset: [0, -4] })
        .on('click', e => { L.DomEvent.stop(e); probeAt(j.lat, j.lon); })
        .addTo(g);
    }
  }
  function drawLanduse() {
    if (!layersData) return;
    const g = L_.landuse; g.clearLayers();
    for (const l of layersData.landuse) {
      const c = (layersData.LU[l.cls] || {}).color || '#BDBDBD';
      L.polygon(l.rings, { renderer, color: c, weight: 0.6, fillColor: c, fillOpacity: 0.42, opacity: 0.9 })
        .bindTooltip(`<b>${esc((layersData.LU[l.cls] || {}).label || l.cls)}</b>${l.name ? '<br>' + esc(l.name) : ''}<br><span style="opacity:.75">${esc(l.tag)}</span>`, { className: 'argus-tt', sticky: true })
        .on('click', e => { L.DomEvent.stop(e); probeAt(e.latlng.lat, e.latlng.lng); })
        .addTo(g);
    }
  }
  function drawLandcover() {
    if (!layersData || !layersData.landcover) { toast('Land cover not fetched yet'); return; }
    const b = layersData.landcover.bbox;
    L.imageOverlay(layersData.landcover.url, [[b.s, b.w], [b.n, b.e]], { opacity: 0.5, interactive: false }).addTo(L_.landcover);
  }
  function drawPlaces() {
    if (!layersData) return;
    const g = L_.places; g.clearLayers();
    for (const p of layersData.pois) {
      if (!poiCats.has(p.cat)) continue;
      const ic = L.divIcon({ className: '', html: `<div class="poi-pin" style="background:#12263A">${svgFor(A.POI_ICON[p.cat])}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
      L.marker([p.lat, p.lon], { icon: ic, keyboard: false })
        .bindTooltip(`<b>${esc(p.name || A.POI_LABEL[p.cat])}</b><br>${esc(p.sub)}`, { className: 'argus-tt', direction: 'top', offset: [0, -10] })
        .on('click', e => { L.DomEvent.stop(e); probeAt(p.lat, p.lon); })
        .addTo(g);
    }
  }
  function svgFor(name) { const s = icon(name); return s.outerHTML; }

  // The captured map: as its service draws it at every zoom, or the analysed picture (marked view, older snapshots). The one
  // before stays until the new one is there, so that the map does not flicker from one time to the next.
  let shot = '';
  function drawSnapshot(f) {
    const key = f && on.snapshot && S.view === 'map' ? [S.project.id, f.date, f.hhmm, f.analysedAt, S.mode === 'marked'].join('|') : '', old = L_.snapshot.getLayers();
    if (key === shot && old.length) return;
    shot = key;
    if (!key) { L_.snapshot.clearLayers(); keepWhole(false); return; }
    const nw = A.pxToLatLon(f.grid, 0, 0), se = A.pxToLatLon(f.grid, f.width, f.height);
    const tiles = S.mode === 'marked' ? null : A.mapLayer(f, 'traffic', { attribution: f.provider === 'google' ? 'Traffic map: map data © Google' : null });
    keepWhole(!!tiles);
    const l = tiles || L.imageOverlay(A.frameUrl(f.date, f.hhmm, S.mode === 'marked' ? 'marked.jpg' : 'preview.jpg'), [[se.lat, nw.lon], [nw.lat, se.lon]], { opacity: 0.85 });
    const drop = () => { for (const o of old) L_.snapshot.removeLayer(o); };
    if (map.hasLayer(L_.snapshot)) l.once('load', drop).once('error', drop); else drop();
    l.addTo(L_.snapshot);
  }
  // A map service draws whole zoom levels only. While its map lies here this map keeps to them, so that it is not stretched.
  function keepWhole(yes) {
    const snap = yes ? 1 : 0.25;
    if (map.options.zoomSnap === snap) return;
    map.options.zoomSnap = snap;
    if (yes && map.getZoom() % 1) map.setZoom(Math.round(map.getZoom()), { animate: false });
  }
  function drawFrameLayers() {
    if (!map) return;
    const f = S.frame;
    L_.congestion.clearLayers(); L_.spots.clearLayers(); drawSnapshot(f);
    $('#mapSub') && ($('#mapSub').textContent = f ? `${S.project.name} · ${fmt.dateLong(f.date)} · ${fmt.hhmm(f.hhmm)}${layersData ? '' : ' · road network not downloaded'}` : '');
    if (!f) return;
    for (const l of f.links || []) {
      for (const s of l.stretches || []) {
        L.polyline(s.g || s.geom, { renderer, color: SEVC[s.c] || SEVC[2], weight: s.c >= 3 ? 6 : 5, opacity: 0.95, lineCap: 'round' })
          .bindTooltip(`<b>${esc(l.name || l.ref || 'Unnamed road')}</b><br>${fmt.m(s.b - s.a)} ${['', '', 'slow', 'heavy', 'severe'][s.c]} · ${fmt.m(l.congM)} congested on this road`, { className: 'argus-tt', sticky: true })
          .on('click', e => { L.DomEvent.stop(e); probeAt(e.latlng.lat, e.latlng.lng, l.rid); })
          .addTo(L_.congestion);
      }
    }
    for (const sp of f.spots) {
      if (sp.lat == null) continue;
      const ic = L.divIcon({ className: '', html: `<div class="spot-pin" style="width:22px;height:22px">${sp.id}</div>`, iconSize: [22, 22], iconAnchor: [11, 11] });
      L.marker([sp.lat, sp.lon], { icon: ic, keyboard: false, riseOnHover: true })
        .bindTooltip(`<b>Spot ${sp.id}</b> · ${esc(sp.level)}<br>${esc(sp.label || '')}`, { className: 'argus-tt', direction: 'top', offset: [0, -12] })
        .on('click', e => { L.DomEvent.stop(e); A.openSpot({ date: f.date, hhmm: f.hhmm, spotId: sp.id }); })
        .addTo(L_.spots);
    }
    order();
  }

  let recurrenceKey = null;
  async function drawRecurrence() {
    if (!S.project || !S.day) return;
    const key = S.project.id + S.day;
    if (key === recurrenceKey && L_.recurrence.getLayers().length) return;
    recurrenceKey = key;
    const r = await argus.analysis.recurrence(S.project.id, { dates: [S.day], minShare: 0.05 });
    L_.recurrence.clearLayers(); recurrence = r;
    for (const s of r.stretches) {
      L.polyline(s.g, { renderer, color: A.rampColor(s.share), weight: 3 + s.share * 6, opacity: 0.95, lineCap: 'round' })
        .bindTooltip(`<b>${esc(s.name || 'Unnamed road')}</b><br>Congested in ${Math.round(s.share * 100)}% of ${fmt.count(r.n, 'snapshot')} on ${fmt.dShort(S.day)}`, { className: 'argus-tt', sticky: true })
        .on('click', e => { L.DomEvent.stop(e); probeAt(e.latlng.lat, e.latlng.lng, s.rid); })
        .addTo(L_.recurrence);
    }
    order();
  }

  // ---------- probe / context ----------
  function renderCtxEmpty() {
    clear(panelCtx);
    panelCtx.append(el('div.sect', el('div.sect-h', icon('target', 's14'), 'Context'), el('div.faint', { style: { fontSize: '12.5px' } }, 'Click any road, junction or place on the map to read its road class, junction type, land-use mix, land cover and nearby trip generators.')));
  }
  let probeSeq = 0;
  async function probeAt(lat, lon, rid) {
    if (!S.project) return;
    const seq = ++probeSeq;
    if (probe) probe.remove();
    probe = L.layerGroup([
      L.circle([lat, lon], { radius, color: '#E8952B', weight: 2, fillColor: '#E8952B', fillOpacity: 0.06, interactive: false }),
      L.circleMarker([lat, lon], { radius: 5, color: '#fff', weight: 2, fillColor: '#E8952B', fillOpacity: 1, interactive: false }),
    ]).addTo(map);
    clear(panelCtx);
    panelCtx.append(el('div.sect', el('div.faint', 'Reading context…')));
    const f = S.frame;
    try {
      const prof = await argus.context.profile(S.project.id, lat, lon, radius, { rid, hhmm: f && f.hhmm, date: f && f.date });
      if (seq !== probeSeq) return;
      clear(panelCtx);
      const radSel = el('select.input', { style: { height: '26px', fontSize: '12px' }, onchange: e => { radius = +e.target.value; probeAt(lat, lon, rid); } }, [150, 300, 500, 800, 1000].map(r => el('option', { value: r, selected: r === radius }, `${r} m buffer`)));
      const head = el('div.sect', { style: { display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '10px', paddingBottom: '10px' } },
        el('div.sect-h', { style: { margin: 0 } }, icon('target', 's14'), 'Context'), el('div.spacer'), radSel, A.explain.icon('param.contextRadius'));
      panelCtx.append(A.renderContext(prof, { header: head }));
      panelCtx.append(el('div.sect', el('div.faint', { style: { fontSize: '11.5px' } }, `${lat.toFixed(5)}, ${lon.toFixed(5)}`)));
    } catch (e) { clear(panelCtx); panelCtx.append(el('div.sect', el('div.notice', icon('warn', 's16'), e.message))); }
  }
  A.focusPoint = (lat, lon, r) => { if (r) radius = r; setTimeout(() => { map.invalidateSize(); fittedFor = S.project && S.project.id; map.setView([lat, lon], 16); probeAt(lat, lon); }, 60); };
  A.focusRoad = name => {
    setTimeout(() => {
      map.invalidateSize();
      fittedFor = S.project && S.project.id;
      const f = S.frame; if (!f) return;
      const l = (f.links || []).find(x => (x.name || x.ref) === name);
      if (!l || !l.stretches.length) return;
      const pts = l.stretches.flatMap(s => s.g || s.geom);
      map.fitBounds(pts, { padding: [60, 60], maxZoom: 16 });
      const mid = pts[Math.floor(pts.length / 2)];
      probeAt(mid[0], mid[1], l.rid);
    }, 80);
  };

  async function exportGeo() {
    const f = S.frame;
    if (!f || !f.links) return toast('No matched congestion at this time', 'err');
    const feats = [];
    for (const l of f.links) for (const s of l.stretches) feats.push({ type: 'Feature', properties: { road: l.name || l.ref || null, osm_way: l.rid, highway: l.hw, severity: ['', '', 'slow', 'heavy', 'severe'][s.c], from_m: s.a, to_m: s.b, length_m: s.b - s.a, date: f.date, time: fmt.hhmm(f.hhmm) }, geometry: { type: 'LineString', coordinates: (s.g || s.geom).map(p => [p[1], p[0]]) } });
    for (const sp of f.spots) feats.push({ type: 'Feature', properties: { spot: sp.id, level: sp.level, label: sp.label, date: f.date, time: fmt.hhmm(f.hhmm) }, geometry: { type: 'Point', coordinates: [sp.lon, sp.lat] } });
    const p = await argus.exportFile(`${S.project.id}_${f.date}_${f.hhmm}_congestion.geojson`, JSON.stringify({ type: 'FeatureCollection', features: feats }), [{ name: 'GeoJSON', extensions: ['geojson'] }]);
    if (p) toast('Saved ' + p);
  }
})();
