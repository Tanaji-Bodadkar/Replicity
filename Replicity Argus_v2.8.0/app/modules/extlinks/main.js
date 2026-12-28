'use strict';
// External link sets (a city GIS layer, a model network…) and their crosswalk to the Argus links.
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../../core/lib/projects');
const LINKS = require('../links/lib/links');
const EX = require('./lib/extlinks');

const today = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD on the computer's clock, for file names

function register(ctx) {
  const { handle, analytics } = ctx;
  const extPending = new Map();   // token -> { id, parsed, file }: a chosen file waiting for the user's confirmation
  async function extEnsure(id, setId) {
    const a = ctx.scope(id);
    if (!a) throw new Error('External links are matched to Argus links, which need the OpenStreetMap road network first.');
    const src = EX.readSource(a.pdir, setId);
    if (!src) throw new Error('Unknown link set');
    let m = EX.readMatches(a.pdir, setId);
    const sum = await analytics.call('links/summary', a);
    if (sum && EX.needsMatch(m, sum.generation)) {   // first match, or the Argus network changed since
      const r = await analytics.call('extlinks/extMatch', Object.assign({}, a, { setId, tol: src.tolerance }));
      m = EX.storeAuto(a.pdir, setId, r.auto, { generation: r.generation, net: r.net, tolerance: src.tolerance });
      P.log(id, `External links ${src.label} (${setId}) matched to Argus links of network generation ${r.generation} (${r.ms} ms).`);
    }
    return { a, src, m };
  }
  handle('extlinks:pick', async (id, opts) => {
    const file = (opts && opts.file) || await ctx.openTarget({ title: 'Import external links (lines)', env: 'ARGUS_OPEN_FILE', filters: [{ name: 'Link networks (GeoJSON, KML, KMZ)', extensions: ['geojson', 'json', 'kml', 'kmz'] }, { name: 'All files', extensions: ['*'] }] });
    if (!file) return null;
    const parsed = EX.parse(fs.readFileSync(file), file);
    const p = P.load(id);
    const token = require('crypto').randomBytes(8).toString('hex');
    extPending.clear();
    extPending.set(token, { id, parsed, file });
    return {
      token, file: path.basename(file), format: parsed.format, features: parsed.features.length, lengthKm: parsed.lengthKm, keys: parsed.keys,
      idFields: parsed.idFields, nameFields: parsed.nameFields, idDefault: parsed.idDefault, nameDefault: parsed.nameDefault, skipped: parsed.skipped, warnings: parsed.warnings,
      inBbox: p && p.bbox ? +EX.shareInBbox(parsed.features, p.bbox).toFixed(3) : null, sample: parsed.features.slice(0, 3).map(f => f.props),
    };
  });
  handle('extlinks:import', async (id, token, opts) => {
    const pend = extPending.get(token);
    if (!pend || pend.id !== id) throw new Error('Choose the file again');
    const pdir = P.dir(id);
    const src = EX.save(pdir, pend.parsed, opts || {}, { fileName: pend.file, by: os.userInfo().username, app: P.APP_VERSION });
    extPending.delete(token);
    P.log(id, `Imported external links ${src.label} (${src.id}) from ${src.file}: ${src.features} lines, ${src.lengthKm} km. Source and permission: ${src.source}`);
    const { m } = await extEnsure(id, src.id);
    return { set: src, counts: EX.counts(EX.effective(m, EX.readFeatures(pdir, src.id))) };
  });
  handle('extlinks:list', id => {
    const pdir = P.dir(id);
    const reg = LINKS.readRegistry(pdir);
    return EX.setIds(pdir).map(setId => {
      const src = EX.readSource(pdir, setId), m = EX.readMatches(pdir, setId);
      const feats = m ? EX.readFeatures(pdir, setId) : null;
      return Object.assign({}, src, { matched: !!m, outdated: !!(m && reg && m.generation !== reg.generation), counts: m && feats ? EX.counts(EX.effective(m, feats)) : null, edits: m ? m.edits.length : 0 });
    });
  });
  handle('extlinks:get', async (id, setId, q) => {
    const { a, src, m } = await extEnsure(id, setId);
    const feats = EX.readFeatures(a.pdir, setId);
    const ids = new Set(await analytics.call('links/linkIds', a));
    const eff = EX.effective(m, feats, ids);
    const la = await ctx.service('links').analysisFor(id, q || {});
    const rows = EX.rowsOf(feats, eff, la && la.links ? new Map(la.links.map(r => [r.id, r])) : null);
    return { set: src, generation: m.generation, matchedAt: m.matchedAt, counts: EX.counts(eff), rows, edits: m.edits.slice(-500), history: m.history || [], geometry: feats.map(f => ({ id: f.id, parts: f.parts.map(p => p.flatMap(([lon, lat]) => [lat, lon])) })) };
  });
  handle('extlinks:edit', async (id, setId, e) => {
    const { a, src } = await extEnsure(id, setId);
    let to = [];
    if (e && e.action === 'set') {
      const ids = [...new Set((e.ids || []).map(x => String(x).trim().toUpperCase()).filter(Boolean))];
      const bad = ids.filter(x => !/^LK\d{6,}$/.test(x));
      if (bad.length) throw new Error(`Not an Argus link ID: ${bad.slice(0, 5).join(', ')} (IDs look like LK000123)`);
      const r = await analytics.call('extlinks/extOverlap', Object.assign({}, a, { setId, extId: e.extId, ids }));
      if (r.unknown.length) throw new Error(`No such Argus link in the current network: ${r.unknown.slice(0, 5).join(', ')}`);
      to = r.to;
    }
    const entry = EX.addEdit(a.pdir, setId, { extId: e.extId, action: e.action, to, reason: e.reason }, { by: os.userInfo().username, app: P.APP_VERSION });
    const what = { set: `matched by hand to ${to.map(t => t[0]).join(', ')}`, none: 'marked as having no Argus counterpart', auto: 'returned to the automatic match' }[entry.action];
    P.log(id, `External link ${e.extId} of ${src.label} (${setId}) ${what}${entry.reason ? ` (${entry.reason})` : ''}; edit #${entry.seq}.`);
    return entry;
  });
  handle('extlinks:remove', (id, setId) => {
    const src = EX.readSource(P.dir(id), setId);
    const to = EX.remove(P.dir(id), setId);
    P.log(id, `Removed external link set ${src ? src.label : ''} (${setId}); kept in ${path.relative(P.dir(id), to)}.`);
    return true;
  });
  handle('extlinks:export', async (id, setId, kind, q) => {
    if (!['crosswalk-csv', 'metrics-csv', 'geojson'].includes(kind)) throw new Error('Unknown export');
    const { a, src, m } = await extEnsure(id, setId);
    const feats = EX.readFeatures(a.pdir, setId);
    const eff = EX.effective(m, feats, new Set(await analytics.call('links/linkIds', a)));
    let data, ext;
    if (kind === 'crosswalk-csv') { data = EX.crosswalkCsv(src, feats, eff, m.edits); ext = 'csv'; }
    else {
      const la = await ctx.service('links').analysisFor(id, q || {});
      const rows = EX.rowsOf(feats, eff, la && la.links ? new Map(la.links.map(r => [r.id, r])) : null);
      const meta = ctx.service('exports').metaFor(id, q);
      if (kind === 'metrics-csv') { data = EX.metricsCsv(src, rows); ext = 'csv'; }
      else { data = EX.geojson(src, feats, rows, { filters: meta.filterText, argus_network_generation: m.generation, generated_at: new Date().toISOString() }); ext = 'geojson'; }
    }
    const p = P.load(id);
    const name = `${P.slug(p.name)}_${P.slug(src.label)}_${kind === 'crosswalk-csv' ? 'crosswalk' : 'metrics'}_${today()}.${ext}`;
    const target = await ctx.saveTarget(name, [{ name: ext === 'csv' ? 'CSV' : 'GeoJSON', extensions: [ext] }]);
    if (!target) return null;
    fs.writeFileSync(target, data);
    P.log(id, `Exported external links ${src.label} (${setId}, ${kind}): ${path.basename(target)}`);
    return { target };
  });
}
module.exports = { register };
