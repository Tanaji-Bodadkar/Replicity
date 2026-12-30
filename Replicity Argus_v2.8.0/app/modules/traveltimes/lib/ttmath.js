'use strict';
/* Travel-time arithmetic: the calculations of the Mapbox collector script (docs/reference/mapbox_collector.py), used
   unchanged by the collector, the store, the analysis, the exports and the explanations, so that a figure is worked
   out by one function and reads the same everywhere.

   Three kinds of values are kept apart (see KINDS):
     api         returned by the Mapbox Directions API: duration, duration_typical, distance, geometry, congestion;
     calculated  worked out by Argus from API values and the subpath definition with a stated formula;
     estimated   an approximation with stated assumptions (for example the low-traffic reference time).
   Raw API values are stored in seconds and metres without rounding; rounding happens only for display and export.
   Pure: shared by the main process, the analytics worker, the renderer (window.ArgusTT) and the tests (UMD). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusTT = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const EARTH_R = 6371000;              // metres, as in the collector script
  const KINDS = {
    api: 'From Mapbox: returned by the Directions API. Mapbox estimates it from live and past traffic; it is not a measured vehicle run.',
    calculated: 'Calculated by Argus from Mapbox values and your subpath table, with the formula shown.',
    estimated: 'Estimated: an approximation with stated assumptions.',
  };
  // Why a reading failed, in words. What is stored and exported is the status of the collector script; the names without
  // a space are errors of Python's requests, which imported files can contain.
  const STATUS_TEXT = {
    OK: 'Answered', 'No route': 'Mapbox found no route', NoRoute: 'Mapbox found no route between the points', NoSegment: 'No road was found near a point', 'Invalid or missing route duration/distance': 'The answer has no usable travel time or distance',
    'Invalid response': 'The answer could not be read', ConnectionError: 'No connection to Mapbox', ReadTimeout: 'Mapbox did not answer in time', 'HTTP 401': 'The access token was refused', 'HTTP 403': 'Not allowed for this account or token',
    'HTTP 404': 'The routing profile was not found', 'HTTP 422': 'Mapbox did not accept the request (check the coordinates)', 'HTTP 429': 'Too many requests per minute', 'Request cap exhausted': 'The request limit of the capture is used up',
    ConnectTimeout: 'No connection to Mapbox', ProxyError: 'No connection to Mapbox', SSLError: 'No secure connection to Mapbox', ChunkedEncodingError: 'The answer broke off', Failed: 'No answer was stored',
  };
  const statusText = s => STATUS_TEXT[s] || (/^HTTP 5/.test(s) ? `Mapbox had a server problem (${s})` : /^HTTP \d/.test(s) ? `Mapbox answered with an error (${s})` : s);
  const pos = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const num = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);

  // Python's round(v, d): correctly rounded decimal, exact ties to the even digit. toFixed is exact too but sends
  // ties upwards; a tie exists only when v · 2^(d+1) is an odd integer.
  function round(v, d = 2) {
    if (v == null || !Number.isFinite(v)) return null;
    const t = v * 2 ** (d + 1);
    let s = Number(v.toFixed(d));
    if (Number.isInteger(t) && Math.abs(t) % 2 === 1) {
      const p = 10 ** d, lo = Math.floor(v * p), hi = lo + 1;
      s = (lo % 2 === 0 ? lo : hi) / p;
    }
    return Object.is(s, -0) ? 0 : s;
  }
  function haversineM(lat1, lon1, lat2, lon2) {
    const r = Math.PI / 180, a = lat1 * r, b = lat2 * r, dl = b - a, dn = (lon2 - lon1) * r;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(dn / 2) ** 2;
    return EARTH_R * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
  }

  // ---------- distance check (length only: a matching length does not prove the same route) ----------
  const CHECK_OK = 5, CHECK_REVIEW = 10; // % of the reference length
  const CHECK_LABEL = { WITHIN_5_PERCENT: 'Within 5 %', REVIEW: 'Review (5–10 %)', MISMATCH: 'Mismatch (over 10 %)', NO_VALID_API_DISTANCE: 'No distance', NO_REFERENCE: 'No reference length' };
  function validateDistance(refM, apiM) {
    if (!pos(apiM)) return { deviationPct: null, check: 'NO_VALID_API_DISTANCE' };
    if (!pos(refM)) return { deviationPct: null, check: 'NO_REFERENCE' };
    const deviationPct = 100 * (apiM - refM) / refM, m = Math.abs(deviationPct);
    return { deviationPct, check: m <= CHECK_OK ? 'WITHIN_5_PERCENT' : m <= CHECK_REVIEW ? 'REVIEW' : 'MISMATCH' };
  }

  // ---------- one reading ----------
  // Where Mapbox has no live traffic it uses the typical traffic, or gives an ordinary driving time without a typical one,
  // and does not say so. The answer shows it: a travel time equal to the typical time (in minutes), or no typical time.
  // Unknown congestion levels are no sign of it: in India Mapbox gave none, although the travel times were not the typical ones.
  const SAME_MIN = 0.001;
  // o: { dur, typ } seconds, { dist } metres as returned by the API; refM: reference length of the subpath (or null).
  function derive(o, refM) {
    const dur = pos(o.dur) ? o.dur : null, typ = pos(o.typ) ? o.typ : null, dist = pos(o.dist) ? o.dist : null;
    const travelMin = dur == null ? null : dur / 60, typicalMin = typ == null ? null : typ / 60;
    const speedKmh = dist != null && travelMin != null ? dist / 1000 / (travelMin / 60) : null;
    const typicalSpeedKmh = dist != null && typicalMin != null ? dist / 1000 / (typicalMin / 60) : null;
    const ratio = travelMin != null && typicalMin != null ? travelMin / typicalMin : null;
    const v = validateDistance(refM, dist);
    return {
      travelMin, typicalMin, distM: dist, speedKmh, typicalSpeedKmh, ratio,
      delayMin: ratio == null ? null : travelMin - typicalMin, delayPct: ratio == null ? null : (ratio - 1) * 100,
      noLive: travelMin != null && (typicalMin == null || Math.abs(travelMin - typicalMin) < SAME_MIN),   // possibly without live traffic
      deviationPct: v.deviationPct, check: v.check,
    };
  }

  // ---------- congestion along the route (Directions annotations) ----------
  // Levels as documented by Mapbox: low, moderate, heavy, severe, unknown; congestion_numeric 0–100 or null.
  const LEVELS = ['low', 'moderate', 'heavy', 'severe', 'unknown'];
  // segs: { distance: [m], congestion: [level], numeric: [0..100|null] }. Lengths in metres per level, and the
  // length-weighted mean of the numeric level over the length where Mapbox knows it.
  function congestionSummary(segs) {
    if (!segs || !Array.isArray(segs.distance) || !segs.distance.length) return null;
    const m = { low: 0, moderate: 0, heavy: 0, severe: 0, unknown: 0 };
    let total = 0, wn = 0, wd = 0;
    segs.distance.forEach((d, i) => {
      if (!(d >= 0)) return;
      total += d;
      const lv = segs.congestion && LEVELS.includes(segs.congestion[i]) ? segs.congestion[i] : 'unknown';
      m[lv] += d;
      const v = segs.numeric ? segs.numeric[i] : null;
      if (typeof v === 'number' && Number.isFinite(v)) { wn += v * d; wd += d; }
    });
    const known = total - m.unknown;
    for (const k of LEVELS) m[k] = round(m[k], 1);
    return { totalM: round(total, 1), knownM: round(known, 1), m, mean: wd > 0 ? round(wn / wd, 2) : null };
  }
  // Shares of the known length. Length with unknown congestion is left out and never counted as free.
  function congestionShares(c) {
    if (!c || !(c.knownM > 0)) return null;
    const cong = c.m.moderate + c.m.heavy + c.m.severe;
    return { known: c.knownM / c.totalM, congested: cong / c.knownM, heavy: (c.m.heavy + c.m.severe) / c.knownM, low: c.m.low / c.knownM };
  }
  // Run-length code of the per-segment levels: 'l12,m3,h1,u4' (12 segments low, 3 moderate …). Compact in the file.
  const CODE = { low: 'l', moderate: 'm', heavy: 'h', severe: 's', unknown: 'u' }, UNCODE = { l: 'low', m: 'moderate', h: 'heavy', s: 'severe', u: 'unknown' };
  function encodeLevels(a) {
    const out = [];
    for (let i = 0; i < a.length;) { let j = i; while (j < a.length && a[j] === a[i]) j++; out.push((CODE[a[i]] || 'u') + (j - i)); i = j; }
    return out.join(',');
  }
  function decodeLevels(s) {
    const out = [];
    for (const p of String(s || '').split(',')) { const lv = UNCODE[p[0]], n = +p.slice(1); if (lv && n > 0) for (let i = 0; i < n; i++) out.push(lv); }
    return out;
  }

  // ---------- statistics ----------
  const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  // Linear interpolation between closest ranks (the default of NumPy and of Excel's PERCENTILE.INC).
  function percentile(values, p) {
    const a = Float64Array.from(values.filter(v => v != null && Number.isFinite(v))).sort();
    if (!a.length) return null;
    const h = (a.length - 1) * p, lo = Math.floor(h), hi = Math.min(a.length - 1, lo + 1);
    return a[lo] + (h - lo) * (a[hi] - a[lo]);
  }
  // Sample standard deviation (n − 1).
  function stdev(a) { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); }

  // ---------- the collector script's result file ----------
  const LINKTT_COLUMNS = ['subpath_id', 'route', 'subpath', 'start_lat', 'start_lon', 'end_lat', 'end_lon', 'demand', 'travel_time', 'travel_time_without_traffic', 'historic', 'distance', 'api_distance', 'type', 'observed_id',
    'scheduled_time_ist', 'snapshot_started_ist', 'request_started_ist', 'response_received_ist', 'status', 'direction', 'from', 'to', 'distance_deviation_pct', 'distance_validation', 'average_speed_kmh',
    'snap_start_m', 'snap_end_m', 'route_geometry_status', 'delay_vs_typical_min', 'current_to_typical_ratio', 'delay_vs_typical_pct'];
  const IST_MIN = 330;
  // ISO time with a fixed offset, to the second (Python: isoformat(timespec="seconds")).
  function isoAt(ms, offsetMin) {
    if (ms == null || ms === '') return '';
    const t = typeof ms === 'number' ? ms : Date.parse(ms);
    if (!Number.isFinite(t)) return '';
    const o = Math.abs(offsetMin), p = n => String(n).padStart(2, '0');
    return new Date(Math.floor(t / 1000) * 1000 + offsetMin * 60000).toISOString().slice(0, 19) + (offsetMin < 0 ? '-' : '+') + p(Math.floor(o / 60)) + ':' + p(o % 60);
  }
  // A number as Python writes a float in a CSV file: 5670.0, 11.13.
  const pyFloat = v => (v == null || !Number.isFinite(v) ? '' : Number.isInteger(v) ? v.toFixed(1) : String(v));
  // One row of LinkTT_<time>.csv. def: subpath definition; o: stored reading (see ttstore.js).
  function linkttRow(def, o) {
    const d = derive(o, def.refLengthM), r = (v, n = 2) => (v == null ? '' : pyFloat(round(v, n)));
    const ist = t => (t == null ? '' : isoAt(t, IST_MIN));
    const id = def.ref || def.id;
    return {
      subpath_id: id, route: def.route || '', subpath: id, start_lat: pyFloat(def.start.lat), start_lon: pyFloat(def.start.lon), end_lat: pyFloat(def.end.lat), end_lon: pyFloat(def.end.lon),
      demand: '', travel_time: r(d.travelMin), travel_time_without_traffic: '', historic: r(d.typicalMin), distance: r(def.refLengthM), api_distance: r(d.distM),
      type: d.travelMin != null ? 'Real Time' : 'Failed', observed_id: '', scheduled_time_ist: ist(o.slot), snapshot_started_ist: ist(o.round), request_started_ist: ist(o.req), response_received_ist: ist(o.res), status: o.status,
      direction: def.name || '', from: def.from || '', to: def.to || '', distance_deviation_pct: r(d.deviationPct), distance_validation: d.check === 'NO_REFERENCE' ? '' : d.check, average_speed_kmh: r(d.speedKmh),
      snap_start_m: r(o.snapS), snap_end_m: r(o.snapE), route_geometry_status: o.geom ? 'SAVED_UNVERIFIED' : 'NOT_AVAILABLE',
      delay_vs_typical_min: r(d.delayMin), current_to_typical_ratio: r(d.ratio, 3), delay_vs_typical_pct: r(d.delayPct),
    };
  }

  return {
    EARTH_R, KINDS, STATUS_TEXT, statusText, CHECK_OK, CHECK_REVIEW, CHECK_LABEL, LEVELS, LINKTT_COLUMNS, IST_MIN,
    pos, num, round, haversineM, validateDistance, derive, congestionSummary, congestionShares, encodeLevels, decodeLevels,
    mean, percentile, stdev, isoAt, pyFloat, linkttRow,
  };
});
