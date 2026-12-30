'use strict';
/* Unified export: the section "Whole project" of the Export button and one dialog with shared filters
   (dates, time of day, severity, geographic area) for CSV, Excel, GeoJSON, MP4, travel times, study boundary and
   the complete project. Files are written by the main process; progress arrives as export:progress events. */
(function () {
  const { el, $, clear, icon, fmt, toast, modal } = A;
  const S = A.S;
  const Aoi = window.ArgusAoi;

  const FORMATS = [
    ['xlsx', 'Excel report (.xlsx)', 'table', 'Ten formatted sheets with charts, filters and summary statistics.'],
    ['csv', 'CSV tables (.csv)', 'file', 'Plain tables for spreadsheets, Python or R; one file per table.'],
    ['geojson', 'GeoJSON for GIS (.geojson)', 'layersplus', 'Study area, roads, corridors, junctions and hotspots for QGIS / ArcGIS (WGS84).'],
    ['mp4', 'Time-lapse video (.mp4)', 'video', '1920 × 1080 traffic time-lapse of the selected snapshots.'],
    ['traveltimes', 'Travel times', 'clock', 'Readings and results per subpath from Mapbox, as tables, route lines or one package.'],
    ['boundary', 'Study boundary', 'polygon', 'The study area as GeoJSON, KML, corner list (CSV) or WKT.'],
    ['project', 'Complete project data', 'package', 'Report, GIS layers, CSV tables, travel times, boundary, settings and log in one package.'],
  ];
  const DATASETS = [
    ['corridors', 'Road corridors (Hotspots ranking)', true], ['hotspots', 'Congestion hotspots (recurring points)', true], ['junctions', 'Junctions', true],
    ['captures', 'Capture history (every snapshot)', true], ['roadSegments', 'Road network segments (OSM ways)', false], ['recurring', 'Recurring congested stretches', false],
    ['stretches', 'Congested stretches by snapshot', false], ['hourly', 'Hourly distribution', false], ['daily', 'Daily distribution', false], ['peaks', 'Peak periods', false],
    ['context', 'Spatial context and land use', false], ['vertices', 'Study-area coordinates', false],
  ];
  const LAYERS = [
    ['study_area', 'Study area boundary', true], ['capture_extent', 'Captured map extent', true], ['road_segment', 'Road network segments (OSM)', true], ['corridor', 'Road corridors', true],
    ['recurring_stretch', 'Recurring congested stretches', true], ['junction', 'Junctions', true], ['congestion_hotspot', 'Congestion hotspots', true],
    ['congested_stretch', 'Congested stretches by snapshot (time series)', false], ['land_use', 'Land use polygons (OSM)', false], ['place', 'Places (OSM)', false],
  ];
  const WINDOWS = [['all', 'All day', null, null], ['am', 'AM peak 08:00–11:00', '08:00', '11:00'], ['mid', 'Midday 11:00–16:00', '11:00', '16:00'], ['pm', 'PM peak 17:00–21:00', '17:00', '21:00'], ['custom', 'Custom…', null, null]];

  // Video, travel times and boundary stand in the sections of Network, Travel times and Capture.
  A.exports.section({
    place: 0, icon: 'package', title: 'Whole project',
    items: () => FORMATS.filter(([k]) => ['xlsx', 'csv', 'geojson', 'project'].includes(k)).map(([k, label, ic, sub]) => ({ label, sub, icon: ic, onClick: () => A.openExport(k) })),
  });

  // Runs an export spec through the main process with progress and a result notification.
  A.runExport = async function (spec, onProgress) {
    if (!S.project) return null;
    const off = argus.on.exportProgress(p => { if (p.projectId === S.project.id && onProgress) onProgress(p); });
    try {
      const r = await argus.exports.run(S.project.id, spec);
      if (!r) return null;
      const where = r.folder ? r.target : r.files[0];
      const what = spec.format === 'boundary' ? 'Study boundary' : spec.format.toUpperCase();
      toast(`${what} saved: ${where}${r.summary && r.summary.simulated ? ' (contains simulated test data)' : ''}`, 'ok', { actions: [
        r.folder ? { label: 'Open folder', onClick: () => argus.openPath(r.target) } : { label: 'Open', onClick: () => argus.openPath(r.files[0]) },
        { label: 'Show in folder', onClick: () => argus.showItem(r.folder ? r.target : r.files[0]) }] });
      return r;
    } catch (e) { toast('Export failed: ' + e.message, 'err'); return null; }
    finally { off(); }
  };

  A.openExport = function (format = 'xlsx', preset = {}) {
    if (!S.project) { toast('Open or create a project first.', 'err'); return; }
    const st = { format, filterArea: null, areaMode: preset.areaMode || 'study', running: false };
    const nav = el('div.ex-nav');
    const right = el('div.ex-right');
    const prog = el('div.ex-prog.hidden', el('div.progress', el('i')), el('div.faint'));
    const goBtn = el('button#exGo.btn.primary', { onclick: run }, icon('download', 's16'), 'Export…');
    const m = modal({ title: 'Export', sub: S.project.name, cls: 'exportm', body: [nav, el('div.ex-main', right, prog)], footer: [el('button.btn', { onclick: () => m.close() }, 'Close'), goBtn] });
    for (const [k, label, ic, sub] of FORMATS) {
      nav.append(el('button.ex-f' + (k === format ? '.on' : ''), { 'data-k': k, onclick: () => { st.format = k; [...nav.children].forEach(b => b.classList.toggle('on', b.dataset.k === k)); renderRight(); } },
        icon(ic, 's20'), el('span', el('b', label), el('small', sub))));
    }
    // ---------- filters (shared) ----------
    const dayFrom = el('input.input', { type: 'date' }), dayTo = el('input.input', { type: 'date' });
    const dateMode = el('select.input', el('option', { value: 'all' }, `All dates (${S.days.length} day${S.days.length === 1 ? '' : 's'})`), S.day ? el('option', { value: 'day', selected: preset.dateMode === 'day' }, `Selected day (${fmt.dShort(S.day)})`) : null, el('option', { value: 'range' }, 'Date range…'));
    const win = el('select.input', WINDOWS.map(([k, l]) => el('option', { value: k, selected: preset.window === k }, l)));
    const tFrom = el('input.input', { type: 'time', value: '08:00' }), tTo = el('input.input', { type: 'time', value: '11:00' });
    const sev = el('select.input', [[2, 'Slow, heavy and severe (all congestion)'], [3, 'Heavy and severe'], [4, 'Severe only']].map(([v, l]) => el('option', { value: v }, l)));
    const areaSel = el('select.input', [['study', 'Whole study area'], ['view', 'Area visible on the Spatial map'], ['draw', 'A sub-area drawn below…']].map(([v, l]) => el('option', { value: v, selected: st.areaMode === v }, l)));
    const rangeRow = el('div.grid2.hidden', el('div.field', el('label', 'From'), dayFrom), el('div.field', el('label', 'To'), dayTo));
    const timeRow = el('div.grid2.hidden', el('div.field', el('label', 'From'), tFrom), el('div.field', el('label', 'To'), tTo));
    const miniWrap = el('div.ex-mini.hidden', el('div.ex-minitools', el('span.faint', 'Draw the sub-area:'), el('button.btn.sm', { onclick: () => miniEd && miniEd.startRect() }, icon('rect', 's14'), 'Rectangle'), el('button.btn.sm', { onclick: () => miniEd && miniEd.startPolygon() }, icon('polygon', 's14'), 'Polygon'), el('button.btn.sm.ghost', { onclick: () => miniEd && miniEd.clear() }, icon('trash', 's14'), 'Clear')), el('div.ex-minimap'));
    const preview = el('div.ex-preview');
    let miniMap = null, miniEd = null, pvTimer = null, pvSeq = 0, tt = null, ownDates = false;   // tt: totals of the travel-time readings
    const sevRow = el('div.grid2', el('div.field', el('label', 'Congestion severity', A.explain.icon('param.severityFilter')), sev), el('div.field', el('label', 'Area'), areaSel));
    const filterBox = el('div.ex-filters',
      el('div.sect-h', icon('sliders', 's14'), 'Selection'),
      el('div.grid2', el('div.field', el('label', 'Dates'), dateMode), el('div.field', el('label', 'Time of day', A.explain.icon('peaks.standard')), win)), rangeRow, timeRow,
      sevRow, miniWrap, preview);
    const sync = () => {
      rangeRow.classList.toggle('hidden', dateMode.value !== 'range');
      timeRow.classList.toggle('hidden', win.value !== 'custom');
      const map = st.format !== 'traveltimes';   // severity and area belong to the traffic map
      sevRow.classList.toggle('hidden', !map);
      miniWrap.classList.toggle('hidden', !map || areaSel.value !== 'draw');
      if (map && areaSel.value === 'draw' && !miniMap) initMini();
      // Days of the data this format holds: number, and the range offered until the user enters one.
      const n = map ? S.days.length : tt ? tt.days : null;
      dateMode.options[0].textContent = n == null ? 'All dates' : `All dates (${n} day${n === 1 ? '' : 's'})`;
      if (!ownDates && (map || tt)) { dayFrom.value = (map ? S.days[0] : tt.dateFrom) || ''; dayTo.value = (map ? S.days[S.days.length - 1] : tt.dateTo) || ''; }
      schedulePreview();
    };
    [dayFrom, dayTo].forEach(x => x.addEventListener('change', () => { ownDates = true; }));
    [dateMode, win, sev, areaSel, dayFrom, dayTo, tFrom, tTo].forEach(x => x.addEventListener('change', sync));
    function initMini() {
      requestAnimationFrame(() => {
        const host = miniWrap.querySelector('.ex-minimap');
        miniMap = L.map(host, { zoomControl: true, attributionControl: false, zoomSnap: 0.25 });
        A.basemap(miniMap);
        const sa = Aoi.studyAreaOf(S.project);
        const outline = L.polygon(Aoi.toLatLngs(sa.geometry), { color: '#12263A', weight: 1.5, dashArray: '4 4', fill: false, interactive: false }).addTo(miniMap);
        miniMap.fitBounds(outline.getBounds(), { padding: [12, 12] });
        miniEd = new A.AoiEditor(miniMap);
        miniEd.setEditing(true);
        miniEd.on(g => { st.filterArea = g ? { geometry: g, label: 'Drawn sub-area' } : null; schedulePreview(); });
      });
    }
    function filters() {
      const f = { minSeverity: +sev.value };
      if (dateMode.value === 'day' && S.day) f.dates = [S.day];
      else if (dateMode.value === 'range') { f.dateFrom = dayFrom.value || null; f.dateTo = dayTo.value || null; }
      const w = WINDOWS.find(x => x[0] === win.value);
      if (win.value === 'custom') { f.timeFrom = tFrom.value; f.timeTo = tTo.value; } else if (w && w[2]) { f.timeFrom = w[2]; f.timeTo = w[3]; }
      if (areaSel.value === 'view') {
        const b = A.spatialBounds && A.spatialBounds();
        if (b) f.area = { geometry: Aoi.fromBbox(b), label: 'Spatial map view' };
      } else if (areaSel.value === 'draw' && st.filterArea) f.area = st.filterArea;
      return f;
    }
    function schedulePreview() { clearTimeout(pvTimer); pvTimer = setTimeout(updatePreview, 200); }
    async function updatePreview() {
      const seq = ++pvSeq;
      clear(preview);
      if (st.format === 'traveltimes') { await travelPreview(seq); return; }
      if (areaSel.value === 'draw' && !st.filterArea) { preview.append(el('div.notice', icon('info', 's16'), el('div', 'Draw a rectangle or polygon on the map above to limit the export to that sub-area.'))); }
      if (areaSel.value === 'view' && !(A.spatialBounds && A.spatialBounds())) preview.append(el('div.notice', icon('info', 's16'), el('div', 'Open the Spatial screen once to use its visible area.')));
      try {
        const p = await argus.exports.preview(S.project.id, filters());
        if (!tt) tt = await argus.travelTimes.stats(S.project.id);
        if (seq !== pvSeq) return;
        preview.append(...[el('div.ex-count', el('b', `${fmt.n(p.frames)} snapshot${p.frames === 1 ? '' : 's'}`), ` on ${p.days} day${p.days === 1 ? '' : 's'}${p.first ? ` · ${p.first} → ${p.last}` : ''}`),
          el('div.faint', { style: { fontSize: '11.5px' } }, p.filterText), p.frames && !p.matched ? el('div.notice', icon('info', 's16'), el('div', 'OSM context is not fetched: corridor, junction and road tables will be empty. Fetch it on the Capture screen.')) : null,
          !p.frames && tt.readings && st.format !== 'project' ? el('div.notice', icon('info', 's16'), el('div', { style: { flex: 1 } }, 'This format needs snapshots of the traffic map. The readings from Mapbox have their own files.'), el('button.btn.sm', { onclick: () => nav.querySelector('[data-k=traveltimes]').click() }, 'Travel times')) : null,
          p.simulated ? el('div.notice.err', icon('warn', 's16'), el('div', 'This selection contains simulated test snapshots; every file will say so.')) : null].filter(Boolean));
        goBtn.disabled = st.format !== 'boundary' && !p.frames && st.format !== 'project';
      } catch (e) { if (seq !== pvSeq) return; preview.append(el('div.notice.err', icon('warn', 's16'), el('div', e.message))); goBtn.disabled = true; }
    }
    // Travel times: the readings of the chosen days and times.
    const travelQ = () => { const f = filters(); return { dates: f.dates || null, dateFrom: f.dateFrom || null, dateTo: f.dateTo || null, from: f.timeFrom || null, to: f.timeTo || null, dows: [], routes: [], ids: [] }; };
    async function travelPreview(seq) {
      goBtn.disabled = true;
      try {
        if (!tt) { tt = await argus.travelTimes.stats(S.project.id); if (seq !== pvSeq) return; if (tt.readings) { sync(); return; } }   // again, now with its days
        if (!tt.readings) {
          preview.append(el('div.notice', icon('info', 's16'), el('div', { style: { flex: 1 } }, 'This project has no travel times yet. Start Capture collects them from Mapbox for your subpaths.'), el('button.btn.sm', { onclick: () => { m.close(); A.startCapture(); } }, 'Start Capture…')));
          return;
        }
        const r = await argus.travelTimes.records(S.project.id, travelQ(), { limit: 1 });
        if (seq !== pvSeq) return;
        preview.append(...[el('div.ex-count', el('b', `${fmt.n(r.all)} reading${r.all === 1 ? '' : 's'}`), r.all ? ` in this selection${r.failed ? `, ${fmt.n(r.failed)} of them failed requests without a travel time` : ''}` : ' in this selection. Choose other dates or times.'),
          tt.simulated ? el('div.notice.err', icon('warn', 's16'), el('div', 'This project holds readings from a test server; every file says which.')) : null].filter(Boolean));
        goBtn.disabled = !r.all;
      } catch (e) { if (seq !== pvSeq) return; preview.append(el('div.notice.err', icon('warn', 's16'), el('div', e.message))); }
    }
    // ---------- format-specific options ----------
    const opt = {};
    function renderRight() {
      clear(right);
      const f = st.format;
      if (f !== 'boundary') right.append(filterBox);
      const box = el('div.ex-opts');
      right.append(box);
      if (f === 'csv') {
        opt.datasets = DATASETS.map(([k, l, on]) => [k, el('input', { type: 'checkbox', checked: (preset.datasets || []).length ? preset.datasets.includes(k) : on })]);
        opt.bom = el('input', { type: 'checkbox', checked: S.settings.csvBom !== false });
        box.append(el('div.sect-h', icon('table', 's14'), 'Tables'), el('div.ex-checks', opt.datasets.map(([k, cb]) => el('label.chk', cb, el('span', DATASETS.find(d => d[0] === k)[1])))),
          el('label.chk', opt.bom, el('span', 'UTF-8 byte-order mark (Excel on Windows reads non-English names correctly)')),
          el('div.faint', { style: { fontSize: '12px' } }, 'One table is saved as a single file; several go into a new folder you choose.'));
      } else if (f === 'xlsx') {
        opt.charts = el('input', { type: 'checkbox', checked: true });
        box.append(el('div.sect-h', icon('table', 's14'), 'Workbook'), el('label.chk', opt.charts, el('span', 'Include charts')),
          el('div.faint', { style: { fontSize: '12px', lineHeight: 1.5 } }, 'Sheets: Project Summary · Capture History · Congestion Hotspots · Road Segment Analysis · Junction Analysis · Hourly · Daily · Peak Period Analysis · Spatial Context and Land Use · Study Area Coordinates · Travel Times (when the project has them) · appendices (OSM road segments, data dictionary).'));
      } else if (f === 'geojson') {
        opt.layers = LAYERS.map(([k, l, on]) => [k, el('input', { type: 'checkbox', checked: on })]);
        opt.mode = el('select.input', el('option', { value: 'single' }, 'One file with every layer (QGIS)'), el('option', { value: 'split' }, 'One file per layer (ArcGIS Pro, GDAL)'));
        box.append(el('div.sect-h', icon('layersplus', 's14'), 'Layers'), el('div.ex-checks', opt.layers.map(([k, cb]) => el('label.chk', cb, el('span', LAYERS.find(d => d[0] === k)[1])))),
          el('div.field', el('label', 'Output'), opt.mode),
          el('div.faint', { style: { fontSize: '12px' } }, 'WGS84 (EPSG:4326), RFC 7946. Every feature has layer and data_type properties; times of day are written as HHMM text (e.g. 1830) so GIS tools keep them.'));
      } else if (f === 'mp4') {
        box.append(el('div.sect-h', icon('video', 's14'), 'Video'), el('div.faint', { style: { fontSize: '12.5px' } }, 'The next window sets speed, map style and rings. Snapshots follow the date and time selection above (area and severity do not apply to video).'));
      } else if (f === 'traveltimes') {
        opt.kind = el('select.input', { onchange: () => { what.textContent = about(); } }, A.TT_EXPORTS.map(([k, l]) => el('option', { value: k }, l)));
        const about = () => `${A.TT_EXPORTS.find(x => x[0] === opt.kind.value)[2]}.`, what = el('div.faint', { style: { fontSize: '12.5px' } }, about());
        box.append(el('div.sect-h', icon('clock', 's14'), 'Travel times'), el('div.field', el('label', 'File'), opt.kind), what,
          el('div.faint', { style: { fontSize: '12px' } }, 'Severity and area do not apply: travel times come from Mapbox for each subpath, not from the traffic map. To choose routes or subpaths, set them on the Travel times screen and use Export → Travel times.'));
      } else if (f === 'boundary') {
        opt.bfmt = el('select.input', [['geojson', 'GeoJSON (.geojson) — QGIS, ArcGIS, web maps'], ['kml', 'KML (.kml) — Google Earth'], ['csv', 'Corner list (.csv) — latitude, longitude'], ['wkt', 'WKT (.txt) — databases']].map(([k, l]) => el('option', { value: k }, l)));
        const sa = Aoi.studyAreaOf(S.project);
        const d = sa && Aoi.describe(sa.geometry);
        box.append(el('div.sect-h', icon('polygon', 's14'), 'Study boundary'), el('div.field', el('label', 'Format'), opt.bfmt),
          d ? el('div.faint', { style: { fontSize: '12.5px' } }, `${sa.kind}${sa.legacy ? ' (v0.1 bounding box)' : ''} · ${(d.areaM2 / 1e6).toFixed(3)} km² · ${d.vertices} corners · WGS84`) : '');
        goBtn.disabled = !sa;
      } else if (f === 'project') {
        opt.container = el('select.input', el('option', { value: 'zip' }, 'One ZIP archive'), el('option', { value: 'folder' }, 'A folder'));
        opt.context = el('input', { type: 'checkbox', checked: true });
        opt.raw = el('input', { type: 'checkbox' });
        const rawRow = el('label.chk', opt.raw, el('span', 'Include the whole project folder with all snapshots and travel-time readings, so that the project can be opened on another computer (can be large)'));
        box.append(el('div.sect-h', icon('package', 's14'), 'Package'), el('div.field', el('label', 'Save as'), opt.container), el('label.chk', opt.context, el('span', 'Include the OSM network and land-cover data')), rawRow,
          el('div.faint', { style: { fontSize: '12px' } }, 'Contains report.xlsx, GeoJSON layers, CSV tables, travel times (when the project has them), study boundary (GeoJSON, KML), metadata, project settings, the capture log and a README.'));
      }
      sync();
    }
    async function run() {
      const f = st.format;
      if (f === 'traveltimes') {
        await A.busy(goBtn, async () => { if (await A.exportTravelTimes(opt.kind.value, travelQ())) m.close(); }, 'Writing…');
        return;
      }
      if (f === 'mp4') {
        const filt = filters();
        const frames = S.frames.filter(x => !x.excluded && (!filt.dates || filt.dates.includes(x.date)) && (!filt.dateFrom || x.date >= filt.dateFrom) && (!filt.dateTo || x.date <= filt.dateTo) && (!filt.timeFrom || x.hhmm >= filt.timeFrom.replace(':', '')) && (!filt.timeTo || x.hhmm <= filt.timeTo.replace(':', '')));
        if (!frames.length) { toast('No snapshots in this selection.', 'err'); return; }
        m.close();
        A.exportVideo({ frames });
        return;
      }
      const spec = { format: f, filters: f === 'boundary' ? {} : filters(), options: {} };
      if (f === 'csv') { spec.options.datasets = opt.datasets.filter(([, cb]) => cb.checked).map(([k]) => k); spec.options.bom = opt.bom.checked; if (!spec.options.datasets.length) { toast('Choose at least one table.', 'err'); return; } }
      if (f === 'xlsx') spec.options.charts = opt.charts.checked;
      if (f === 'geojson') { spec.options.layers = opt.layers.filter(([, cb]) => cb.checked).map(([k]) => k); spec.options.mode = opt.mode.value; if (!spec.options.layers.length) { toast('Choose at least one layer.', 'err'); return; } }
      if (f === 'boundary') spec.options.boundaryFormat = opt.bfmt.value;
      if (f === 'project') { spec.options.container = opt.container.value; spec.options.includeContext = opt.context.checked; spec.options.includeRaw = opt.raw.checked; spec.options.bom = S.settings.csvBom !== false; }
      goBtn.disabled = true; prog.classList.remove('hidden');
      const bar = prog.querySelector('i'), txt = prog.querySelector('.faint');
      bar.style.width = '5%'; txt.textContent = 'Preparing…';
      const r = await A.runExport(spec, p => { txt.textContent = p.message; if (p.total) bar.style.width = Math.max(5, 100 * p.done / p.total) + '%'; });
      goBtn.disabled = false; prog.classList.add('hidden');
      if (r) m.close();
    }
    renderRight();
  };
})();
