'use strict';
// Export runner: writes CSV, XLSX, GeoJSON, study boundary and complete-project packages to disk.
// Dialogs live in main.js; this module receives the chosen target (file or folder) and reports progress.
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../../../core/lib/projects');
const aoi = require('../../../core/lib/aoi');
const { toCsv } = require('../../../core/lib/csv');
const { ZipWriter } = require('../../../core/lib/zip');
const dataset = require('./dataset');
const csvReport = require('./csv-report');
const xlsxReport = require('./xlsx-report');
const geoReport = require('./geojson-report');
const soft = require('../../../core/lib/soft');
// Travel times take part when their module works (hooks.travelTimes); without it only their parts are missing.
const TR = soft(() => require('../../traveltimes/lib/ttreport'), null);
const ST = soft(() => require('../../traveltimes/lib/ttstore'), { days: () => [] });

function stamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
function baseName(project) { return `${P.slug(project.name || project.id)}_argus`; }
function suggestName(projectId, format, opts = {}) {
  const p = P.load(projectId);
  const b = `${baseName(p)}_${stamp()}`;
  switch (format) {
    case 'xlsx': return `${b}.xlsx`;
    case 'geojson': return opts.mode === 'split' ? `${b}_geojson` : `${b}.geojson`;
    case 'csv': return (opts.datasets || []).length === 1 ? `${b}_${csvReport.fileName(opts.datasets[0])}` : `${b}_csv`;
    case 'boundary': return `${P.slug(p.name)}_study_area.${{ geojson: 'geojson', kml: 'kml', csv: 'csv', wkt: 'wkt.txt' }[opts.boundaryFormat || 'geojson']}`;
    case 'project': return opts.container === 'folder' ? `${b}_project` : `${b}_project.zip`;
    default: return b;
  }
}

// Study boundary files.
function boundaryFiles(project, fmt) {
  const sa = aoi.studyAreaOf(project);
  const g = aoi.orient(sa.geometry);
  const d = aoi.describe(g);
  const name = `${project.name} study area`;
  const desc = `${d.areaM2 / 1e6 >= 1 ? (d.areaM2 / 1e6).toFixed(3) : (d.areaM2 / 1e6).toFixed(4)} km², ${sa.kind}, Replicity Argus ${P.APP_VERSION}`;
  switch (fmt) {
    case 'kml': return aoi.toKml(g, name, desc);
    case 'wkt': return `# ${name} — ${desc}\n# WGS84 (EPSG:4326), longitude latitude\n${aoi.toWkt(g)}\n`;
    case 'csv': {
      const rows = [];
      aoi.polygonsOf(g).forEach((poly, pi) => poly.forEach((ring, ri) => aoi.openRing(ring).forEach((pt, vi) => rows.push([pi + 1, ri === 0 ? 'exterior' : `hole ${ri}`, vi + 1, +pt[1].toFixed(6), +pt[0].toFixed(6)]))));
      return toCsv(['polygon', 'ring', 'vertex', 'latitude', 'longitude'], rows);
    }
    default: return JSON.stringify({ type: 'FeatureCollection', name: `${P.slug(project.name)}_study_area`, features: [{ type: 'Feature', properties: { name, boundary: sa.kind, area_km2: +(d.areaM2 / 1e6).toFixed(4), perimeter_km: +(d.perimeterM / 1000).toFixed(3), north: d.bbox.n, south: d.bbox.s, east: d.bbox.e, west: d.bbox.w, masked: sa.mask, source: sa.source, generated_by: `Replicity Argus ${P.APP_VERSION}` }, geometry: g }] }, null, 1);
  }
}

const README = (d, inc) => `Replicity | Argus — exported project data
==========================================

Project:   ${d.meta.project.name}${d.meta.project.city ? ` (${d.meta.project.city})` : ''}
Generated: ${d.meta.generatedLocal} by Argus ${d.meta.version}
Filters:   ${d.meta.filterText}
Snapshots: ${d.meta.frames} over ${d.meta.days} day(s), ${d.meta.firstFrame || '–'} to ${d.meta.lastFrame || '–'}
${d.meta.simulated ? '\n*** THIS PROJECT CONTAINS SIMULATED TEST SNAPSHOTS. DO NOT USE FOR PLANNING. ***\n' : ''}
Contents
--------
report.xlsx              Excel report: summary, capture history, hotspots, corridors, junctions,
                         hourly / daily / peak-period distributions, spatial context, study area.
geojson/                 GIS layers (WGS84, EPSG:4326, RFC 7946): one file per layer and one combined file.
csv/                     The same tables as CSV (UTF-8 with byte-order mark, comma separated).${inc.travel ? '\ntraveltimes/             Travel times from Mapbox: every reading, results per subpath and by time of day, routes\n                         (GeoJSON); columns.csv explains every column, metadata.json the selection.' : ''}
study_area.geojson/.kml  The study boundary.
metadata.json            Filters, units, data sources and data-type definitions.
project.json             The Argus project settings (open the full project folder in Argus to continue).
capture.log              Capture log.${inc.context ? '\ncontext/                 OSM network and ESA WorldCover land cover used for context (see licences).' : ''}${inc.raw ? '\nproject/                 The complete Argus project folder, including raw snapshot images.' : ''}

Data types
----------
${d.meta.dataTypes.map(x => `${x.type.padEnd(10)} ${x.meaning}`).join('\n')}

Units
-----
${Object.entries(d.meta.units).map(([k, v]) => `${k.padEnd(16)} ${v}`).join('\n')}

Sources and licences
--------------------
${d.meta.sources.map(s => '- ' + s).join('\n')}

Notes
-----
${d.meta.notes.map(s => '- ' + s).join('\n')}
`;

