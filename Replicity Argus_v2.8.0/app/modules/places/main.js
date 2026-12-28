'use strict';
// Place search, and study boundaries from files.
const fs = require('fs');
const path = require('path');
const aoi = require('../../core/lib/aoi');
const geomops = require('../../core/lib/geomops');
const boundary = require('../../core/lib/boundary-import');
const geocode = require('./lib/geocode');

// An Argus project.json picked as a boundary: its wards (wards/wards.geojson next to it) or its study area.
function argusProjectBoundary(file, buf) {
  if (!/\.json$/i.test(file) || /\.geojson$/i.test(file)) return null;
  let pj;
  try { pj = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')); } catch { return null; }
  if (!pj || typeof pj !== 'object' || pj.type || !pj.schedule || !(pj.studyArea || pj.bbox)) return null;
  const wf = path.join(path.dirname(file), 'wards', 'wards.geojson');
  if (fs.existsSync(wf)) return Object.assign(boundary.importBoundary(fs.readFileSync(wf), wf), { format: 'Argus project (wards)' });
  const sa = aoi.studyAreaOf(pj);
  const fc = JSON.stringify({ type: 'Feature', properties: { name: pj.name ? `${pj.name} study area` : 'Study area' }, geometry: sa.geometry });
  return Object.assign(boundary.importBoundary(Buffer.from(fc), 'study.geojson'), { format: 'Argus project (study area)' });
}

function register(ctx) {
  const { handle, logger } = ctx, first = { provider: 'nominatim', url: '', autocomplete: false };
  ctx.setting('geocoder', {
    fallback: () => Object.assign({}, first), merge: (fb, saved) => Object.assign(fb, saved || {}),
    clean: (v, now) => {
      const g = Object.assign({}, now, v);
      if (g.provider === 'custom' && g.url && !/^https?:\/\//i.test(g.url)) throw new Error('The search server address must start with https:// or http://');
      return g;
    },
    apply: g => geocode.configure(g),
  });
  geocode.configure(ctx.settings().geocoder, ctx.userData());
  ctx.on('info', () => ({ geocoder: geocode.publicInfo() }));

  handle('geocode:search', (q, opts) => geocode.search(q, opts || {}));
  handle('geocode:info', () => geocode.publicInfo());
  handle('aoi:import', async (opts = {}) => {
    const file = (opts && opts.file) || await ctx.openTarget({ title: (opts && opts.title) || 'Import a study boundary or ward boundaries', env: 'ARGUS_OPEN_FILE', filters: [{ name: 'Boundaries (KML, KMZ, GeoJSON, Argus project.json)', extensions: ['kml', 'kmz', 'geojson', 'json'] }, { name: 'All files', extensions: ['*'] }] });
    if (!file) return null;
    if (fs.statSync(file).size > 64 * 1024 * 1024) throw new Error('The file is larger than 64 MB.');
    const buf = fs.readFileSync(file);
    const res = argusProjectBoundary(file, buf) || boundary.importBoundary(buf, file);
    logger.info(`Imported boundary ${path.basename(file)}: ${res.candidates.length} polygon(s), ${res.format}${res.skippedFeatures && res.skippedFeatures.length ? `, ${res.skippedFeatures.length} skipped` : ''}`);
    return Object.assign(res, { file: path.basename(file) });
  });
  handle('aoi:merge', candidates => boundary.merge(candidates));
  // Combined boundary of several polygons (adjacent wards dissolve into one outline).
  handle('aoi:dissolve', geoms => { const r = geomops.dissolve(geoms || []); return r && { geometry: r.geometry, method: r.method, reason: r.reason, parts: r.parts, holes: r.holes, areaKm2: r.areaM2 / 1e6 }; });
  handle('aoi:simplify', (geometry, maxVertices) => aoi.simplifyTo(aoi.orient(geometry), maxVertices || 400));
}
module.exports = { register };
