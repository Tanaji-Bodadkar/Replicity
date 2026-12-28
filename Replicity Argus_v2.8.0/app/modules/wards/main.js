'use strict';
// Ward boundaries of a project: import, history, and their combined outline as the study area.
const P = require('../../core/lib/projects');
const wards = require('./lib/wards');

const areaOf = (combined, source, n) => ({ kind: 'imported', geometry: combined.geometry, source: `imported: ${source.file || 'boundary file'}`, name: `${n} wards`, mask: true });
const imported = (cands, source, b) => `Imported ${cands.length} wards from ${source.file || 'a boundary file'} (${b.meta.totalKm2} km²; combined boundary: ${b.combined ? b.combined.method : 'none'}).`;

function register(ctx) {
  const { handle, logger } = ctx;
  ctx.on('scope', id => ({ wards: wards.load(id) }));   // the analyses count per ward
  handle('wards:get', id => { const w = wards.load(id); return w ? { meta: w.meta, features: w.features } : null; });
  handle('wards:summary', id => wards.summary(id));
  handle('wards:history', id => wards.history(id));
  // Save imported wards for a project; with setStudyArea the study area becomes their combined boundary.
  handle('wards:save', (id, cands, source, opts) => {
    source = source || {}; opts = opts || {};
    const p = P.need(id);
    if (!Array.isArray(cands) || cands.length < 2) throw new Error('Import at least two polygons as wards.');
    const b = wards.save(id, cands, source);
    P.log(id, imported(cands, source, b));
    if (opts.setStudyArea && b.combined) {
      p.studyArea = ctx.checkStudyArea(areaOf(b.combined, source, cands.length));
      P.save(p);
      const cap = ctx.optional('captures');
      if (cap && cap.activeIn(id).some(j => j.source === 'tiles')) logger.info('Study area changed while capturing: the next snapshot uses the new boundary.');
      ctx.tell('area-changed', id, 'ward boundaries imported');
    }
    return { project: P.load(id), summary: wards.summary(id) };
  });
  // Turns the separate parts of a merged study area into wards ("Part 1…n").
  handle('wards:fromParts', id => {
    const parts = wards.partsOf(P.need(id));
    if (parts.length < 2) throw new Error('The study area has only one part.');
    wards.save(id, parts, { file: 'study area parts', format: 'study area' });
    P.log(id, `Created ${parts.length} wards from the parts of the study area.`);
    return wards.summary(id);
  });
  return {
    load: id => wards.load(id),
    // A new project with wards (core/main/projects.js): their outline becomes its study area; stored once the project exists.
    newProject(spec) {
      const cands = Array.isArray(spec.wards) && spec.wards.length >= 2 ? spec.wards : null, source = spec.wardSource || {};
      delete spec.wards; delete spec.wardSource;
      if (!cands) return null;
      const built = wards.build(cands, source);
      if (!built.combined) throw new Error('The imported wards have no usable polygon.');
      spec.studyArea = areaOf(built.combined, source, cands.length);
      return { store: p => { wards.save(p.id, cands, source); P.log(p.id, imported(cands, source, built)); } };
    },
  };
}
module.exports = { register };
