'use strict';
// GeoJSON (RFC 7946, WGS84) for the export dataset. Every feature carries `layer` and `data_type`;
// property names are the same snake_case names as the CSV columns. Output is one FeatureCollection with
// mixed geometry types (QGIS loads it as one sublayer per geometry type) or one file per layer
// (simplest for ArcGIS Pro "JSON To Features", which expects one geometry type per file).
const G = require('../../../core/lib/geojson');
const T = require('./tables');
const aoi = require('../../../core/lib/aoi');

const LAYERS = {
  study_area: 'Study area boundary', capture_extent: 'Captured map extent', filter_area: 'Export sub-area',
  road_segment: 'Road network segments (OSM ways)', corridor: 'Road corridors', recurring_stretch: 'Recurring congested stretches',
  congested_stretch: 'Congested stretches by snapshot', junction: 'Junctions', congestion_hotspot: 'Congestion hotspots', land_use: 'Land use (OSM)', place: 'Places (OSM)',
  ward: 'Wards with congestion metrics', link: 'Links with congestion metrics',
};
const DEFAULT_LAYERS = ['study_area', 'capture_extent', 'road_segment', 'corridor', 'recurring_stretch', 'junction', 'congestion_hotspot'];

// Times of day are written as 24-hour "HHMM" text (e.g. "1830"): GDAL (used by QGIS and ogr2ogr) types
// "18:30" as a Time field, which Shapefile cannot store, so conversions would fail. Dates stay YYYY-MM-DD
// (a Date field everywhere) and full local / UTC timestamps are kept in the *_local and *_utc fields.
const HHMM = /^(\d{2}):(\d{2})$/;
function gisValue(v) {
  if (typeof v !== 'string') return v;
  if (HHMM.test(v)) return v.replace(HHMM, '$1$2');
  if (/\d{2}:\d{2}–\d{2}:\d{2}/.test(v)) return v.replace(/(\d{2}):(\d{2})/g, '$1$2');
  return v;
}
function propsFrom(tableKey, row, meta, extra) {
  const t = T.TABLES[tableKey];
  const p = {};
  for (const c of t.cols) {
    let v = T.value(c, row, meta);
    if (typeof v === 'number' && c.fmt === '0.000000') v = +v.toFixed(6);
    p[c.csv] = v === undefined ? null : gisValue(v);
  }
  return Object.assign(p, extra);
}
// One geometry type per layer: when a layer mixes single and multi parts, promote all to Multi*.
function uniformGeometry(feats) {
  const types = new Set(feats.map(f => f.geometry.type));
  if (types.size < 2) return feats;
  for (const f of feats) {
    const g = f.geometry;
    if (g.type === 'LineString') f.geometry = { type: 'MultiLineString', coordinates: [g.coordinates] };
    else if (g.type === 'Polygon') f.geometry = { type: 'MultiPolygon', coordinates: [g.coordinates] };
    else if (g.type === 'Point') f.geometry = { type: 'MultiPoint', coordinates: [g.coordinates] };
  }
  return feats;
}
const lines = arr => G.linesGeometry(arr || []);

