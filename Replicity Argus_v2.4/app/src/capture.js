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
const geo = require('./geo');
const img = require('./imaging');
const P = require('./projects');
const aoi = require('./aoi');
const platform = require('./platform');

const { PROVIDERS } = require('./providers');

const SENS = {
  high: { minBlockWeight: 3, minSpotWeight: 55 },
  normal: { minBlockWeight: 4, minSpotWeight: 90 },
  low: { minBlockWeight: 6, minSpotWeight: 160 },
};

let keys = {};           // provider -> API key (set by main from settings)
function setKeys(k) { keys = k || {}; }
let memory = platform.memoryProfile();
function setMemoryProfile(m) { memory = m || memory; }

async function fetchBuf(url, tries = 3) {
  let lastErr;
  for (let t = 0; t < tries; t++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 20000);
    try {
      const r = await net.fetch(url, { signal: ac.signal, bypassCustomProtocolHandlers: true });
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
    fs.mkdirSync(bdir, { recursive: true });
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

function slotLabel(d) {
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
  return analyse(project, traffic, s.width, s.height, base, frameMeta, fdir, false);
}

function analyse(project, trafficBuf, W, H, base, meta, fdir, writeTraffic) {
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
  if (writeTraffic) fs.writeFileSync(path.join(fdir, 'traffic.png'), tim.toPNG());
  if (writeTraffic && prov.overlay) fs.writeFileSync(path.join(fdir, 'overlay.png'), nativeImage.createFromBitmap(trafficBuf, { width: W, height: H }).toPNG());
  const f = base.f;
  const pw = Math.ceil(W / f), ph = Math.ceil(H / f);
  fs.writeFileSync(path.join(fdir, 'preview.jpg'), tim.resize({ width: pw, height: ph, quality: 'best' }).toJPEG(86));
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
  return { frame, cls };
}

// Rough size of one stored snapshot (traffic PNG, previews, mask), used for disk checks and estimates.
function mbPerFrame(tiles) { return tiles * 0.045; }

async function captureFrame(project, opts = {}) {
  const t0 = Date.now();
  const prov = PROVIDERS[project.provider] || PROVIDERS.google;
  if (prov.needsKey && !keys[project.provider]) throw new Error(`${prov.label}: add the API key in Settings first`);
  const grid = geo.gridFor(project.bbox, project.zoom);
  const prog = opts.onProgress || (() => {});
  const free = platform.freeBytes(P.dir(project.id));
  const need = Math.max(300, mbPerFrame(grid.nx * grid.ny) * 4) * 2 ** 20;
  if (free != null && free < need) throw new Error(`Not enough free disk space (${Math.round(free / 2 ** 20)} MB free, about ${Math.round(need / 2 ** 20)} MB needed). Free some space or move the projects folder in Settings.`);
  const base = await ensureBase(project, grid, prog);
  const when = opts.slot || new Date();
  const { date, hhmm } = slotLabel(when);
  const fopts = { labels: project.labels, key: keys[project.provider], concurrency: 8, slotIso: when.toISOString() };
  const { tiles, missing } = await fetchGrid(grid, prov.traffic, fopts, (d, n) => prog('Traffic tiles', d, n));
  if (missing > tiles.length * 0.25) throw new Error(`${missing} of ${tiles.length} traffic tiles failed (network or provider refused)`);
  const st = img.stitch(tiles, grid.nx, grid.ny);
  tiles.length = 0; // release the tile bitmaps before analysis
  // Write into "<HHMM>.partial" and rename at the end: an interrupted capture never leaves a broken snapshot.
  const fdir = P.framePath(project.id, date, hhmm);
  const tmp = fdir + '.partial';
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  prog('Analysing', 0, 1);
  const takenAt = opts.takenAt ? new Date(opts.takenAt) : new Date();
  const meta = { date, hhmm, takenAt: takenAt.toISOString(), provider: project.provider, zoom: grid.z, grid, missingTiles: missing, appVersion: P.APP_VERSION };
  if (opts.retry) meta.retry = opts.retry;
  let frame;
  try {
    ({ frame } = analyse(project, st.buf, st.width, st.height, base, meta, tmp, true));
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

// ---------- scheduler ----------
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
// Scheduled slots between two times that have no stored snapshot (capture was not running).
function missedSlots(sched, since, until, have) {
  const out = [];
  let t = nextSlot(sched, since);
  for (let guard = 0; t && t < until && guard < 5000; guard++) {
    const { date, hhmm } = slotLabel(t);
    if (!have.has(date + hhmm)) out.push(t);
    t = nextSlot(sched, t);
  }
  return out;
}
const TRANSIENT = /tiles failed|network|fetch|timed? ?out|ECONN|ENOTFOUND|EAI_AGAIN|HTTP 5\d\d|HTTP 429|abort/i;
const RETRY_MS = +process.env.ARGUS_RETRY_MS || 75000; // tests shorten it

// One capturing process per project: the app window and a headless capture process would
// otherwise both write the same slot. The lock holds the pid and the time of its last capture.
function lockPath(id) { return path.join(P.dir(id), 'capture.lock'); }
function otherCapturer(p) {
  try {
    const l = JSON.parse(fs.readFileSync(lockPath(p.id), 'utf8'));
    if (!l.pid || l.pid === process.pid) return null;
    const staleMs = (2 * Math.max(1, p.schedule.intervalMin | 0) + 5) * 60000;
    if (Date.now() - Date.parse(l.at) > staleMs) return null;
    process.kill(l.pid, 0); // throws if that process is gone
    return l.pid;
  } catch { return null; }
}
function holdLock(id) { try { fs.writeFileSync(lockPath(id), JSON.stringify({ pid: process.pid, at: new Date().toISOString() })); } catch { /* ignore */ } }
function releaseLock(id) {
  try { const l = JSON.parse(fs.readFileSync(lockPath(id), 'utf8')); if (l.pid === process.pid) fs.unlinkSync(lockPath(id)); } catch { /* ignore */ }
}

class Scheduler {
  constructor(getProject, emit) {
    this.getProject = getProject; this.emit = emit || (() => {});
    this.timer = null; this.retryTimer = null; this.busy = false; this.next = null; this.projectId = null; this.progress = null;
    this.last = null; // { ok, date, hhmm, at, error }
  }
  status() {
    return { running: !!this.timer || this.busy, projectId: this.projectId, next: this.next ? this.next.toISOString() : null, busy: this.busy, progress: this.progress, last: this.last, retryPending: !!this.retryTimer };
  }
  start(projectId) {
    this.stop();
    this.projectId = projectId;
    const p = this.getProject(projectId);
    if (p) this.recover(p);
    this.arm();
  }
  // Clean up after an interrupted session and record what was missed while Argus was not running.
  recover(p) {
    try {
      for (const r of P.recoverPartials(p.id)) P.log(p.id, `Removed an incomplete snapshot ${r} (capture was interrupted).`);
      const frames = P.frames(p.id);
      if (!frames.length) return;
      const lastF = frames[frames.length - 1];
      const since = new Date(+lastF.date.slice(0, 4), +lastF.date.slice(5, 7) - 1, +lastF.date.slice(8), +lastF.hhmm.slice(0, 2), +lastF.hhmm.slice(2), 30);
      const have = new Set(frames.map(f => f.date + f.hhmm));
      const missed = missedSlots(p.schedule, since, new Date(Date.now() - 60000), have);
      if (missed.length) {
        const a = slotLabel(missed[0]), b = slotLabel(missed[missed.length - 1]);
        P.log(p.id, `${missed.length} scheduled snapshot${missed.length === 1 ? ' was' : 's were'} missed while capture was not running (${a.date} ${a.hhmm} to ${b.date} ${b.hhmm}).`);
      }
    } catch (e) { P.log(p.id, 'Recovery check failed: ' + e.message); }
  }
  stop() {
    if (this.timer) clearTimeout(this.timer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.timer = null; this.retryTimer = null; this.next = null;
    if (this.projectId) releaseLock(this.projectId);
    this.emit(this.status());
  }
  arm() {
    const p = this.getProject(this.projectId);
    if (!p) return this.stop();
    this.next = nextSlot(p.schedule);
    if (!this.next) { P.log(p.id, 'Schedule finished.'); this.timer = null; releaseLock(p.id); this.emit(this.status()); return; }
    const ms = Math.min(this.next.getTime() - Date.now(), 2 ** 31 - 1);
    this.timer = setTimeout(() => this.fire(this.next), Math.max(0, ms));
    this.emit(this.status());
  }
  async fire(slot) {
    await this.runOnce(slot);
    if (this.projectId) this.arm();
  }
  async runOnce(slot, opts = {}) {
    const p = this.getProject(this.projectId);
    if (!p) return null;
    if (this.busy) { P.log(p.id, 'Previous capture still running; slot skipped.'); return null; }
    const other = otherCapturer(p);
    if (other) { P.log(p.id, `Another Argus process (pid ${other}) is capturing this project; slot skipped.`); this.emit(Object.assign(this.status(), { error: `Another Argus process (pid ${other}) is already capturing this project.` })); return null; }
    holdLock(p.id);
    this.busy = true; this.emit(this.status());
    try {
      const r = await captureFrame(p, {
        slot, retry: opts.retry, onProgress: (stage, d, n) => { this.progress = { stage, done: d, total: n, startedAt: this.progress && this.progress.startedAt || Date.now() }; this.emit(this.status()); },
      });
      this.last = { ok: true, date: r.frame.date, hhmm: r.frame.hhmm, at: new Date().toISOString(), spots: r.frame.spots.length };
      this.emit(Object.assign(this.status(), { captured: { date: r.frame.date, hhmm: r.frame.hhmm } }));
      if (this.onCaptured) { this.progress = { stage: 'Matching roads', done: 0, total: 1 }; this.emit(this.status()); await this.onCaptured(p, r); }
      return r.frame;
    } catch (e) {
      P.log(p.id, 'Capture failed: ' + e.message);
      this.last = { ok: false, at: new Date().toISOString(), error: e.message };
      this.emit(Object.assign(this.status(), { error: e.message }));
      // One retry for transient network failures, if the next slot is far enough away.
      if (!opts.retry && !opts.manual && this.projectId === p.id && TRANSIENT.test(e.message)) {
        const nx = nextSlot(p.schedule);
        if (!nx || nx.getTime() - Date.now() > 4 * 60000) {
          P.log(p.id, `Retrying this slot in ${Math.round(RETRY_MS / 1000)} s.`);
          this.retryTimer = setTimeout(() => { this.retryTimer = null; this.runOnce(slot, { retry: 1 }); }, RETRY_MS);
        }
      }
      return null;
    } finally {
      this.busy = false; this.progress = null; this.emit(this.status());
    }
  }
}

module.exports = { PROVIDERS, setKeys, setMemoryProfile, captureFrame, ensureBase, analyseFrameFiles, nextSlot, missedSlots, Scheduler, slotLabel, previewFactor, aoiRaster, mbPerFrame };
