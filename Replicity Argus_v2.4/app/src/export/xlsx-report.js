'use strict';
// Excel report for the export dataset. Ten required sheets in the order planners asked for, then two
// appendices (OSM road network segments, data dictionary). Each data sheet: title and source (rows 1-2),
// the data type of every column (row 3), frozen headers with filters (row 4), conditional formatting by
// severity, and native charts to the right. Secondary blocks sit below tables, so filtering never hides them.
const { Workbook, excelSerial } = require('../xlsx');
const T = require('./tables');

const NAVY = '12263A', ORANGE = 'E8952B', INK2 = '566779', WASH = 'FDF1E1', LINE = 'D9DEE5';
const SEV_FILL = { Severe: ['8C1C1C', 'FFFFFF'], severe: ['8C1C1C', 'FFFFFF'], Heavy: ['E5483B', 'FFFFFF'], heavy: ['E5483B', 'FFFFFF'], Moderate: ['F5B731', '13202D'], slow: ['F5B731', '13202D'] };

function styles(wb) {
  const S = {
    title: wb.style({ font: { bold: true, size: 15, color: NAVY } }),
    sub: wb.style({ font: { italic: true, size: 10, color: INK2 } }),
    type: wb.style({ font: { italic: true, size: 8, color: '8595A6' }, align: { h: 'center', v: 'bottom', wrap: true } }),
    head: wb.style({ font: { bold: true, color: 'FFFFFF', size: 10 }, fill: NAVY, border: { style: 'thin', color: '2B4560' }, align: { h: 'center', v: 'center', wrap: true } }),
    section: wb.style({ font: { bold: true, color: NAVY, size: 11 }, fill: WASH, border: { bottom: { style: 'medium', color: ORANGE } } }),
    key: wb.style({ font: { bold: true, color: INK2, size: 10 }, align: { v: 'top' } }),
    val: wb.style({ align: { v: 'top', wrap: true } }),
    text: wb.style({ border: { bottom: { style: 'hair', color: LINE } } }),
    warn: wb.style({ font: { bold: true, color: 'B42318' }, align: { wrap: true, v: 'top' } }),
    fmt: new Map(),
  };
  S.num = code => {
    if (!S.fmt.has(code)) {
      const numFmt = code === 'date' ? 'yyyy-mm-dd' : code === 'time' ? 'hh:mm' : code;
      S.fmt.set(code, wb.style({ numFmt, border: { bottom: { style: 'hair', color: LINE } }, align: code === 'date' || code === 'time' ? { h: 'center' } : undefined }));
    }
    return S.fmt.get(code);
  };
  S.dxf = {};
  for (const [k, [bg, fg]] of Object.entries(SEV_FILL)) S.dxf[k] = wb.dxf({ font: { color: fg, bold: true }, fill: bg });
  return S;
}
// Cell value in Excel form: ISO dates and HH:MM times become serials so Excel filters and sorts them as dates.
function cellValue(v, col) {
  if (v == null || v === '') return null;
  if (col.fmt === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return excelSerial(+v.slice(0, 4), +v.slice(5, 7), +v.slice(8, 10));
  if (col.fmt === 'time' && typeof v === 'string' && /^\d{2}:\d{2}$/.test(v)) return (+v.slice(0, 2) * 60 + +v.slice(3)) / 1440;
  return v;
}

// A standard data sheet. Returns { sheet, first, last, ncol }.
function dataSheet(wb, S, d, key, opts = {}) {
  const t = T.TABLES[key];
  const rows = t.rows(d) || [];
  const sh = wb.addSheet(opts.name || t.title, { tabColor: opts.tab || NAVY, landscape: true });
  const cols = t.cols;
  sh.set(1, 1, t.title, S.title).height(1, 24);
  sh.set(2, 1, `${t.note(d.meta)}  Filters: ${d.meta.filterText}.${d.meta.simulated ? '  CONTAINS SIMULATED TEST DATA.' : ''}`, S.sub);
  cols.forEach((c, i) => {
    sh.set(3, i + 1, c.t || '', S.type);
    sh.set(4, i + 1, T.header(c, d.meta), S.head);
  });
  sh.height(3, 22).height(4, 46);
  rows.forEach((r, ri) => cols.forEach((c, ci) => {
    const v = cellValue(T.value(c, r, d.meta), c);
    sh.set(5 + ri, ci + 1, typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v, c.fmt ? S.num(c.fmt) : S.text);
  }));
  const last = Math.max(5, 4 + rows.length);
  if (!rows.length) sh.set(5, 1, 'No data for this selection.', S.sub);
  sh.freeze(5, opts.freezeCols ? opts.freezeCols + 1 : 1);
  sh.autoFilter(4, 1, last, cols.length);
  // Column widths: content-based, with explicit widths where set; headers wrap.
  cols.forEach((c, i) => { if (c.w) sh.width(i + 1, c.w); });
  sh.autoFit({ min: 9, max: 40, skipRows: new Set([1, 2, 3, 4]) });
  // Conditional formatting by column role.
  if (rows.length) cols.forEach((c, i) => {
    const col = i + 1;
    if (c.cf === 'sev') for (const lv of ['Severe', 'Heavy', 'Moderate', 'slow']) sh.conditional(5, col, last, col, { type: 'cellIs', operator: 'equal', formula: `"${lv}"`, dxf: S.dxf[lv] });
    else if (c.cf === 'ci') sh.conditional(5, col, last, col, { type: 'colorScale', colors: ['63BE7B', 'FFEB84', 'F8696B'] });
    else if (c.cf === 'share') sh.conditional(5, col, last, col, { type: 'colorScale', colors: ['FFFFFF', 'F8696B'] });
    else if (c.cf === 'bar') sh.conditional(5, col, last, col, { type: 'dataBar', color: '257DE0' });
  });
  return { sheet: sh, first: 5, last, ncol: cols.length, rows, cols, colOf: k => cols.findIndex(c => c.k === k) + 1 };
}
// Bar/column/line chart over the first n rows of a table.
function chart(ds, spec) {
  const n = Math.min(spec.top || ds.rows.length, ds.rows.length);
  if (!n) return;
  const cc = ds.colOf(spec.cat);
  const catVals = ds.rows.slice(0, n).map(r => { const c = ds.cols[cc - 1]; const v = T.value(c, r); return v == null ? '' : String(v); });
  const series = spec.series.map(s => {
    const vc = ds.colOf(s.key);
    return { name: s.name, color: s.color, values: { r1: ds.first, c1: vc, r2: ds.first + n - 1, data: ds.rows.slice(0, n).map(r => { const v = T.value(ds.cols[vc - 1], r); return v == null ? null : +v; }) } };
  });
  if (!series.some(s => s.values.data.some(v => v))) return;
  ds.sheet.chart({ type: spec.type, title: spec.title, xTitle: spec.xTitle, yTitle: spec.yTitle, numFmt: spec.numFmt, categories: { r1: ds.first, c1: cc, r2: ds.first + n - 1, values: catVals }, series, anchor: { col: ds.ncol + 1, row: spec.row || 3, cols: spec.cols || 9, rows: spec.rows || 18 } });
}

function summarySheet(wb, S, d) {
  const m = d.meta;
  const sh = wb.addSheet('Project Summary', { tabColor: ORANGE, gridLines: false });
  sh.width(1, 34).width(2, 62).width(3, 14).width(4, 14).width(5, 14).width(6, 14).width(7, 22).width(8, 14);
  let r = 1;
  sh.set(r, 1, 'Replicity | Argus — congestion study report', S.title).height(r++, 26);
  sh.set(r++, 1, `${m.project.name}${m.project.city ? ' · ' + m.project.city : ''} · generated ${m.generatedLocal} · Argus ${m.version}`, S.sub);
  if (m.simulated) sh.set(r++, 1, 'This export contains SIMULATED test snapshots (synthetic traffic tiles). Do not use these figures for planning decisions.', S.warn);
  r++;
  const section = title => { sh.set(r, 1, title, S.section); sh.set(r, 2, '', S.section); r++; };
  const kv = (k, v) => { sh.set(r, 1, k, S.key); sh.set(r, 2, v == null || v === '' ? '–' : v, S.val); r++; };
  const sa = m.studyArea, b = sa.bbox, ce = m.captureExtent, sc = m.project.schedule || {};
  section('Project');
  kv('Project name', m.project.name); kv('City / region', m.project.city); kv('Project ID', m.project.id); kv('Created', m.project.created);
  section('Study area');
  kv('Boundary type', `${sa.kind}${sa.legacy ? ' (v0.1 bounding box)' : ''}${sa.polygons > 1 ? `, ${sa.polygons} parts` : ''}${sa.holes ? `, ${sa.holes} hole(s)` : ''}`);
  kv('Area', `${sa.areaKm2} km²`); kv('Perimeter', `${sa.perimeterKm} km`);
  kv('Bounding box (WGS84)', `N ${b.n.toFixed(6)}, S ${b.s.toFixed(6)}, E ${b.e.toFixed(6)}, W ${b.w.toFixed(6)}`);
  kv('Centroid', `${sa.centroid.lat.toFixed(6)}, ${sa.centroid.lon.toFixed(6)}`);
  kv('Analysis mask', sa.masked ? 'Pixels outside the boundary are excluded from analysis' : 'Not masked: the whole captured extent is analysed (v0.1 behaviour)');
  if (m.filters.area) kv('Sub-area filter', `${m.filters.area.label} (${m.filters.area.areaKm2} km²)`);
  section('Capture');
  kv('Traffic source', m.project.providerLabel); kv('Map zoom', `${ce.zoom} (${ce.metresPerPx} m per pixel at the centre)`);
  kv('Captured extent', `${ce.tiles} map tiles (${ce.nx} × ${ce.ny}), ${ce.widthPx} × ${ce.heightPx} px; N ${ce.bounds.n.toFixed(5)}, S ${ce.bounds.s.toFixed(5)}, E ${ce.bounds.e.toFixed(5)}, W ${ce.bounds.w.toFixed(5)}`);
  kv('Schedule', `every ${sc.intervalMin} min, ${sc.start}–${sc.end}${sc.fromDate ? `, ${sc.fromDate} to ${sc.toDate || 'open'}` : ''}`);
  kv('Spot detection sensitivity', m.project.sensitivity);
  section('Data in this export');
  kv('Filters', m.filterText); kv('Snapshots', m.frames); kv('Days', m.days); kv('First snapshot', m.firstFrame); kv('Last snapshot', m.lastFrame);
  kv('Snapshot interval (median)', `${m.intervalMin} min`);
  kv('OpenStreetMap context', m.hasOsm ? `fetched ${String(m.osmFetched).slice(0, 19).replace('T', ' ')} UTC` : 'not fetched: corridor, junction and context figures are unavailable');
  kv('Land cover', m.landcoverFetched ? `fetched ${String(m.landcoverFetched).slice(0, 19).replace('T', ' ')} UTC` : 'not fetched');
  r++;
  // Summary statistics.
  sh.set(r, 1, 'Summary statistics', S.section); for (let c = 2; c <= 8; c++) sh.set(r, c, '', S.section); r++;
  sh.row(r, ['Metric', 'Definition', 'Items', 'Mean', 'Median', 'Maximum', 'Unit', 'Data type'], S.head); sh.height(r, 30); r++;
  const st = arr => { const v = arr.filter(x => x != null && Number.isFinite(x)).sort((a, b2) => a - b2); if (!v.length) return [0, null, null, null]; return [v.length, v.reduce((a, b2) => a + b2, 0) / v.length, v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2, v[v.length - 1]]; };
  const statRow = (name, def, arr, unit, type, fmt) => {
    const [n, mean, med, max] = st(arr);
    sh.row(r, [name, def, n, mean, med, max, unit, type], [S.key, S.val, S.num('0'), S.num(fmt), S.num(fmt), S.num(fmt), S.val, S.val]); r++;
  };
  statRow('Congested length per snapshot', `Road length congested at ${m.severityLabel} or worse, map-matched to OSM`, d.frames.map(f => f.congKm), 'km', 'Derived', '0.000');
  statRow('Congestion index per snapshot', '(slow + 2 heavy + 3 severe) ÷ traffic pixels', d.frames.map(f => f.ci), '0–3', 'Derived', '0.000');
  statRow('Slow-moving share per snapshot', 'Congested ÷ all traffic pixels', d.frames.map(f => f.slowShare), 'share', 'Derived', '0.0%');
  statRow('Congested spots per snapshot', 'Clusters of congested pixels', d.frames.map(f => f.spots), 'count', 'Derived', '0.0');
  statRow('Corridor congestion', 'Congested km × hours per corridor', d.corridors.map(c => c.kmh), 'km·h', 'Derived', '0.00');
  statRow('Corridor recurrence', 'Share of snapshots with ≥ 100 m congested', d.corridors.map(c => c.recurrence), 'share', 'Derived', '0.0%');
  statRow('Hotspot frequency', 'Share of snapshots with a spot at the hotspot', d.hotspots.map(h => h.frequency), 'share', 'Derived', '0.0%');
  statRow('Junction recurrence (congested junctions)', 'Share of snapshots with a spot within 150 m', d.junctions.filter(j => j.framesCongested > 0).map(j => j.recurrence), 'share', 'Derived', '0.0%');
  const worst = d.frames.reduce((b2, f) => (!b2 || (f.congKm != null ? f.congKm > (b2.congKm || 0) : f.ci > b2.ci) ? f : b2), null);
  const oph = d.peaks.find(p => p.kind === 'Derived from the data');
  r++;
  kv('Most congested snapshot', worst ? `${worst.timestampLocal}: ${worst.congKm != null ? worst.congKm + ' km congested' : 'CI ' + worst.ci}, ${worst.spots} spots` : '–');
  kv('Observed peak hour', oph ? `${oph.from}–${oph.to}, mean ${oph.meanCongKm != null ? oph.meanCongKm + ' km' : 'CI ' + oph.meanCi}` : '–');
  kv('Most congested corridor', d.corridors[0] ? `${d.corridors[0].name}: ${d.corridors[0].kmh} km·h, recurrence ${(d.corridors[0].recurrence * 100).toFixed(1)} %` : '–');
  kv('Most frequent hotspot', d.hotspots[0] ? `${d.hotspots[0].label} (${d.hotspots[0].lat}, ${d.hotspots[0].lon}): ${(d.hotspots[0].frequency * 100).toFixed(1)} % of snapshots` : '–');
  r++;
  section('Data types');
  for (const x of m.dataTypes) kv(x.type, x.meaning);
  section('Units');
  for (const [k, v] of Object.entries(m.units)) kv(k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()), v);
  section('Sources and licences');
  m.sources.forEach((s, i) => kv(`Source ${i + 1}`, s));
  section('Notes and limitations');
  m.notes.forEach((s, i) => kv(`Note ${i + 1}`, s));
  section('Sheets');
  for (const [n, desc] of SHEETS) kv(n, desc);
  sh.freeze(1, 1);
  return sh;
}
const SHEETS = [
  ['1 Project Summary', 'This sheet: study area, capture settings, filters, summary statistics, data types and sources.'],
  ['2 Capture History', 'Every snapshot with its colour-class pixel counts, congestion index, congested length and spots.'],
  ['3 Congestion Hotspots', 'Recurring congestion points (spot clusters within 150 m) with frequency, severity and typical hours.'],
  ['4 Road Segment Analysis', 'Corridors ranked by congestion-hours (as on the Hotspots screen), with recurrence and peak.'],
  ['5 Junction Analysis', 'Junctions in the area with type, control and how often they were next to congestion.'],
  ['6 Hourly Congestion Distribution', 'Congestion by hour of day.'],
  ['7 Daily Congestion Distribution', 'Congestion by date, with capture completeness.'],
  ['8 Peak Period Analysis', 'AM, midday and PM windows and the observed peak hour.'],
  ['9 Spatial Context and Land Use', 'Land use, land cover, places, road length and junctions in the area; context at the worst stretches.'],
  ['10 Study Area Coordinates', 'Boundary vertices, bounding box and captured extent.'],
  ['A Road Network Segments', 'Appendix: OSM ways in the area with attributes and congestion statistics.'],
  ['B Data Dictionary', 'Appendix: every column of every sheet with unit and data type.'],
];

