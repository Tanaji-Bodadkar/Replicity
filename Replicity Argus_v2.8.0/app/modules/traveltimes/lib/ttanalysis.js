'use strict';
/* Analysis of travel-time readings per subpath, route and time of day. Runs in the analytics worker.

   Every mean is the plain mean of the valid readings of the selection (each reading counts once), as in the reports made
   with the collector script. Percentages of delay are total delay ÷ total typical time, so that they follow from the two
   times shown beside them. A failed or missing reading is never a zero: it lowers the coverage and nothing else.

   Kinds of values (ttmath.js KINDS): travel time, typical time, distance and congestion come from Mapbox; speed, delay,
   means, percentiles and shares are calculated from them; the low-traffic reference time, the Travel Time Index and the
   planning time index are estimates, because Mapbox returns no free-flow time. */
const TT = require('./ttmath');
const SCH = require('../../../core/lib/schedule');
const CJ = require('../../../core/lib/capturejob');

const DEFAULTS = { slowPct: 25, consistentPct: 50, minReadings: 10, refFrom: '23:00', refTo: '05:00', refMin: 5, p95Min: 20 };
function cleanSettings(x) {
  const s = Object.assign({}, DEFAULTS, x || {}), n = (v, lo, hi, d) => (Number.isFinite(+v) && v !== '' && v != null ? Math.min(hi, Math.max(lo, Math.round(+v))) : d);
  return { slowPct: n(s.slowPct, 1, 500, 25), consistentPct: n(s.consistentPct, 1, 100, 50), minReadings: n(s.minReadings, 1, 100000, 10), refFrom: SCH.hm(s.refFrom) == null ? DEFAULTS.refFrom : s.refFrom, refTo: SCH.hm(s.refTo) == null ? DEFAULTS.refTo : s.refTo, refMin: n(s.refMin, 1, 1000, 5), p95Min: n(s.p95Min, 5, 100000, 20) };
}

// ---------- selection ----------
// q: { dateFrom, dateTo, from, to ('HH:MM', both included; from > to runs over midnight), dows [0 = Sunday], ids, routes }
function selector(q, tz) {
  const a = q.from ? SCH.hm(q.from) : null, b = q.to ? SCH.hm(q.to) : null, dows = Array.isArray(q.dows) && q.dows.length ? new Set(q.dows) : null, dates = Array.isArray(q.dates) && q.dates.length ? new Set(q.dates) : null, cache = new Map();
  const parts = t => { let p = cache.get(t); if (!p) { p = SCH.localParts(t, tz); p.dow = SCH.weekday(p.date); p.hhmm = SCH.fmtHM(p.min); cache.set(t, p); } return p; };
  const keep = t => {
    const p = parts(t);
    if ((dates && !dates.has(p.date)) || (q.dateFrom && p.date < q.dateFrom) || (q.dateTo && p.date > q.dateTo) || (dows && !dows.has(p.dow))) return false;
    if (a == null && b == null) return true;
    const lo = a == null ? 0 : a, hi = b == null ? 1439 : b;
    return lo <= hi ? p.min >= lo && p.min <= hi : p.min >= lo || p.min <= hi;
  };
  return { parts, keep };
}

