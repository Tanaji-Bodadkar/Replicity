'use strict';
// Snapshots screen, main-process side: the stored snapshots with their capture-quality checks, thumbnails, details,
// review state (valid / invalid, i.e. left out of the analysis), reprocessing, deletion to the system trash and the
// storage folder.
//
// Originals are never modified: reprocessing rebuilds only the derived files and checks the original's hash before
// and after. Deleting moves the snapshot folder to the system trash (or to <project>/.deleted/ when there is none).
// Review changes, reprocessing and deletions are written to the snapshot audit trail (qa/audit.json).
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { nativeImage, shell } = require('electron');
const P = require('../../core/lib/projects');
const J = require('../../core/lib/jsonfile');
const Q = require('./lib/snapqa');
const png = require('../../core/lib/png');
const geo = require('../../core/lib/geo');
const obsf = require('../../core/lib/obs');
const soft = require('../../core/lib/soft');
const FIG = soft(() => require('../explain/lib/figures'), { roadRanking: () => [] });
const { networkHeader } = require('../../core/lib/roads');
const { PROVIDERS } = require('../../core/lib/providers');

const KEY_RE = /^(\d{4}-\d{2}-\d{2}) (\d{4})$/;
const THUMB_W = 360;
const BATCH = 16;   // originals inspected per worker call (progress is reported between calls)
const who = () => { try { return os.userInfo().username; } catch { return ''; } };
const sha1 = file => crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
function split(key) {
  const m = KEY_RE.exec(String(key));
  if (!m) throw new Error(`Not a snapshot: ${key}`);
  return { key: m[0], date: m[1], hhmm: m[2] };
}
const thumbFile = (id, date, hhmm) => path.join(P.dir(id), 'cache', 'thumbs', `${date}_${hhmm}.jpg`);

