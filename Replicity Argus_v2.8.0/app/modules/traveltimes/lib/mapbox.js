'use strict';
/* Mapbox Directions client: the request part of the collector script (docs/reference/mapbox_collector.py), ported so
   that no Python is needed. Same address, parameters, rate limit, retries and checks; the script stays the reference
   and test/unit/mapbox-script.test.js compares both.

   Added to the script, and recorded with every reading:
     * congestion along the route (annotations=distance,congestion,congestion_numeric), which the script does not ask
       for. It comes with the same request and can be switched off;
     * via points of a subpath, sent as further coordinates. Without via points the request is the script's.
   The access token is only ever part of the request address. No message, status or log line contains the address. */
const TT = require('./ttmath');

const API = 'https://api.mapbox.com';
const DEFAULTS = Object.freeze({
  profile: 'driving-traffic',  // the only profile with live traffic and a typical duration
  ratePerMin: 280,             // requests per minute; Mapbox allows 300 per token
  workers: 25,                 // requests in flight at the same time
  maxAttempts: 3,              // tries per subpath and round
  timeoutMs: 30000,
  requestLimit: 90000,         // requests one capture may send, retries included
  congestion: true,
});
const RATE_MAX = 300;          // documented maximum of the Directions API, per token
const MAX_COORDS = 25;
const TOKEN_RE = /^(pk|sk|tk)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const sleep = (ms, signal) => new Promise((res, rej) => {
  if (signal && signal.aborted) { rej(aborted()); return; }
  const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', off); res(); }, Math.max(0, ms));
  const off = () => { clearTimeout(t); rej(aborted()); };
  if (signal) signal.addEventListener('abort', off, { once: true });
});
const aborted = () => Object.assign(new Error('Stopped'), { name: 'AbortError' });

// One request every 60 / rate seconds. Waiting callers queue up, so delayed ones never leave in a burst.
class RateLimiter {
  constructor(perMin) { this.setRate(perMin); this.next = 0; this.tail = Promise.resolve(); }
  setRate(perMin) { if (!(perMin > 0)) throw new Error('The request rate must be greater than zero.'); this.gap = 60000 / Math.min(perMin, RATE_MAX); }
  wait(signal) {
    const run = this.tail.then(async () => {
      if (signal && signal.aborted) throw aborted();
      const d = this.next - Date.now();
      if (d > 0) await sleep(d, signal);
      this.next = Date.now() + this.gap;
    });
    this.tail = run.catch(() => {});
    return run;
  }
}

const coordText = p => `${(+p.lon).toFixed(6)},${(+p.lat).toFixed(6)}`;
function pointsOf(def) { return [def.start, ...(def.via || []), def.end]; }
// Request address. The token is added last, by the caller that sends it.
function buildUrl(def, opts = {}) {
  const o = Object.assign({}, DEFAULTS, opts);
  const pts = pointsOf(def);
  if (pts.length > MAX_COORDS) throw new Error(`A subpath can have at most ${MAX_COORDS - 2} via points for Mapbox.`);
  const u = new URL(`${o.base || API}/directions/v5/mapbox/${o.profile}/${pts.map(coordText).join(';')}`);
  u.searchParams.set('overview', 'full');
  u.searchParams.set('geometries', 'geojson');
  u.searchParams.set('alternatives', 'false');
  if (o.congestion) u.searchParams.set('annotations', 'distance,congestion,congestion_numeric');
  return u;
}

