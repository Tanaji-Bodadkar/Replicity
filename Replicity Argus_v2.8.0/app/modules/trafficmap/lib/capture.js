'use strict';
// Traffic snapshot capture: fetch map tiles for the study-area grid, stitch, classify,
// detect congested spots, write frame files. Plus a clock-aligned scheduler.
//
// v0.2: pixels outside a drawn study-area polygon are excluded from analysis (the captured image itself
// is kept whole: it is the observed record), frames are written atomically through a ".partial"
// folder so an interrupted capture never leaves a half-written snapshot, free disk space is checked
// first, a failed slot is retried once, and missed slots are logged when capture resumes.

const fs = require('fs');
const path = require('path');
const { net, nativeImage } = require('electron');
const geo = require('../../../core/lib/geo');
const img = require('../../../core/lib/imaging');
const P = require('../../../core/lib/projects');
const J = require('../../../core/lib/jsonfile');
const SCH = require('../../../core/lib/schedule');
const aoi = require('../../../core/lib/aoi');
const platform = require('../../../core/lib/platform');

const { PROVIDERS } = require('../../../core/lib/providers');
const PNG = require('./png');
const LV = require('./maplevels');
const view = require('./view');

const SENS = {
  high: { minBlockWeight: 3, minSpotWeight: 55 },
  normal: { minBlockWeight: 4, minSpotWeight: 90 },
  low: { minBlockWeight: 6, minSpotWeight: 160 },
};

let keys = {};           // provider -> API key (set by main from settings)
function setKeys(k) { keys = k || {}; }
const hasKey = provider => !!keys[provider];
// What is stored for the eye besides the analysed picture (setting mapDetail): the map at every zoom, as close as is reasonable
// for the size of the study area (map), up to the project's zoom (map0), one or two levels closer (map1, map2), or nothing (off).
const CLOSER = { map0: 0, map1: 1, map2: 2 };
let detail = () => 'map';
function setDetail(fn) { detail = fn; }
function viewLevels(project, grid) {
  const prov = PROVIDERS[project.provider] || PROVIDERS.google, want = detail(), closer = CLOSER[want];
  if (!prov.view || !project.bbox) return [];
  return want === 'map' ? LV.best(grid, project.bbox) : closer !== undefined ? LV.plan(grid, project.bbox, closer) : [];
}
let memory = platform.memoryProfile();
function setMemoryProfile(m) { memory = m || memory; }

async function fetchBuf(url, tries = 3) {
  let lastErr;
  for (let t = 0; t < tries; t++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 20000);
    try {
      // Never from or into the HTTP cache: a stored tile is not a new observation, and the address can hold an API key.
      const r = await net.fetch(url, { signal: ac.signal, cache: 'no-store', bypassCustomProtocolHandlers: true });
      clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
      await new Promise(res => setTimeout(res, 600 * (t + 1)));
    }
  }
  throw lastErr;
}

function decodeTile(buf) {
  const im = nativeImage.createFromBuffer(buf);
  if (im.isEmpty()) throw new Error('not an image');
  const { width, height } = im.getSize();
  if (width !== 256 || height !== 256) {
    return im.resize({ width: 256, height: 256 }).toBitmap();
  }
  return im.toBitmap();
}

async function fetchGrid(grid, urlFn, opts, onProgress) {
  const jobs = [];
  for (let ty = 0; ty < grid.ny; ty++) for (let tx = 0; tx < grid.nx; tx++) jobs.push([tx, ty]);
  const tiles = new Array(jobs.length).fill(null);
  let done = 0, missing = 0, next = 0;
  const conc = opts.concurrency || 8;
  async function worker() {
    while (next < jobs.length) {
      const j = next++;
      const [tx, ty] = jobs[j];
      try {
        tiles[ty * grid.nx + tx] = decodeTile(await fetchBuf(urlFn(grid.z, grid.x0 + tx, grid.y0 + ty, opts)));
      } catch { missing++; }
      done++;
      if (onProgress && (done % 8 === 0 || done === jobs.length)) onProgress(done, jobs.length);
    }
  }
  await Promise.all(Array.from({ length: conc }, worker));
  return { tiles, missing };
}

