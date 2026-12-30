'use strict';
/* Validation screen IPC: reference datasets (imported with their source, licence and time zone), the image-review
   sample, reviews with an audit trail, comparison runs in the analytics worker, crops of the original and processed
   snapshot for side-by-side review, the Google Maps check and the exports.

   Rules kept here:
   - Nothing from Google Maps is fetched or stored. "Open in Google Maps" opens the official Maps URL in the user's
     browser; only the reviewer's own verdict and note are saved, and exports leave those Google readings out.
   - Reference data needs a declared licence that permits validation; Google-origin data is refused unless a Google
     licence or agreement is named. A reference from the project's own traffic provider is a source consistency
     check, never independent accuracy.
   - Exports carry no imagery, and reference values only where the reference's licence allows redistribution. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { shell, dialog, BrowserWindow } = require('electron');
const P = require('../../core/lib/projects');
const V = require('./lib/validation');
const SCH = require('../../core/lib/schedule');
const geo = require('../../core/lib/geo');
const { PROVIDERS } = require('../../core/lib/providers');
const { Workbook } = require('../../core/lib/xlsx');
const { styles } = require('../../core/lib/xlsxstyles');

const MAX_FILE = 50 * 1024 * 1024;
const who = () => { try { return os.userInfo().username; } catch { return ''; } };
const r1 = v => Math.round(v * 10) / 10;
const pct = v => (v == null ? '–' : `${Math.round(v * 1000) / 10}%`);
const dmyhm = ms => { const d = new Date(ms); return isNaN(d) ? '' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const keyText = k => `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)} ${k.slice(11, 13)}:${k.slice(13, 15)}`;
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const localStamp = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const CAT = {
  capture: 'Capture quality',
  consistency: 'Source consistency',
  independent: 'Independent accuracy',
};
const METHOD = [
  'Capture quality: every snapshot is checked automatically (original image intact, tiles complete, traffic colours present, georeferencing, extent, zoom, capture time, repeats of an earlier capture, processing). These checks say whether a snapshot is usable, not whether its traffic is right.',
  'Source consistency: a stratified sample of road stretches (by road class, period and the class Argus found) is reviewed against the authorised original snapshot; references from the same provider and manual Google Maps checks on Google-captured projects belong here too. Agreement shows that Argus reads its source faithfully; it does not show that the source is right.',
  'Independent accuracy: only independently collected, authorised reference data (field surveys, licensed feeds, measured speeds or travel times) are compared. Each reference observation is matched to the nearest snapshot in time (within the maximum time difference) and to a road link (by ID, nearest link within the distance tolerance, or by overlap for lines); the Argus class is the dominant observed class along the link near the point.',
  'A comparison without a contemporaneous snapshot, a matching road, an observed traffic colour or a classifiable reference value is Not Verifiable and is not counted. Speed and travel-time errors (MAE, RMSE) are not computed: the comparison uses the colours of the traffic map, which hold no speeds. Google Maps is not treated as ground truth.',
];

function register(ctx) {
  const { handle, send, logger, testMode, htmlToPdf, saveTarget, analytics } = ctx;
  const picked = new Map(); // token → { file, size } (the renderer never names files to read)
  const proj = P.need;
  const timeOf = (s, tz) => { const t = Date.parse(s.takenAt); return Number.isFinite(t) ? t : SCH.instant(s.date, +s.hhmm.slice(0, 2) * 60 + +s.hhmm.slice(2), tz); };
  const tzOf = p => (p.timezone && V.validTz(p.timezone) ? p.timezone : P.localTimezone ? P.localTimezone() : Intl.DateTimeFormat().resolvedOptions().timeZone);

  handle('validation:settings', (id, s) => (s ? V.writeSettings(P.dir(id), s) : V.readSettings(P.dir(id))));

  // ---------------- reference import ----------------
  function readSource(file) {
    const st = fs.statSync(file);
    if (st.size > MAX_FILE) throw new Error('The file is larger than 50 MB');
    const buf = fs.readFileSync(file);
    const ext = path.extname(file).toLowerCase();
    const text = buf.toString('utf8');
    const kind = ext === '.geojson' || ext === '.json' || /^\s*\{/.test(text.slice(0, 200)) ? 'geojson' : 'csv';
    const parsed = kind === 'geojson' ? V.parseGeoJSON(text) : V.parseCSV(text);
    return { buf, ext: kind === 'geojson' ? '.geojson' : '.csv', kind, parsed, size: st.size };
  }
  handle('validation:pick', async (id, testFile) => {
    let file = null;
    if (testMode && typeof testFile === 'string') file = testFile;
    else {
      const r = await dialog.showOpenDialog(BrowserWindow.getFocusedWindow() || undefined, { title: 'Import reference data', properties: ['openFile'], filters: [{ name: 'Reference data (CSV, GeoJSON)', extensions: ['csv', 'txt', 'geojson', 'json'] }] });
      if (r.canceled || !r.filePaths.length) return null;
      file = r.filePaths[0];
    }
    const s = readSource(file);
    if (!s.parsed.rows.length) throw new Error('The file has no data rows');
    const token = crypto.randomBytes(9).toString('hex');
    picked.set(token, { file });
    const p = proj(id);
    return { token, name: path.basename(file), kind: s.kind, size: s.size, rows: s.parsed.rows.length, columns: s.parsed.columns, preview: s.parsed.rows.slice(0, 6), guess: V.guessMapping(s.parsed.columns), geometry: s.parsed.rows.some(r => r.__point || r.__line), timezone: tzOf(p) };
  });
  function prepare(id, token, meta) {
    const pk = picked.get(token);
    if (!pk) throw new Error('Choose the file again');
    const p = proj(id);
    const s = readSource(pk.file);
    const m = { ...meta, permits: { analysis: !!(meta.permits && meta.permits.analysis), redistribution: !!(meta.permits && meta.permits.redistribution) } };
    const check = V.checkMeta(m, p);
    const built = V.buildRecords(s.parsed, m);
    const values = new Map();
    for (const r of built.records) if (r.raw !== '' && values.size < 40) values.set(r.raw, (values.get(r.raw) || 0) + 1);
    const usable = built.records.filter(r => !r.bad);
    const ms = usable.map(r => r.ms), cmap = V.classMapOf(m.classMap), clsOf = v => cmap.get(String(v).trim().toLowerCase()) || 0;
    return { p, s, m, check, built, summary: {
      records: built.records.length, usable: usable.length, classified: usable.filter(r => r.cls).length, skipped: built.skipped.length,
      firstSkipped: built.skipped.slice(0, 8), unclassified: [...new Set(usable.filter(r => !r.cls).map(r => r.why))].slice(0, 6),
      values: [...values.keys()].slice(0, 30), classes: Object.fromEntries([...values.keys()].map(v => [v, clsOf(v)])), timeRange: ms.length ? [Math.min(...ms), Math.max(...ms)] : null,
      hows: usable.reduce((a, r) => { a[r.how] = (a[r.how] || 0) + 1; return a; }, {}),
      sample: usable.slice(0, 4).map(r => ({ row: r.i + 2, time: new Date(r.ms).toISOString(), lat: r.lat, lon: r.lon, linkId: r.linkId, raw: r.raw, cls: r.cls, why: r.why })),
    } };
  }
  handle('validation:preview', (id, token, meta) => { const x = prepare(id, token, meta); return { check: x.check, ...x.summary }; });
  handle('validation:import', (id, token, meta) => {
    const x = prepare(id, token, meta);
    if (!x.check.ok) throw new Error(x.check.errors.join(' '));
    if (!x.summary.usable) throw new Error('No row has both a readable time and a location');
    const pk = picked.get(token);
    const saved = V.saveRef(P.dir(id), {
      label: String(x.m.label).trim().slice(0, 120), source: String(x.m.source).trim().slice(0, 200), kind: V.KINDS[x.m.kind] ? x.m.kind : 'other',
      licence: String(x.m.licence).trim().slice(0, 400), permits: x.m.permits, googleLicence: x.m.googleLicence ? String(x.m.googleLicence).trim().slice(0, 400) : '',
      sameSource: x.check.sameSource, timezone: x.m.timezone, valueKind: x.m.valueKind, units: x.m.units || '', thresholds: x.m.thresholds || V.DEFAULT_THRESHOLDS,
      classMap: x.m.valueKind === 'class' ? x.summary.classes : {}, freeflowKmh: x.m.freeflowKmh || null, map: x.m.map || {}, notes: String(x.m.notes || '').slice(0, 1000),
      file: { name: path.basename(pk.file), size: x.s.size, sha1: crypto.createHash('sha1').update(x.s.buf).digest('hex') },
      importedAt: new Date().toISOString(), importedBy: who(),
      counts: { records: x.summary.records, usable: x.summary.usable, classified: x.summary.classified, skipped: x.summary.skipped }, timeRange: x.summary.timeRange, hows: x.summary.hows,
    }, x.built.records, { buf: x.s.buf, ext: x.s.ext });
    picked.delete(token);
    V.addReviews(P.dir(id), [{ item: `ref:${saved.id}`, action: 'import', note: `${saved.label} (${saved.counts.usable} usable records, licence: ${saved.licence})` }], who());
    P.log(id, `Reference data imported: ${saved.id} ${saved.label} (${saved.counts.usable} records)`);
    return saved;
  });
  handle('validation:refs', id => V.listRefs(P.dir(id)));
  handle('validation:removeRef', (id, refId, reason) => {
    const dst = V.removeRef(P.dir(id), refId);
    V.addReviews(P.dir(id), [{ item: `ref:${refId}`, action: 'remove', note: String(reason || '').slice(0, 300) }], who());
    P.log(id, `Reference data removed: ${refId} (kept in ${path.relative(P.dir(id), dst)})`);
    return { where: path.relative(P.dir(id), dst) };
  });

  // ---------------- review sample ----------------
  handle('validation:sample', async id => {
    const p = proj(id);
    const la = ctx.scope(id);
    if (!la) throw new Error('The road network has not been prepared yet (Links screen)');
    const st = V.readSettings(P.dir(id));
    const q = await ctx.service('snapshots').runQa(id, { inspect: true });
    const snaps = q.snapshots.filter(s => !s.excluded && !(s.status === 'problem' && s.review !== 'valid')).map(s => ({ key: s.key }));
    if (!snaps.length) throw new Error('No usable snapshots to sample');
    const seed = crypto.randomBytes(4).readUInt32BE(0);
    const r = await analytics.call('validation/sample', { ...la, settings: st, snaps, seed });
    if (!r || !r.items.length) throw new Error('No road stretches could be sampled: the snapshots have no road observations yet');
    const old = V.readSample(P.dir(id));
    const sid = `SM${String((old && +String(old.id || 'SM0').slice(2) || 0) + 1).padStart(2, '0')}`;
    const s = V.writeSample(P.dir(id), { id: sid, createdAt: new Date().toISOString(), by: who(), seed, settings: { sampleSize: st.sampleSize, windowM: st.windowM, peaks: st.peaks }, candidates: r.candidates, snapshots: r.snapshots, net: r.net, provider: p.provider,
      items: r.items.map(it => ({ ...it, id: `${sid}-${it.id}` })) });
    V.addReviews(P.dir(id), [{ item: `sample:${sid}`, action: 'sample', note: `${s.items.length} road stretches from ${r.snapshots} snapshots (seed ${seed})` }], who());
    return { id: s.id, items: s.items.length };
  });

  // ---------------- comparison run ----------------
  async function run(id) {
    const p = proj(id);
    const pdir = P.dir(id);
    const st = V.readSettings(pdir);
    const q = await ctx.service('snapshots').runQa(id, { inspect: true });
    const snapBy = new Map(q.snapshots.map(s => [s.key, s]));
    const snaps = q.snapshots.map(s => ({ key: s.key, ms: timeOf(s, tzOf(p)), zoom: s.zoom || null, excluded: s.excluded, review: s.review,
      problem: s.status === 'problem' ? s.checks.filter(c => c.status === 'fail').map(c => c.label.toLowerCase()).join(', ') : null }));
    const log = V.readReviews(pdir);
    const rs = V.reviewState(log);
    const overrides = [];
    for (const [item, s] of rs) if (/^RF\d+:/.test(item) && (s.linkId || s.refCls != null || s.status)) overrides.push([item, { linkId: s.linkId || null, refCls: s.refCls != null ? s.refCls : null, status: s.status || null, note: s.note || '' }]);
    const refs = V.listRefs(pdir);
    const la = ctx.scope(id);
    const notes = [];
    let runs = { refs: [] };
    if (refs.length) {
      if (!la) notes.push('The road network has not been prepared yet: reference data cannot be matched to roads.');
      else runs = (await analytics.call('validation/run', { ...la, settings: st, refs: refs.map(r => r.id), snaps, overrides })) || runs;
    }
    const metaBy = new Map(refs.map(m => [m.id, m]));
    const sample = V.readSample(pdir);
    const reviewOf = it => { const rv = rs.get(it.id); return rv ? { note: rv.note || '', gmCls: rv.gmCls != null ? rv.gmCls : null, gmGeom: rv.gmGeom != null ? rv.gmGeom : null, gmDtMin: rv.gmDtMin != null ? rv.gmDtMin : null, reviewedAt: rv.at, reviewedBy: rv.by, history: (rv.history || []).length } : { note: '', gmCls: null, gmGeom: null, gmDtMin: null, history: 0 }; };
    const sItems = sample ? sample.items.map(it => {
      const rv = rs.get(it.id);
      const s = snapBy.get(it.key);
      let x = V.sampleStatus(it, rv);
      if (!s) x = { status: 'invalid', reason: 'the snapshot has been deleted' };
      else if (s.excluded) x = { status: 'invalid', reason: 'the snapshot is marked invalid' };
      return { ...it, ...x, src: 'sample', srcLabel: 'Image review', sameSource: true, seen: rv && rv.seen != null ? rv.seen : null, issues: (rv && rv.issues) || [], takenAt: s ? s.takenAt : null, ...reviewOf(it) };
    }) : [];
    const refItems = [];
    for (const r of runs.refs) {
      const m = metaBy.get(r.id);
      for (const it of r.items) refItems.push({ ...it, srcLabel: m.label, sameSource: !!m.sameSource, takenAt: it.key && snapBy.get(it.key) ? snapBy.get(it.key).takenAt : null, ...reviewOf(it) });
    }
    const all = sItems.concat(refItems);
    // Manual Google Maps checks: traffic classes only when the snapshot was recent enough at the time of the check.
    const gm = all.filter(x => x.gmCls != null || x.gmGeom != null);
    const gmTraffic = gm.filter(x => x.gmCls != null).map(x => ({ ...x, refCls: x.gmCls, status: x.argusCls >= 1 ? (x.argusCls === x.gmCls ? 'matched' : 'mismatch') : 'not_verifiable', reason: x.argusCls >= 1 ? '' : 'Argus observed no traffic colour here' }));
    const google = gm.length ? { checks: gm.length, traffic: V.metrics(gmTraffic, st), geometry: { n: gm.filter(x => x.gmGeom != null).length, correct: gm.filter(x => x.gmGeom === true).length }, sameSource: p.provider === 'google' } : null;
    const issues = {};
    for (const x of sItems) for (const k of x.issues) issues[k] = (issues[k] || 0) + 1;
    const reviewed = sItems.filter(x => x.seen != null);
    const assign = { n: reviewed.length, wrong: reviewed.filter(x => x.issues.some(k => k === 'wrong_road' || k === 'wrong_carriageway' || k === 'misaligned')).length };
    const refSum = refs.map(m => ({ meta: m, metrics: V.metrics(refItems.filter(x => x.src === m.id), st) }));
    const indItems = refItems.filter(x => !x.sameSource);
    const prov = PROVIDERS[p.provider];
    const overview = {
      at: new Date().toISOString(), settings: st, provider: { id: p.provider, label: prov ? prov.label : p.provider, simulated: !!(prov && prov.simulated) }, net: runs.net || null, notes,
      capture: { ...q.summary, total: q.snapshots.length },
      consistency: {
        sample: { meta: sample ? { id: sample.id, createdAt: sample.createdAt, by: sample.by, seed: sample.seed, items: sample.items.length, candidates: sample.candidates, snapshots: sample.snapshots } : null,
          metrics: V.metrics(sItems, st, { classes: [0, 1, 2, 3, 4], refOf: x => x.seen }), pending: sItems.filter(x => x.status === 'pending').length, issues, assign },
        refs: refSum.filter(r => r.meta.sameSource),
        google: google && google.sameSource ? google : null,
      },
      independent: { refs: refSum.filter(r => !r.meta.sameSource), combined: indItems.length ? V.metrics(indItems, st) : null, google: google && !google.sameSource ? google : null },
    };
    writeSummary(pdir, overview);
    return { overview, items: all, refs, sample: overview.consistency.sample.meta, snapshots: q.snapshots.map(s => ({ key: s.key, takenAt: s.takenAt, excluded: s.excluded, status: s.status })) };
  }
  function writeSummary(pdir, o) {
    const v = m => (m ? { n: m.n, agreement: m.agreement, outcome: m.verdict.outcome, text: m.verdict.text } : null);
    const s = {
      at: o.at, capture: { total: o.capture.total, ok: o.capture.ok, warning: o.capture.warning, problem: o.capture.problem, excluded: o.capture.excluded },
      consistency: { sample: { ...v(o.consistency.sample.metrics), pending: o.consistency.sample.pending, items: o.consistency.sample.meta ? o.consistency.sample.meta.items : 0 }, refs: o.consistency.refs.map(r => ({ id: r.meta.id, label: r.meta.label, ...v(r.metrics) })) },
      independent: { refs: o.independent.refs.map(r => ({ id: r.meta.id, label: r.meta.label, ...v(r.metrics) })), combined: v(o.independent.combined) },
    };
    try { require('../../core/lib/jsonfile').subfolder(V.vdir(pdir)); fs.writeFileSync(path.join(V.vdir(pdir), 'summary.json'), JSON.stringify(s, null, 1)); } catch (e) { logger && logger.warn && logger.warn('validation summary', e.message); }
  }
  handle('validation:run', id => run(id));
  handle('validation:summary', id => { try { return JSON.parse(fs.readFileSync(path.join(V.vdir(P.dir(id)), 'summary.json'), 'utf8')); } catch { return null; } });

  // ---------------- reviews ----------------
  const ITEM_RE = /^(SM\d+-S\d{3}|RF\d{3,}:\d+)$/;
  handle('validation:review', (id, entries) => {
    if (!Array.isArray(entries) || !entries.length) throw new Error('Nothing to record');
    const clean = entries.map(e => {
      if (!e || !ITEM_RE.test(e.item)) throw new Error('Unknown review item');
      const x = { item: e.item, action: String(e.action || 'review').slice(0, 20) };
      if (e.status != null) { if (!V.STATUS.includes(e.status)) throw new Error('Unknown status'); x.status = e.status; }
      if (e.seen != null) { if (!(e.seen >= 0 && e.seen <= 4)) throw new Error('Unknown class'); x.seen = +e.seen; }
      if (e.refCls != null) { if (!(e.refCls >= 1 && e.refCls <= 4)) throw new Error('Unknown class'); x.refCls = +e.refCls; }
      if (e.issues != null) x.issues = (Array.isArray(e.issues) ? e.issues : []).filter(k => V.ISSUES[k]);
      if (e.linkId != null) x.linkId = String(e.linkId).slice(0, 40);
      if (e.note != null) x.note = String(e.note).slice(0, 1000);
      if (e.gmCls != null) { if (!(e.gmCls >= 1 && e.gmCls <= 4)) throw new Error('Unknown class'); x.gmCls = +e.gmCls; }
      if (e.gmGeom != null) x.gmGeom = !!e.gmGeom;
      if (e.gmDtMin != null) x.gmDtMin = r1(+e.gmDtMin);
      if (e.action === 'reset') return { item: e.item, action: 'reset', note: x.note || '' };
      return x;
    });
    // A Google traffic reading is accepted only for a snapshot taken within the time limit before the check.
    const st = V.readSettings(P.dir(id));
    for (const x of clean) if (x.gmCls != null && !(x.gmDtMin != null && Math.abs(x.gmDtMin) <= st.maxDtMin)) throw new Error(`Google Maps shows current traffic: a traffic comparison needs a snapshot from the last ${st.maxDtMin} minutes`);
    return V.addReviews(P.dir(id), clean, who());
  });
  handle('validation:history', (id, item) => V.readReviews(P.dir(id)).entries.filter(e => e.item === item || (item === '*')).slice(-300));

  // ---------------- review images ----------------
  // A crop of the snapshot around a road stretch, with the stretch as pixel coordinates for the outline.
  handle('validation:crop', async (id, req) => {
    const p = proj(id);
    const m = /^(\d{4}-\d{2}-\d{2}) (\d{4})$/.exec((req && req.key) || '');
    if (!m) throw new Error('Unknown snapshot');
    const fr = P.frame(id, m[1], m[2]);
    if (!fr || !fr.grid) throw new Error('This snapshot has no tile grid');
    const geom = Array.isArray(req.geom) && req.geom.length ? req.geom : req.point ? [req.point] : null;
    if (!geom) throw new Error('Nothing to show');
    const pts = geom.map(([lat, lon]) => geo.latLonToPx(fr.grid, lat, lon));
    const pt = Array.isArray(req.point) && req.geom && req.geom.length ? geo.latLonToPx(fr.grid, req.point[0], req.point[1]) : null;
    const xs = pts.map(q => q.x).concat(pt ? [pt.x] : []), ys = pts.map(q => q.y).concat(pt ? [pt.y] : []);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let w = Math.max(240, x1 - x0 + 120), h = Math.max(180, y1 - y0 + 120);
    if (w / h < 4 / 3) w = h * 4 / 3; else h = w * 3 / 4;
    const x = Math.round((x0 + x1) / 2 - w / 2), y = Math.round((y0 + y1) / 2 - h / 2);
    const outW = Math.max(240, Math.min(900, Math.round(+req.outW || 560)));
    const pp = fr.provider && fr.provider !== p.provider ? { ...p, provider: fr.provider } : p;
    const jpg = await ctx.service('trafficmap').crop(pp, { date: m[1], hhmm: m[2], x, y, w: Math.round(w), h: Math.round(h), mode: req.mode === 'marked' ? 'marked' : 'traffic', outW, quality: 88 });
    const k = outW / Math.round(w);
    const lat = geom[0][0];
    return { src: `data:image/jpeg;base64,${jpg.toString('base64')}`, w: outW, h: Math.round(Math.round(h) * k), line: pts.map(q => [r1((q.x - x) * k), r1((q.y - y) * k)]),
      pt: pt ? [r1((pt.x - x) * k), r1((pt.y - y) * k)] : geom.length === 1 ? [r1((pts[0].x - x) * k), r1((pts[0].y - y) * k)] : null, mPerPx: geo.metresPerPx(lat, fr.grid.z) / k };
  });
  // Google Maps in the user's browser, at the place, with the traffic layer (Maps URLs; nothing is fetched by Argus).
  handle('validation:google', (id, req) => {
    const lat = +req.lat, lon = +req.lon, z = Math.round(+req.zoom || 17);
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || !(z >= 3 && z <= 21)) throw new Error('Invalid location');
    const url = `https://www.google.com/maps/@?api=1&map_action=map&center=${lat.toFixed(6)},${lon.toFixed(6)}&zoom=${z}&basemap=roadmap&layer=traffic`;
    if (!testMode) shell.openExternal(url);
    return { url, openedAt: new Date().toISOString() };
  });

  // ---------------- exports ----------------
  handle('validation:export', async (id, fmt) => {
    const p = proj(id);
    const kinds = { xlsx: ['Excel workbook', 'xlsx'], html: ['Web page (HTML)', 'html'], pdf: ['PDF document', 'pdf'], geojson: ['GeoJSON', 'geojson'] };
    if (!kinds[fmt]) throw new Error('Unknown export format');
    const r = await run(id);
    const target = await saveTarget(`${P.slug(p.name)}_validation_${localStamp()}.${kinds[fmt][1]}`, [{ name: kinds[fmt][0], extensions: [kinds[fmt][1]] }]);
    if (!target) return null;
    const audit = V.readReviews(P.dir(id)).entries;
    let buf;
    if (fmt === 'xlsx') buf = workbook(p, r, audit);
    else if (fmt === 'geojson') buf = Buffer.from(JSON.stringify(geojson(p, r), null, 1));
    else {
      const html = report(p, r, audit);
      buf = fmt === 'pdf' ? await htmlToPdf(html) : Buffer.from(html);
    }
    fs.writeFileSync(target, buf);
    P.log(id, `Validation report exported (${fmt}): ${path.basename(target)}`);
    return { path: target, bytes: buf.length };
  });

  // Rows of the discrepancy table. Reference values appear only where redistribution is declared; Google readings never.
  function rowsOf(r) {
    const metaBy = new Map(r.refs.map(m => [m.id, m]));
    return r.items.map(x => {
      const m = x.kind === 'ref' ? metaBy.get(x.src) : null;
      const allowed = !m || (m.permits && m.permits.redistribution);
      return {
        id: x.id, type: x.kind === 'sample' ? 'Image review' : 'Reference', source: x.srcLabel, category: x.kind === 'sample' || x.sameSource ? CAT.consistency : CAT.independent,
        status: V.STATUS_LABELS[x.status], reason: x.reason || '', snapshot: x.key ? keyText(x.key) : '', takenAt: x.takenAt || '', dtMin: x.dtMin, linkId: x.linkId || '', road: x.linkName || '',
        ward: x.ward || '', roadClass: x.functional || '', direction: x.dir || '', period: x.period || '',
        reference: x.kind === 'sample' ? (x.seen != null ? V.CLASS_LABELS[x.seen] : '') : allowed ? (x.refCls ? V.CLASS_LABELS[x.refCls] : '') : 'withheld (licence)',
        referenceValue: x.kind === 'ref' && allowed ? x.raw : '', argus: x.argusCls != null ? V.CLASS_LABELS[x.argusCls] : '',
        issues: (x.issues || []).map(k => V.ISSUES[k]).join(', '), distM: x.dist, note: x.note || '', withheld: !allowed,
      };
    });
  }
  function catSummary(o) {
    const c = o.capture, s = o.consistency.sample, ind = o.independent;
    const rows = [];
    rows.push([CAT.capture, `${c.total} snapshots: ${c.ok} without issues, ${c.warning} with warnings, ${c.problem} with problems; ${c.excluded} marked invalid (left out of the analysis).`]);
    rows.push([`${CAT.consistency}: image review`, s.meta ? `${s.metrics.verdict.text}. ${s.metrics.n} reviewed of ${s.meta.items} sampled (${s.pending} pending)${s.assign.n ? `; link or carriageway problems on ${s.assign.wrong} of ${s.assign.n}` : ''}.` : 'No review sample yet.']);
    for (const x of o.consistency.refs) rows.push([`${CAT.consistency}: ${x.meta.label}`, `Source Consistency Check (same source as the capture). ${x.metrics.verdict.text}.`]);
    if (o.consistency.google) rows.push([`${CAT.consistency}: Google Maps (manual)`, `${o.consistency.google.checks} manual checks; ${o.consistency.google.traffic.verdict.text}; road placement correct in ${o.consistency.google.geometry.correct} of ${o.consistency.google.geometry.n}.`]);
    if (!ind.refs.length) rows.push([CAT.independent, 'No independent reference data: accuracy not assessed.']);
    for (const x of ind.refs) rows.push([`${CAT.independent}: ${x.meta.label}`, `${x.metrics.verdict.text}.`]);
    if (ind.combined && ind.refs.length > 1) rows.push([`${CAT.independent}: all references`, `${ind.combined.verdict.text}.`]);
    if (ind.google) rows.push([`${CAT.independent}: Google Maps (manual, another provider's estimate, not ground truth)`, `${ind.google.checks} manual checks; ${ind.google.traffic.verdict.text}.`]);
    return rows;
  }
  function metricBlocks(o) {
    const b = [];
    if (o.consistency.sample.meta) b.push({ title: 'Image review: reviewer reading of the original (rows) vs Argus (columns)', m: o.consistency.sample.metrics });
    for (const x of o.consistency.refs) b.push({ title: `Source consistency: ${x.meta.label} (rows) vs Argus (columns)`, m: x.metrics });
    for (const x of o.independent.refs) b.push({ title: `Independent: ${x.meta.label} (rows) vs Argus (columns)`, m: x.metrics });
    if (o.independent.combined && o.independent.refs.length > 1) b.push({ title: 'Independent: all references (rows) vs Argus (columns)', m: o.independent.combined });
    return b;
  }
  const LIMITS_TEXT = r => [
    'Argus observes traffic colours on the provider’s map; a road without colour has no observation, which is not the same as free flow.',
    'On a two-way road Argus records one colour for both directions; such comparisons are flagged “direction unresolved”.',
    'Class boundaries of reference data (speed ratios, label mapping) are declared at import and are assumptions of this comparison.',
    `Comparisons need a snapshot within ±${r.overview.settings.maxDtMin} min of the reference time; the time difference is reported for each comparison.`,
    'Speed and travel-time errors (MAE, RMSE) are not computed: the comparison uses the colours of the traffic map, which hold no speeds. Travel times collected through Mapbox are not part of this validation.',
    'Google Maps is never treated as ground truth, and no Google Maps content or reading is exported.',
  ];

  function workbook(p, r, audit) {
    const wb = new Workbook();
    const S = styles(wb);
    const o = r.overview;
    const sh = wb.addSheet('Summary', { tabColor: '12263A' });
    let row = 1;
    sh.set(row++, 1, `Traffic data validation: ${p.name}`, S.title);
    sh.set(row++, 1, `Generated ${dmyhm(Date.now())} by Replicity Argus. Traffic source: ${o.provider.label}${o.provider.simulated ? ' (simulated test data)' : ''}.`, S.sub);
    row++;
    sh.set(row++, 1, 'Results', S.section); sh.set(row - 1, 2, '', S.section);
    for (const [k, v] of catSummary(o)) { sh.set(row, 1, k, S.key); sh.set(row++, 2, v, S.val); }
    row++;
    sh.set(row++, 1, 'Method', S.section); sh.set(row - 1, 2, '', S.section);
    for (const t of METHOD) { sh.set(row++, 2, t, S.val); }
    row++;
    sh.set(row++, 1, 'Settings', S.section); sh.set(row - 1, 2, '', S.section);
    const st = o.settings;
    for (const [k, v] of [['Maximum time difference', `${st.maxDtMin} min`], ['Point distance tolerance', `${st.pointTolM} m`], ['Line corridor', `${st.lineTolM} m`], ['Argus class read within', `±${st.radiusM} m along the link`], ['Minimum observed share', pct(st.minObsShare)], ['Minimum sample', `${st.minSample} comparisons`], ['Required class agreement', pct(st.minAgreement)], ['Thin stratum below', `${st.minPerStratum} comparisons`], ['Peak periods (local time)', st.peaks]]) { sh.set(row, 1, k, S.key); sh.set(row++, 2, v, S.val); }
    row++;
    sh.set(row++, 1, 'Limitations', S.section); sh.set(row - 1, 2, '', S.section);
    for (const t of LIMITS_TEXT(r)) sh.set(row++, 2, t, S.val);
    sh.width(1, 34); sh.width(2, 120);

    const rows = rowsOf(r);
    const cols = [['ID', 'id', 16], ['Type', 'type', 13], ['Source', 'source', 22], ['Category', 'category', 20], ['Status', 'status', 14], ['Reason', 'reason', 44], ['Snapshot', 'snapshot', 17], ['Δt (min)', 'dtMin', 9], ['Link', 'linkId', 10], ['Road', 'road', 24], ['Ward', 'ward', 16], ['Road class', 'roadClass', 13], ['Direction', 'direction', 10], ['Period', 'period', 9], ['Reference / reviewer class', 'reference', 18], ['Reference value', 'referenceValue', 14], ['Argus class', 'argus', 12], ['Issues', 'issues', 24], ['Distance (m)', 'distM', 11], ['Reviewer note', 'note', 40]];
    const c = wb.addSheet('Comparisons', { tabColor: 'E8952B' });
    c.row(1, cols.map(x => x[0]), S.head);
    rows.forEach((x, i) => c.row(i + 2, cols.map(k => (x[k[1]] == null ? '' : x[k[1]])), S.text));
    cols.forEach((x, i) => c.width(i + 1, x[2]));
    c.freeze(2, 2);

    const m = wb.addSheet('Metrics');
    let mr = 1;
    for (const blk of metricBlocks(o)) {
      const M = blk.m;
      m.set(mr++, 1, blk.title, S.section);
      m.set(mr++, 1, `${M.verdict.text}. Comparisons: ${M.n} of ${M.total} items; agreement ${pct(M.agreement)}; kappa ${M.kappa == null ? '–' : M.kappa}; macro F1 ${M.macroF1 == null ? '–' : M.macroF1}.`, S.val);
      m.row(mr++, ['', ...M.labels, 'Recall', 'Support'], S.head);
      M.confusion.forEach((rw, i) => m.row(mr++, [M.labels[i], ...rw, M.perClass[i].recall == null ? '–' : M.perClass[i].recall, M.perClass[i].support], S.text));
      m.row(mr++, ['Precision', ...M.perClass.map(pc => (pc.precision == null ? '–' : pc.precision)), '', ''], S.text);
      m.row(mr++, ['F1', ...M.perClass.map(pc => (pc.f1 == null ? '–' : pc.f1)), '', ''], S.text);
      if (M.congested) m.set(mr++, 1, `Congested (slow or worse) vs free: precision ${M.congested.precision}, recall ${M.congested.recall}, F1 ${M.congested.f1}, agreement ${pct(M.congested.agreement)}.`, S.val);
      m.set(mr++, 1, `Status: ${Object.entries(M.byStatus).map(([k, v]) => `${V.STATUS_LABELS[k]} ${v}`).join(', ')}. Links compared: ${M.links}. Unmatched: ${M.unmatched}. Direction unresolved: ${M.dirUnresolved}.`, S.val);
      if (M.spatial) m.set(mr++, 1, `Distance to the matched road: mean ${M.spatial.mean} m, median ${M.spatial.median} m, 95th percentile ${M.spatial.p95} m.`, S.val);
      if (M.dt) m.set(mr++, 1, `Time difference: mean ${M.dt.mean} min, median ${M.dt.median} min, largest ${M.dt.max} min.`, S.val);
      for (const x of M.reasons) m.set(mr++, 1, `Not verifiable / invalid: ${x.reason} (${x.count})`, S.val);
      m.set(mr++, 1, `Speed / travel-time errors: ${M.numeric.why}`, S.val);
      m.row(mr++, ['Stratum', 'Group', 'Comparisons', 'Agreement', 'Thin sample'], S.head);
      for (const [dim, gs] of Object.entries(M.strata)) for (const g of gs) m.row(mr++, [dim, g.key, g.n, g.agreement, g.thin ? 'yes' : ''], S.text);
      mr++;
    }
    if (mr === 1) m.set(1, 1, 'No comparisons yet.', S.val);
    m.width(1, 26); for (let i = 2; i <= 8; i++) m.width(i, 13);

    const rf = wb.addSheet('References');
    rf.row(1, ['ID', 'Name', 'Source', 'Kind', 'Licence', 'Validation use permitted', 'Redistribution permitted', 'Same source as capture', 'Time zone', 'Value', 'Records', 'Usable', 'Imported', 'By', 'File', 'SHA-1'], S.head);
    r.refs.forEach((x, i) => rf.row(i + 2, [x.id, x.label, x.source, V.KINDS[x.kind] || x.kind, x.licence, x.permits.analysis ? 'yes' : 'no', x.permits.redistribution ? 'yes' : 'no', x.sameSource ? 'yes (source consistency)' : 'no (independent)', x.timezone, V.VALUE_KINDS[x.valueKind] || x.valueKind, x.counts.records, x.counts.usable, dmyhm(Date.parse(x.importedAt)), x.importedBy, x.file.name, x.file.sha1], S.text));
    [8, 26, 26, 18, 40, 12, 12, 18, 16, 18, 9, 9, 16, 12, 22, 42].forEach((w, i) => rf.width(i + 1, w));

    const au = wb.addSheet('Audit');
    au.row(1, ['#', 'When', 'By', 'Item', 'Action', 'Status', 'Reading', 'Issues', 'Link', 'Note'], S.head);
    audit.forEach((e, i) => au.row(i + 2, [e.seq, dmyhm(Date.parse(e.at)), e.by || '', e.item, e.action, e.status ? V.STATUS_LABELS[e.status] : '', e.seen != null ? V.CLASS_LABELS[e.seen] : '', (e.issues || []).map(k => V.ISSUES[k]).join(', '), e.linkId || '', e.gmCls != null ? `${e.note || ''} (Google Maps reading not exported)`.trim() : e.note || ''], S.text));
    [6, 17, 12, 18, 10, 14, 12, 24, 10, 50].forEach((w, i) => au.width(i + 1, w));
    return wb.toBuffer();
  }

  function geojson(p, r) {
    const rows = new Map(rowsOf(r).map(x => [x.id, x]));
    const features = [];
    for (const x of r.items) {
      if (!x.geom || x.geom.length < 2) continue;
      const row = rows.get(x.id);
      features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: x.geom.map(([lat, lon]) => [lon, lat]) },
        properties: { id: x.id, type: row.type, source: row.source, category: row.category, status: row.status, reason: row.reason, snapshot: row.snapshot, dt_min: x.dtMin, link_id: x.linkId, road: row.road, ward: row.ward, road_class: row.roadClass, direction: row.direction, period: row.period,
          argus_class: row.argus, reference_class: row.withheld ? null : row.reference || null, reference_withheld: row.withheld || undefined, issues: row.issues || undefined } });
    }
    return { type: 'FeatureCollection', name: `${p.name} validation`, generated: new Date().toISOString(),
      note: 'Road geometry from the Argus road network (OpenStreetMap contributors, ODbL). Reference values are included only where the reference licence permits redistribution. No Google Maps content or reading is included.', features };
  }

  function report(p, r, audit) {
    const o = r.overview;
    const open = rowsOf(r).filter(x => x.status !== 'Matched' && x.status !== 'Pending'), rows = open.slice(0, 400), notes = audit.filter(e => e.note && e.gmCls == null);
    const conf = M => `<table class="cm"><tr><th></th>${M.labels.map(l => `<th>${esc(l)}</th>`).join('')}<th>Recall</th><th>n</th></tr>${M.confusion.map((rw, i) => `<tr><th>${esc(M.labels[i])}</th>${rw.map((v, j) => `<td class="${i === j ? 'd' : v ? 'x' : ''}">${v}</td>`).join('')}<td>${M.perClass[i].recall == null ? '–' : M.perClass[i].recall}</td><td>${M.perClass[i].support}</td></tr>`).join('')}<tr><th>Precision</th>${M.perClass.map(pc => `<td>${pc.precision == null ? '–' : pc.precision}</td>`).join('')}<td></td><td></td></tr><tr><th>F1</th>${M.perClass.map(pc => `<td>${pc.f1 == null ? '–' : pc.f1}</td>`).join('')}<td></td><td></td></tr></table>`;
    const blocks = metricBlocks(o).map(b => `<h3>${esc(b.title)}</h3><p class="v ${b.m.verdict.outcome}">${esc(b.m.verdict.text)}</p><p>Comparisons ${b.m.n} of ${b.m.total}; agreement ${pct(b.m.agreement)}; kappa ${b.m.kappa == null ? '–' : b.m.kappa}; macro F1 ${b.m.macroF1 == null ? '–' : b.m.macroF1}; links ${b.m.links}${b.m.spatial ? `; distance to road median ${b.m.spatial.median} m (95%: ${b.m.spatial.p95} m)` : ''}${b.m.dt ? `; time difference median ${b.m.dt.median} min (largest ${b.m.dt.max} min)` : ''}.</p>${b.m.n ? conf(b.m) : ''}${b.m.reasons.length ? `<p class="small">Not verifiable or invalid: ${b.m.reasons.slice(0, 6).map(x => `${esc(x.reason)} (${x.count})`).join('; ')}.</p>` : ''}${Object.entries(b.m.strata).filter(([, g]) => g.length).map(([dim, g]) => `<p class="small"><b>${esc(dim)}</b>: ${g.map(x => `${esc(x.key)} ${x.n}${x.thin ? ' (thin)' : ''} · ${pct(x.agreement)}`).join('; ')}</p>`).join('')}<p class="small">${esc(b.m.numeric.why)}</p>`).join('');
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(p.name)} validation</title><style>
body{font:12px/1.45 Inter,Segoe UI,Arial,sans-serif;color:#13202D;margin:28px 34px}h1{font-size:20px;margin:0 0 4px;color:#12263A}h2{font-size:15px;color:#12263A;border-bottom:2px solid #E8952B;padding-bottom:3px;margin:22px 0 8px}h3{font-size:13px;margin:16px 0 4px}
.sub{color:#566779}.cats td{vertical-align:top;padding:5px 8px;border-bottom:1px solid #E1E6ED}.cats td:first-child{font-weight:600;width:30%}table{border-collapse:collapse}
.cm th,.cm td{border:1px solid #E1E6ED;padding:3px 7px;text-align:right}.cm th{background:#F3F5F8}.cm td.d{background:#E3F6EE;font-weight:600}.cm td.x{background:#FEF3F2}
.v{font-weight:600}.v.pass{color:#0B6B45}.v.fail{color:#B42318}.v.insufficient,.v.none{color:#8A5A00}.small{font-size:11px;color:#566779}
.dt{width:100%;font-size:10.5px}.dt th{background:#12263A;color:#fff;text-align:left;padding:4px}.dt td{border-bottom:1px solid #EEF1F5;padding:3px 4px;vertical-align:top}ul{padding-left:18px}
@media print{body{margin:0}h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body>
<h1>Traffic data validation: ${esc(p.name)}</h1><div class="sub">Generated ${esc(dmyhm(Date.now()))} by Replicity Argus · traffic source: ${esc(o.provider.label)}${o.provider.simulated ? ' (simulated test data)' : ''}</div>
<h2>Results by category</h2><table class="cats">${catSummary(o).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>
<h2>Metrics</h2>${blocks || '<p>No comparisons yet.</p>'}
<h2>Discrepancies</h2>${rows.length ? `<table class="dt"><tr><th>ID</th><th>Source</th><th>Status</th><th>Reason</th><th>Snapshot</th><th>Δt</th><th>Road</th><th>Ref.</th><th>Argus</th><th>Note</th></tr>${rows.map(x => `<tr><td>${esc(x.id)}</td><td>${esc(x.source)}</td><td>${esc(x.status)}</td><td>${esc(x.reason)}</td><td>${esc(x.snapshot)}</td><td>${x.dtMin == null ? '' : esc(x.dtMin)}</td><td>${esc(x.road || x.linkId)}</td><td>${esc(x.reference)}</td><td>${esc(x.argus)}</td><td>${esc(x.note)}</td></tr>`).join('')}</table>${open.length > rows.length ? '<p class="small">The first 400 are listed; the Excel export has all of them.</p>' : ''}` : '<p>No mismatches, invalid or unverifiable comparisons.</p>'}
<h2>Sources</h2>${r.refs.length ? `<ul>${r.refs.map(x => `<li><b>${esc(x.label)}</b> (${esc(x.id)}): ${esc(x.source)}; licence: ${esc(x.licence)}; ${x.sameSource ? 'same source as the capture (source consistency)' : 'independent'}; time zone ${esc(x.timezone)}; ${x.counts.usable} usable records${x.permits.redistribution ? '' : '; values withheld from exports (redistribution not declared)'}.</li>`).join('')}</ul>` : '<p>No reference datasets.</p>'}
<h2>Method</h2><ul>${METHOD.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
<h2>Limitations</h2><ul>${LIMITS_TEXT(r).map(t => `<li>${esc(t)}</li>`).join('')}</ul>
<h2>Reviewer notes</h2>${notes.length ? `${notes.length > 60 ? `<p class="small">The newest 60 of ${notes.length} notes. The Excel export lists all of them.</p>` : ''}<ul>${notes.slice(-60).map(e => `<li>${esc(dmyhm(Date.parse(e.at)))} ${esc(e.by || '')} · ${esc(e.item)}: ${esc(e.note)}</li>`).join('')}</ul>` : '<p>None.</p>'}
</body></html>`;
  }

  return { run };
}

module.exports = { register };