// spec: { format, filters, options }. target: file path, or folder for multi-file outputs.
// hooks.linkAnalysis(filters) -> ward / link analysis (analytics worker) or null; adds the Ward Congestion,
// Ward Hourly Profile and Links tables to every format.
async function run(projectId, spec, target, onProgress, hooks = {}) {
  const prog = onProgress || (() => {});
  const project = P.need(projectId);
  const o = spec.options || {};
  const written = [];
  const write = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); written.push(file); };
  if (spec.format === 'boundary') {
    write(target, boundaryFiles(project, o.boundaryFormat || 'geojson'));
    return { files: written };
  }
  const temporal = spec.format === 'project' || (spec.format === 'geojson' && (o.layers || []).includes('congested_stretch')) || (spec.format === 'csv' && (o.datasets || []).includes('stretches'));
  const layers = { landuse: spec.format === 'project' ? o.includeContext !== false : (o.layers || []).includes('land_use'), places: spec.format === 'project' ? o.includeContext !== false : (o.layers || []).includes('place') };
  prog('Building the dataset…');
  const d = dataset.build(projectId, spec.filters || {}, { temporal, layers, onProgress: (msg, a, b) => prog(msg, a, b) });
  const wantsLinks = spec.format === 'xlsx' || spec.format === 'project' || (spec.format === 'csv' && (o.datasets || []).some(k => /^(wards|wardHourly|links)$/.test(k))) ||
    (spec.format === 'geojson' && (o.layers || []).some(k => k === 'ward' || k === 'link'));
  if (wantsLinks && hooks.linkAnalysis) {
    prog('Computing ward and link metrics…');
    try {
      const la = await hooks.linkAnalysis(spec.filters || {}, { geometry: spec.format === 'geojson' || spec.format === 'project' });
      if (la && !la.none) attachLinks(d, la);
    } catch (e) { d.meta.notes.push(`Ward and link metrics could not be computed: ${e.message}`); }
  }
  // Travel times from Mapbox: in the workbook and in the package. Dates, times of day and weekdays apply to them; severity
  // and area belong to the traffic map.
  const wantsTravel = (spec.format === 'xlsx' || spec.format === 'project') && hooks.travelTimes && TR;
  if (wantsTravel) {
    prog('Analysing the travel times…');
    try { d.travelTimes = await hooks.travelTimes.selection(spec.filters || {}); } catch (e) { d.meta.notes.push(`The travel times could not be analysed and are missing in the workbook: ${e.message}`); }
  }
  if (d.travelTimes) {
    d.meta.slowPct = d.travelTimes.meta.settings.slowPct;
    d.meta.sources.push(TR.source(d.travelTimes));
    d.meta.dataTypes.push(...TR.dataTypes(d.travelTimes));
    d.meta.notes.push('Travel times and speeds come from Mapbox readings, not from the colours of the traffic map. The filters for severity and area do not apply to them.', ...TR.limits(d.travelTimes));
  } else if (ST.days(P.dir(projectId)).length) d.meta.notes.push(wantsTravel ? 'This project has travel times, but none in this selection.' : 'The travel times of this project have their own export (Export, Travel times).');
  const bom = o.bom !== false;
  if (spec.format === 'csv') {
    const keys = o.datasets && o.datasets.length ? o.datasets : ['corridors'];
    if (keys.length === 1 && !o.folder) write(target, csvReport.tableCsv(d, keys[0], { bom }));
    else for (const k of keys) write(path.join(target, csvReport.fileName(k)), csvReport.tableCsv(d, k, { bom }));
  } else if (spec.format === 'xlsx') {
    prog('Writing the Excel workbook…');
    write(target, xlsxReport.buildWorkbook(d, { charts: o.charts !== false }));
  } else if (spec.format === 'geojson') {
    prog('Writing GeoJSON…');
    const r = geoReport.build(d, { layers: o.layers, mode: o.mode, baseName: o.mode === 'split' ? baseName(project) : path.basename(target).replace(/\.geojson$/i, '') });
    if (o.mode === 'split') for (const [n, txt] of Object.entries(r.files)) write(path.join(target, n), txt);
    else write(target, Object.values(r.files)[0] || JSON.stringify({ type: 'FeatureCollection', features: [] }));
    return { files: written, counts: r.counts, summary: summarize(d) };
  } else if (spec.format === 'project') {
    prog('Packaging the project…');
    const folder = o.container === 'folder';
    const files = {};
    files['README.txt'] = README(d, { context: o.includeContext !== false, raw: !!o.includeRaw, travel: !!d.travelTimes });
    files['metadata.json'] = JSON.stringify(d.meta, null, 1);
    files['project.json'] = JSON.stringify(project, null, 1);
    files['study_area.geojson'] = boundaryFiles(project, 'geojson');
    files['study_area.kml'] = boundaryFiles(project, 'kml');
    prog('Writing the Excel workbook…');
    files['report.xlsx'] = xlsxReport.buildWorkbook(d, { charts: true });
    prog('Writing GeoJSON and CSV…');
    const all = geoReport.build(d, { layers: Object.keys(geoReport.LAYERS), mode: 'single', baseName: `${baseName(project)}_all_layers` });
    for (const [n, t] of Object.entries(all.files)) files[`geojson/${n}`] = t;
    const split = geoReport.build(d, { layers: Object.keys(geoReport.LAYERS), mode: 'split', baseName: baseName(project) });
    for (const [n, t] of Object.entries(split.files)) files[`geojson/${n}`] = t;
    for (const k of Object.keys(csvReport.DATASETS)) files[`csv/${csvReport.fileName(k)}`] = csvReport.tableCsv(d, k, { bom });
    const pdir = P.dir(projectId);
    const extra = [['capture.log', path.join(pdir, 'capture.log')]];
    if (o.includeContext !== false) for (const n of ['network.json', 'landcover.json', 'landcover.png']) extra.push([`context/${n}`, path.join(pdir, 'context', n)]);
    const tmp = d.travelTimes ? fs.mkdtempSync(path.join(os.tmpdir(), 'argus-traveltimes-')) : null;
    try {
      if (tmp) {
        prog('Writing the travel times…');
        for (const n of (await hooks.travelTimes.files(spec.filters || {}, tmp)) || []) extra.push([`traveltimes/${n}`, path.join(tmp, n)]);
      }
      written.push(...(folder ? packFolder : packZip)(target, files, extra, o.includeRaw ? pdir : null, prog));
    } finally { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }
  } else throw new Error('Unknown export format ' + spec.format);
  prog('Done.');
  return { files: written, summary: summarize(d) };
}
// The package as a folder or as one ZIP archive. files: { name: content }, extra: [name, file on disk], pdir: the project
// folder when all of it is wanted. Returns the paths written.
function packFolder(target, files, extra, pdir, prog) {
  const out = [];
  const place = n => { const f = path.join(target, n); fs.mkdirSync(path.dirname(f), { recursive: true }); out.push(f); return f; };
  for (const [n, data] of Object.entries(files)) fs.writeFileSync(place(n), data);
  for (const [n, src] of extra) if (fs.existsSync(src)) fs.copyFileSync(src, place(n));
  if (pdir) {
    prog('Copying the project folder…');
    fs.cpSync(pdir, place('project'), { recursive: true, filter: s => !SKIP.test(path.basename(s)) && !['cache', '.importing'].includes(path.relative(pdir, s)) });
  }
  return out;
}
function packZip(target, files, extra, pdir, prog) {
  const z = new ZipWriter(target);
  try {
    for (const [n, data] of Object.entries(files)) z.add(n, data);
    for (const [n, src] of extra) if (fs.existsSync(src)) z.addFile(n, src);
    if (pdir) {
      // Complete archive: the whole project folder under project/ (ZIP64 when it passes 4 GiB), so the
      // project can be imported on another computer with its snapshots.
      const all = projectFiles(pdir);
      all.forEach((rel, i) => {
        z.addFile('project/' + rel, path.join(pdir, rel), { compress: !/\.(png|jpe?g|gz|zip|kmz|mp4|xlsx)$|(^|\/)view(\.bin$|\/)/i.test(rel) });
        if (i % 40 === 0) prog(`Adding the project folder… ${i + 1} / ${all.length} files`, i + 1, all.length);
      });
    }
    z.finish();
  } catch (e) { try { fs.unlinkSync(target); } catch { /* ignore */ } throw e; }
  return [target];
}
// Ward and link analysis rows on the dataset (see tables.js wards / wardHourly / links).
function attachLinks(d, la) {
  d.wards = la.wards.slice().sort((a, b) => (a.rank == null) - (b.rank == null) || (a.rank || 0) - (b.rank || 0));
  d.links = la.links.slice().sort((a, b) => (b.ranked - a.ranked) || ((b.freq || 0) - (a.freq || 0)) || b.length - a.length);
  d.wardFeatures = la.wardFeatures || null;
  d.linkGeometry = la.geometry || null;
  d.corrections = la.corrections || [];
  d.meta.linkSettings = la.settings;
  d.meta.linkTotals = la.totals;
  d.meta.methodRows = methodRows(la);
  d.meta.notes.push(`Ward and link metrics: ${la.totals.used} snapshots with road observations${la.totals.missingObs + la.totals.staleObs ? ` (${la.totals.missingObs + la.totals.staleObs} not prepared for link analysis and left out)` : ''}; missing traffic colour is never counted as free flow.`);
}
function methodRows(la) {
  const s = la.settings, t = la.totals, pc = v => `${Math.round(v * 100)}%`;
  return [
    ['Snapshots', `${t.snapshots} selected; ${t.used} with road observations; ${t.missingObs} without observation file; ${t.staleObs} matched to an older network.`],
    ['Observation', 'Each 20 m bin of an OpenStreetMap road is observed when the traffic map coloured it (free flow, slow, heavy, severe). Uncoloured bins are missing data, never free flow.'],
    ['Link', 'Road section between junctions (three or more road ends), dead ends or attribute changes, from OSM node IDs; grade-separated crossings are not junctions. Stable IDs LK000001… across network refreshes.'],
    ['Valid link observation', `At least ${pc(s.linkMinCoverage)} of the link length (inside the study area) observed.`],
    ['Congested link observation', `At least ${pc(s.linkCongShare)} of the observed length slow or worse.`],
    ['Link frequency', 'Congested valid observations / valid observations. Links with fewer than ' + s.minValidObs + ' valid observations are listed but not ranked.'],
    ['Ward analysed length', 'Road length in the ward observed at least once in the selection.'],
    ['Valid ward snapshot', `Observed length ≥ ${pc(s.wardMinCoverage)} of the analysed length; other ward snapshots are left out, not counted as uncongested.`],
    ['Ward congestion index (WCI)', `100 × Σ weight × length / Σ length over observed bins of valid ward snapshots; weights free ${s.weights[1]}, slow ${s.weights[2]}, heavy ${s.weights[3]}, severe ${s.weights[4]}${s.roadWeights ? '; road classes weighted ' + JSON.stringify(s.roadWeights) : ''}.`],
    ['Ward congestion frequency', `Share of valid ward snapshots with at least ${pc(s.wardCongShare)} of the observed length congested.`],
    ['Not inferred', 'No speeds, volumes, travel times, vehicle counts or OD matrices are derived from map colours.'],
  ];
}
// Files of a project folder for a complete archive (temporary files, the locks of running captures and caches are left out).
const SKIP = /\.(partial|tmp|lock)$/;
function projectFiles(pdir) {
  const out = [];
  const walk = rel => {
    for (const d of fs.readdirSync(path.join(pdir, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + d.name : d.name;
      if (SKIP.test(d.name) || r === 'cache' || r === '.importing') continue;
      if (d.isDirectory()) walk(r); else if (d.isFile()) out.push(r);
    }
  };
  walk('');
  return out.sort();
}
function summarize(d) {
  return { frames: d.meta.frames, days: d.meta.days, corridors: d.corridors.length, junctions: d.junctions.length, hotspots: d.hotspots.length, roadSegments: d.roadSegments.length, simulated: d.meta.simulated, filterText: d.meta.filterText };
}
// Quick counts for the export dialog: filters only, no dataset build, no files written.
function preview(projectId, filters) {
  const f = dataset.normFilters(filters || {});
  const list = dataset.selectFrames(projectId, f);
  const fmt = x => x && `${x.date} ${x.hhmm.slice(0, 2)}:${x.hhmm.slice(2)}`;
  return { frames: list.length, days: new Set(list.map(x => x.date)).size, first: fmt(list[0]), last: fmt(list[list.length - 1]), filterText: dataset.describeFilters(f), simulated: list.some(x => x.simulated), matched: list.filter(x => x.links).length };
}

module.exports = { run, attachLinks, methodRows, preview, suggestName, boundaryFiles, DATASETS: csvReport.DATASETS, LAYERS: geoReport.LAYERS, DEFAULT_LAYERS: geoReport.DEFAULT_LAYERS };
