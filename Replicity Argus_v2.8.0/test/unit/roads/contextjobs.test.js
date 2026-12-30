'use strict';
// Automatic context fetching: queue, duplicate requests, retry with back-off and Retry-After, cancellation,
// partial success (land cover), cache validity by extent. Fetchers are fakes: no network access.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../../../app/core/lib/projects');
const { ContextJobs, check, networkHeader } = require('../../../app/modules/roads/lib/contextjobs');

const BB = { s: 19.855, w: 75.305, n: 19.89, e: 75.355 };
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-ctxjobs-'));
  P.setRoot(root);
  P.setExternal({});
  const p = P.create({ name: 'Jobs ' + Math.random().toString(36).slice(2, 7), bbox: BB });
  return { root, p };
}
// Fakes that write the same files as osm.js / landcover.js.
function fakes(opts = {}) {
  const calls = { osm: 0, lc: 0, rematch: 0 };
  const fail = { osm: opts.osmFail || [], lc: opts.lcFail || [] };
  const fetchOsm = async (project, onStatus, { signal }) => {
    calls.osm++;
    onStatus('Roads…', 1);
    if (opts.osmDelay) await new Promise((res, rej) => { const t = setTimeout(res, opts.osmDelay); signal.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('Cancelled'), { name: 'AbortError' })); }); });
    const f = fail.osm.shift();
    if (f) throw Object.assign(new Error(f.message || 'HTTP 429'), f);
    const net = { version: 2, fetched: new Date().toISOString(), bbox: project.bbox, source: 'test', roads: [{ id: 1 }], junctions: [], landuse: [], pois: [], controls: [] };
    P.writeJSON(path.join(P.dir(project.id), 'context', 'network.json'), net);
    return net;
  };
  const fetchLandcover = async project => {
    calls.lc++;
    const f = fail.lc.shift();
    if (f) throw Object.assign(new Error(f.message || 'socket hang up'), f);
    const m = { bbox: { s: project.bbox.s - 0.01, w: project.bbox.w - 0.01, n: project.bbox.n + 0.01, e: project.bbox.e + 0.01 }, width: 10, height: 10, fetched: new Date().toISOString(), source: 'test' };
    fs.writeFileSync(path.join(P.dir(project.id), 'context', 'landcover.bin'), Buffer.alloc(100));
    P.writeJSON(path.join(P.dir(project.id), 'context', 'landcover.json'), m);
    return m;
  };
  const rematch = async () => { calls.rematch++; };
  return { calls, fetchOsm, fetchLandcover, rematch };
}

test('a new project is fetched once; the cache is then reused; duplicate requests join the job', async () => {
  const { root, p } = setup();
  const f = fakes({ osmDelay: 30 });
  const jobs = new ContextJobs(f);
  const updates = [];
  jobs.on('update', u => updates.push(u.state));
  assert.deepEqual(check(p).needed, ['osm', 'landcover']);
  const j1 = jobs.ensure(p.id, 'project created');
  const j2 = jobs.ensure(p.id, 'project opened');
  assert.equal(j1, j2, 'the second request joins the first');
  const res = await j1.promise;
  assert.equal(res.state, 'done');
  assert.equal(f.calls.osm, 1);
  assert.equal(f.calls.lc, 1);
  assert.equal(f.calls.rematch, 1);
  assert.ok(updates.includes('queued') && updates.includes('running') && updates.at(-1) === 'done');
  const st = JSON.parse(fs.readFileSync(path.join(P.dir(p.id), 'context', 'fetch-state.json'), 'utf8'));
  assert.equal(st.osm.version, 2);
  assert.ok(st.osm.fetchedAt && st.landcover.fetchedAt, 'last-updated timestamps recorded');
  assert.equal(jobs.ensure(p.id, 'project opened again'), null, 'fresh cache: nothing to fetch');
  assert.equal(jobs.status(p.id).cache.needed.length, 0);
  fs.rmSync(root, { recursive: true, force: true });
});