// Decoded base maps (no-traffic mosaics) per project. On machines with little memory the full-resolution
// bitmap is released after a few idle minutes and decoded again from base/normal_z<z>.png when needed.
const baseCache = new Map(); // projectId -> { key, normal:{buf,width,height}, small:{buf,width,height}, f, used }
setInterval(() => {
  const now = Date.now();
  for (const [id, e] of baseCache) if (now - e.used > memory.baseIdleMs) baseCache.delete(id);
}, 60000).unref();

function previewFactor(W) { return Math.max(1, Math.ceil(W / 2400)); }

async function ensureBase(project, grid, onProgress) {
  const prov = PROVIDERS[project.provider] || PROVIDERS.google;
  const key = `${project.provider}|${grid.z}|${grid.x0}|${grid.y0}|${grid.nx}|${grid.ny}|${project.labels}`;
  const cached = baseCache.get(project.id);
  if (cached && cached.key === key) { cached.used = Date.now(); return cached; }
  const bdir = path.join(P.dir(project.id), 'base');
  const meta = P.readJSON(path.join(bdir, 'meta.json'));
  const pngPath = path.join(bdir, `normal_z${grid.z}.png`);
  let normal;
  if (meta && meta.key === key && fs.existsSync(pngPath)) {
    const im = nativeImage.createFromPath(pngPath);
    const s = im.getSize();
    normal = { buf: im.toBitmap(), width: s.width, height: s.height };
  } else {
    const opts = { labels: project.labels, key: keys[project.provider], concurrency: 8 };
    const { tiles, missing } = await fetchGrid(grid, prov.normal, opts, (d, n) => onProgress && onProgress('Base map', d, n));
    if (missing > tiles.length * 0.2) throw new Error(`base map: ${missing} of ${tiles.length} tiles failed`);
    normal = img.stitch(tiles, grid.nx, grid.ny);
    J.subfolder(bdir);
    const nim = nativeImage.createFromBitmap(normal.buf, { width: normal.width, height: normal.height });
    fs.writeFileSync(pngPath, nim.toPNG());
    const f = previewFactor(normal.width);
    fs.writeFileSync(path.join(bdir, 'normal_preview.jpg'),
      nim.resize({ width: Math.ceil(normal.width / f), height: Math.ceil(normal.height / f), quality: 'best' }).toJPEG(88));
    P.writeJSON(path.join(bdir, 'meta.json'), { key, grid, width: normal.width, height: normal.height, fetched: new Date().toISOString(), missingTiles: missing });
  }
  const f = previewFactor(normal.width);
  const sw = Math.ceil(normal.width / f), sh = Math.ceil(normal.height / f);
  const small = nativeImage.createFromBitmap(normal.buf, { width: normal.width, height: normal.height })
    .resize({ width: sw, height: sh, quality: 'best' }).toBitmap();
  const entry = { key, normal, small: { buf: small, width: sw, height: sh }, f, used: Date.now() };
  baseCache.set(project.id, entry);
  return entry;
}

// Folder date and time of a snapshot in the project's time zone (without one: on the clock of this computer).
function slotLabel(d, tz) {
  if (tz && SCH.validTz(tz)) { const p = SCH.localParts(d.getTime(), tz); return { date: p.date, hhmm: SCH.fmtHM(p.min).replace(':', '') }; }
  const pad = n => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hhmm: pad(d.getHours()) + pad(d.getMinutes()) };
}

// ---------- study-area mask ----------
// Spans of mosaic pixels inside the study-area polygon, in the same Web Mercator pixel space as the tiles.
const rasterCache = new Map();
function aoiRaster(project, grid, W, H) {
  const sa = aoi.studyAreaOf(project);
  if (!sa || !sa.mask) return null;
  const hash = aoi.hash(sa.geometry);
  const key = `${hash}|${grid.z}|${grid.x0}|${grid.y0}|${W}|${H}`;
  let r = rasterCache.get(key);
  if (!r) {
    r = aoi.rasterSpans(sa.geometry, W, H, (lon, lat) => { const p = geo.latLonToPx(grid, lat, lon); return [p.x, p.y]; });
    r.hash = hash; r.kind = sa.kind; r.insidePx = aoi.insidePixels(r);
    rasterCache.set(key, r);
    while (rasterCache.size > 8) rasterCache.delete(rasterCache.keys().next().value);
  }
  return r;
}