// The values of one answer (HTTP 200). Returns { status, … }; status 'OK' only with a positive duration and distance.
function parseAnswer(payload, def) {
  const routes = payload && Array.isArray(payload.routes) ? payload.routes : [];
  if (!routes.length) return { status: String((payload && payload.code && payload.code !== 'Ok' && payload.code) || 'No route') };
  const r = routes[0];
  if (!TT.pos(r.duration) || !TT.pos(r.distance)) return { status: 'Invalid or missing route duration/distance' };
  const out = { status: 'OK', dur: r.duration, typ: TT.pos(r.duration_typical) ? r.duration_typical : null, dist: r.distance, snapS: null, snapE: null, geometry: null, cong: null };
  const wp = Array.isArray(payload.waypoints) ? payload.waypoints : [];
  if (wp.length >= 2) {
    const snap = (w, p) => (w && Array.isArray(w.location) && w.location.length === 2 && w.location.every(v => Number.isFinite(+v)) ? TT.haversineM(p.lat, p.lon, +w.location[1], +w.location[0]) : null);
    out.snapS = snap(wp[0], def.start); out.snapE = snap(wp[wp.length - 1], def.end);
  }
  if (r.geometry && r.geometry.type === 'LineString' && Array.isArray(r.geometry.coordinates)) out.geometry = r.geometry.coordinates;
  const segs = { distance: [], congestion: [], numeric: [] };
  let complete = true;
  for (const leg of Array.isArray(r.legs) ? r.legs : []) {
    const a = leg && leg.annotation;
    if (!a || !Array.isArray(a.distance)) { complete = false; continue; }
    a.distance.forEach((d, i) => { segs.distance.push(+d); segs.congestion.push(a.congestion ? a.congestion[i] : 'unknown'); segs.numeric.push(a.congestion_numeric ? a.congestion_numeric[i] : null); });
  }
  const c = complete ? TT.congestionSummary(segs) : null;
  // Levels per stretch of the stored route, only when they fit its points (one level between two points).
  if (c) out.cong = Object.assign(c, out.geometry && out.geometry.length === segs.distance.length + 1 ? { seg: TT.encodeLevels(segs.congestion) } : {});
  return out;
}

// HTTP statuses after which more requests cannot succeed until the user acts.
const FATAL = { 401: 'Mapbox refused the access token (HTTP 401). Check the token in Settings.', 403: 'Mapbox does not allow this request (HTTP 403). Check the account, or the URL restrictions of the token.' };

/* fetchSubpath(def, env): one reading, with retries as in the script.
   env: { token, fetch, limiter, budget: { take(): bool }, opts, signal, now, waitFactor (tests only: shortens the
   pauses between tries) } */
async function fetchSubpath(def, env) {
  const o = Object.assign({}, DEFAULTS, env.opts), now = env.now || Date.now;
  const res = { status: 'Failed', dur: null, typ: null, dist: null, snapS: null, snapE: null, geometry: null, cong: null, req: null, res: null, tries: 0, fatal: null };
  const url = buildUrl(def, o);
  url.searchParams.set('access_token', env.token);
  for (let attempt = 0; attempt < o.maxAttempts; attempt++) {
    if (env.budget && !env.budget.take()) {
      // After a failed try its reason stays: it is why the limit was used up.
      if (!attempt) res.status = 'Request cap exhausted';
      res.capped = true; res.fatal = `The request limit of this capture (${o.requestLimit.toLocaleString('en-IN')}) is used up.`;
      return res;
    }
    await env.limiter.wait(env.signal);
    res.req = now(); res.tries = attempt + 1;
    let delay = 1500 * (attempt + 1);
    const ac = new AbortController();
    const off = () => ac.abort();
    if (env.signal) env.signal.addEventListener('abort', off, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ac.abort(); }, o.timeoutMs);
    try {
      const r = await env.fetch(url.toString(), { signal: ac.signal });
      if (r.status === 429) {
        res.res = now(); res.status = 'HTTP 429';
        const ra = parseFloat(r.headers.get('retry-after'));
        delay = Math.max(2000 * (attempt + 1), ra > 0 ? ra * 1000 : 0);
      } else if (r.status >= 500) { res.res = now(); res.status = `HTTP ${r.status}`; } else if (r.status !== 200) {
        res.res = now(); res.status = `HTTP ${r.status}`; res.fatal = FATAL[r.status] || null; return res;
      } else {
        const text = await r.text();
        res.res = now();
        let payload;
        try { payload = JSON.parse(text); } catch { payload = undefined; }
        if (payload && typeof payload === 'object') return Object.assign(res, parseAnswer(payload, def));
        res.status = 'Invalid response';
      }
    } catch (e) {
      if (env.signal && env.signal.aborted) throw aborted();
      res.res = now(); res.status = timedOut ? 'ReadTimeout' : 'ConnectionError';
    } finally { clearTimeout(timer); if (env.signal) env.signal.removeEventListener('abort', off); }
    if (attempt < o.maxAttempts - 1) await sleep(delay * (env.waitFactor == null ? 1 : env.waitFactor), env.signal);
  }
  return res;
}