function register(ctx) {
  const { handle, send, logger, testMode, analytics } = ctx;
  const qaJobs = new Map();

  // Capture-quality checks for every snapshot. inspect: also check the originals not inspected yet (in the worker,
  // with progress); otherwise only cached inspections are used and the rest is reported as pending.
  async function runQa(id, o = {}) {
    const p = P.need(id);
    const pdir = P.dir(id);
    await P.warm(id);
    const rows = P.frames(id);
    const cache = Q.readCache(pdir);
    const files = {}, need = [];
    for (const r of rows) {
      const fdir = P.framePath(id, r.date, r.hhmm);
      const ft = Q.fileTable(fdir, Q.providerOf(r, p));
      files[r.key] = ft;
      const sig = Q.sigOf(ft.original);
      if (sig && (!cache.orig[r.key] || cache.orig[r.key].sig !== sig)) need.push({ key: r.key, file: path.join(fdir, ft.original.name), sig });
    }
    let dirty = false;
    for (const k of Object.keys(cache.orig)) if (!files[k]) { delete cache.orig[k]; dirty = true; }
    if (o.inspect && need.length) {
      for (let i = 0; i < need.length; i += BATCH) {
        const part = need.slice(i, i + BATCH);
        Object.assign(cache.orig, await analytics.call('snapshots/inspect', { items: part }));
        Q.writeCache(pdir, cache);
        dirty = false;
        send('snapshots:job', { projectId: id, kind: 'qa', state: 'running', done: Math.min(need.length, i + part.length), total: need.length });
      }
    }
    if (dirty) Q.writeCache(pdir, cache);
    const obsNet = {};
    for (const r of rows) { const h = obsf.header(P.framePath(id, r.date, r.hhmm)); obsNet[r.key] = h ? h.net : null; }
    const head = networkHeader(path.join(pdir, 'context', 'network.json'));
    const ev = Q.evaluate(rows, { project: p, orig: cache.orig, files, obsNet, netFetched: head ? head.fetched : null, settings: p.qaSettings });
    const prov = PROVIDERS[p.provider];
    return {
      provider: { id: p.provider, label: prov ? prov.label : p.provider, simulated: !!(prov && prov.simulated) },
      summary: Object.assign(ev.summary, { excluded: rows.filter(r => r.excluded).length, valid: rows.filter(r => r.review === 'valid').length, pending: o.inspect ? 0 : need.length }),
      snapshots: rows.map(r => {
        const q = ev.results[r.key], f = files[r.key];
        return {
          key: r.key, date: r.date, hhmm: r.hhmm, takenAt: r.takenAt || null, review: r.review, reason: r.reason, excluded: r.excluded,
          status: q.status, checks: q.checks, simulated: r.simulated, missing: r.missing, width: r.width, height: r.height, zoom: r.zoom,
          trafficPx: r.stats ? r.stats.trafficPx : null, slowShare: r.stats ? r.stats.slowShare : null, ci: r.stats ? r.stats.ci : null,
          congKm: r.links ? r.links.congKm : null, spots: r.spots, bytes: f.totalBytes, originalBytes: f.original.size || 0,
        };
      }),
    };
  }
  function qaOnce(id, o) {
    if (!o.inspect) return runQa(id, o);
    if (qaJobs.has(id)) return qaJobs.get(id);
    const pr = runQa(id, o).finally(() => { qaJobs.delete(id); send('snapshots:job', { projectId: id, kind: 'qa', state: 'done' }); });
    qaJobs.set(id, pr);
    return pr;
  }

  handle('snapshots:list', id => qaOnce(id, { inspect: false }));
  handle('snapshots:qa', id => qaOnce(id, { inspect: true }));

  // Thumbnail (cached in cache/thumbs/, rebuilt when the preview is newer). Returns { rel, v } for argus:// URLs.
  handle('snapshots:thumb', (id, key) => {
    const { date, hhmm } = split(key);
    const fdir = P.framePath(id, date, hhmm);
    const src = ['preview.jpg', 'traffic.png'].map(n => path.join(fdir, n)).find(f => fs.existsSync(f));
    if (!src) return null;
    const out = thumbFile(id, date, hhmm);
    const s = fs.statSync(src);
    let t = null;
    try { t = fs.statSync(out); } catch { /* not made yet */ }
    if (!t || t.mtimeMs < s.mtimeMs) {
      const im = nativeImage.createFromPath(src);
      if (im.isEmpty()) return null;
      J.inside(P.dir(id), 'cache', 'thumbs');
      fs.writeFileSync(out, im.resize({ width: THUMB_W, quality: 'good' }).toJPEG(78));
      t = fs.statSync(out);
    }
    return { rel: `cache/thumbs/${date}_${hhmm}.jpg`, v: Math.round(t.mtimeMs) };
  });

  // Everything recorded about one snapshot, for the detail panel.
  handle('snapshots:detail', (id, key) => {
    const { date, hhmm } = split(key);
    const p = P.load(id);
    const fr = P.frame(id, date, hhmm);
    if (!fr) throw new Error('This snapshot no longer exists.');
    const fdir = P.framePath(id, date, hhmm);
    const provId = fr.provider || p.provider;
    const prov = PROVIDERS[provId];
    const b = fr.grid ? geo.gridBounds(fr.grid) : null;
    const h = obsf.header(fdir);
    const head = networkHeader(path.join(P.dir(id), 'context', 'network.json'));
    const sa = p.studyArea || {};
    return {
      key: `${date} ${hhmm}`, date, hhmm, takenAt: fr.takenAt || null, folder: fdir,
      source: { id: provId, label: prov ? prov.label : provId, simulated: !!(fr.simulated || (prov && prov.simulated)), original: Q.originalName(provId) },
      image: { width: fr.width || null, height: fr.height || null, preview: fr.preview || null },
      shown: fr.view ? { zooms: fr.view.levels.map(l => l.z), tiles: fr.view.levels.reduce((n, l) => n + l.nx * l.ny, 0), missing: fr.view.missing || 0 } : null,
      capture: { captureMs: fr.captureMs || null, missingTiles: fr.missingTiles || 0, tiles: fr.grid ? fr.grid.nx * fr.grid.ny : null, appVersion: fr.appVersion || null },
      georef: fr.grid ? { crs: 'Web Mercator (EPSG:3857) tiles', zoom: fr.grid.z, grid: fr.grid, bounds: b, mpp: geo.metresPerPx((b.n + b.s) / 2, fr.grid.z) } : null,
      studyArea: { kind: sa.kind || 'rectangle', name: sa.name || '', masked: !!(fr.aoi && fr.aoi.masked), insideShare: fr.aoi && fr.aoi.totalPx ? fr.aoi.insidePx / fr.aoi.totalPx : null },
      processing: { analysedAt: fr.analysedAt || null, sensitivity: fr.sensitivity || null, matchedAt: fr.matchedAt || null, obsNet: h ? h.net : null, netFetched: head ? head.fetched : null, wards: fr.wards ? fr.wards.v : null },
      results: { stats: fr.stats || null, spots: (fr.spots || []).length, links: fr.linkSummary || null, roads: FIG.roadRanking(fr.links).slice(0, 4) },
      files: Q.fileTable(fdir, provId),
      audit: P.qaAudit(id).entries.filter(e => (e.keys || []).includes(`${date} ${hhmm}`)),
    };
  });

  handle('snapshots:setState', (id, keys, state, reason) => {
    const ks = (keys || []).map(k => split(k).key);
    if (state === 'invalid' && !String(reason || '').trim()) throw new Error('Say why the snapshot is invalid.');
    P.setQa(id, ks, state, String(reason || '').trim().slice(0, 500), { by: who() });
    send('frames:changed', { projectId: id });
    return { changed: ks.length };
  });

  // Reprocess: rebuild the derived files of stored snapshots from their originals with the current detection
  // settings, study area and road network.
  const reJobs = new Map();
  const brief = f => (f ? { trafficPx: f.stats ? f.stats.trafficPx : null, slowShare: f.stats ? f.stats.slowShare : null, ci: f.stats ? f.stats.ci : null, spots: (f.spots || []).length, congKm: f.linkSummary ? f.linkSummary.congKm : null, sensitivity: f.sensitivity || null } : null);
  handle('snapshots:reprocess', async (id, keys) => {
    if (reJobs.has(id)) throw new Error('Reprocessing is already running for this project.');
    const p = P.load(id);
    const list = (keys || []).map(split);
    const ctl = new AbortController();
    reJobs.set(id, ctl);
    const done = [], failed = [], skipped = [];
    const head = networkHeader(path.join(P.dir(id), 'context', 'network.json'));
    try {
      for (const [i, k] of list.entries()) {
        if (ctl.signal.aborted) break;
        send('snapshots:job', { projectId: id, kind: 'reprocess', state: 'running', done: i, total: list.length });
        const meta = P.frame(id, k.date, k.hhmm);
        const fdir = P.framePath(id, k.date, k.hhmm);
        const provId = meta && (meta.provider || p.provider);
        const reason = !meta ? 'the snapshot no longer exists'
          : !PROVIDERS[provId] ? (provId === 'mock' ? 'simulated test snapshots can only be reprocessed in a development run' : `the provider "${provId}" is not available`)
            : !meta.grid ? 'no tile grid is recorded'
              : !fs.existsSync(path.join(fdir, Q.originalName(provId))) ? 'the captured image is missing' : null;
        if (reason) { skipped.push({ key: k.key, reason }); continue; }
        const orig = path.join(fdir, Q.originalName(provId));
        try {
          // A damaged original is not analysed again: image decoders fill in missing rows and the result would look valid.
          const buf = fs.readFileSync(orig);
          const chk = png.inspect(buf);
          if (!chk.ok) throw new Error(`the original image is damaged (${chk.errors[0]})`);
          const h0 = crypto.createHash('sha1').update(buf).digest('hex');
          const before = brief(meta);
          const proj = Object.assign({}, p, { provider: provId });
          const base = await ctx.service('trafficmap').ensureBase(proj, meta.grid);
          ctx.service('trafficmap').analyse(proj, fdir, base, meta);
          if (head) ctx.service('roads').match(p, k.date, k.hhmm);
          if (sha1(orig) !== h0) throw new Error('the original image changed during reprocessing');
          try { fs.unlinkSync(thumbFile(id, k.date, k.hhmm)); } catch { /* none */ }
          done.push({ key: k.key, before, after: brief(P.frame(id, k.date, k.hhmm)), originalSha1: h0 });
        } catch (e) {
          failed.push({ key: k.key, reason: e.message });
          logger.warn(`Reprocessing ${k.key} failed: ${e.message}`);
        }
        await new Promise(r => setImmediate(r));
      }
    } finally { reJobs.delete(id); }
    const cancelled = ctl.signal.aborted;
    if (done.length || failed.length) {
      P.qaLog(id, { action: 'reprocess', keys: done.map(d => d.key), by: who(), reason: '', detail: { done, failed, skipped, cancelled } });
      P.log(id, `Reprocessed ${done.length} snapshot${done.length === 1 ? '' : 's'}${failed.length ? `, ${failed.length} failed` : ''}${cancelled ? ' (cancelled)' : ''}.`);
      send('frames:changed', { projectId: id });
    }
    send('snapshots:job', { projectId: id, kind: 'reprocess', state: cancelled ? 'cancelled' : 'done', done: done.length, total: list.length });
    return { done, failed, skipped, cancelled };
  });
  handle('snapshots:reprocessCancel', id => { const c = reJobs.get(id); if (c) c.abort(); return !!c; });

  // Delete: each snapshot folder goes to the system trash (recoverable); without a trash it is moved to
  // <project>/.deleted/frames/. The audit trail keeps what was deleted, by whom and why.
  handle('snapshots:delete', async (id, keys, reason) => {
    const pdir = P.dir(id);
    const cache = Q.readCache(pdir);
    const out = [];
    for (const k of (keys || []).map(split)) {
      const fdir = P.framePath(id, k.date, k.hhmm);
      if (!fs.existsSync(path.join(fdir, 'frame.json'))) continue;
      let where = null;
      if (!testMode) { try { await shell.trashItem(fdir); where = 'trash'; } catch (e) { logger.warn(`Moving ${fdir} to the trash failed: ${e.message}`); } }
      if (!where) {
        const dest = path.join(J.inside(pdir, '.deleted', 'frames'), `${k.date}_${k.hhmm}_${new Date().toISOString().replace(/[:.]/g, '-')}`);
        fs.renameSync(fdir, dest);
        where = path.relative(pdir, dest);
      }
      try { const dd = path.dirname(fdir); if (!fs.readdirSync(dd).length) fs.rmdirSync(dd); } catch { /* not empty */ }
      P.setQa(id, [k.key], 'clear', '', { log: false });
      try { fs.unlinkSync(thumbFile(id, k.date, k.hhmm)); } catch { /* none */ }
      delete cache.orig[k.key];
      out.push({ key: k.key, where });
    }
    if (out.length) {
      Q.writeCache(pdir, cache);
      P.qaLog(id, { action: 'delete', keys: out.map(o => o.key), by: who(), reason: String(reason || '').slice(0, 500), detail: { where: Object.fromEntries(out.map(o => [o.key, o.where])) } });
      P.log(id, `Deleted ${out.length} snapshot${out.length === 1 ? '' : 's'} (${out[0].where === 'trash' ? 'moved to the trash' : 'moved to .deleted'}).`);
      send('frames:changed', { projectId: id });
    }
    return out;
  });

  // Storage folder: the snapshots folder, or one snapshot with its original selected.
  handle('snapshots:openFolder', (id, key) => {
    const target = key ? (() => { const { date, hhmm } = split(key); const fdir = P.framePath(id, date, hhmm); const f = P.frame(id, date, hhmm); return path.join(fdir, Q.originalName((f && f.provider) || P.load(id).provider)); })() : path.join(P.dir(id), 'frames');
    if (testMode) return { path: target };
    if (key) shell.showItemInFolder(target); else shell.openPath(target);
    return { path: target };
  });

  handle('snapshots:audit', id => P.qaAudit(id).entries.slice(-500));
  // For the Validation screen: the same quality results (shared with a run in progress).
  return { runQa: (id, o = {}) => qaOnce(id, o) };
}

module.exports = { register, split };