function contextSheet(wb, S, d) {
  const sh = wb.addSheet('Spatial Context and Land Use', { tabColor: '00B894', landscape: true });
  const rows = T.contextRows(d);
  const cols = T.CONTEXT_COLS;
  sh.set(1, 1, 'Spatial Context and Land Use', S.title).height(1, 24);
  sh.set(2, 1, `Composition of ${d.meta.filters.area ? 'the sub-area' : 'the study area'} (${d.composition ? d.composition.areaKm2.toFixed(3) + ' km², sampled every ' + d.composition.stepM + ' m' : 'context not fetched'}). Shares are derived from OpenStreetMap land-use polygons and ESA WorldCover; places are OSM points.  Filters: ${d.meta.filterText}.`, S.sub);
  cols.forEach((c, i) => { sh.set(3, i + 1, c.t || '', S.type); sh.set(4, i + 1, c.h, S.head); if (c.w) sh.width(i + 1, c.w); });
  sh.height(3, 22).height(4, 32);
  rows.forEach((r2, i) => {
    const isShare = r2.unit === 'share of area';
    sh.row(5 + i, [r2.section, r2.item, r2.value, r2.unit, r2.area, r2.t], [S.text, S.text, S.num(isShare ? '0.0%' : r2.unit === 'km' ? '0.000' : '0'), S.text, S.num('0.000'), S.text]);
  });
  const last = Math.max(5, 4 + rows.length);
  if (!rows.length) sh.set(5, 1, 'Fetch OSM and land cover (Capture → Context data) to describe the area.', S.sub);
  sh.freeze(5, 1).autoFilter(4, 1, last, cols.length).width(3, 12).width(5, 12).width(6, 12);
  // Land-use chart (rows of the first section).
  const luRows = rows.map((x, i) => [x, i]).filter(([x]) => x.section.startsWith('Land use') && x.item !== 'Not mapped in OSM');
  if (luRows.length) {
    const a = luRows[0][1] + 5, n = Math.min(luRows.length, 12);
    sh.chart({ type: 'bar', title: 'Land use (share of area mapped in OSM)', numFmt: '0%', categories: { r1: a, c1: 2, r2: a + n - 1, values: luRows.slice(0, n).map(([x]) => x.item) }, series: [{ name: 'Share of area', color: '7B5EA7', values: { r1: a, c1: 3, r2: a + n - 1, data: luRows.slice(0, n).map(([x]) => x.value) } }], anchor: { col: 7, row: 3, cols: 8, rows: 16 } });
  }
  const rdRows = rows.map((x, i) => [x, i]).filter(([x]) => x.section.startsWith('Road length'));
  if (rdRows.length) {
    const a = rdRows[0][1] + 5, n = rdRows.length;
    sh.chart({ type: 'bar', title: 'Road length by class (km)', numFmt: '0.0', categories: { r1: a, c1: 2, r2: a + n - 1, values: rdRows.map(([x]) => x.item) }, series: [{ name: 'km', color: '284766', values: { r1: a, c1: 3, r2: a + n - 1, data: rdRows.map(([x]) => x.value) } }], anchor: { col: 7, row: 20, cols: 8, rows: 16 } });
  }
  // Context at the worst stretch of the top corridors, below the table (filters never hide it).
  let r = last + 3;
  if (d.corridorContext.length) {
    sh.set(r, 1, 'Context at the worst stretch of the most congested corridors (300 m buffer, at each corridor\'s peak snapshot)', S.section);
    for (let c = 2; c <= 9; c++) sh.set(r, c, '', S.section);
    r++;
    sh.set(r, 1, 'Context signals are rule-based leads for site checks, not established causes.', S.sub); r++;
    const hc = ['Corridor', 'Peak snapshot', 'Latitude', 'Longitude', 'Road', 'Nearest junction', 'Land use', 'Land cover', 'Places', 'Context signals (derived leads)'];
    sh.row(r, hc, S.head); sh.height(r, 30); r++;
    for (const x of d.corridorContext) { sh.row(r, [x.corridor, x.peak, x.lat, x.lon, x.road, x.junction, x.landuse, x.landcover, x.places, x.signals], [S.val, S.val, S.num('0.000000'), S.num('0.000000'), S.val, S.val, S.val, S.val, S.val, S.val]); r++; }
  }
  return sh;
}