// All subpaths of one round, `workers` at a time, in the order of `defs`. onResult(def, result) as each one arrives.
// Stops early when a result is fatal (refused token, used-up limit): the rest is returned as not requested.
async function fetchRound(defs, env, onResult) {
  const o = Object.assign({}, DEFAULTS, env.opts);
  const out = new Array(defs.length).fill(null);
  let next = 0, fatal = null;
  const work = async () => {
    while (next < defs.length && !fatal) {
      const i = next++;
      const r = await fetchSubpath(defs[i], env);
      out[i] = r;
      if (r.fatal) fatal = r.fatal;
      if (onResult) onResult(defs[i], r, i);
    }
  };
  // Every request in flight ends before the round does, also after a stop: their answers are still stored.
  const ends = await Promise.allSettled(Array.from({ length: Math.max(1, Math.min(o.workers, defs.length)) }, work));
  const bad = ends.find(e => e.status === 'rejected');
  if (bad) throw bad.reason;
  return { results: out, fatal };
}

// Reasons that can pass by themselves: such a reading is worth another try.
const passing = s => /^(HTTP 429|HTTP 5\d\d|ConnectionError|ReadTimeout|Invalid response)$/.test(s);

// Is the token valid? Uses the token service, which is not a Directions request. { ok, code, kind, message }.
async function checkToken(token, env) {
  const t = String(token || '').trim();
  if (!t) return { ok: false, code: 'None', message: 'No Mapbox access token is set.' };
  if (!TOKEN_RE.test(t)) return { ok: false, code: 'Format', message: 'This does not look like a Mapbox access token. A token starts with pk. or sk. and has three parts separated by dots.' };
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 15000);
  try {
    const u = new URL(`${(env && env.base) || API}/tokens/v2`);
    u.searchParams.set('access_token', t);
    const r = await env.fetch(u.toString(), { signal: ac.signal });
    let j = null;
    try { j = await r.json(); } catch { /* handled below */ }
    const code = j && j.code ? String(j.code) : `HTTP ${r.status}`;
    const TEXT = { TokenValid: 'The token is valid.', TokenMalformed: 'Mapbox cannot read this token. Copy it again from your Mapbox account.', TokenInvalid: 'Mapbox does not accept this token. Copy it again from your Mapbox account.', TokenExpired: 'This token has expired. Create a new one in your Mapbox account.', TokenRevoked: 'This token was deleted in your Mapbox account. Create a new one.' };
    return { ok: code === 'TokenValid', code, kind: t.slice(0, 2), message: TEXT[code] || `Mapbox answered ${code}.` };
  } catch { return { ok: null, code: 'Offline', message: 'Mapbox could not be reached, so the token was not checked. Check the internet connection.' }; } finally { clearTimeout(timer); }
}

// Minutes one round needs at the configured rate, without retries.
const roundMinutes = (n, ratePerMin) => n / Math.min(ratePerMin || DEFAULTS.ratePerMin, RATE_MAX);
function cleanOptions(x = {}) {
  const c = (v, lo, hi, d) => (Number.isFinite(+v) && v !== '' && v != null ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);
  return {
    profile: DEFAULTS.profile, ratePerMin: c(x.ratePerMin, 1, RATE_MAX, DEFAULTS.ratePerMin), workers: c(x.workers, 1, 50, DEFAULTS.workers), maxAttempts: c(x.maxAttempts, 1, 5, DEFAULTS.maxAttempts),
    timeoutMs: c(x.timeoutMs, 5000, 120000, DEFAULTS.timeoutMs), requestLimit: c(x.requestLimit, 1, 10000000, DEFAULTS.requestLimit), congestion: x.congestion !== false,
  };
}

module.exports = { API, DEFAULTS, RATE_MAX, MAX_COORDS, TOKEN_RE, RateLimiter, buildUrl, parseAnswer, fetchSubpath, fetchRound, checkToken, statusText: TT.statusText, passing, roundMinutes, cleanOptions, pointsOf };
