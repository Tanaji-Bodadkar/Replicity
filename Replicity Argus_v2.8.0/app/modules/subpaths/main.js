'use strict';
// Subpaths: start–end paths routed over the OpenStreetMap network and analysed along the route.
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../../core/lib/projects');
const frameset = require('../../core/lib/frameset');
const SPS = require('./lib/subpaths');

const today = () => new Date().toLocaleDateString('en-CA');   // YYYY-MM-DD on the computer's clock, for file names

function register(ctx) {
  const { handle, handleFrames, analytics } = ctx;
  // Definitions live in <project>/subpaths/subpaths.json (lib/subpaths.js); routing and measurement run in the
  // analytics worker. Results come from the traffic colours of the stored snapshots (no external service is called).
  const spPending = new Map();   // token -> { id, buf, file }: a chosen table waiting for the user's confirmation
  const spArgs = id => {
    const a = ctx.scope(id);
    if (!a) throw new Error('The road network of this project has not been downloaded yet. Open the project with an internet connection (it downloads automatically) or refresh it in the Network view, then try again.');
    return a;
  };
  const spRouteOpts = s => ({ snapRadius: s.settings.snapRadius, prefer: s.settings.prefer });
  function spPreview(parsed, store) {
    const refs = new Set(store.items.map(x => x.ref));
    return {
      ok: parsed.ok, error: parsed.error || null, format: parsed.format, sheets: parsed.sheets, sheet: parsed.sheet, headerRow: parsed.headerRow, twoRow: parsed.twoRow,
      columns: parsed.columns, roles: parsed.roles, roleLabels: parsed.roleLabels, lengthUnit: parsed.lengthUnit || null, count: parsed.defs.length,
      existing: parsed.defs.filter(d => d.ref && refs.has(d.ref)).length, sample: parsed.defs.slice(0, 8), defs: parsed.defs.slice(0, 5000).map(d => ({ ref: d.ref, route: d.route || '', name: d.name || '', from: d.from || '', to: d.to || '', start: d.start, end: d.end, refLengthM: d.refLengthM == null ? null : d.refLengthM })), skipped: parsed.skipped.slice(0, 30), skippedCount: parsed.skipped.length, warnings: parsed.warnings,
    };
  }
  function spParse(id, token, choice) {
    const pend = spPending.get(token);
    if (!pend || (pend.id != null && pend.id !== id)) throw new Error('Choose the file again');
    const p = id ? P.load(id) : null;
    return { pend, parsed: SPS.parseFile(pend.buf, path.basename(pend.file), { bbox: p && p.bbox, choice: choice || null }) };
  }
  handle('subpaths:list', id => {
    P.need(id);
    const s = SPS.load(P.dir(id));
    return { items: s.items, settings: s.settings, imports: s.imports.slice(-20), removed: s.removed.length, network: fs.existsSync(path.join(P.dir(id), 'context', 'network.json')) };
  });
  handle('subpaths:pick', async (id, opts) => {
    const file = (opts && opts.file) || await ctx.openTarget({ title: 'Import subpaths (start and end coordinates)', env: 'ARGUS_OPEN_FILE', filters: [{ name: 'Tables (Excel workbook, CSV)', extensions: ['xlsx', 'xlsm', 'csv', 'tsv', 'txt'] }, { name: 'All files', extensions: ['*'] }] });
    if (!file) return null;
    if (fs.statSync(file).size > 64 * 2 ** 20) throw new Error('The file is larger than 64 MB. Keep only the subpath rows and columns and try again.');
    const buf = fs.readFileSync(file);
    const p = id ? P.load(id) : null;   // without a project: a file chosen in "New project", imported once the project exists
    const parsed = SPS.parseFile(buf, path.basename(file), { bbox: p && p.bbox });
    const token = require('crypto').randomBytes(8).toString('hex');
    spPending.clear();
    spPending.set(token, { id, buf, file });
    return Object.assign(spPreview(parsed, id ? SPS.load(P.dir(id)) : { items: [] }), { token, file: path.basename(file) });
  });
  handle('subpaths:preview', (id, token, choice) => {
    const { pend, parsed } = spParse(id, token, choice);
    return Object.assign(spPreview(parsed, id ? SPS.load(P.dir(id)) : { items: [] }), { token, file: path.basename(pend.file) });
  });
  handle('subpaths:import', (id, token, choice, mode) => {
    const { pend, parsed } = spParse(id, token, choice);
    if (!parsed.ok || !parsed.defs.length) throw new Error(parsed.error || 'No subpath with start and end coordinates was found in the file.');
    const pdir = P.dir(id);
    const s = SPS.load(pdir);
    const r = SPS.applyImport(s, parsed, { file: path.basename(pend.file), by: os.userInfo().username, mode });
    SPS.save(pdir, s);
    spPending.delete(token);
    P.log(id, `Imported subpaths from ${path.basename(pend.file)}${parsed.sheet ? ` (sheet ${parsed.sheet})` : ''}: ${r.added} added, ${r.updated} updated, ${r.kept} kept, ${r.skipped} rows skipped.`);
    return r;
  });
  // Add (no id) or change (with id) one subpath; opts.reverse also adds the opposite direction.
  handle('subpaths:save', (id, item, opts = {}) => {
    P.need(id);
    const pdir = P.dir(id);
    const s = SPS.load(pdir);
    const it = item && item.id ? SPS.updateItem(s, item.id, item) : SPS.addItem(s, item, { kind: 'manual' });
    let rev = null;
    if (opts.reverse) rev = SPS.addItem(s, SPS.reverseOf(it), { kind: 'manual', reverseOf: it.id });
    SPS.save(pdir, s);
    P.log(id, `Subpath ${it.ref} (${it.id}) ${item && item.id ? 'changed' : 'added'}${rev ? `, with its reverse ${rev.ref} (${rev.id})` : ''}.`);
    return { item: it, reverse: rev };
  });
  handle('subpaths:remove', (id, ids, reason) => {
    const pdir = P.dir(id);
    const s = SPS.load(pdir);
    const n = SPS.removeItems(s, Array.isArray(ids) ? ids : [ids], reason);
    SPS.save(pdir, s);
    if (n) P.log(id, `Removed ${n} subpath${n === 1 ? '' : 's'} (${(Array.isArray(ids) ? ids : [ids]).join(', ')}); kept under "removed" in subpaths/subpaths.json.`);
    return n;
  });
  handle('subpaths:settings', (id, st) => {
    const pdir = P.dir(id);
    const s = SPS.load(pdir);
    s.settings = SPS.settingsOf(Object.assign({}, s.settings, st || {}));
    SPS.save(pdir, s);
    return s.settings;
  });
  // Route preview for the add / edit form (nothing is saved).
  handle('subpaths:route', async (id, def) => {
    const a = spArgs(id);
    const s = SPS.load(a.pdir);
    const c = SPS.clean(def || {}, 'The subpath');
    const r = await analytics.call('subpaths/spRoute', Object.assign({}, a, { items: [c], route: spRouteOpts(s) }));
    if (!r) throw new Error('The road network could not be read.');
    return r[0];
  });
  async function spAnalysis(id, q, detail) {
    const a = spArgs(id);
    const s = SPS.load(a.pdir);
    const frames = frameset.byQuery(id, q || {});
    const r = await analytics.call('subpaths/spAnalyse', Object.assign({}, a, {
      items: s.items, frames: frames.map(f => ({ date: f.date, hhmm: f.hhmm })), settings: P.load(id).analysisSettings, intervalMin: frameset.intervalMin(frames), detail: detail || null, route: spRouteOpts(s),
    }));
    if (!r) throw new Error('The road network could not be read.');
    return { store: s, res: r };
  }
  handleFrames('subpaths:analyse', async (id, q, detail) => {
    const { store, res } = await spAnalysis(id, q, detail);
    return Object.assign(res, { defs: store.items, settings: store.settings, linkSettings: res.settings });
  });
  handleFrames('subpaths:export', async (id, kind, q) => {
    if (!['series-csv', 'summary-csv', 'geojson', 'template-csv'].includes(kind)) throw new Error('Unknown export');
    const p = P.load(id);
    let data, ext, what;
    if (kind === 'template-csv') { data = SPS.templateCsv(); ext = 'csv'; what = 'subpaths_template'; }
    else {
      const { store, res } = await spAnalysis(id, q);
      if (!store.items.length) throw new Error('There are no subpaths to export.');
      if (kind === 'series-csv') { data = SPS.seriesCsv(store.items, res, { timezone: p.timezone }); ext = 'csv'; what = 'subpaths_by_snapshot'; }
      else if (kind === 'summary-csv') { data = SPS.summaryCsv(store.items, res); ext = 'csv'; what = 'subpaths_summary'; }
      else { data = SPS.geojson(store.items, res, { project: p.name, filters: ctx.service('exports').metaFor(id, q).filterText, snapshots: res.frames, generated_at: new Date().toISOString(), app: P.APP_VERSION }); ext = 'geojson'; what = 'subpaths_routes'; }
    }
    const target = await ctx.saveTarget(`${P.slug(p.name)}_${what}_${today()}.${ext}`, [{ name: ext === 'csv' ? 'CSV' : 'GeoJSON', extensions: [ext] }]);
    if (!target) return null;
    fs.writeFileSync(target, data);
    P.log(id, `Exported subpaths (${kind}): ${path.basename(target)}`);
    return { target };
  });
}
module.exports = { register };