function studyAreaSheet(wb, S, d) {
  const ds = dataSheet(wb, S, d, 'vertices', { tab: ORANGE });
  const sh = ds.sheet, m = d.meta, sa = m.studyArea, b = sa.bbox, ce = m.captureExtent;
  // Boundary facts to the right of the vertex table.
  const c0 = 8;
  sh.width(c0, 28).width(c0 + 1, 24);
  const facts = [
    ['Boundary', `${sa.kind}${sa.legacy ? ' (v0.1 bounding box)' : ''}`], ['Coordinate system', 'WGS84 (EPSG:4326)'], ['Area (km²)', sa.areaKm2], ['Perimeter (km)', sa.perimeterKm],
    ['North', b.n], ['South', b.s], ['East', b.e], ['West', b.w], ['Centroid latitude', sa.centroid.lat], ['Centroid longitude', sa.centroid.lon],
    ['Vertices', sa.vertices], ['Analysis mask', sa.masked ? 'yes' : 'no'], ['Captured extent N', ce.bounds.n], ['Captured extent S', ce.bounds.s], ['Captured extent E', ce.bounds.e], ['Captured extent W', ce.bounds.w],
    ['Capture zoom / tiles', `${ce.zoom} / ${ce.tiles}`], ['Boundary hash', sa.hash],
  ];
  sh.set(4, c0, 'Study area', S.head); sh.set(4, c0 + 1, 'Value', S.head);
  facts.forEach(([k, v], i) => { sh.set(5 + i, c0, k, S.key); sh.set(5 + i, c0 + 1, typeof v === 'number' ? v : v, typeof v === 'number' ? S.num(Math.abs(v) < 400 && !Number.isInteger(v) ? '0.000000' : '0') : S.val); });
  return ds;
}