// Re-run detection on a stored frame (after a sensitivity change, classifier update or new study area).
function analyseFrameFiles(project, fdir, base, frameMeta) {
  const prov = PROVIDERS[project.provider] || PROVIDERS.google;
  const tim = nativeImage.createFromPath(path.join(fdir, prov.overlay ? 'overlay.png' : 'traffic.png'));
  const s = tim.getSize();
  const traffic = tim.toBitmap();
  return analyse(project, traffic, s.width, s.height, base, frameMeta, fdir);
}

// fresh: { shown } for a new snapshot; shown: the same part of the map as the source draws it at that size (view.picture).
function analyse(project, trafficBuf, W, H, base, meta, fdir, fresh) {
  const prov = PROVIDERS[project.provider] || PROVIDERS.google;
  const cls = img.classify(trafficBuf, prov.overlay ? null : base.normal.buf, W, H, { overlay: prov.overlay });
  // Classification runs on the whole mosaic (so roads crossing the boundary are recognised as lines),
  // then everything outside the study area is excluded from statistics, spots, masks and matching.
  const raster = meta.grid ? aoiRaster(project, meta.grid, W, H) : null;
  if (raster) aoi.maskOutside(cls, raster);
  const st = img.stats(cls);
  const sens = SENS[(project.detection && project.detection.sensitivity) || 'normal'] || SENS.normal;
  const spots = img.findSpots(cls, W, H, sens);
  const grid = meta.grid;
  for (const sp of spots) {
    const c = geo.pxToLatLon(grid, sp.cx, sp.cy);
    sp.lat = +c.lat.toFixed(6); sp.lon = +c.lon.toFixed(6);
  }
  let viewBuf = trafficBuf;
  if (prov.overlay) {
    // Composite overlay on the base map for the "traffic view".
    viewBuf = Buffer.from(base.normal.buf);
    for (let p = 0; p < viewBuf.length; p += 4) {
      const a = trafficBuf[p + 3] / 255;
      if (a <= 0) continue;
      viewBuf[p] = trafficBuf[p] * a + viewBuf[p] * (1 - a);
      viewBuf[p + 1] = trafficBuf[p + 1] * a + viewBuf[p + 1] * (1 - a);
      viewBuf[p + 2] = trafficBuf[p + 2] * a + viewBuf[p + 2] * (1 - a);
    }
  }
  const tim = nativeImage.createFromBitmap(viewBuf, { width: W, height: H });
  if (fresh && prov.overlay) fs.writeFileSync(path.join(fdir, 'overlay.png'), nativeImage.createFromBitmap(trafficBuf, { width: W, height: H }).toPNG());
  const f = base.f;
  const pw = Math.ceil(W / f), ph = Math.ceil(H / f);
  // The small picture shows the map as the source draws it at that size. It does not depend on the analysis: when a snapshot
  // is analysed again it stays (the display tiles it was made of are not at hand then).
  const shown = fresh && fresh.shown, small = path.join(fdir, 'preview.jpg');
  if (shown) fs.writeFileSync(small, nativeImage.createFromBitmap(shown.buf, { width: shown.width, height: shown.height }).resize({ width: pw, height: ph, quality: 'best' }).toJPEG(90));
  else if (fresh || !meta.view || !fs.existsSync(small)) fs.writeFileSync(small, tim.resize({ width: pw, height: ph, quality: 'best' }).toJPEG(86));
  const pool = img.poolMax(cls, W, H, f);
  const marked = img.markedImage(base.small.buf, pool.cls, pool.width, pool.height);
  fs.writeFileSync(path.join(fdir, 'marked.jpg'), nativeImage.createFromBitmap(marked, { width: pool.width, height: pool.height }).toJPEG(88));
  const m2 = img.poolMax(cls, W, H, 2);
  fs.writeFileSync(path.join(fdir, 'mask.png'),
    nativeImage.createFromBitmap(img.maskToBGRA(m2.cls, m2.width, m2.height), { width: m2.width, height: m2.height }).toPNG());
  const frame = Object.assign({}, meta, {
    width: W, height: H, preview: { width: pw, height: ph, factor: f }, mask: { width: m2.width, height: m2.height, factor: 2 },
    stats: st, spots, sensitivity: (project.detection && project.detection.sensitivity) || 'normal',
    aoi: raster ? { masked: true, kind: raster.kind, hash: raster.hash, insidePx: raster.insidePx, totalPx: W * H } : { masked: false },
    analysedAt: new Date().toISOString(),
  });
  if (prov.simulated) frame.simulated = true;
  P.writeJSON(path.join(fdir, 'frame.json'), frame);
  return { frame, cls, viewBuf };
}