// ---------- sums of a set of readings ----------
// Everything a mean needs, so that its calculation can be shown with the numbers used.
function sums(list) {
  let n = 0, nTyp = 0, sumTravel = 0, sumTravelTyp = 0, sumTypical = 0, sumDelay = 0, sumSpeed = 0, nDist = 0, sumDistM = 0, sumTravelDist = 0, nSlower = 0, min = null, max = null, nCong = 0, congM = 0, knownM = 0, lenM = 0;
  for (const r of list) {
    const d = r.d, t = d.travelMin;
    if (t == null) continue;
    n++; sumTravel += t;
    if (d.distM != null) { nDist++; sumDistM += d.distM; sumTravelDist += t; sumSpeed += d.speedKmh; }   // without a length (possible in an imported file) a reading has no speed: left out, not 0 km
    if (min == null || t < min) min = t;
    if (max == null || t > max) max = t;
    if (d.typicalMin != null) { nTyp++; sumTypical += d.typicalMin; sumTravelTyp += t; sumDelay += d.delayMin; if (d.delayMin > 0) nSlower++; }
    const c = r.o.cong; if (c && c.knownM > 0) { nCong++; congM += c.m.moderate + c.m.heavy + c.m.severe; knownM += c.knownM; lenM += c.totalM; }
  }
  return { n, nTyp, sumTravel, sumTravelTyp, sumTypical, sumDelay, sumSpeed, nDist, sumDistM, sumTravelDist, nSlower, min, max, nCong, congM, knownM, lenM };
}
const div = (a, b) => (b > 0 ? a / b : null);
// travel and typical: minutes; delayPct: total delay ÷ total typical time; speed: mean of the speeds; flowSpeed: total
// distance ÷ total time; congShare: length with moderate, heavy or severe congestion ÷ length where Mapbox knows it.
function means(s) {
  return { n: s.n, nTyp: s.nTyp, travel: div(s.sumTravel, s.n), typical: div(s.sumTypical, s.nTyp), delay: div(s.sumDelay, s.nTyp), delayPct: s.sumTypical > 0 ? 100 * s.sumDelay / s.sumTypical : null, ratio: div(s.sumTravelTyp, s.sumTypical),
    speed: div(s.sumSpeed, s.nDist), flowSpeed: s.sumTravelDist > 0 ? s.sumDistM / 1000 / (s.sumTravelDist / 60) : null, distM: div(s.sumDistM, s.nDist), slowerShare: div(s.nSlower, s.nTyp), congShare: div(s.congM, s.knownM), congKnown: div(s.knownM, s.lenM), min: s.min, max: s.max };
}

// The means of a list together with the sums behind them, for figures whose calculation can be opened.
const summed = list => { const s = sums(list); return Object.assign(means(s), { sums: s }); };

// ---------- route lines ----------
// Length (m) of line A that runs along line B in the same direction, from points every 20 m (12 m tolerance, 45°).
function overlapM(A, B) {
  const k = 111320, c = Math.cos(A[0][1] * Math.PI / 180), P = g => g.map(p => [p[0] * k * c, p[1] * k]);
  const a = P(A), b = P(B), cell = 40, grid = new Map(), key = (x, y) => Math.floor(x / cell) + ':' + Math.floor(y / cell);
  for (let i = 1; i < b.length; i++) {
    const [p, q] = [b[i - 1], b[i]], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 20));
    for (let j = 0; j <= n; j++) { const kk = key(p[0] + (q[0] - p[0]) * j / n, p[1] + (q[1] - p[1]) * j / n); if (!grid.has(kk)) grid.set(kk, new Set()); grid.get(kk).add(i); }
  }
  let hit = 0;
  for (let i = 1; i < a.length; i++) {
    const [p, q] = [a[i - 1], a[i]], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!len) continue;
    const n = Math.max(1, Math.round(len / 20)), ux = (q[0] - p[0]) / len, uy = (q[1] - p[1]) / len;
    for (let j = 0; j < n; j++) {
      const x = p[0] + (q[0] - p[0]) * (j + 0.5) / n, y = p[1] + (q[1] - p[1]) * (j + 0.5) / n;
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell); let on = false;
      for (let dx = -1; dx <= 1 && !on; dx++) for (let dy = -1; dy <= 1 && !on; dy++) for (const s of grid.get((cx + dx) + ':' + (cy + dy)) || []) {
        const [u, v] = [b[s - 1], b[s]], L = Math.hypot(v[0] - u[0], v[1] - u[1]); if (!L) continue;
        const vx = (v[0] - u[0]) / L, vy = (v[1] - u[1]) / L; if (vx * ux + vy * uy < 0.7) continue;
        const t = Math.max(0, Math.min(L, (x - u[0]) * vx + (y - u[1]) * vy));
        if (Math.hypot(x - u[0] - t * vx, y - u[1] - t * vy) <= 12) { on = true; break; }
      }
      if (on) hit += len / n;
    }
  }
  return hit;
}
const JOIN_M = 150; // the end of a subpath and the start of the next one of a trip
// Subpaths of one route that follow each other. A subpath continues with the only one that starts where it ends and is
// not its way back.
function chains(items) {
  const near = (a, b) => TT.haversineM(a.lat, a.lon, b.lat, b.lon) <= JOIN_M, back = (a, b) => near(a.start, b.end) && near(a.end, b.start);
  const next = new Map(), prev = new Map();
  for (const a of items) { const c = items.filter(b => b !== a && near(a.end, b.start) && !back(a, b)); if (c.length === 1) next.set(a, c[0]); }
  for (const [a, b] of next) prev.set(b, prev.has(b) ? null : a);         // null: two subpaths lead into it
  const out = [];
  for (const it of items) {
    if (prev.get(it)) continue;                                            // starts inside another chain
    const c = [it]; let x = it;
    while (next.has(x) && prev.get(next.get(x)) === x && !c.includes(next.get(x))) { x = next.get(x); c.push(x); }
    if (c.length > 1) out.push(c);
  }
  return out;
}

