'use strict';
// Capture quality of stored snapshots: is the original image intact, complete and correctly placed, is it a repeat of
// an earlier capture, and has it been processed with the current road network? These checks say nothing about
// whether the provider's traffic colours are right (that needs reference data: see validation.js).
//
// The original image is what the provider delivered: traffic.png, or overlay.png for providers that send transparent
// traffic tiles (traffic.png is then a composite made by Argus). Argus never rewrites it. The tiles for display (view.bin,
// modules/trafficmap/lib/view.js) come from the provider as well: they are only shown, and once lost they cannot be loaded
// again. Every other file in a snapshot folder is derived and can be rebuilt by reprocessing.
//
// Reading and hashing a 3–4 MB original takes tens of milliseconds, so that part (inspectOriginal) runs in the
// analytics worker and is cached in <project>/qa/checks.json per file version (size and modification time). The checks
// themselves (evaluate) are cheap and recomputed on every request. Pure Node.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const png = require('../../../core/lib/png');
const geo = require('../../../core/lib/geo');
const { PROVIDERS } = require('../../../core/lib/providers');
const SCH = require('../../../core/lib/schedule');

const VERSION = 1;   // bump when inspectOriginal changes: cached inspections are redone
const DEFAULTS = {
  missingFail: 0.05,   // share of missing tiles above which a snapshot is a problem (any missing tile is a warning)
  lowTraffic: 0.25,    // traffic-coloured pixels below this share of the project's median: probably a partial render
  timeTolMin: 5,       // minutes between the scheduled slot (folder name) and the capture time before warning
  maxCaptureMin: 5,    // a capture that took longer mixes tiles from different moments
};
const DERIVED = ['preview.jpg', 'mask.png', 'marked.jpg', 'obs.bin', 'frame.json'], SHOWN = 'view.bin';
const LABELS = {
  original: 'Original image', tiles: 'Tiles', colours: 'Traffic colours', extent: 'Extent', zoom: 'Zoom',
  time: 'Capture time', duplicate: 'Duplicate', georef: 'Georeferencing', processing: 'Processing', simulated: 'Data source',
};

const providerOf = (row, project) => row.provider || (project && project.provider) || 'google';
function originalName(provider) { const p = PROVIDERS[provider]; return p && p.overlay ? 'overlay.png' : 'traffic.png'; }
function statOf(file) { try { const s = fs.statSync(file); return { size: s.size, mtimeMs: Math.round(s.mtimeMs) }; } catch { return null; } }
const sigOf = st => (st && st.size != null ? `${VERSION}:${st.size}:${st.mtimeMs}` : null);

// Files of one snapshot folder: the original, the tiles for display (null without them) and the derived ones, with sizes.
function fileTable(fdir, provider) {
  const name = originalName(provider);
  const o = statOf(path.join(fdir, name));
  const derived = [];
  let total = o ? o.size : 0, shown = null;
  let names = [];
  try { names = fs.readdirSync(fdir); } catch { /* folder gone */ }
  for (const n of names.sort()) {
    if (n === name) continue;
    const st = statOf(path.join(fdir, n));
    if (!st) continue;
    if (n === SHOWN) shown = { name: n, size: st.size }; else derived.push({ name: n, size: st.size });
    total += st.size;
  }
  return { original: o ? { name, size: o.size, mtimeMs: o.mtimeMs } : { name, missing: true }, shown, derived, totalBytes: total };
}

// Worker side: integrity and content hash of the original image.
function inspectOriginal(file) {
  let buf;
  try { buf = fs.readFileSync(file); } catch (e) { return { sha1: null, png: { ok: false, errors: [`cannot be read (${e.code || e.message})`] } }; }
  const r = png.inspect(buf);
  return { sha1: crypto.createHash('sha1').update(buf).digest('hex'), png: { ok: r.ok, width: r.width, height: r.height, errors: r.errors.slice(0, 3) } };
}

// Cache of inspections: { version, orig: { "<date> <HHMM>": { sig, sha1, png } } }.
const cacheFile = pdir => path.join(pdir, 'qa', 'checks.json');
function readCache(pdir) {
  try { const c = JSON.parse(fs.readFileSync(cacheFile(pdir), 'utf8')); if (c && c.orig) return c; } catch { /* none yet */ }
  return { version: VERSION, orig: {} };
}
function writeCache(pdir, c) {
  const f = cacheFile(pdir);
  require('../../../core/lib/jsonfile').subfolder(path.dirname(f));
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(c));
  fs.renameSync(tmp, f);
}

