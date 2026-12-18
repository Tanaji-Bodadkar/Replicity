'use strict';
// Background context jobs: OpenStreetMap (roads, junctions, land use, places) and ESA WorldCover land cover
// for a project, fetched automatically when a project needs them and reused while they still cover it.
//   · one job at a time (the public Overpass servers allow few concurrent requests per user)
//   · duplicate requests join the queued / running job
//   · transient failures (HTTP 429 / 5xx, time-outs, network errors) are retried with back-off, honouring
//     Retry-After; bad requests fail at once
//   · cancellable (AbortSignal through osm.js / landcover.js); nothing is written unless a layer is complete
//   · context/fetch-state.json records what was fetched, when, for which extent, and the last error
// Fetchers are injected, so the queue logic is tested without network access.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const P = require('./projects');

const BACKOFF_MS = [30e3, 2 * 60e3, 10 * 60e3];
const MAX_ATTEMPTS = 4;
const MAX_AGE_DAYS = 365;
const PARTS = ['osm', 'landcover'];

const stateFile = id => path.join(P.dir(id), 'context', 'fetch-state.json');
function readState(id) { return P.readJSON(stateFile(id)) || {}; }
function writeState(id, st) {
  fs.mkdirSync(path.dirname(stateFile(id)), { recursive: true });
  st.updated = new Date().toISOString();
  P.writeJSON(stateFile(id), st);
}
const covers = (b, a) => !!b && !!a && b.s <= a.s + 1e-6 && b.n >= a.n - 1e-6 && b.w <= a.w + 1e-6 && b.e >= a.e - 1e-6;

// network.json can be several MB: its version, fetch time and extent are read from the first few KB
// (P.writeJSON writes them before the road list).
function networkHeader(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(4096);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, n).toString('utf8');
    const v = /"version"\s*:\s*(\d+)/.exec(head), f = /"fetched"\s*:\s*"([^"]+)"/.exec(head), b = /"bbox"\s*:\s*(\{[^}]*\})/.exec(head);
    let bbox = null;
    try { bbox = b ? JSON.parse(b[1]) : null; } catch { bbox = null; }
    return { version: v ? +v[1] : 1, fetched: f ? f[1] : null, bbox };
  } catch { return null; } finally { if (fd != null) fs.closeSync(fd); }
}

// What the cached context covers, and which layers must be fetched (and why).
function check(project, opts = {}) {
  const cdir = path.join(P.dir(project.id), 'context');
  const maxAge = (opts.maxAgeDays || MAX_AGE_DAYS) * 864e5;
  const now = Date.now();
  const st = readState(project.id);
  const out = { osm: null, landcover: null, needed: [], reasons: {} };
  const nf = path.join(cdir, 'network.json');
  if (fs.existsSync(nf)) {
    const h = networkHeader(nf) || {};
    const fetchedAt = (st.osm && st.osm.fetchedAt) || h.fetched || fs.statSync(nf).mtime.toISOString();
    const bbox = h.bbox || (st.osm && st.osm.bbox) || null;
    out.osm = { present: true, version: h.version || 1, fetchedAt, bbox, covers: covers(bbox, project.bbox), ageDays: Math.floor((now - Date.parse(fetchedAt)) / 864e5) };
    if (!out.osm.covers) out.reasons.osm = 'the study area extends beyond the fetched data';
    else if (now - Date.parse(fetchedAt) > maxAge) out.reasons.osm = `older than ${Math.round(maxAge / 864e5)} days`;
  } else { out.osm = { present: false }; out.reasons.osm = 'not fetched yet'; }
  const lm = P.readJSON(path.join(cdir, 'landcover.json'));
  if (lm && fs.existsSync(path.join(cdir, 'landcover.bin'))) {
    out.landcover = { present: true, fetchedAt: lm.fetched, bbox: lm.bbox, covers: covers(lm.bbox, project.bbox), width: lm.width, height: lm.height };
    if (!out.landcover.covers) out.reasons.landcover = 'the study area extends beyond the fetched data';
    // Land cover is a 2021 map: it does not age.
  } else { out.landcover = { present: false }; out.reasons.landcover = 'not fetched yet'; }
  out.needed = PARTS.filter(k => out.reasons[k]);
  out.lastError = st.lastError || null;
  out.landcoverError = st.landcoverError || null;
  return out;
}