function features(d, layers) {
  const want = new Set(layers && layers.length ? layers : DEFAULT_LAYERS);
  const m = d.meta, out = {};
  const add = (layer, f) => { if (f && f.geometry) (out[layer] = out[layer] || []).push(f); };
  const sim = m.simulated;
  const obsType = sim ? 'Simulated' : 'Derived';
  if (want.has('study_area')) add('study_area', G.feature(aoi.orient(d.studyArea.geometry), { layer: 'study_area', data_type: 'Setting', name: m.project.name, boundary: m.studyArea.kind, area_km2: m.studyArea.areaKm2, perimeter_km: m.studyArea.perimeterKm, masked: m.studyArea.masked, legacy_bbox: m.studyArea.legacy, source: m.studyArea.source, boundary_hash: m.studyArea.hash }));
  if (want.has('capture_extent')) add('capture_extent', G.feature(aoi.orient(d.captureExtentGeometry), { layer: 'capture_extent', data_type: 'Setting', zoom: m.captureExtent.zoom, tiles: m.captureExtent.tiles, width_px: m.captureExtent.widthPx, height_px: m.captureExtent.heightPx }));
  if (d.filterArea && (want.has('filter_area') || want.has('study_area'))) add('filter_area', G.feature(aoi.orient(d.filterArea), { layer: 'filter_area', data_type: 'Setting', name: m.filters.area.label, area_km2: m.filters.area.areaKm2 }));
  if (want.has('ward') && d.wardFeatures) {
    const byId = new Map((d.wards || []).map(w => [w.ward_id, w]));
    for (const f of d.wardFeatures) { const w = byId.get(f.id); if (w) add('ward', G.feature(aoi.orient(f.geometry), propsFrom('wards', w, m, { layer: 'ward', data_type: obsType })), `ward/${f.id}`); }
  }
  if (want.has('link') && d.linkGeometry) {
    const byId = new Map((d.links || []).map(l => [l.id, l]));
    for (const g of d.linkGeometry) {
      const l = byId.get(g.id);
      if (!l) continue;
      const coords = [];
      for (let i = 0; i < g.g.length; i += 2) coords.push([g.g[i + 1], g.g[i]]);
      add('link', G.feature({ type: 'LineString', coordinates: coords }, propsFrom('links', l, m, { layer: 'link', data_type: l.valid ? obsType : 'Observed' }), `link/${l.id}`));
    }
  }
  if (want.has('road_segment')) for (const r of d.roadSegments) add('road_segment', G.feature(lines(r.lines), propsFrom('roadSegments', r, m, { layer: 'road_segment', data_type: r.framesCongested ? obsType : 'Observed' }), `way/${r.osmWayId}`));
  if (want.has('corridor')) for (const c of d.corridors) if (c.lines && c.lines.length) add('corridor', G.feature(lines(c.lines), propsFrom('corridors', c, m, { layer: 'corridor', data_type: obsType })));
  if (want.has('recurring_stretch')) for (const s of d.recurring) add('recurring_stretch', G.feature(lines([s.geometry]), propsFrom('recurring', s, m, { layer: 'recurring_stretch', data_type: obsType })));
  if (want.has('congested_stretch')) for (const s of d.stretches) add('congested_stretch', G.feature(lines([s.geometry]), propsFrom('stretches', s, m, { layer: 'congested_stretch', data_type: obsType })));
  if (want.has('junction')) for (const j of d.junctions) add('junction', G.feature(G.point(j.lat, j.lon), propsFrom('junctions', j, m, { layer: 'junction', data_type: j.framesCongested ? obsType : 'Derived' }), j.id != null ? `junction/${j.id}` : undefined));
  if (want.has('congestion_hotspot')) for (const h of d.hotspots) add('congestion_hotspot', G.feature(G.point(h.lat, h.lon), propsFrom('hotspots', h, m, { layer: 'congestion_hotspot', data_type: obsType })));
  if (want.has('land_use')) for (const l of d.landuse) add('land_use', G.feature(G.polygonFromLatLonRings(l.rings), { layer: 'land_use', data_type: 'Observed', class: l.cls, osm_tag: l.tag, name: l.name, area_m2: l.area }));
  if (want.has('place')) for (const p of d.places) add('place', G.feature(G.point(p.lat, p.lon), { layer: 'place', data_type: 'Observed', category: p.cat, type: p.sub, name: p.name }));
  for (const k of Object.keys(out)) uniformGeometry(out[k]);
  return out;
}
function metadata(d) {
  const m = d.meta;
  return {
    application: `${m.app} ${m.version}`, generated: m.generatedAt, project: m.project.name, city: m.project.city, filters: m.filterText,
    coordinate_system: 'WGS84 (EPSG:4326), longitude/latitude, RFC 7946',
    time_format: 'Dates YYYY-MM-DD; times of day as 24-hour local HHMM text (e.g. "1830"); *_local and *_utc fields hold full ISO 8601 timestamps',
    study_area_km2: m.studyArea.areaKm2, snapshots: m.frames, days: m.days,
    first_snapshot: m.firstFrame, last_snapshot: m.lastFrame, simulated: m.simulated, sources: m.sources, units: m.units,
    data_types: Object.fromEntries(m.dataTypes.map(x => [x.type, x.meaning])), notes: m.notes,
  };
}
// mode 'single' -> { 'name.geojson': text }; 'split' -> one file per layer.
function build(d, opts = {}) {
  const byLayer = features(d, opts.layers);
  const meta = metadata(d);
  const files = {};
  const base = opts.baseName || 'argus';
  if (opts.mode === 'split') {
    for (const [layer, feats] of Object.entries(byLayer)) {
      if (!feats.length) continue;
      files[`${base}_${layer}.geojson`] = JSON.stringify(G.collection(feats, { name: `${base}_${layer}`, title: LAYERS[layer] || layer, argus: meta }));
    }
  } else {
    const all = [].concat(...Object.values(byLayer));
    files[`${base}.geojson`] = JSON.stringify(G.collection(all, { name: base, argus: meta }));
  }
  const counts = Object.fromEntries(Object.entries(byLayer).map(([k, v]) => [k, v.length]));
  return { files, counts };
}

module.exports = { build, LAYERS, DEFAULT_LAYERS };
