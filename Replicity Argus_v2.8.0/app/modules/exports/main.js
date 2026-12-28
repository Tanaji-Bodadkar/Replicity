'use strict';
// Exports of a project: Excel, CSV, GeoJSON, boundary and the whole project as an archive. One dataset feeds every format.
const fs = require('fs');
const path = require('path');
const P = require('../../core/lib/projects');
const dataset = require('./lib/dataset');
const linkexport = require('./lib/linkexport');
const ex = require('./lib');

function register(ctx) {
  const { handle, send, logger } = ctx;
  // Parts of an export that come from other modules. One that is not working is named in the notes of the export.
  const hooks = id => ({
    linkAnalysis(f, o) {
      const nf = dataset.normFilters(Object.assign({}, f, { area: null })), classes = Array.isArray(f.classes) && f.classes.length ? f.classes : null;
      return ctx.service('links').analysisFor(id, { dates: nf.dates, dateFrom: nf.dateFrom, dateTo: nf.dateTo, from: nf.timeFrom, to: nf.timeTo, dows: nf.dows || [], classes }, o);
    },
    travelTimes: { selection: f => ctx.service('traveltimes').selection(id, f), files: (f, dir) => ctx.service('traveltimes').files(id, f, dir) },
  });
  handle('export:preview', (id, filters) => ex.preview(id, filters));
  handle('export:run', async (id, spec) => {
    const o = spec.options || {};
    const name = ex.suggestName(id, spec.format, o);
    const isFolder = (spec.format === 'csv' && ((o.datasets || []).length !== 1)) || (spec.format === 'geojson' && o.mode === 'split') || (spec.format === 'project' && o.container === 'folder');
    const ext = { xlsx: ['Excel workbook', 'xlsx'], geojson: ['GeoJSON', 'geojson'], csv: ['CSV', 'csv'], project: ['ZIP archive', 'zip'] }[spec.format];
    const bext = { geojson: ['GeoJSON', 'geojson'], kml: ['KML', 'kml'], csv: ['CSV', 'csv'], wkt: ['WKT text', 'txt'] }[o.boundaryFormat || 'geojson'];
    const filters = spec.format === 'boundary' ? [{ name: bext[0], extensions: [bext[1]] }] : ext ? [{ name: ext[0], extensions: [ext[1]] }] : undefined;
    const target = await ctx.saveTarget(name, filters, isFolder);
    if (!target) return null;
    if (isFolder) {
      if (fs.existsSync(target) && fs.readdirSync(target).length) throw new Error(`The folder ${path.basename(target)} already exists and is not empty.`);
      fs.mkdirSync(target, { recursive: true });
    }
    const token = 'x' + Date.now();
    const t0 = Date.now();
    const res = await ex.run(id, spec, target, (message, done, total) => send('export:progress', { token, projectId: id, message, done, total }), hooks(id));
    logger.info(`Export ${spec.format} for ${id}: ${res.files.length} file(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    P.log(id, `Exported ${spec.format.toUpperCase()}: ${isFolder ? target : path.basename(target)}`);
    return Object.assign(res, { target, folder: isFolder });
  });
  // For the exports of single screens. metaFor(id, q): title, filters and notes; linkFile: a table or layer of wards or links.
  return {
    metaFor: (id, q) => dataset.metaOnly(id, { dates: q && q.dates, dateFrom: q && q.dateFrom, dateTo: q && q.dateTo, timeFrom: q && q.from, timeTo: q && q.to }),
    attachLinks: ex.attachLinks, linkFile: linkexport.build,
  };
}
module.exports = { register };