// Times are read and shown in the time zone of the project, like the labels of the snapshots.
const zoneOf = p => (p && SCH.validTz(p.timezone) ? p.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
const clockAt = (ms, tz) => { const x = SCH.localParts(ms, tz); return `${dmy(x.date)} ${SCH.fmtHM(x.min)}`; };
const dmy = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '–');
const mb = b => `${(b / 1048576).toFixed(1)} MB`;
const nfmt = v => Math.round(v).toLocaleString('en-IN');
const minText = m => (m >= 90 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`);

// Share of the box a covered by the box b (both { s, w, n, e }).
function covered(a, b) {
  const s = Math.max(a.s, b.s), n = Math.min(a.n, b.n), w = Math.max(a.w, b.w), e = Math.min(a.e, b.e);
  const area = (a.n - a.s) * (a.e - a.w);
  return n > s && e > w && area > 0 ? ((n - s) * (e - w)) / area : 0;
}
const sameGrid = (a, b) => a && b && a.z === b.z && a.x0 === b.x0 && a.y0 === b.y0 && a.nx === b.nx && a.ny === b.ny;

// rows: P.frames() rows in time order. ctx: { project, orig: cache.orig, files: { key: fileTable }, obsNet: { key: stamp },
// netFetched, settings, now }. Returns { results: { key: { status, checks } }, summary }.
function evaluate(rows, ctx) {
  const st = Object.assign({}, DEFAULTS, ctx.settings || {});
  const p = ctx.project || {};
  const now = ctx.now || Date.now(), tz = zoneOf(p), dmyhm = ms => clockAt(ms, tz), dayOf = iso => (Number.isFinite(Date.parse(iso)) ? dmy(SCH.localParts(Date.parse(iso), tz).date) : '–');
  const traffic = rows.map(r => r.stats && r.stats.trafficPx).filter(v => v > 0).sort((a, b) => a - b);
  const median = traffic.length ? traffic[Math.floor(traffic.length / 2)] : 0;
  const firstBy = new Map();
  const results = {};
  const summary = { checked: rows.length, ok: 0, warning: 0, problem: 0, notInspected: 0, byCheck: {} };
  for (const r of rows) {
    const key = r.key || `${r.date} ${r.hhmm}`;
    const files = (ctx.files || {})[key] || null;
    const oi = (ctx.orig || {})[key];
    const fresh = oi && files && !files.original.missing && oi.sig === sigOf(files.original);
    const checks = [];
    const add = (id, status, detail) => checks.push({ id, label: LABELS[id], status, detail });

    // Original image: present, intact, the size the record says.
    if (!files || files.original.missing) add('original', 'fail', `The captured image (${files ? files.original.name : 'traffic.png'}) is missing.`);
    else if (!fresh) { add('original', 'info', 'Not checked yet.'); summary.notInspected++; }
    else if (!oi.png.ok) add('original', 'fail', `The captured image is damaged: ${oi.png.errors.join('; ')}.`);
    else if (r.width && r.height && (oi.png.width !== r.width || oi.png.height !== r.height)) add('original', 'fail', `The image is ${oi.png.width} × ${oi.png.height} px but the snapshot record says ${r.width} × ${r.height}.`);
    else add('original', 'pass', `${oi.png.width} × ${oi.png.height} px PNG, ${mb(files.original.size)}, intact.`);

    // Tiles: the capture keeps a snapshot with up to a quarter of its tiles missing.
    const g = r.grid;
    const nTiles = g ? g.nx * g.ny : null;
    const miss = r.missing || 0;
    if (!miss) add('tiles', 'pass', nTiles ? `All ${nfmt(nTiles)} tiles received.` : 'No missing tiles recorded.');
    else {
      const share = nTiles ? miss / nTiles : 1;
      add('tiles', share > st.missingFail ? 'fail' : 'warn', `${nfmt(miss)} of ${nTiles ? nfmt(nTiles) : '?'} tiles missing (${(share * 100).toFixed(1)}%): those areas have no traffic colour in this snapshot.`);
    }

    // Traffic colours: none at all means a blank or failed render; far fewer than usual, a partial one.
    const tp = r.stats ? r.stats.trafficPx : null;
    if (tp == null) add('colours', 'fail', 'No analysis results: the snapshot was never analysed.');
    else if (tp === 0) add('colours', 'fail', 'No traffic colours at all: a blank or failed map render.');
    else if (median && tp < st.lowTraffic * median) add('colours', 'warn', `Only ${Math.round((tp / median) * 100)}% of the usual traffic colour (${nfmt(tp)} px; median ${nfmt(median)} px): possibly a partial render.`);
    else add('colours', 'pass', `${nfmt(tp)} traffic-coloured pixels${median ? ` (project median ${nfmt(median)})` : ''}.`);

    // Georeferencing: Web Mercator tiles; the image must be exactly the tile grid.
    if (!g) add('georef', 'fail', 'No tile grid recorded: the snapshot cannot be placed on the map.');
    else if (r.width && r.height && (r.width !== g.nx * geo.TILE || r.height !== g.ny * geo.TILE)) add('georef', 'fail', `The image (${r.width} × ${r.height} px) does not match its tile grid (${g.nx} × ${g.ny} tiles of ${geo.TILE} px).`);
    else if (r.zoom != null && g.z !== r.zoom) add('georef', 'fail', `The tile grid is at zoom ${g.z} but the snapshot says zoom ${r.zoom}.`);
    else {
      const b = geo.gridBounds(g);
      add('georef', 'pass', `Web Mercator tiles, zoom ${g.z}, ${g.nx} × ${g.ny} tiles; ${geo.metresPerPx((b.n + b.s) / 2, g.z).toFixed(1)} m per pixel; ${b.s.toFixed(4)}–${b.n.toFixed(4)} N, ${b.w.toFixed(4)}–${b.e.toFixed(4)} E.`);
    }

    // Extent: does the snapshot cover the current study area?
    if (g && p.bbox) {
      const cov = covered(p.bbox, geo.gridBounds(g));
      if (cov < 0.995) add('extent', 'fail', `Covers ${Math.round(cov * 100)}% of the current study area (the area was changed after this capture).`);
      else if (!sameGrid(g, geo.gridFor(p.bbox, g.z))) add('extent', 'pass', 'Covers the whole current study area (captured with a larger extent).');
      else add('extent', 'pass', 'Covers the whole current study area.');
    }

    // Zoom: road widths and colour detection depend on it.
    if (r.zoom != null && p.zoom != null && r.zoom !== p.zoom) add('zoom', 'warn', `Captured at zoom ${r.zoom}; the project now captures at zoom ${p.zoom}. Figures are comparable only with care.`);
    else if (r.zoom != null) add('zoom', 'pass', `Zoom ${r.zoom}, as the project.`);

    // Capture time: the folder is the scheduled slot (time zone of the project; the computer's clock before 2.7, so a
    // snapshot of another time zone is reported here); takenAt is when the tiles were in.
    if (!r.takenAt) add('time', 'warn', 'No capture time recorded; the scheduled slot is used instead.');
    else {
      const t = Date.parse(r.takenAt);
      const slot = SCH.instant(r.date, +r.hhmm.slice(0, 2) * 60 + +r.hhmm.slice(2), tz);
      const lag = (t - slot) / 60000;
      if (!Number.isFinite(t)) add('time', 'fail', `The capture time "${r.takenAt}" cannot be read.`);
      else if (t > now + 5 * 60000) add('time', 'fail', `The capture time ${dmyhm(t)} is in the future: the computer clock was wrong.`);
      else if (lag < -1 || lag > st.timeTolMin) add('time', 'warn', `Filed under ${r.hhmm.slice(0, 2)}:${r.hhmm.slice(2)} but taken at ${dmyhm(t).slice(11)} (${lag < 0 ? minText(-lag) + ' earlier' : minText(lag) + ' later'}): the traffic shown is of the capture time.`);
      else if (r.captureMs && r.captureMs > st.maxCaptureMin * 60000) add('time', 'warn', `The capture took ${minText(r.captureMs / 60000)}: tiles show slightly different moments.`);
      else add('time', 'pass', `Taken ${dmyhm(t)}${r.captureMs ? `, in ${Math.max(1, Math.round(r.captureMs / 1000))} s` : ''}.`);
    }

    // Duplicate: the same image bytes as an earlier snapshot (for example a cached map served again).
    if (fresh && oi.sha1) {
      const first = firstBy.get(oi.sha1);
      if (first) add('duplicate', 'fail', `Identical to the snapshot of ${dmy(first.date)} ${first.hhmm.slice(0, 2)}:${first.hhmm.slice(2)}: the same map was served again (by the provider or a network cache), so it shows the traffic of that earlier moment. Counting both counts one moment twice.`);
      else { firstBy.set(oi.sha1, r); add('duplicate', 'pass', 'Not a repeat of an earlier snapshot.'); }
    }

    // Processing: analysed, derived files present, matched to the current road network.
    const missingDerived = files ? ['preview.jpg', 'mask.png'].filter(n => !files.derived.some(x => x.name === n)) : [];
    if (!r.analysedAt) add('processing', 'fail', 'Not analysed.');
    else if (missingDerived.length) add('processing', 'warn', `Derived files missing (${missingDerived.join(', ')}): reprocess the snapshot.`);
    else if (ctx.netFetched && !(ctx.obsNet || {})[key]) add('processing', 'warn', 'Not matched to the road network yet: prepare it on the Links screen or reprocess.');
    else if (ctx.netFetched && ctx.obsNet[key] !== ctx.netFetched) add('processing', 'warn', `Matched to an earlier road network (fetched ${dayOf(ctx.obsNet[key])}); the current one was fetched ${dayOf(ctx.netFetched)}. Prepare or reprocess.`);
    else add('processing', 'pass', `Analysed ${dmyhm(Date.parse(r.analysedAt))}${ctx.netFetched ? `; matched to the road network fetched ${dayOf(ctx.netFetched)}` : '; no road network yet'}.`);

    if (r.simulated) add('simulated', 'info', 'Simulated test tiles (development only): not real traffic.');

    const status = checks.some(c => c.status === 'fail') ? 'problem' : checks.some(c => c.status === 'warn') ? 'warning' : 'ok';
    summary[status]++;
    for (const c of checks) if (c.status === 'warn' || c.status === 'fail') {
      const b = summary.byCheck[c.id] || (summary.byCheck[c.id] = { label: c.label, warn: 0, fail: 0 });
      b[c.status]++;
    }
    results[key] = { status, checks };
  }
  return { results, summary };
}

module.exports = { VERSION, DEFAULTS, DERIVED, LABELS, providerOf, originalName, fileTable, sigOf, inspectOriginal, readCache, writeCache, evaluate };