function dictionarySheet(wb, S, d) {
  const sh = wb.addSheet('Data Dictionary', { tabColor: INK2 });
  sh.set(1, 1, 'Data Dictionary', S.title).height(1, 24);
  sh.set(2, 1, 'Every column in this workbook, with its CSV name, unit (in the header) and data type.', S.sub);
  sh.row(4, ['Sheet', 'Column header', 'CSV column', 'Data type', 'Number format'], S.head);
  let r = 5;
  const keys = ['captures', 'hotspots', 'corridors', 'junctions', 'hourly', 'daily', 'peaks', 'vertices', 'roadSegments'];
  if (d.wards && d.wards.length) keys.push('wards', 'wardHourly');
  if (d.links && d.links.length) keys.push('links');
  for (const key of keys) {
    const t = T.TABLES[key];
    for (const c of t.cols) { sh.row(r++, [t.title, T.header(c, d.meta), c.csv, c.t, c.fmt || 'text'], S.text); }
  }
  for (const c of T.CONTEXT_COLS) sh.row(r++, ['Spatial Context and Land Use', c.h, c.csv, c.t || 'label', c.fmt || 'text'], S.text);
  sh.freeze(5, 1).autoFilter(4, 1, r - 1, 5).width(1, 30).width(2, 48).width(3, 28).width(4, 12).width(5, 14);
  return sh;
}