// Rough size of one stored snapshot (traffic PNG, previews, mask, display tiles), used for disk checks and estimates.
const mbPerFrame = SCH.snapshotMb;

// The map for the eye: the tiles of all zoom levels at double resolution. The snapshot is complete without them, so nothing
// that goes wrong here may keep it from being stored. → { levels, tiles, base } or null
// A service that refuses these tiles (HTTP 403, 429) is not asked for them again for an hour: the tiles that are analysed
// must not suffer from those that are only shown. provider → until when
const VIEW_REST_MS = 60 * 60000, viewRest = new Map();
async function fetchView(project, grid, prov, fopts, prog, until) {
  const levels = viewLevels(project, grid);
  if (!levels.length) return null;
  if (Date.now() < (viewRest.get(project.provider) || 0)) { P.log(project.id, 'No map tiles for display with this snapshot: the map service refused them within the last hour.'); return null; }
  // Other rounds come first: what has not arrived until they need the time is left out.
  const left = () => Math.min(view.TIME, until - Date.now());
  if (left() < 2000) { P.log(project.id, 'No map tiles for display with this snapshot: another round is due.'); return null; }
  let refused = 0;
  try {
    const get = kind => (z, x, y) => fetchBuf(prov[kind](z, x, y, Object.assign({ scale: 2 }, fopts)), 2).catch(e => { if (/^HTTP (403|429)$/.test(e.message) && ++refused === 12) viewRest.set(project.provider, Date.now() + VIEW_REST_MS); throw e; });
    // First the traffic, which belongs to this moment; the base map does not change from one minute to the next. As long as
    // there is none, it gets half of the time, also when the traffic did not arrive completely: the next snapshot has it then.
    const dir = P.dir(project.id), key = `${project.provider}|${project.labels || 'en'}`;
    const tiles = await view.fetchAll(levels, get('traffic'), { time: left() * (view.hasBase(dir, key, levels) ? 1 : 0.5), onProgress: (d, n) => prog('Map tiles for display', d, n) });
    const ok = view.enough(tiles), fail = () => { throw new Error(`${view.missing(tiles)} of ${LV.count(levels)} tiles did not arrive`); };
    if (!ok && refused) fail();
    const base = await view.ensureBase(dir, key, levels, get('normal'), { time: Math.max(1, left()), onProgress: (d, n) => prog('Base map for display', d, n) });
    if (!ok) fail();
    return { levels, tiles, base };
  } catch (e) { P.log(project.id, `No map tiles for display with this snapshot (${e.message}); it is shown from the analysed picture.`); return null; }
}

