'use strict';
/* Capture model: what is collected, when, and in which state it is. Used by the capture runner (main process), the
   screens (window.ArgusCapture) and the tests. No files, no timers.

   Words used everywhere in Argus:
     capture   what the user sets up: a source, the subpaths, the times. Has an ID (C0001).
     session   one collection period of a capture without a pause in its schedule: the time from the first to the last
               round of an immediate or later capture, or one time window on one day of a recurring capture.
     round     one collection of everything the capture covers: one traffic-map snapshot, or one request per subpath.
   Three different spacings, never mixed up:
     capture interval   minutes between two rounds of a session                      (intervalMin, windows[].intervalMin)
     request spacing    pause between two requests inside a round (60 / requests per minute)     (options.ratePerMin)
     recurrence         on which days and in which time windows sessions repeat                                (plan)

   job = { id, name, source: 'mapbox' | 'tiles', mode: 'now' | 'later' | 'recurring', timezone,
           start (ms), intervalMin, end: { kind: 'duration', minutes } | { kind: 'rounds', rounds } | { kind: 'until', at (ms) } | { kind: 'manual' },   now, later
           plan: { dateRanges, windows } (schedule.js; a range with openEnd has no last day),                                                            recurring
           subpaths: null (all) | [ids], options (mapbox.js), state, … runner fields } */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./schedule'));
  else root.ArgusCapture = factory(root.ArgusSchedule);
})(typeof self !== 'undefined' ? self : this, function (SCH) {
  const MIN = 60000, DAY = 86400000;
  const SOURCES = {
    mapbox: { label: 'Mapbox travel times', short: 'Mapbox', unit: 'reading', text: 'Travel time, typical time and distance of each subpath from the Mapbox Directions API.' },
    tiles: { label: 'Traffic map snapshots', short: 'Traffic map', unit: 'snapshot', text: 'A picture of the traffic colours in the study area, from which Argus measures congestion on every road.' },
  };
  const MODES = { now: 'Start immediately', later: 'Schedule for later', recurring: 'Recurring capture' };
  // Status shown to the user. state: what is stored; the others follow from the clock and the runner.
  const STATUS = {
    not_started: { label: 'Not started', tone: 'idle', text: 'Nothing is being collected and nothing is scheduled.' },
    scheduled: { label: 'Scheduled', tone: 'wait', text: 'Waiting for the next session.' },
    initializing: { label: 'Initializing', tone: 'run', text: 'Preparing the first round.' },
    running: { label: 'Running', tone: 'run', text: 'A session is in progress.' },
    paused: { label: 'Paused', tone: 'hold', text: 'Paused by you. Rounds are skipped until you resume.' },
    completed: { label: 'Completed', tone: 'done', text: 'Every scheduled round is over.' },
    failed: { label: 'Failed', tone: 'bad', text: 'Stopped by a problem, or ended without a single reading. The reason is shown below. What was collected before is kept.' },
    stopped: { label: 'Stopped', tone: 'idle', text: 'Stopped by you. The readings collected before are kept.' },
  };
  const ORDER = ['running', 'initializing', 'failed', 'paused', 'scheduled', 'completed', 'stopped', 'not_started'];
  const INTERVAL_DEFAULT = 10, DURATION_DEFAULT = 60; // minutes, as in the collector script
  const FAR = 3700;                                    // days searched for the next round

  const clone = o => JSON.parse(JSON.stringify(o));
  const int = (v, d) => { const n = Math.round(+v); return v != null && v !== '' && Number.isFinite(n) ? n : d; };
  const n0 = v => Math.round(v).toLocaleString('en-IN');
  const plural = (n, w) => `${n0(n)} ${w}${n === 1 ? '' : 's'}`;

  function normalize(x) {
    const j = clone(x || {});
    j.source = SOURCES[j.source] ? j.source : 'mapbox';
    j.mode = MODES[j.mode] ? j.mode : 'now';
    j.timezone = SCH.validTz(j.timezone) ? j.timezone : 'UTC';
    j.name = String(j.name || '').trim().slice(0, 120);
    j.subpaths = Array.isArray(j.subpaths) && j.subpaths.length ? [...new Set(j.subpaths.map(String))] : null;
    j.options = j.options && typeof j.options === 'object' ? j.options : {};
    if (j.mode === 'recurring') {
      const open = new Set((j.plan && j.plan.dateRanges || []).filter(r => r && r.openEnd).map(r => r.id));
      const p = SCH.normalize(Object.assign({}, j.plan, { timezone: j.timezone }));
      for (const r of p.dateRanges) if (open.has(r.id)) { r.openEnd = true; r.to = ''; }
      j.plan = { version: p.version, dateRanges: p.dateRanges, windows: p.windows };
      j.start = null; j.end = null; j.intervalMin = null;
    } else {
      j.plan = null;
      j.start = j.start == null || !Number.isFinite(+j.start) ? null : Math.floor(+j.start / MIN) * MIN;
      j.intervalMin = int(j.intervalMin, INTERVAL_DEFAULT);
      const e = j.end || {};
      j.end = e.kind === 'manual' ? { kind: 'manual' } : e.kind === 'rounds' ? { kind: 'rounds', rounds: int(e.rounds, 1) } : e.kind === 'until' ? { kind: 'until', at: e.at == null ? null : +e.at } : { kind: 'duration', minutes: int(e.minutes, DURATION_DEFAULT) };
    }
    return j;
  }

  // ------------------------------------------------------------------ rounds and sessions
  // Last round of an immediate or later capture (ms); Infinity while it runs until it is stopped. The end counts as a
  // round when it falls on the interval: 60 minutes every 10 minutes are 7 rounds, as in the collector script.
  function burstLast(j) {
    if (j.start == null) return null;
    const I = Math.max(1, j.intervalMin) * MIN, e = j.end;
    if (e.kind === 'manual') return Infinity;
    if (e.kind === 'rounds') return j.start + (Math.max(1, e.rounds) - 1) * I;
    const span = e.kind === 'until' ? (e.at == null ? 0 : e.at - j.start) : e.minutes * MIN;
    return span < 0 ? null : j.start + Math.floor(span / I) * I;
  }
  // The plan limited to some days, so that the next round of a year-long schedule is found without expanding all of it.
  function clip(j, d0, d1) {
    return { timezone: j.timezone, windows: j.plan.windows, dateRanges: j.plan.dateRanges.map(r => Object.assign({}, r, { from: r.from > d0 ? r.from : d0, to: r.openEnd || !r.to || r.to > d1 ? d1 : r.to, openEnd: undefined })).filter(r => SCH.parseDate(r.from) != null && r.from <= r.to) };
  }
  // Rounds and sessions of a recurring capture that touch [from, to]. Overlapping windows form one session.
  function planPart(j, from, to) {
    const tz = j.timezone, d0 = SCH.addDays(SCH.localParts(from, tz).date, -2), d1 = SCH.addDays(SCH.localParts(to, tz).date, 2);
    const p = SCH.normalize(clip(j, d0, d1));
    if (!p.dateRanges.length) return { slots: [], sessions: [] };
    const slots = SCH.expand(p).slots, spans = [];
    let cur = null;
    const byKey = new Map();
    for (const s of slots) { const k = s.day + '|' + s.windows[0]; for (const w of s.windows) { const kk = s.day + '|' + w; if (!byKey.has(kk)) byKey.set(kk, { key: kk, start: s.t, end: s.t }); const x = byKey.get(kk); if (s.t > x.end) x.end = s.t; if (s.t < x.start) x.start = s.t; } s.k = k; }
    for (const x of [...byKey.values()].sort((a, b) => a.start - b.start || b.end - a.end)) { if (cur && x.start <= cur.end) cur.end = Math.max(cur.end, x.end); else { cur = { key: x.key, start: x.start, end: x.end, rounds: 0 }; spans.push(cur); } }
    let i = 0; const out = [];
    for (const s of slots) { while (i < spans.length && s.t > spans[i].end) i++; const x = spans[i]; x.rounds++; out.push({ t: s.t, key: x.key }); }
    return { slots: out.filter(s => s.t >= from && s.t <= to), sessions: spans.filter(x => x.end >= from && x.start <= to) };
  }
  // Rounds from `from` to `to` (both included), at most `cap`.
  function slots(job, from, to, cap = 100000) {
    if (job.mode === 'recurring') return planPart(job, from, to).slots.slice(0, cap);
    const last = burstLast(job), out = [];
    if (last == null) return out;
    const I = Math.max(1, job.intervalMin) * MIN, hi = Math.min(last, to);
    for (let k = Math.max(0, Math.ceil((from - job.start) / I)); out.length < cap; k++) { const t = job.start + k * I; if (t > hi) break; out.push({ t, key: 's1' }); }
    return out;
  }
  function sessions(job, from, to) {
    if (job.mode === 'recurring') return planPart(job, from, to).sessions;
    const last = burstLast(job);
    if (last == null || last < from || job.start > to) return [];
    return [{ key: 's1', start: job.start, end: last, rounds: last === Infinity ? null : Math.round((last - job.start) / (Math.max(1, job.intervalMin) * MIN)) + 1 }];
  }
  // First round after `after`.
  function nextSlot(job, after) {
    if (job.mode !== 'recurring') return slots(job, after + 1, Infinity, 1)[0] || null;
    for (let lo = after + 1, d = 3; ; d *= 4) {
      const s = planPart(job, lo, lo + d * DAY).slots[0];
      if (s) return s;
      const last = lastDate(job);
      if (d > FAR || (last && SCH.addDays(SCH.localParts(lo + d * DAY, job.timezone).date, -2) > last)) return null;
    }
  }
  // Last collection date of a recurring capture; null when it has no end.
  function lastDate(job) {
    const r = job.plan.dateRanges.filter(x => x.enabled);
    return r.some(x => x.openEnd) ? null : r.reduce((m, x) => (x.to > m ? x.to : m), '');
  }
  const openEnded = job => (job.mode === 'recurring' ? lastDate(job) === null : job.end.kind === 'manual');
  const boundedPlan = (job, days = 366) => ({ timezone: job.timezone, windows: job.plan.windows, dateRanges: job.plan.dateRanges.map(r => (r.openEnd ? Object.assign({}, r, { to: SCH.parseDate(r.from) == null ? '' : SCH.addDays(r.from, days - 1) }) : r)) });

  // Counts of the whole capture. Without an end: per day (recurring) or per hour (until stopped).
  function totals(job, now = Date.now()) {
    if (job.mode !== 'recurring') {
      const last = burstLast(job), open = last === Infinity;
      if (last == null) return { rounds: 0, sessions: 0, first: null, last: null, openEnded: false };
      return { rounds: open ? null : Math.round((last - job.start) / (job.intervalMin * MIN)) + 1, sessions: 1, first: job.start, last: open ? null : last, openEnded: open, perHour: 60 / job.intervalMin, days: null, perDay: null };
    }
    const open = openEnded(job), s = SCH.summarize(boundedPlan(job, open ? 28 : 366), { now });
    return { rounds: open ? null : s.total, sessions: open ? null : sessions(job, s.first ? s.first.t : 0, s.last ? s.last.t : 0).length, first: s.first ? s.first.t : null, last: open || !s.last ? null : s.last.t, openEnded: open, days: open ? null : s.days, perDay: s.perDay, remaining: open ? null : s.remaining, merged: s.merged, skipped: s.skipped };
  }

  // ------------------------------------------------------------------ overlap
  const shares = (a, b) => a.source === b.source && (a.source === 'tiles' || !a.subpaths || !b.subpaths || a.subpaths.some(x => b.subpaths.includes(x)));
  // First time from `now` on at which sessions of both captures are open together (same source, a common subpath).
  // Looks 400 days ahead. A single instant shared at the edges (one ends at 09:00, the other starts at 09:00) counts,
  // because both would collect that round.
  function overlap(a, b, now = Date.now()) {
    if (!shares(a, b)) return null;
    const to = now + 400 * DAY, A = sessions(a, now, to), B = sessions(b, now, to);
    let i = 0, k = 0;
    while (i < A.length && k < B.length) {
      const s = Math.max(A[i].start, B[k].start), e = Math.min(A[i].end, B[k].end);
      if (s <= e && e >= now) return { start: Math.max(s, now), end: e };
      if (A[i].end < B[k].end) i++; else k++;
    }
    return null;
  }

  // ------------------------------------------------------------------ status
  const ACTIVE = new Set(['active']);
  // live: { busy, preparing } from the runner.
  function statusOf(job, now = Date.now(), live = null) {
    if (!job) return 'not_started';
    if (job.state && !ACTIVE.has(job.state)) return STATUS[job.state] ? job.state : 'not_started';
    if (live && live.preparing) return 'initializing';
    if (live && live.busy) return 'running';
    return sessions(job, now, now).length ? 'running' : 'scheduled';
  }
  // One status for a project with several captures.
  function projectStatus(list) { for (const s of ORDER) if (list.includes(s)) return s; return 'not_started'; }

  // ------------------------------------------------------------------ requests and time per round
  // ctx: { subpaths: number of subpaths covered, ratePerMin, tiles, viewTiles (further tiles for display), captureSec }
  function estimate(job, ctx = {}) {
    // Without a known number of subpaths (null) there is no number of requests either.
    const t = totals(job, ctx.now), n = job.source !== 'mapbox' ? 1 : ctx.subpaths != null ? ctx.subpaths : job.subpaths ? job.subpaths.length : null;
    const rate = Math.max(1, +ctx.ratePerMin || 280);
    const roundSec = job.source === 'mapbox' ? (n == null ? null : Math.max(1, (n / rate) * 60)) : ctx.captureSec || null;
    const perRound = job.source === 'mapbox' ? n : ctx.tiles || null;
    const typicalDay = job.mode === 'recurring' ? (t.perDay ? t.perDay.typical : 0) : Math.min(t.rounds == null ? Infinity : t.rounds, Math.floor(1440 / job.intervalMin));
    return Object.assign({}, t, { perRound, roundSec, requests: t.rounds == null || perRound == null ? null : t.rounds * perRound, requestsPerDay: perRound == null ? null : typicalDay * perRound, diskMB: job.source === 'mapbox' || !ctx.tiles || t.rounds == null ? null : t.rounds * SCH.snapshotMb(ctx.tiles, ctx.viewTiles), readings: t.rounds == null || n == null ? null : t.rounds * n, gapSec: job.source === 'mapbox' ? 60 / rate : null });
  }

  // ------------------------------------------------------------------ validation
  const fmtAt = (ms, tz) => { const p = SCH.localParts(ms, tz); return `${SCH.toDMY(p.date)} ${SCH.fmtHM(p.min)}`; };
  // ctx: { now, others: [jobs], subpaths (count), subpathIds, hasToken, ratePerMin, requestLimit, captureSec, needSec (without the tiles for display), tiles, minInterval, place }
  function validate(x, ctx = {}) {
    const j = normalize(x), now = ctx.now == null ? Date.now() : ctx.now;
    const errors = [], warnings = [];
    const E = (field, message) => errors.push({ field, message }), W = (field, message) => warnings.push({ field, message });
    if (x && x.timezone && !SCH.validTz(x.timezone)) E('timezone', `Unknown time zone "${x.timezone}".`);
    if (j.source === 'mapbox') {
      if (ctx.hasToken === false) E('token', 'No Mapbox access token is set. Add it in Settings, or here.');
      if (ctx.subpaths === 0) E('subpaths', 'There are no subpaths to collect. Import or add at least one start and end point.');
      if (j.subpaths && ctx.subpathIds) { const miss = j.subpaths.filter(i => !ctx.subpathIds.includes(i)); if (miss.length) W('subpaths', `${plural(miss.length, 'selected subpath')} no longer exist${miss.length === 1 ? 's' : ''} and will not be collected.`); }
    }
    if (ctx.sourceError) E('source', ctx.sourceError);
    let ok = true;
    if (j.mode === 'recurring') {
      const v = SCH.validate(boundedPlan(j), { now, captureSec: ctx.needSec || ctx.captureSec, minInterval: ctx.minInterval });
      errors.push(...v.errors); warnings.push(...v.warnings); ok = v.ok;
    } else {
      if (!(j.intervalMin >= 1 && j.intervalMin <= 1440)) { E('intervalMin', 'The capture interval must be between 1 and 1440 minutes.'); ok = false; }
      if (j.mode === 'later') {
        if (j.start == null) { E('start', 'Enter the start date and time.'); ok = false; } else if (j.start < now - MIN) { E('start', `The start ${fmtAt(j.start, j.timezone)} is already past. Choose a later time, or "Start immediately".`); ok = false; }
      } else if (j.start == null) j.start = Math.floor(now / MIN) * MIN;
      const e = j.end;
      if (e.kind === 'duration' && !(e.minutes >= 0 && e.minutes <= 525600)) { E('end', 'The duration must be between 0 minutes (one round) and 365 days.'); ok = false; }
      if (e.kind === 'rounds' && !(e.rounds >= 1 && e.rounds <= SCH.MAX_SLOTS)) { E('end', 'Enter how many rounds to collect (1 or more).'); ok = false; }
      if (e.kind === 'until') { if (e.at == null) { E('end', 'Enter the end date and time.'); ok = false; } else if (ok && e.at < j.start) { E('end', `The end ${fmtAt(e.at, j.timezone)} is before the start ${fmtAt(j.start, j.timezone)}.`); ok = false; } }
      if (ok && e.kind === 'duration' && e.minutes > 0 && e.minutes < j.intervalMin) W('end', `The duration (${e.minutes} min) is shorter than the interval (${j.intervalMin} min): only one round is collected.`);
      const sec = ctx.needSec || ctx.captureSec;   // tiles for display give way when time is short
      if (ok && sec && j.intervalMin * 60 * 0.8 < sec) W('intervalMin', `One snapshot of this area takes about ${Math.round(sec)} s, close to or longer than the interval. Rounds may be missed.`);
      if (ok && ctx.minInterval && j.intervalMin < ctx.minInterval) W('intervalMin', `The traffic source asks for at least ${ctx.minInterval} minutes between captures.`);
    }
    if (ok) {
      const est = estimate(j, Object.assign({}, ctx, { now }));
      const minI = j.mode === 'recurring' ? Math.min(...j.plan.windows.filter(w => w.enabled).map(w => w.intervalMin)) : j.intervalMin;
      if (j.source === 'mapbox' && est.perRound) {
        const only = est.rounds === 1;
        if (!only && est.roundSec > minI * 60) E(j.mode === 'recurring' ? 'windows' : 'intervalMin', `A round of ${plural(est.perRound, 'subpath')} takes about ${dur(est.roundSec)} at ${n0(ctx.ratePerMin || 280)} requests per minute, longer than the ${minI}-minute interval. Use an interval of at least ${Math.ceil(est.roundSec / 60)} minutes, or fewer subpaths.`);
        else if (!only && est.roundSec > minI * 60 * 0.8) W(j.mode === 'recurring' ? 'windows' : 'intervalMin', `A round takes about ${dur(est.roundSec)} of the ${minI}-minute interval. Retries could make rounds late.`);
        if (est.requests != null && ctx.requestLimit && est.requests > ctx.requestLimit) W('requestLimit', `This capture needs about ${n0(est.requests)} requests, more than its limit of ${n0(ctx.requestLimit)}. It would stop with the status Failed when the limit is reached.`);
        if (est.rounds == null) W('end', 'This capture has no end: it goes on sending requests until you stop it.');
      }
      for (const o of ctx.others || []) {
        if (!o || (j.id && o.id === j.id) || (o.state !== 'active' && o.state !== 'paused')) continue;
        const c = overlap(j, normalize(o), now);
        if (c) E('overlap', `It overlaps with the capture "${o.name || o.id}" (${o.id}) ${c.end === Infinity ? `from ${fmtAt(c.start, j.timezone)} on` : `on ${fmtAt(c.start, j.timezone)}${c.end > c.start ? ` to ${fmtAt(c.end, j.timezone)}` : ''}`}. ${j.source === 'mapbox' ? 'The same subpaths' : 'The same area'} would be collected twice. Change the times, or stop that capture first.`);
      }
    }
    return { ok: !errors.length, errors, warnings, job: j };
  }

  // ------------------------------------------------------------------ words
  function dur(sec) { if (sec < 90) return `${Math.max(1, Math.round(sec))} s`; const m = Math.round(sec / 60); return m < 90 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`; }
  const windowText = v => `${v.start}–${v.end}${SCH.overnight(v) ? ' (next day)' : ''} every ${v.intervalMin} min${v.days ? ` (${SCH.dayList(v.days).replace(/^every /, '')})` : ''}`;
  function rangeText(v) {
    const ex = SCH.rangeStats(v.openEnd ? Object.assign({}, v, { to: SCH.addDays(v.from, 365) }) : v).excluded;
    return `${v.from === v.to ? `on ${SCH.toDMY(v.from)}` : `${SCH.dayList(v.days)}, ${v.openEnd ? `from ${SCH.toDMY(v.from)} until you stop it` : `from ${SCH.toDMY(v.from)} to ${SCH.toDMY(v.to)}`}`}${ex ? ` except ${plural(ex, 'excluded day')}` : ''}`;
  }
  // When a capture collects, without its counts: for lists and exports, also after it has ended.
  function timesText(x) {
    const j = normalize(x);
    if (j.mode === 'recurring') return [...j.plan.windows.filter(w => w.enabled && SCH.windowOk(w)).map(windowText), ...j.plan.dateRanges.filter(r => r.enabled && SCH.parseDate(r.from) != null).map(rangeText)].join('; ') || 'no times set';
    if (j.start == null) return 'no start set';
    const last = burstLast(j);
    return last === j.start ? `once, ${fmtAt(j.start, j.timezone)}` : `${fmtAt(j.start, j.timezone)} to ${last === Infinity ? 'open' : fmtAt(last, j.timezone)}, every ${j.intervalMin} min`;
  }
  function describe(x, ctx = {}) {
    const j = normalize(x), now = ctx.now == null ? Date.now() : ctx.now;
    const n = ctx.subpaths != null ? ctx.subpaths : j.subpaths ? j.subpaths.length : null;
    const what = j.source === 'mapbox' ? `Argus asks Mapbox for the travel time of ${n == null ? 'all subpaths' : n === 1 ? '1 subpath' : `${n0(n)} subpaths`}` : `Argus takes a snapshot of the traffic map${ctx.place ? ` of ${ctx.place}` : ''}`;
    const est = estimate(j, Object.assign({}, ctx, { now }));
    if (j.mode === 'recurring') {
      const wins = j.plan.windows.filter(w => w.enabled && SCH.windowOk(w)), rs = j.plan.dateRanges.filter(r => r.enabled && SCH.parseDate(r.from) != null);
      if (!wins.length || !rs.length) return `${what} once dates and times are set.`;
      const w = wins.map(windowText).join(', '), r = rs.map(rangeText).join('; and ');
      return `${what} ${r}, at ${w}.${est.rounds != null ? ` ${plural(est.rounds, 'round')} on ${plural(est.days, 'day')}${est.requests != null && j.source === 'mapbox' ? `, ${plural(est.requests, 'request')}` : ''}.` : ''}`;
    }
    const at = j.mode === 'now' ? 'now' : j.start == null ? null : `on ${fmtAt(j.start, j.timezone)}`;
    if (!at) return `${what} once the start is set.`;
    if (est.rounds === 1) return `${what} once, ${at}.${j.source === 'mapbox' && est.requests ? ` ${plural(est.requests, 'request')}.` : ''}`;
    const start = j.start == null ? Math.floor(now / MIN) * MIN : j.start, last = burstLast(Object.assign({}, j, { start }));
    const e = j.end.kind === 'manual' ? 'until you stop it' : `until ${fmtAt(last, j.timezone)}`;
    const rounds = last === Infinity ? null : Math.round((last - start) / (j.intervalMin * MIN)) + 1;
    return `${what} every ${j.intervalMin} minute${j.intervalMin === 1 ? '' : 's'}, starting ${at}, ${e}.${rounds != null ? ` ${plural(rounds, 'round')} (first and last included)${j.source === 'mapbox' && n ? `, ${plural(rounds * n, 'request')}` : ''}.` : ''}`;
  }
  // The three spacings in the user's own numbers.
  function spacings(x, ctx = {}) {
    const j = normalize(x), est = estimate(j, ctx), out = [];
    const iv = j.mode === 'recurring' ? [...new Set(j.plan.windows.filter(w => w.enabled).map(w => w.intervalMin))].join(' / ') : j.intervalMin;
    out.push({ id: 'interval', metric: 'param.captureInterval', label: 'Between two rounds', value: iv ? `${iv} min` : '–', text: 'Capture interval: how often every selected subpath or the map is collected during a session.' });
    if (j.source === 'mapbox') out.push({ id: 'request', metric: 'param.ratePerMin', label: 'Between two requests', value: `${est.gapSec.toFixed(2)} s`, text: `Request spacing inside a round, from the limit of ${n0(ctx.ratePerMin || 280)} requests per minute. ${est.roundSec ? `A round takes about ${dur(est.roundSec)}.` : ''}` });
    out.push({ id: 'session', label: 'Between two sessions', value: j.mode === 'recurring' ? 'By dates and time windows' : 'One session', text: j.mode === 'recurring' ? 'Recurrence: on which days and in which time windows sessions repeat.' : 'An immediate or later capture is a single session.' });
    return out;
  }
  // A daily schedule of Argus 2.6 and earlier as a recurring capture with the same capture times.
  function fromLegacy(sc, tz, today) {
    const p = SCH.fromLegacy(sc, tz, today), r = p.dateRanges[0];
    if (!sc.toDate) { r.openEnd = true; r.to = ''; }
    r.name = 'Daily schedule';
    return normalize({ name: 'Traffic map, daily', source: 'tiles', mode: 'recurring', timezone: tz, plan: { dateRanges: [r], windows: p.windows } });
  }

  return { SOURCES, MODES, STATUS, ORDER, INTERVAL_DEFAULT, DURATION_DEFAULT, normalize, burstLast, slots, sessions, nextSlot, openEnded, lastDate, totals, overlap, statusOf, projectStatus, estimate, validate, describe, timesText, spacings, fromLegacy, dur, fmtAt };
});