function buildWorkbook(d, opts = {}) {
  const wb = new Workbook({ title: `${d.meta.project.name} – Argus congestion report`, subject: 'Traffic congestion study', creator: 'Replicity Argus', keywords: 'traffic congestion GIS Argus', description: d.meta.filterText, created: new Date(d.meta.generatedAt), application: 'Replicity Argus' });
  const S = styles(wb);
  const kmLabel = d.meta.usesCongKm ? 'Congested length (km)' : 'Congestion index';
  summarySheet(wb, S, d);
  const caps = dataSheet(wb, S, d, 'captures', { freezeCols: 1 });
  if (opts.charts !== false) chart(caps, { type: 'line', title: d.meta.usesCongKm ? `Congested length by snapshot (${d.meta.severityLabel} or worse)` : 'Congestion index by snapshot', cat: 'label', series: [{ key: d.meta.usesCongKm ? 'congKm' : 'ci', name: kmLabel }], yTitle: d.meta.usesCongKm ? 'km' : 'CI', numFmt: d.meta.usesCongKm ? '0.0' : '0.00', cols: 12 });
  const hs = dataSheet(wb, S, d, 'hotspots', { tab: 'E5483B', freezeCols: 2 });
  if (opts.charts !== false) chart(hs, { type: 'bar', top: 15, title: 'Most frequent congestion hotspots', cat: 'label', series: [{ key: 'frequency', name: 'Share of snapshots', color: 'E5483B' }], numFmt: '0%' });
  const co = dataSheet(wb, S, d, 'corridors', { tab: 'F47230', freezeCols: 2 });
  if (opts.charts !== false) chart(co, { type: 'bar', top: 15, title: `Corridors by congestion-hours (${d.meta.severityLabel} or worse)`, cat: 'name', series: [{ key: 'kmh', name: 'Congestion (km·h)', color: '257DE0' }], numFmt: '0.0' });
  const ju = dataSheet(wb, S, d, 'junctions', { tab: '257DE0', freezeCols: 2 });
  const congested = d.junctions.filter(j => j.framesCongested > 0).length;
  if (opts.charts !== false && congested) chart(ju, { type: 'bar', top: Math.min(15, congested), title: 'Junctions most often next to congestion', cat: 'label', series: [{ key: 'framesCongested', name: 'Snapshots congested', color: '284766' }], numFmt: '0' });
  const ho = dataSheet(wb, S, d, 'hourly', { tab: '00B894' });
  if (opts.charts !== false) chart(ho, { type: d.hourly.length > 1 ? 'line' : 'column', title: 'Congestion by hour of day', cat: 'label', series: d.meta.usesCongKm ? [{ key: 'meanCongKm', name: 'Mean (km)', color: '257DE0' }, { key: 'maxCongKm', name: 'Maximum (km)', color: 'E5483B' }] : [{ key: 'meanCi', name: 'Mean CI', color: '257DE0' }], yTitle: d.meta.usesCongKm ? 'km' : 'CI', numFmt: '0.0' });
  const da = dataSheet(wb, S, d, 'daily', { tab: '00B894' });
  if (opts.charts !== false) chart(da, { type: 'column', title: 'Congestion by day', cat: 'date', series: d.meta.usesCongKm ? [{ key: 'meanCongKm', name: 'Mean (km)', color: '257DE0' }, { key: 'maxCongKm', name: 'Maximum (km)', color: 'E5483B' }] : [{ key: 'meanCi', name: 'Mean CI', color: '257DE0' }], yTitle: d.meta.usesCongKm ? 'km' : 'CI', numFmt: '0.0' });
  const pk = dataSheet(wb, S, d, 'peaks', { tab: '00B894' });
  if (opts.charts !== false) chart(pk, { type: 'column', title: 'Congestion by period', cat: 'period', series: d.meta.usesCongKm ? [{ key: 'meanCongKm', name: 'Mean (km)', color: '257DE0' }, { key: 'maxCongKm', name: 'Maximum (km)', color: 'E5483B' }] : [{ key: 'meanCi', name: 'Mean CI', color: '257DE0' }], yTitle: d.meta.usesCongKm ? 'km' : 'CI', numFmt: '0.0' });
  linkSheets(wb, S, d, opts);
  contextSheet(wb, S, d);
  studyAreaSheet(wb, S, d);
  dataSheet(wb, S, d, 'roadSegments', { tab: INK2, freezeCols: 2 });
  dictionarySheet(wb, S, d);
  return wb.toBuffer();
}