test('transient failures are retried after Retry-After / back-off; permanent failures stop', async () => {
  const { root, p } = setup();
  const f = fakes({ osmFail: [{ transient: true, retryAfterMs: 80, message: 'HTTP 429' }] });
  const jobs = new ContextJobs(Object.assign({ backoffMs: [5, 5, 5] }, f));
  const t0 = Date.now();
  const j = jobs.ensure(p.id, 'test');
  let waiting = null;
  jobs.on('update', u => { if (u.state === 'waiting') waiting = u; });
  const res = await j.promise;
  assert.equal(res.state, 'done');
  assert.equal(res.attempts, 2);
  assert.ok(waiting && waiting.nextRetryAt, 'the waiting state names the retry time');
  assert.ok(Date.now() - t0 >= 75, 'Retry-After was honoured');
  // Bad request: no retry.
  const g = setup();
  const f2 = fakes({ osmFail: [{ transient: false, message: 'HTTP 400' }] });
  const jobs2 = new ContextJobs(Object.assign({ backoffMs: [5] }, f2));
  await assert.rejects(jobs2.ensure(g.p.id, 'test').promise, /HTTP 400/);
  assert.equal(f2.calls.osm, 1);
  assert.equal(jobs2.status(g.p.id).job.state, 'failed');
  assert.equal(jobs2.status(g.p.id).cache.lastError.message, 'HTTP 400');
  // Attempts are limited.
  const h = setup();
  const f3 = fakes({ osmFail: Array.from({ length: 9 }, () => ({ transient: true, message: 'HTTP 504' })) });
  const jobs3 = new ContextJobs(Object.assign({ backoffMs: [1], maxAttempts: 3 }, f3));
  await assert.rejects(jobs3.ensure(h.p.id, 'test').promise, /504/);
  assert.equal(f3.calls.osm, 3);
  for (const r of [root, g.root, h.root]) fs.rmSync(r, { recursive: true, force: true });
});

test('a failed land-cover read keeps the OSM data and retries only the land cover', async () => {
  const { root, p } = setup();
  const f = fakes({ lcFail: [{ transient: true, message: 'socket hang up' }] });
  const jobs = new ContextJobs(Object.assign({ backoffMs: [5] }, f));
  const res = await jobs.ensure(p.id, 'test').promise;
  assert.equal(res.state, 'done');
  assert.equal(f.calls.osm, 1, 'OSM is not fetched again');
  assert.equal(f.calls.lc, 2);
  fs.rmSync(root, { recursive: true, force: true });
});

test('cancel stops a running fetch without writing; a queued job can be cancelled too', async () => {
  const { root, p } = setup();
  const q = P.create({ name: 'Second', bbox: BB });
  const f = fakes({ osmDelay: 2000 });
  const jobs = new ContextJobs(f);
  const a = jobs.ensure(p.id, 'test');
  const b = jobs.ensure(q.id, 'test');
  await new Promise(r => setTimeout(r, 50));
  assert.equal(jobs.status(p.id).job.state, 'running');
  assert.equal(jobs.status(q.id).job.state, 'queued', 'one job at a time');
  assert.equal(jobs.status(q.id).job.queuePos, 1);
  jobs.cancel(q.id);
  await assert.rejects(b.promise, /Cancelled/);
  jobs.cancel(p.id);
  await assert.rejects(a.promise, /Cancelled/);
  assert.equal(jobs.status(p.id).job.state, 'cancelled');
  assert.equal(fs.existsSync(path.join(P.dir(p.id), 'context', 'network.json')), false, 'nothing written');
  fs.rmSync(root, { recursive: true, force: true });
});

test('cache validity: a larger study area needs a new fetch; a smaller one reuses the cache', async () => {
  const { root, p } = setup();
  const f = fakes();
  const jobs = new ContextJobs(f);
  await jobs.ensure(p.id, 'test').promise;
  const pp = P.load(p.id);
  pp.bbox = { s: BB.s + 0.005, w: BB.w + 0.005, n: BB.n - 0.005, e: BB.e - 0.005 };
  delete pp.studyArea;
  P.save(pp);
  assert.deepEqual(check(P.load(p.id)).needed, [], 'shrunk area: cache still covers it');
  pp.bbox = { s: BB.s - 0.02, w: BB.w, n: BB.n, e: BB.e };
  P.save(pp);
  const c = check(P.load(p.id));
  assert.deepEqual(c.needed, ['osm', 'landcover']);
  assert.match(c.reasons.osm, /extends beyond/);
  const h = networkHeader(path.join(P.dir(p.id), 'context', 'network.json'));
  assert.equal(h.version, 2);
  assert.deepEqual(h.bbox, BB);
  fs.rmSync(root, { recursive: true, force: true });
});