class ContextJobs extends EventEmitter {
  // opts: { fetchOsm(project, onStatus, { signal }), fetchLandcover(project, onStatus, { signal }),
  //         rematch(project, onProgress(done, total), signal), log, backoffMs, maxAttempts, maxAgeDays }
  constructor(opts = {}) {
    super();
    this.o = opts;
    this.backoff = opts.backoffMs || BACKOFF_MS;
    this.maxAttempts = opts.maxAttempts || MAX_ATTEMPTS;
    this.jobs = new Map();   // projectId -> active job (queued | running | waiting)
    this.last = new Map();   // projectId -> last finished job
    this.queue = [];
    this.running = null;
    this.lastEmit = 0;
  }
  log(msg) { if (this.o.log) this.o.log(msg); }
  pub(j) {
    if (!j) return null;
    return {
      projectId: j.id, state: j.state, reason: j.reason, parts: j.parts.slice(), stage: j.stage || null, message: j.message || '',
      done: j.done || 0, total: j.total || 0, attempts: j.attempts, error: j.error || null, nextRetryAt: j.nextRetryAt || null,
      createdAt: j.createdAt, startedAt: j.startedAt || null, finishedAt: j.finishedAt || null, queuePos: j.state === 'queued' ? this.queue.indexOf(j) + 1 : 0,
    };
  }
  status(id) {
    const p = P.load(id);
    return { projectId: id, job: this.pub(this.jobs.get(id) || this.last.get(id)), active: this.jobs.has(id), cache: p ? check(p, { maxAgeDays: this.o.maxAgeDays }) : null };
  }
  // Fetches what the project lacks (or everything with force). Returns the job, or null when the cache is
  // fresh. A request for a project that already has a job joins it.
  ensure(id, reason, opts = {}) {
    const p = P.load(id);
    if (!p) throw new Error('Project not found');
    const want = (opts.parts || PARTS).filter(k => PARTS.includes(k));
    const parts = opts.force ? want : want.filter(k => check(p, { maxAgeDays: this.o.maxAgeDays }).needed.includes(k));
    const cur = this.jobs.get(id);
    if (cur) {
      if (cur.state !== 'running') { for (const k of parts) if (!cur.parts.includes(k)) cur.parts.push(k); }
      else { const extra = parts.filter(k => !cur.parts.includes(k)); if (extra.length) cur.followUp = [...new Set([...(cur.followUp || []), ...extra])]; }
      if (cur.state === 'waiting' && opts.force) { clearTimeout(cur.timer); cur.timer = null; this._enqueue(cur, true); }
      return cur;
    }
    if (!parts.length) return null;
    const j = { id, reason, parts, state: 'queued', attempts: 0, createdAt: new Date().toISOString(), message: 'Waiting to start…' };
    j.promise = new Promise((res, rej) => { j.resolve = res; j.reject = rej; });
    j.promise.catch(() => { /* callers that do not wait do not see unhandled rejections */ });
    this.jobs.set(id, j);
    this.log(`Context fetch queued for ${id} (${parts.join(' + ')}): ${reason}`);
    this._enqueue(j, !!opts.front);
    return j;
  }
  _enqueue(j, front) {
    j.state = 'queued';
    j.message = j.attempts ? 'Retrying…' : 'Waiting to start…';
    if (front) this.queue.unshift(j); else this.queue.push(j);
    this._emit(j);
    setImmediate(() => this._pump());
  }
  cancel(id) {
    const j = this.jobs.get(id);
    if (!j) return false;
    if (j.timer) { clearTimeout(j.timer); j.timer = null; }
    this.queue = this.queue.filter(x => x !== j);
    if (j.state === 'running') { j.ac.abort(); return true; }
    this._finish(j, 'cancelled', Object.assign(new Error('Cancelled'), { cancelled: true }));
    return true;
  }
  cancelAll() { for (const id of [...this.jobs.keys()]) this.cancel(id); }
  _pump() {
    if (this.running) return;
    const j = this.queue.shift();
    if (!j) return;
    this.running = j;
    this._run(j).catch(e => this.log(`Context job error: ${e.message}`)).finally(() => { this.running = null; setImmediate(() => this._pump()); });
  }
  async _run(j) {
    j.state = 'running'; j.attempts++; j.startedAt = new Date().toISOString(); j.error = null; j.nextRetryAt = null;
    j.ac = new AbortController();
    const signal = j.ac.signal;
    const prog = (stage, message, done, total) => { j.stage = stage; j.message = message; j.done = done || 0; j.total = total || 0; this._emit(j, true); };
    const p = P.load(j.id);
    if (!p) return this._finish(j, 'failed', new Error('Project not found'));
    const st = readState(j.id);
    let osmOk = false, lcOk = false, lcErr = null;
    try {
      if (j.parts.includes('osm')) {
        prog('osm', 'OpenStreetMap: roads and junctions…', 0, 4);
        const net = await this.o.fetchOsm(p, (msg, step) => prog('osm', msg, step || j.done, 4), { signal });
        st.osm = {
          fetchedAt: net.fetched, bbox: net.bbox, version: net.version, source: net.source, osmBase: (net.timestamps && net.timestamps.roads) || null,
          roads: net.roads.length, junctions: net.junctions.length, landuse: net.landuse.length, pois: net.pois.length,
        };
        st.lastError = null;
        writeState(j.id, st);
        osmOk = true;
        j.parts = j.parts.filter(k => k !== 'osm');
      }
      if (j.parts.includes('landcover')) {
        prog('landcover', 'Land cover (ESA WorldCover 10 m)…', 0, 1);
        try {
          const m = await this.o.fetchLandcover(p, (msg, done, total) => prog('landcover', msg, done, total), { signal });
          st.landcover = { fetchedAt: m.fetched, bbox: m.bbox, width: m.width, height: m.height, source: m.source };
          st.landcoverError = null;
          lcOk = true;
          j.parts = j.parts.filter(k => k !== 'landcover');
        } catch (e) {
          if (signal.aborted) throw e;
          // Land cover is optional: the OSM layers stay usable. A transient failure is retried later.
          lcErr = e;
          st.landcoverError = { message: e.message, at: new Date().toISOString(), transient: !!e.transient };
        }
        writeState(j.id, st);
      }
      if ((osmOk || lcOk) && this.o.rematch) await this.o.rematch(p, (done, total) => prog('match', `Matching snapshots to roads… ${done} / ${total}`, done, total), signal);
      if (lcErr) {
        if (lcErr.transient && j.attempts < this.maxAttempts) return this._retry(j, lcErr);
        return this._finish(j, osmOk ? 'partial' : 'failed', lcErr);
      }
      return this._finish(j, 'done');
    } catch (e) {
      if (signal.aborted) return this._finish(j, 'cancelled', e);
      st.lastError = { message: e.message, at: new Date().toISOString(), transient: !!e.transient };
      try { writeState(j.id, st); } catch { /* project folder gone */ }
      if (e.transient && j.attempts < this.maxAttempts) return this._retry(j, e);
      return this._finish(j, 'failed', e);
    }
  }
  _retry(j, e) {
    const delay = Math.max(e.retryAfterMs || 0, this.backoff[Math.min(j.attempts - 1, this.backoff.length - 1)]);
    j.state = 'waiting';
    j.error = e.message;
    j.nextRetryAt = new Date(Date.now() + delay).toISOString();
    j.message = `Failed (${e.message}). Retrying automatically.`;
    this.log(`Context fetch for ${j.id} failed (attempt ${j.attempts}): ${e.message}; retry in ${Math.round(delay / 1000)} s`);
    j.timer = setTimeout(() => { j.timer = null; this._enqueue(j); }, delay);
    this._emit(j);
  }
  _finish(j, state, err) {
    j.state = state;
    j.finishedAt = new Date().toISOString();
    j.error = err && state !== 'done' ? err.message : null;
    j.message = { done: 'Context data ready.', partial: `OpenStreetMap ready; land cover failed (${j.error}).`, failed: `Failed: ${j.error}`, cancelled: 'Cancelled.' }[state] || state;
    this.jobs.delete(j.id);
    this.last.set(j.id, j);
    this.log(`Context fetch for ${j.id}: ${state}${j.error ? ' – ' + j.error : ''}`);
    this._emit(j);
    if (state === 'done' || state === 'partial') j.resolve(this.pub(j)); else j.reject(err || new Error(state));
    // Layers requested while this job was running.
    if (j.followUp && (state === 'done' || state === 'partial')) setImmediate(() => { try { this.ensure(j.id, 'requested while fetching', { parts: j.followUp }); } catch { /* project gone */ } });
  }
  // Progress is sent at most 5 times a second per job; state changes always.
  _emit(j, progress) {
    const now = Date.now();
    if (progress && j.emittedState === j.state && now - (j.lastEmit || 0) < 200) return;
    j.lastEmit = now;
    j.emittedState = j.state;
    this.emit('update', this.pub(j));
  }
}

module.exports = { ContextJobs, check, readState, networkHeader, covers, BACKOFF_MS, MAX_ATTEMPTS };