// Ward ranking, ward hourly profile and links (when the project has an OSM network and wards / snapshots).
function linkSheets(wb, S, d, opts = {}) {
  if (d.wards && d.wards.length) {
    const ws = dataSheet(wb, S, d, 'wards', { tab: '7B5EA7', freezeCols: 3 });
    const n = d.wards.filter(w => w.wci != null).length;
    if (opts.charts !== false && n) chart(ws, { type: 'bar', top: Math.min(15, n), title: 'Ward congestion index (0–100)', cat: 'name', series: [{ key: 'wci', name: 'WCI', color: '7B5EA7' }], numFmt: '0.0' });
    dataSheet(wb, S, d, 'wardHourly', { tab: '7B5EA7' });
  }
  if (d.links && d.links.length) dataSheet(wb, S, d, 'links', { tab: '284766', freezeCols: 2 });
}
// Workbook of the Wards / Links screens: method and settings, ward ranking, ward hourly profile, links, corrections.
function linkWorkbook(d, opts = {}) {
  const wb = new Workbook({ title: `${d.meta.project.name} – ward and link analysis`, subject: 'Ward and link congestion analysis', creator: 'Replicity Argus', description: d.meta.filterText, created: new Date(d.meta.generatedAt), application: 'Replicity Argus' });
  const S = styles(wb);
  const sh = wb.addSheet('Method and Settings', { tabColor: ORANGE, gridLines: false });
  sh.width(1, 38).width(2, 90);
  let r = 1;
  sh.set(r, 1, `${d.meta.project.name} — ward and link congestion analysis`, S.title).height(r++, 26);
  sh.set(r++, 1, `Generated ${d.meta.generatedAt} by Replicity Argus ${d.meta.appVersion || ''}. Selection: ${d.meta.filterText}.`, S.sub);
  r++;
  for (const [k, v] of d.meta.methodRows || []) { sh.set(r, 1, k, S.key); sh.set(r, 2, v, S.val); r++; }
  linkSheets(wb, S, d, opts);
  if (d.corrections && d.corrections.length) {
    const c = wb.addSheet('Link Corrections', { tabColor: INK2 });
    c.set(1, 1, 'Link Corrections (audit trail)', S.title).height(1, 24);
    c.set(2, 1, 'Every manual correction, in order. Entries are never removed; an undo is a new entry.', S.sub);
    c.row(4, ['#', 'Time (UTC)', 'Action', 'Links', 'Reason / note', 'By'], S.head);
    d.corrections.forEach((e, i) => c.row(5 + i, [e.seq, e.at, e.action, e.ids.join(' '), e.reason || '', e.by || ''], S.text));
    c.width(1, 6).width(2, 24).width(3, 12).width(4, 40).width(5, 60).width(6, 16).freeze(5, 1);
  }
  return wb.toBuffer();
}

module.exports = { buildWorkbook, linkWorkbook, SHEETS, styles };