// ---------- the whole analysis ----------
/* o: { rows, defs, items (current subpaths), tz, q, settings, jobs, history, geoms (Map hash -> points), duplicates, bad, compareQ,
   auto (compare with the period before when no compareQ is given), low (Map definition -> travel times in the low-traffic hours of every stored day; without it they come from rows) } */
function analyse(o) {
  const st = cleanSettings(o.settings), sel = selector(o.q || {}, o.tz), q = o.q || {};
  const current = new Map((o.items || []).map(i => [i.id, i])), ids = q.ids && q.ids.length ? new Set(q.ids) : null, routes = q.routes && q.routes.length ? new Set(q.routes) : null;
  const wrap = r => { const def = o.defs[r.def] || current.get(r.id); return { o: r, def, d: TT.derive(r, def ? def.refLengthM : null), p: sel.parts(r.slot) }; };
  const inScope = (id, def) => { const it = current.get(id) || def; return (!ids || ids.has(id)) && (!routes || (it && routes.has(it.route || ''))); };
  const all = o.rows.map(wrap).filter(x => x.def && inScope(x.o.id, x.def)), rows = all.filter(x => sel.keep(x.o.slot));
  const valid = rows.filter(x => x.d.travelMin != null);

  // Rounds that did not take place, with their own times, for the subpaths they would have covered.
  const missed = [];
  const jobs = new Map((o.jobs || []).map(j => [j.id, j]));
  for (const h of o.history || []) {
    if (h.st !== 'missed' && h.st !== 'skipped') continue;
    const j = jobs.get(h.job); if (j && j.source !== 'mapbox') continue; if (!j) continue;
    const list = h.n > 1 ? CJ.slots(j, h.t, h.to || h.t).map(s => s.t) : [h.t];
    for (const t of list) if (sel.keep(t)) missed.push({ t, why: h.why || h.st, st: h.st, job: j });
  }
  // Results imported from the script: a time at which other subpaths of the same import were read counts as due.
  const impSlots = new Map(); for (const x of rows) if (x.o.imp) { if (!impSlots.has(x.o.imp)) impSlots.set(x.o.imp, new Set()); impSlots.get(x.o.imp).add(x.o.slot); }

  const by = new Map(); for (const x of rows) { if (!by.has(x.o.id)) by.set(x.o.id, []); by.get(x.o.id).push(x); }
  const allBy = new Map(); for (const x of all) { if (!allBy.has(x.o.id)) allBy.set(x.o.id, []); allBy.get(x.o.id).push(x); }
  const refSel = selector({ from: st.refFrom, to: st.refTo }, o.tz);
  const items = [];
  for (const [id, list] of by) {
    const it = current.get(id), def = it || list[list.length - 1].def, ok = list.filter(x => x.d.travelMin != null), s = sums(ok), m = means(s), tv = ok.map(x => x.d.travelMin);
    const mine = missed.filter(r => !r.job.subpaths || r.job.subpaths.includes(id)).length;
    const imps = [...impSlots].filter(([k]) => list.some(x => x.o.imp === k)).reduce((n, [k, set]) => n + set.size - list.filter(x => x.o.imp === k).length, 0);
    const expected = list.length + mine + imps;
    const geo = new Map(); for (const x of ok) if (x.o.geom) geo.set(x.o.geom, (geo.get(x.o.geom) || 0) + 1);
    const top = [...geo].sort((a, b) => b[1] - a[1])[0] || null, withGeo = [...geo.values()].reduce((a, b) => a + b, 0);
    const checks = { WITHIN_5_PERCENT: 0, REVIEW: 0, MISMATCH: 0, NO_REFERENCE: 0, NO_VALID_API_DISTANCE: 0 }; for (const x of ok) checks[x.d.check]++;
    const devs = ok.map(x => x.d.deviationPct).filter(v => v != null), slow = ok.filter(x => x.d.delayPct != null && x.d.delayPct >= st.slowPct).length;
    // Low-traffic reference: median of every stored reading of this subpath definition in the low-traffic hours.
    const defKey = list[list.length - 1].o.def, low = o.low ? o.low.get(defKey) || [] : (allBy.get(id) || []).filter(x => x.o.def === defKey && x.d.travelMin != null && refSel.keep(x.o.slot)).map(x => x.d.travelMin);
    const ref = low.length >= st.refMin ? TT.percentile(low, 0.5) : null, p95 = s.n >= st.p95Min ? TT.percentile(tv, 0.95) : null;
    const enough = m.nTyp >= st.minReadings, slowShare = m.nTyp ? slow / m.nTyp : null;
    items.push({ id, ref: def.ref, route: def.route || '', name: def.name || '', from: def.from || '', to: def.to || '', start: def.start, end: def.end, via: def.via || [], refLengthM: def.refLengthM == null ? null : def.refLengthM, removed: !it, defs: new Set(list.map(x => x.o.def)).size,
      sums: s, ...m, median: TT.percentile(tv, 0.5), sd: TT.stdev(tv), p95, buffer: p95 != null ? (p95 - m.travel) / m.travel : null, failed: list.length - ok.length, missed: mine + imps, expected, coverage: div(ok.length, expected),
      deviation: TT.mean(devs), checks, routesSeen: geo.size, geom: top ? top[0] : null, mainRouteShare: top ? top[1] / withGeo : null, nSlow: slow, slowShare, enough, consistent: enough && slowShare * 100 >= st.consistentPct,
      refTime: ref, refN: low.length, tti: ref && s.n ? m.travel / ref : null, pti: ref && p95 != null ? p95 / ref : null, noTypical: s.n - s.nTyp, noTraffic: ok.filter(x => x.d.noLive).length,
      first: list.reduce((a, x) => Math.min(a, x.o.slot), Infinity), last: list.reduce((a, x) => Math.max(a, x.o.slot), 0), latest: ok.length ? ok.reduce((a, x) => (x.o.slot > a.o.slot ? x : a)).o : null });
  }
  items.sort((a, b) => (a.route < b.route ? -1 : a.route > b.route ? 1 : a.ref < b.ref ? -1 : 1));

  // Times of day: every scheduled time when there are few, else whole hours.
  const marks = [...new Set(rows.map(x => x.p.min))].sort((a, b) => a - b), exact = marks.length <= 36, binOf = x => (exact ? x.p.min : Math.floor(x.p.min / 60) * 60);
  const bins = [...new Set(rows.map(binOf))].sort((a, b) => a - b), group = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
  const byBin = group(valid, binOf), heatOf = list => { const g = group(list, binOf); return bins.map(b => { const l = g.get(b); return l ? means(sums(l)) : null; }).map(m => (m ? { n: m.n, travel: m.travel, typical: m.typical, delay: m.delay, delayPct: m.delayPct, speed: m.speed } : null)); };
  const count = list => { const m = new Map(); for (const k of list) m.set(k, (m.get(k) || 0) + 1); return k => m.get(k) || 0; }, dueAt = count(rows.map(binOf)), missedAt = count(missed.map(r => { const t = sel.parts(r.t).min; return exact ? t : Math.floor(t / 60) * 60; }));
  // tod: minute of the day. (min and max of a row are its shortest and longest travel time.)
  const hours = bins.map(b => Object.assign({ tod: b, label: exact ? SCH.fmtHM(b) : `${SCH.fmtHM(b)}–${SCH.fmtHM(b + 59)}`, subpaths: new Set((byBin.get(b) || []).map(x => x.o.id)).size, due: dueAt(b) + missedAt(b) * Math.max(1, items.length) }, summed(byBin.get(b) || [])));
  const heat = { exact, bins: bins.map(b => ({ tod: b, label: SCH.fmtHM(b) })), rows: items.map(i => ({ id: i.id, cells: heatOf(by.get(i.id).filter(x => x.d.travelMin != null)) })) };
  // The field with the largest delay, with its sums: the example of the table “Subpaths by time of day”.
  for (const x of heat.rows) x.cells.forEach((v, bin) => { if (v && v.delayPct != null && (!heat.top || v.delayPct > heat.top.delayPct)) heat.top = Object.assign({ id: x.id, bin }, v); });
  if (heat.top) heat.top.sums = sums(by.get(heat.top.id).filter(x => x.d.travelMin != null && binOf(x) === bins[heat.top.bin]));
  const slots = [...group(rows, x => x.o.slot)].sort((a, b) => a[0] - b[0]).map(([t, l]) => { const ok = l.filter(x => x.d.travelMin != null), m = means(sums(ok)); return { t, date: l[0].p.date, hhmm: l[0].p.hhmm, n: m.n, due: l.length, travel: m.travel, typical: m.typical, delay: m.delay, delayPct: m.delayPct, speed: m.speed }; });
  // A round with fewer valid readings than other rounds of the same subpaths is incomplete: its average jumps for that reason alone.
  const fullN = new Map(); for (const s of slots) fullN.set(s.due, Math.max(fullN.get(s.due) || 0, s.n)); for (const s of slots) s.whole = s.n > 0 && s.n === fullN.get(s.due);
  // The complete round with the largest delay carries its sums: the example of the chart and its table.
  const late = slots.filter(s => s.whole).reduce((a, s) => (!a || (s.delayPct != null && (a.delayPct == null || s.delayPct > a.delayPct)) ? s : a), null);
  if (late) late.sums = sums(rows.filter(x => x.o.slot === late.t && x.d.travelMin != null));
  const days = [...group(valid, x => x.p.date)].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, l]) => Object.assign({ date }, summed(l)));

  // Routes: the subpaths of a route in one table, and trips where they follow each other.
  const lines = new Map(); if (o.geoms) for (const i of items) if (i.geom && o.geoms.has(i.geom)) lines.set(i.id, o.geoms.get(i.geom));
  const routeRows = [...group(items.filter(i => i.route), i => i.route)].map(([route, list]) => {
    const rr = list.flatMap(i => by.get(i.id).filter(x => x.d.travelMin != null)), overlaps = [];
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) { const A = lines.get(list[a].id), B = lines.get(list[b].id); if (!A || !B) continue; const m = overlapM(A, B); if (m > Math.max(60, 0.05 * Math.min(list[a].distM || Infinity, list[b].distM || Infinity))) overlaps.push({ a: list[a].id, b: list[b].id, m: Math.round(m) }); }
    const trips = chains(list).map(c => {
      const bad = overlaps.find(v => c.some(i => i.id === v.a) && c.some(i => i.id === v.b));
      if (bad) return { ids: c.map(i => i.id), from: c[0].from, to: c[c.length - 1].to, overlap: bad, n: 0 };
      const at = c.map(i => new Map(by.get(i.id).filter(x => x.d.travelMin != null).map(x => [x.o.slot, x]))), whole = [...at[0].keys()].filter(t => at.every(m => m.has(t)));
      const totals = whole.map(t => { const l = at.map(m => m.get(t)), typ = l.every(x => x.d.typicalMin != null); return { d: { travelMin: l.reduce((s, x) => s + x.d.travelMin, 0), typicalMin: typ ? l.reduce((s, x) => s + x.d.typicalMin, 0) : null, distM: l.every(x => x.d.distM != null) ? l.reduce((s, x) => s + x.d.distM, 0) : null }, o: {} }; });
      for (const x of totals) { x.d.delayMin = x.d.typicalMin == null ? null : x.d.travelMin - x.d.typicalMin; x.d.speedKmh = x.d.distM == null ? null : x.d.distM / 1000 / (x.d.travelMin / 60); }
      const ts = sums(totals);
      return Object.assign({ ids: c.map(i => i.id), from: c[0].from, to: c[c.length - 1].to, overlap: null, partial: new Set(at.flatMap(m => [...m.keys()])).size - whole.length, sums: ts }, means(ts));
    });
    const rs = sums(rr);
    return Object.assign({ route, ids: list.map(i => i.id), refLengthM: list.every(i => i.refLengthM) ? list.reduce((s, i) => s + i.refLengthM, 0) : null, overlaps, trips }, means(rs), { sums: rs });
  });

  const S = sums(valid), M = means(S), len = i => i.refLengthM || i.distM || 0, judged = items.filter(i => i.enough), cons = judged.filter(i => i.consistent);
  const due = items.reduce((s, i) => s + i.expected, 0), okBins = hours.filter(h => h.nTyp >= Math.min(st.minReadings, Math.max(1, items.length)));
  const worst = okBins.length > 1 ? okBins.reduce((a, b) => (b.delayPct > a.delayPct ? b : a)) : null, best = okBins.length > 1 ? okBins.reduce((a, b) => (b.delayPct < a.delayPct ? b : a)) : null;
  const src = { mapbox: 0, linktt: 0, simulated: 0 }; for (const x of rows) src[x.o.src] = (src[x.o.src] || 0) + 1;
  const why = new Map(); for (const x of rows) if (x.d.travelMin == null) why.set(x.o.status, (why.get(x.o.status) || 0) + 1);
  const whyMissed = new Map(); for (const r of missed) whyMissed.set(r.why, (whyMissed.get(r.why) || 0) + 1);
  const pick = h => h && { tod: h.tod, label: h.label, delayPct: h.delayPct, delay: h.delay, n: h.n, nTyp: h.nTyp };
  const out = {
    meta: { tz: o.tz, q, settings: st, defaults: DEFAULTS, sources: src, first: slots.length ? slots[0].t : null, last: slots.length ? slots[slots.length - 1].t : null, days: days.length, rounds: slots.length, stored: o.rows.length, duplicates: o.duplicates || 0, bad: o.bad || 0, exact, subpaths: items.length, defined: (o.items || []).length },
    totals: Object.assign({ sums: S }, M, { subpaths: items.length, lengthM: items.reduce((s, i) => s + len(i), 0), expected: due, failed: rows.length - valid.length, missedRounds: missed.length, coverage: div(valid.length, due), judged: judged.length, judgedM: judged.reduce((s, i) => s + len(i), 0), consistent: cons.length, consistentM: cons.reduce((s, i) => s + len(i), 0), worst: pick(worst), best: pick(best), noTypical: S.n - S.nTyp }),
    items, routes: routeRows, hours, heat, slots, days,
    quality: { failedWhy: [...why].sort((a, b) => b[1] - a[1]), missedWhy: [...whyMissed].sort((a, b) => b[1] - a[1]), late: rows.filter(x => x.o.late).length, rounded: rows.filter(x => x.o.rounded).length, changedDefs: items.filter(i => i.defs > 1).map(i => i.id), severalRoutes: items.filter(i => i.routesSeen > 1).map(i => i.id), noTraffic: valid.filter(x => x.d.noLive).length, noLevels: valid.filter(x => !(x.o.cong && x.o.cong.knownM > 0)).length, asked: valid.filter(x => x.o.cong).length, delays: rows.filter(x => x.o.req != null).length ? TT.round(TT.percentile(rows.filter(x => x.o.req != null).map(x => (x.o.req - x.o.slot) / 1000), 0.5), 1) : null },
    compare: null,
  };
  const side = c => selector(Object.assign({ from: q.from, to: q.to, dows: q.dows }, c), o.tz);
  if (o.compareQ) out.compare = compare(valid, all, side(o.compareQ), o.compareQ);
  else if (o.auto) {
    const p = autoPeriod(q, o.lastDay);
    if (p) out.auto = { compare: compare(valid, all, side(p), p), a: null, b: p };
    else if (!q.dateFrom && !q.dateTo && days.length > 1) {
      const [b, a] = days.slice(-2).map(d => ({ dateFrom: d.date, dateTo: d.date }));
      out.auto = { compare: compare(valid.filter(x => x.p.date === a.dateFrom), all, side(b), b), a, b };
    }
  }
  return out;
}
// Without a chosen comparison the findings name the change against the days just before a chosen period; without chosen
// days, of the last day against the one before it. A period without an end runs to lastDay, the last day with readings.
function autoPeriod(q, lastDay) {
  const to = q && (q.dateTo || lastDay);
  if (!to || !q.dateFrom || q.dateFrom > to) return null;
  const n = Math.round((Date.parse(to) - Date.parse(q.dateFrom)) / 86400000) + 1;
  return { dateFrom: SCH.addDays(q.dateFrom, -n), dateTo: SCH.addDays(q.dateFrom, -1) };
}
// Two periods, compared only where both have readings of the same subpath at the same time of day: a period with more
// evening readings does not look slower for that reason alone. Each matched pair counts once.
function compare(A, all, selB, q) {
  // For every subpath and time of day: number of readings, and sum and count of each value.
  const F = ['travelMin', 'typicalMin', 'delayMin', 'speedKmh'];
  const cell = list => {
    const m = new Map();
    for (const x of list) {
      if (x.d.travelMin == null) continue;
      const k = x.o.id + '|' + x.p.min; let c = m.get(k);
      if (!c) m.set(k, c = { n: 0, sum: [0, 0, 0, 0], count: [0, 0, 0, 0] });
      c.n++;
      for (let i = 0; i < 4; i++) { const v = x.d[F[i]]; if (v != null) { c.sum[i] += v; c.count[i]++; } }
    }
    return m;
  };
  const a = cell(A), Bl = all.filter(x => x.d.travelMin != null && selB.keep(x.o.slot)), b = cell(Bl), keys = [...a.keys()].filter(k => b.has(k));
  // The mean of the means of the cells; the percentage is their total delay ÷ their total typical time.
  const side = (m, ks) => {
    const sum = [0, 0, 0, 0], count = [0, 0, 0, 0]; let typical = 0, delay = 0, nTyp = 0, readings = 0;
    for (const k of ks) {
      const c = m.get(k); readings += c.n;
      for (let i = 0; i < 4; i++) if (c.count[i]) { sum[i] += c.sum[i] / c.count[i]; count[i]++; }
      if (c.count[1]) { nTyp++; typical += c.sum[1] / c.count[1]; delay += c.count[2] ? c.sum[2] / c.count[2] : 0; }
    }
    const f = i => (count[i] ? sum[i] / count[i] : null);
    return { travel: f(0), typical: f(1), delay: f(2), speed: f(3), delayPct: nTyp && typical > 0 ? 100 * delay / typical : null, readings };
  };
  const diff = (x, y) => ({ travel: x.travel == null || y.travel == null ? null : x.travel - y.travel, travelPct: x.travel == null || !y.travel ? null : 100 * (x.travel - y.travel) / y.travel, delay: x.delay == null || y.delay == null ? null : x.delay - y.delay, speed: x.speed == null || y.speed == null ? null : x.speed - y.speed, delayPct: x.delayPct == null || y.delayPct == null ? null : x.delayPct - y.delayPct });
  const pack = ks => { const x = side(a, ks), y = side(b, ks); return { pairs: ks.length, a: x, b: y, diff: diff(x, y) }; };
  const byId = new Map(); for (const k of keys) { const id = k.slice(0, k.indexOf('|')); if (!byId.has(id)) byId.set(id, []); byId.get(id).push(k); }
  const bd = new Set(Bl.map(x => x.p.date));
  return Object.assign({ q, readings: Bl.length, days: bd.size, pairsA: a.size, pairsB: b.size, items: [...byId].map(([id, ks]) => Object.assign({ id }, pack(ks))) }, pack(keys));
}
// Every reading of one subpath in the selection, oldest first, with what is calculated from it.
function series(o, id) {
  const sel = selector(o.q || {}, o.tz);
  return o.rows.filter(r => r.id === id && sel.keep(r.slot)).map(r => { const def = o.defs[r.def] || {}, d = TT.derive(r, def.refLengthM), p = sel.parts(r.slot), c = TT.congestionShares(r.cong); return Object.assign({ t: r.slot, date: p.date, hhmm: p.hhmm, status: r.status, req: r.req, res: r.res, src: r.src, job: r.job || null, imp: r.imp || null, def: r.def, late: !!r.late, rounded: !!r.rounded, tries: r.tries, snapS: r.snapS, snapE: r.snapE, geom: r.geom, dur: r.dur, typ: r.typ, refLengthM: def.refLengthM == null ? null : def.refLengthM, cong: c, congM: r.cong ? r.cong.m : null, congMean: r.cong ? r.cong.mean : null, seg: r.cong && r.cong.seg ? r.cong.seg : null }, d); });
}
module.exports = { DEFAULTS, cleanSettings, selector, sums, means, overlapM, chains, analyse, compare, autoPeriod, series };