// opts.room: how long this snapshot may take (ms) without holding up another round; the tiles for display have to fit into it.
// After the last tile: the analysis, and storing the tiles for display. When time is short fewer of them arrive, and storing is quicker.
const REST_OF_ROUND = 8000, STORE_TILE_MS = 14;
const restOf = (room, shown) => Math.min(REST_OF_ROUND + shown * STORE_TILE_MS, Math.max(REST_OF_ROUND, room * 0.4));
async function captureFrame(project, opts = {}) {
  const t0 = Date.now();
  const prov = PROVIDERS[project.provider] || PROVIDERS.google;
  if (prov.needsKey && !keys[project.provider]) throw new Error(`${prov.label}: add the API key in Settings first`);
  const grid = geo.gridFor(project.bbox, project.zoom);
  const prog = opts.onProgress || (() => {});
  const free = platform.freeBytes(P.dir(project.id));
  const need = Math.max(300, mbPerFrame(grid.nx * grid.ny, LV.count(viewLevels(project, grid))) * 4) * 2 ** 20;
  if (free != null && free < need) throw Object.assign(new Error(`Not enough free disk space (${Math.round(free / 2 ** 20)} MB free, about ${Math.round(need / 2 ** 20)} MB needed). Free some space or move the projects folder in Settings.`), { code: 'LOWSPACE' });
  const base = await ensureBase(project, grid, prog);
  const when = opts.slot || new Date();
  const { date, hhmm } = slotLabel(when, project.timezone);
  const fopts = { labels: project.labels, key: keys[project.provider], concurrency: 8, slotIso: when.toISOString() };
  const { tiles, missing } = await fetchGrid(grid, prov.traffic, fopts, (d, n) => prog('Traffic tiles', d, n));
  if (missing > tiles.length * 0.25) throw new Error(`${missing} of ${tiles.length} traffic tiles failed (network or provider refused)`);
  const st = img.stitch(tiles, grid.nx, grid.ny);
  tiles.length = 0; // release the tile bitmaps before analysis
  const takenAt = opts.takenAt ? new Date(opts.takenAt) : new Date();
  const shot = await fetchView(project, grid, prov, fopts, prog, opts.room == null ? Infinity : t0 + opts.room - restOf(opts.room, LV.count(viewLevels(project, grid))));
  // Write into "<HHMM>.partial" and rename at the end: an interrupted capture never leaves a broken snapshot.
  const fdir = P.framePath(project.id, date, hhmm);
  const tmp = fdir + '.partial';
  fs.rmSync(tmp, { recursive: true, force: true });
  J.inside(P.dir(project.id), 'frames', date, hhmm + '.partial');
  prog('Analysing', 0, 1);
  const meta = { date, hhmm, takenAt: takenAt.toISOString(), provider: project.provider, zoom: grid.z, grid, missingTiles: missing, appVersion: P.APP_VERSION };
  if (opts.retry) meta.retry = opts.retry;
  let frame;
  try {
    const shown = shot && await view.picture(grid, shot.levels, shot.tiles, Math.ceil(st.width / base.f)).catch(() => null), r = analyse(project, st.buf, st.width, st.height, base, meta, tmp, { shown });
    frame = r.frame;
    await fs.promises.writeFile(path.join(tmp, 'traffic.png'), await PNG.encode(r.viewBuf, st.width, st.height));
    if (shot) {
      try { frame.view = Object.assign(await view.save(path.join(tmp, 'view.bin'), shot.base, shot.levels, shot.tiles), { area: project.bbox }); } catch (e) { fs.rmSync(path.join(tmp, 'view.bin'), { force: true }); P.log(project.id, `The map tiles for display could not be stored: ${e.message}`); }
    }
    frame.captureMs = Date.now() - t0;
    P.writeJSON(path.join(tmp, 'frame.json'), frame);
    P.commitDir(tmp, fdir);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  P.log(project.id, `Captured ${date} ${hhmm}: ${frame.spots.length} spots, CI ${frame.stats.ci}, slow ${(frame.stats.slowShare * 100).toFixed(1)}%, ${missing} missing tiles, ${(frame.captureMs / 1000).toFixed(1)} s${opts.retry ? ' (retry)' : ''}`);
  return { frame, fdir };
}

// ---------- times of the daily schedule of Argus 2.6 and earlier (captures: capturejob.js, capturerunner.js) ----------
function parseHM(s) { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + (m || 0); }
function dayStr(d) { return slotLabel(d).date; }

function nextSlot(sched, now = new Date()) {
  const I = Math.max(1, sched.intervalMin | 0);
  const a = parseHM(sched.start), b = parseHM(sched.end);
  for (let dayOff = 0; dayOff < 400; dayOff++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOff);
    const ds = dayStr(d);
    if (sched.fromDate && ds < sched.fromDate) continue;
    if (sched.toDate && ds > sched.toDate) return null;
    for (let m = Math.ceil(a / I) * I; m <= b; m += I) {
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60, 0, 0);
      if (t.getTime() > now.getTime() + 2000) return t;
    }
  }
  return null;
}
module.exports = { PROVIDERS, setKeys, setDetail, viewLevels, viewRest, setMemoryProfile, captureFrame, ensureBase, analyseFrameFiles, nextSlot, slotLabel, hasKey, previewFactor, aoiRaster, mbPerFrame };
