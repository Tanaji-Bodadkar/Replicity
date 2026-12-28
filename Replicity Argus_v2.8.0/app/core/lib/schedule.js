'use strict';
/* Collection plan model (ARG-007 … ARG-011): named date ranges with weekdays and excluded dates, time windows with
   their own interval (overnight windows included), expansion into unique capture instants in the project's time
   zone, counts, summaries, validation with actionable messages, templates and a plain-language description.
   Pure: shared by the main process (plan runner), the renderer (window.ArgusSchedule) and the tests (UMD).

   plan = { version: 1, timezone: 'Asia/Kolkata',
            dateRanges: [{ id, name, from: 'YYYY-MM-DD', to, days: [0..6] (0 = Sunday), excluded: [{ date, reason, note }], enabled }],
            windows: [{ id, name, start: 'HH:MM', end: 'HH:MM', intervalMin, ranges: [ids] | null, days: [0..6] | null, enabled }],
            state: null | 'active' | 'paused' | 'stopped' | 'completed', activatedAt, … (runner fields) }

   Rules (docs/03_IMPLEMENTATION_PLAN.md §2):
   * a collection day is a date inside an enabled range, on one of its weekdays and not excluded;
   * a window applies to a collection day when it is enabled and its ranges / days lists are empty or include it;
   * the slots of a window are start, start + I, … while ≤ end (inclusive): floor((end − start) ÷ I) + 1 of them;
     a window whose end is not after its start runs overnight, to the end time on the next day;
   * instants are computed in the plan's IANA time zone and are unique: a time produced by several windows or ranges
     is captured once and keeps all their IDs; a local time that does not exist (daylight-saving gap) is skipped and
     reported; a local time that occurs twice is captured once, at its first occurrence. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusSchedule = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const VERSION = 1;
  const DAY = 86400000;
  const MAX_SLOTS = 500000;          // a plan larger than this is refused (memory, disk)
  const LARGE_SLOTS = 100000;        // warning
  // Experience values for one snapshot of the traffic map: disk space of an analysed tile (picture, previews, mask, analysis)
  // and of a tile that is only shown, and the time for 8 tiles loaded at once.
  const MB_PER_TILE = 0.045, MB_PER_SHOWN_TILE = 0.02, SEC_FIXED = 5, SEC_PER_8 = 0.35;
  const snapshotMb = (tiles, shown = 0) => tiles * MB_PER_TILE + (shown || 0) * MB_PER_SHOWN_TILE;
  const snapshotSec = (tiles, shown = 0) => SEC_FIXED + (tiles + (shown || 0)) / 8 * SEC_PER_8;
  const WEEK = [1, 2, 3, 4, 5, 6, 0];
  const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6], WEEKDAYS = [1, 2, 3, 4, 5], WEEKEND = [6, 0];
  const INTERVALS = [1, 2, 5, 10, 15, 20, 30, 60];
  const REASONS = ['Public holiday', 'Festival', 'Road closure', 'Special event', 'Other'];

  // ------------------------------------------------------------------ calendar dates (no time zone)
  const pad = n => String(n).padStart(2, '0');
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  function parseDate(s) {
    if (!DATE_RE.test(String(s))) return null;
    const [y, m, d] = s.split('-').map(Number);
    const t = Date.UTC(y, m - 1, d);
    const x = new Date(t);
    return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? t : null;
  }
  function fmtDate(t) { const x = new Date(t); return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`; }
  const addDays = (s, n) => fmtDate(parseDate(s) + n * DAY);
  const weekday = s => new Date(parseDate(s)).getUTCDay();
  function datesBetween(from, to) {
    const a = parseDate(from), b = parseDate(to), out = [];
    if (a == null || b == null) return out;
    for (let t = a; t <= b && out.length < 3700; t += DAY) out.push(fmtDate(t));
    return out;
  }
  const toDMY = s => (DATE_RE.test(String(s)) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
  function fromDMY(s) {
    const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(String(s || ''));
    if (!m) return null;
    const iso = `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
    return parseDate(iso) == null ? null : iso;
  }

  // ------------------------------------------------------------------ times of day
  const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;
  function hm(s) { const m = TIME_RE.exec(String(s == null ? '' : s).trim()); return m ? +m[1] * 60 + +m[2] : null; }
  const fmtHM = min => `${pad(Math.floor((((min % 1440) + 1440) % 1440) / 60))}:${pad(((min % 60) + 60) % 60)}`;
  function fmt12(min) {
    const m = ((min % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = m % 60;
    return `${((h + 11) % 12) + 1}${mm ? ':' + pad(mm) : ''} ${h < 12 ? 'AM' : 'PM'}`;
  }
  function parseTime(s) {   // 24-hour "08:05" or 12-hour "8:05 am", "8 PM"
    const t = String(s || '').trim().toLowerCase();
    const a = hm(t);
    if (a != null) return fmtHM(a);
    const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?$/.exec(t);
    if (!m || +m[1] < 1 || +m[1] > 12 || (m[2] && +m[2] > 59)) return null;
    return fmtHM(((+m[1] % 12) + (m[3] === 'p' ? 12 : 0)) * 60 + (+m[2] || 0));
  }

  // ------------------------------------------------------------------ time zones
  const dtfs = new Map();
  function dtf(tz) {
    let f = dtfs.get(tz);
    if (!f) {
      f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      dtfs.set(tz, f);
    }
    return f;
  }
  function validTz(tz) { try { dtf(String(tz)); return !!tz; } catch { return false; } }
  function zoneParts(ms, tz) {
    const o = {};
    for (const p of dtf(tz).formatToParts(new Date(ms))) o[p.type] = p.value;
    const H = +o.hour % 24;
    return { date: `${o.year}-${o.month}-${o.day}`, min: H * 60 + +o.minute, sec: +o.second };
  }
  // Local calendar date and minute of day of an instant in a time zone. The slow look-up is made for the first and the last
  // second of each quarter of an hour only: months of readings are converted in a moment. A quarter in which the clocks
  // change (a few zones changed at 00:01) is looked up time by time.
  const QUARTER = 900000, quarters = new Map();
  function localParts(ms, tz) {
    if (!(ms >= 0 && ms < 4102444800000)) return zoneParts(ms, tz);
    let z = quarters.get(tz);
    if (!z) quarters.set(tz, z = new Map());
    const q = Math.floor(ms / QUARTER);
    let off = z.get(q);
    if (off === undefined) {
      const at = t => { const p = zoneParts(t, tz); return parseDate(p.date) + p.min * 60000 + p.sec * 1000 - t; }, a = at(q * QUARTER);
      off = a === at((q + 1) * QUARTER - 1000) ? a : null;
      if (z.size > 50000) z.clear();
      z.set(q, off);
    }
    if (off === null) return zoneParts(ms, tz);
    const t = ms + off, day = Math.floor(t / DAY), s = Math.floor((t - day * DAY) / 1000);
    return { date: fmtDate(day * DAY), min: Math.floor(s / 60), sec: s % 60 };
  }
  function offsetMin(ms, tz) {
    const s = Math.floor(ms / 1000) * 1000;
    const p = localParts(s, tz);
    const [y, mo, d] = p.date.split('-').map(Number);
    return Math.round((Date.UTC(y, mo - 1, d, 0, p.min, p.sec) - s) / 60000);
  }
  const offCache = new Map();
  // Instant (ms) of a local wall-clock time: date + minutes (minutes may pass 1440 for the next day). null when the
  // local time does not exist; the first occurrence when it exists twice.
  function instant(date, min, tz) {
    const base = parseDate(date);
    if (base == null) return null;
    const naive = base + min * 60000;
    const day = fmtDate(base + Math.floor(min / 1440) * DAY);
    const key = tz + '|' + day;
    let off = offCache.get(key);
    if (off === undefined) {
      const t0 = parseDate(day);
      const a = offsetMin(t0 - 14 * 3600000, tz), b = offsetMin(t0 + DAY + 14 * 3600000, tz);
      off = a === b ? a : null;   // null: the offset changes around this local day
      if (offCache.size > 20000) offCache.clear();
      offCache.set(key, off);
    }
    if (off !== null) return naive - off * 60000;
    const want = `${day}|${((min % 1440) + 1440) % 1440}`;
    const cands = new Set();
    for (const probe of [naive, naive - DAY, naive + DAY]) {
      const o = offsetMin(probe, tz);
      const t = naive - o * 60000;
      cands.add(t);
      cands.add(naive - offsetMin(t, tz) * 60000);
    }
    const ok = [...cands].filter(t => { const p = localParts(t, tz); return `${p.date}|${p.min}` === want && p.sec === 0; }).sort((x, y) => x - y);
    return ok.length ? ok[0] : null;
  }
  // Zones under their present names (Chromium and Node list some under old ones, e.g. Asia/Calcutta for Asia/Kolkata).
  const RENAMED = { 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Rangoon': 'Asia/Yangon', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Europe/Kiev': 'Europe/Kyiv', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires', 'Atlantic/Faeroe': 'Atlantic/Faroe', 'Pacific/Ponape': 'Pacific/Pohnpei', 'Pacific/Truk': 'Pacific/Chuuk', 'America/Godthab': 'America/Nuuk' };
  const tzName = z => { const n = RENAMED[z]; return n && validTz(n) ? n : z; };
  const sameTz = (a, b) => tzName(a) === tzName(b);
  // Every zone this computer knows, with `extra` (the zone in use) when it is not among them.
  function zones(extra) { let l = []; try { l = Intl.supportedValuesOf('timeZone'); } catch { /* old runtime */ } const s = new Set(l.map(tzName).concat('UTC', extra ? tzName(extra) : [])); return [...s].sort(); }
  const todayIn = (tz, now = Date.now()) => localParts(now, tz).date;

  // ------------------------------------------------------------------ plan
  const clone = o => JSON.parse(JSON.stringify(o));
  function nextId(prefix, used) { let i = 1; while (used.has(prefix + i)) i++; used.add(prefix + i); return prefix + i; }
  const daysOf = v => (Array.isArray(v) ? [...new Set(v.map(Number).filter(d => d >= 0 && d <= 6))].sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b)) : null);
  // A cleaned copy with defaults; never throws (validate() reports the problems).
  function normalize(plan) {
    const p = clone(plan || {});
    p.version = VERSION;
    p.timezone = validTz(p.timezone) ? p.timezone : 'UTC';
    const used = new Set([...(p.dateRanges || []), ...(p.windows || [])].map(x => x && x.id).filter(Boolean));
    p.dateRanges = (Array.isArray(p.dateRanges) ? p.dateRanges : []).filter(Boolean).map(r => ({
      id: r.id || nextId('dr', used), name: String(r.name || '').trim(), from: r.from || '', to: r.to || r.from || '',
      days: daysOf(r.days) || EVERY_DAY.slice(), enabled: r.enabled !== false,
      excluded: (Array.isArray(r.excluded) ? r.excluded : []).filter(x => x && parseDate(x.date) != null)
        .map(x => ({ date: x.date, reason: x.reason || '', note: x.note || '' }))
        .filter((x, i, a) => a.findIndex(y => y.date === x.date) === i).sort((a, b) => (a.date < b.date ? -1 : 1)),
    }));
    p.windows = (Array.isArray(p.windows) ? p.windows : []).filter(Boolean).map(w => ({
      id: w.id || nextId('tw', used), name: String(w.name || '').trim(), start: w.start || '', end: w.end || '',
      intervalMin: Math.round(+w.intervalMin) || 0, ranges: Array.isArray(w.ranges) && w.ranges.length ? [...new Set(w.ranges)] : null,
      days: daysOf(w.days) && daysOf(w.days).length ? daysOf(w.days) : null, enabled: w.enabled !== false,
    }));
    return p;
  }
  function windowOk(w) { const s = hm(w.start), e = hm(w.end); return s != null && e != null && s !== e && w.intervalMin >= 1 && w.intervalMin <= 1440; }
  function windowSpan(w) { const s = hm(w.start), e = hm(w.end); return s == null || e == null ? null : (e <= s ? e + 1440 : e) - s; }
  // Captures one window makes on one day: floor((end − start) ÷ I) + 1.
  function windowCount(w) { const span = windowSpan(w); return span == null || !(w.intervalMin >= 1) ? 0 : Math.floor(span / w.intervalMin) + 1; }
  const overnight = w => { const s = hm(w.start), e = hm(w.end); return s != null && e != null && e <= s; };
  function rangeDates(r) {   // collection days of one range
    if (!r || parseDate(r.from) == null || parseDate(r.to) == null) return [];
    const ex = new Set((r.excluded || []).map(x => x.date));
    const days = new Set(r.days || []);
    return datesBetween(r.from, r.to).filter(d => days.has(weekday(d)) && !ex.has(d));
  }
  // The calendar figures of one range (Dates step).
  function rangeStats(r) {
    const all = parseDate(r.from) == null || parseDate(r.to) == null ? [] : datesBetween(r.from, r.to);
    const days = new Set(r.days || []);
    const sel = all.filter(d => days.has(weekday(d)));
    const ex = new Set((r.excluded || []).map(x => x.date));
    const excluded = sel.filter(d => ex.has(d)).length;
    return { calendarDays: all.length, selected: sel.length, excluded, nonSelected: all.length - sel.length, effective: sel.length - excluded,
      outside: (r.excluded || []).filter(x => !sel.includes(x.date)).length };
  }
  function windowApplies(w, rangeId, wd) { return (!w.ranges || w.ranges.includes(rangeId)) && (!w.days || w.days.includes(wd)); }
  // Collection days of the whole plan: date -> [range IDs].
  function collectionDays(p) {
    const m = new Map();
    for (const r of p.dateRanges) if (r.enabled) for (const d of rangeDates(r)) { if (!m.has(d)) m.set(d, []); m.get(d).push(r.id); }
    return new Map([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  }

  // Unique capture instants. opts: { from, to } (ms) to keep a part; the counts always cover the whole plan.
  function expand(plan, opts = {}) {
    const p = normalize(plan);
    const tz = p.timezone;
    const from = opts.from == null ? -Infinity : +opts.from, to = opts.to == null ? Infinity : +opts.to;
    const byT = new Map();
    const skipped = [];
    let produced = 0, unique = 0;
    const wins = p.windows.filter(w => w.enabled && windowOk(w));
    for (const [date, rids] of collectionDays(p)) {
      const wd = weekday(date);
      for (const w of wins) {
        const applies = rids.filter(rid => windowApplies(w, rid, wd));
        if (!applies.length) continue;
        const s = hm(w.start), e = s + windowSpan(w);
        for (let m = s; m <= e; m += w.intervalMin) {
          const t = instant(date, m, tz);
          const label = { date: m >= 1440 ? addDays(date, 1) : date, hhmm: fmtHM(m).replace(':', '') };
          if (t == null) { skipped.push({ date: label.date, hhmm: label.hhmm, window: w.id, reason: 'This local time does not exist (daylight-saving change); it is skipped.' }); continue; }
          produced++;
          let sl = byT.get(t);
          if (!sl) {
            unique++;
            if (unique > MAX_SLOTS) throw new Error(`This schedule has more than ${MAX_SLOTS.toLocaleString('en-IN')} captures. Shorten the dates or use a longer interval.`);
            sl = { t, date: label.date, hhmm: label.hhmm, day: date, windows: [], ranges: [] };
            byT.set(t, sl);
          }
          if (!sl.windows.includes(w.id)) sl.windows.push(w.id);
          for (const rid of applies) if (!sl.ranges.includes(rid)) sl.ranges.push(rid);
        }
      }
    }
    const slots = [...byT.values()].filter(x => x.t >= from && x.t <= to).sort((a, b) => a.t - b.t);
    return { slots, skipped, produced, unique, merged: produced - unique };
  }
  // First slot strictly after t (binary search over expand().slots).
  function nextAfter(slots, t) {
    let lo = 0, hi = slots.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (slots[mid].t <= t) lo = mid + 1; else hi = mid; }
    return lo < slots.length ? slots[lo] : null;
  }
  const slotIso = t => new Date(t).toISOString();

  // Live summary (Times step, summary page, Schedule screen). opts: { now, tiles and viewTiles (per capture), captureSec }.
  function summarize(plan, opts = {}) {
    const p = normalize(plan);
    const now = opts.now == null ? Date.now() : +opts.now;
    const ex = expand(p);
    const days = collectionDays(p);
    const perDay = new Map();
    for (const s of ex.slots) perDay.set(s.day, (perDay.get(s.day) || 0) + 1);
    const counts = [...days.keys()].map(d => perDay.get(d) || 0);
    const freq = new Map(); for (const c of counts) freq.set(c, (freq.get(c) || 0) + 1);
    const typical = counts.length ? [...freq].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0] : 0;
    // Active monitoring duration: union of window spans over all collection days (absolute minutes).
    const first = days.size ? parseDate([...days.keys()][0]) : 0;
    const spans = [];
    const wins = p.windows.filter(w => w.enabled && windowOk(w));
    for (const [date, rids] of days) {
      const base = (parseDate(date) - first) / 60000, wd = weekday(date);
      for (const w of wins) if (rids.some(r => windowApplies(w, r, wd))) { const s = hm(w.start); spans.push([base + s, base + s + windowSpan(w)]); }
    }
    spans.sort((a, b) => a[0] - b[0]);
    let activeMin = 0, cur = null;
    for (const sp of spans) { if (!cur || sp[0] > cur[1]) { if (cur) activeMin += cur[1] - cur[0]; cur = sp.slice(); } else cur[1] = Math.max(cur[1], sp[1]); }
    if (cur) activeMin += cur[1] - cur[0];
    const weekdays = new Set();
    let excluded = 0;
    for (const r of p.dateRanges) if (r.enabled) { for (const d of r.days) weekdays.add(d); excluded += rangeStats(r).excluded; }
    const future = ex.slots.filter(s => s.t > now);
    const mb = opts.tiles ? snapshotMb(opts.tiles, opts.viewTiles) : null;
    return {
      timezone: p.timezone, ranges: p.dateRanges.filter(r => r.enabled).length, days: days.size,
      weekdays: WEEK.filter(d => weekdays.has(d)), excluded, windows: wins.length,
      intervals: [...new Set(wins.map(w => w.intervalMin))].sort((a, b) => a - b),
      perDay: { min: counts.length ? Math.min(...counts) : 0, max: counts.length ? Math.max(...counts) : 0, typical },
      total: ex.slots.length, produced: ex.produced, merged: ex.merged, skipped: ex.skipped,
      activeHours: Math.round(activeMin / 6) / 10, activeMinutes: activeMin,
      storageMB: mb == null ? null : Math.round(ex.slots.length * mb * 10) / 10, mbPerCapture: mb,
      past: ex.slots.length - future.length, remaining: future.length,
      first: ex.slots[0] || null, last: ex.slots[ex.slots.length - 1] || null, next: future[0] || null,
    };
  }

  // "How is this calculated?": the count, step by step, with the plan's own numbers.
  function explainCount(plan) {
    const p = normalize(plan);
    const days = collectionDays(p);
    const lines = [];
    for (const w of p.windows.filter(x => x.enabled && windowOk(x))) {
      const n = windowCount(w), span = windowSpan(w);
      let applied = 0;
      for (const [date, rids] of days) if (rids.some(r => windowApplies(w, r, weekday(date)))) applied++;
      lines.push({ window: w.id, name: w.name || `${w.start}–${w.end}`, text: `${w.name || 'Window'} ${w.start}–${w.end}${overnight(w) ? ' (overnight)' : ''}, every ${w.intervalMin} min: ⌊${span} ÷ ${w.intervalMin}⌋ + 1 = ${n} captures a day, on ${applied} collection day${applied === 1 ? '' : 's'} = ${n * applied}.`, perDay: n, days: applied, total: n * applied });
    }
    const ex = expand(p);
    return {
      formula: 'Captures per window and day = ⌊(end − start) ÷ interval⌋ + 1 (start and end included). Total = sum over windows and collection days, counting a time produced by several windows or date ranges once.',
      lines, sum: lines.reduce((s, l) => s + l.total, 0), merged: ex.merged, skipped: ex.skipped.length, total: ex.slots.length,
    };
  }

  // ------------------------------------------------------------------ validation
  function validate(plan, opts = {}) {
    const p = normalize(plan);
    const errors = [], warnings = [];
    const E = (field, message) => errors.push({ field, message }), W = (field, message) => warnings.push({ field, message });
    if (plan && plan.timezone && !validTz(plan.timezone)) E('timezone', `Unknown time zone "${plan.timezone}".`);
    const ranges = p.dateRanges.filter(r => r.enabled);
    if (!ranges.length) E('dateRanges', 'No collection dates selected yet. Add a date range to tell Argus when to monitor traffic.');
    for (const r of p.dateRanges) {
      const f = `dateRanges.${r.id}`, nm = r.name || 'This date range';
      if (parseDate(r.from) == null) { E(f + '.from', `${nm}: enter the start date (DD/MM/YYYY).`); continue; }
      if (parseDate(r.to) == null) { E(f + '.to', `${nm}: enter the end date (DD/MM/YYYY).`); continue; }
      if (r.to < r.from) { E(f + '.to', `${nm}: the end date ${toDMY(r.to)} is before the start date ${toDMY(r.from)}.`); continue; }
      if (!r.days.length) { E(f + '.days', `${nm}: select at least one day of the week.`); continue; }
      if (datesBetween(r.from, r.to).length >= 3700) { E(f + '.to', `${nm}: a date range can cover at most ten years.`); continue; }
      const st = rangeStats(r);
      if (r.enabled && !st.selected) E(f + '.days', `${nm}: none of the selected weekdays falls between ${toDMY(r.from)} and ${toDMY(r.to)}.`);
      else if (r.enabled && !st.effective) E(f + '.excluded', `${nm}: every selected day is excluded.`);
      if (st.outside) W(f + '.excluded', `${nm}: ${st.outside} excluded date${st.outside === 1 ? ' is' : 's are'} outside the range or on a day that is not selected; ${st.outside === 1 ? 'it has' : 'they have'} no effect.`);
    }
    const wins = p.windows.filter(w => w.enabled);
    if (!wins.length) E('windows', 'Add a time window to tell Argus which hours to monitor.');
    const rids = new Set(p.dateRanges.map(r => r.id));
    for (const w of p.windows) {
      const f = `windows.${w.id}`, nm = w.name || 'This time window';
      if (hm(w.start) == null) E(f + '.start', `${nm}: enter the start time (HH:MM).`);
      if (hm(w.end) == null) E(f + '.end', `${nm}: enter the end time (HH:MM).`);
      if (hm(w.start) != null && hm(w.start) === hm(w.end)) E(f + '.end', `${nm}: the start and end are the same time. For a whole day use 00:00 to 23:59.`);
      if (!(w.intervalMin >= 1 && w.intervalMin <= 1440)) E(f + '.intervalMin', `${nm}: the interval must be between 1 and 1440 minutes.`);
      else if (windowSpan(w) != null && w.intervalMin > windowSpan(w)) W(f + '.intervalMin', `${nm}: the interval is longer than the window, so only the start time (${w.start}) is captured.`);
      if (w.ranges) for (const id of w.ranges) if (!rids.has(id)) W(f + '.ranges', `${nm}: it refers to a date range that no longer exists.`);
      if (opts.captureSec && w.intervalMin >= 1 && opts.captureSec > w.intervalMin * 60 * 0.8) {
        W(f + '.intervalMin', `${nm}: one capture of this area takes about ${Math.round(opts.captureSec)} s, close to or longer than the ${w.intervalMin}-minute interval. Captures may be missed; use a longer interval or a smaller area.`);
      }
      if (opts.minInterval && w.intervalMin >= 1 && w.intervalMin < opts.minInterval) W(f + '.intervalMin', `${nm}: the traffic source asks for at least ${opts.minInterval} minutes between captures.`);
    }
    if (!errors.length) {
      let s;
      try { s = summarize(p, { now: opts.now }); } catch (e) { E('windows', e.message); return { ok: false, errors, warnings }; }
      if (!s.total) E('windows', 'This schedule has no capture times: no time window applies to the selected days.');
      else if (opts.live !== false && s.remaining === 0) E('dateRanges', 'All scheduled times are in the past. Argus collects live traffic only; past traffic cannot be collected afterwards.');
      else if (opts.live !== false && s.past) W('dateRanges', `${s.past} of the ${s.total} capture times are already past and will not be collected.`);
      if (s.total > LARGE_SLOTS) W('windows', `${s.total.toLocaleString('en-IN')} captures is a very large schedule; check the storage estimate.`);
      if (s.skipped.length) W('timezone', `${s.skipped.length} capture time${s.skipped.length === 1 ? ' does' : 's do'} not exist because of a daylight-saving change and ${s.skipped.length === 1 ? 'is' : 'are'} skipped.`);
      if (s.merged) W('windows', `${s.merged} capture time${s.merged === 1 ? ' is' : 's are'} produced by more than one window or date range; ${s.merged === 1 ? 'it is' : 'they are'} captured once.`);
    }
    return { ok: !errors.length, errors, warnings };
  }

  // ------------------------------------------------------------------ plain language
  function dayList(days) {
    const d = WEEK.filter(x => (days || []).includes(x));
    if (d.length === 7) return 'every day';
    if (d.length === 5 && WEEKDAYS.every(x => d.includes(x))) return 'every Monday to Friday';
    if (d.length === 2 && WEEKEND.every(x => d.includes(x))) return 'every Saturday and Sunday';
    const idx = d.map(x => WEEK.indexOf(x));
    if (d.length >= 3 && idx.every((v, i) => !i || v === idx[i - 1] + 1)) return `every ${DAY_LONG[d[0]]} to ${DAY_LONG[d[d.length - 1]]}`;
    const names = d.map(x => DAY_LONG[x]);
    return names.length ? 'every ' + (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]) : 'on no day';
  }
  const joinAnd = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] || '');
  const joinList = a => (a.length > 1 ? `${a.slice(0, -1).join(', ')}, and ${a[a.length - 1]}` : a[0] || '');
  // Plain-language summary, e.g. "Argus will monitor the selected area in Lucknow every Monday to Friday between
  // 8 AM and 11 AM, and between 5 PM and 8 PM, from 21/12/2026 to 25/12/2026. Traffic information will be collected
  // every 5 minutes: 370 captures on 5 days."
  function describe(plan, opts = {}) {
    const p = normalize(plan);
    const s = summarize(p, opts);
    if (!s.total) return 'No capture times are scheduled yet.';
    const where = opts.place ? `the selected area in ${opts.place}` : 'the selected area';
    const times = ws => joinList(ws.map(w => `between ${fmt12(hm(w.start))} and ${fmt12(hm(w.end))}${overnight(w) ? ' the next day' : ''}`));
    const parts = p.dateRanges.filter(r => r.enabled && rangeStats(r).effective).map(r => {
      const wins = p.windows.filter(w => w.enabled && windowOk(w) && (!w.ranges || w.ranges.includes(r.id)));
      const groups = new Map();
      for (const w of wins) {
        const days = (w.days || r.days).filter(d => r.days.includes(d));
        if (!days.length) continue;
        const k = WEEK.filter(d => days.includes(d)).join(',');
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(w);
      }
      const single = r.from === r.to;
      const pieces = [...groups].map(([k, ws]) => (single ? times(ws) : `${dayList(k.split(',').map(Number))} ${times(ws)}`));
      const exc = r.excluded.filter(x => x.date >= r.from && x.date <= r.to && r.days.includes(weekday(x.date)));
      const except = exc.length ? ` except ${joinAnd(exc.map(x => toDMY(x.date) + (x.reason ? ` (${x.reason.toLowerCase()})` : '')))}` : '';
      return single ? `on ${toDMY(r.from)} ${joinAnd(pieces)}` : `${joinAnd(pieces)}, from ${toDMY(r.from)} to ${toDMY(r.to)}${except}`;
    });
    const iv = s.intervals.length === 1 ? `every ${s.intervals[0]} minute${s.intervals[0] === 1 ? '' : 's'}` : `every ${joinAnd(s.intervals.map(String))} minutes, depending on the time window`;
    return `Argus will monitor ${where} ${parts.join('; and ')}. Traffic information will be collected ${iv}: ${s.total.toLocaleString('en-IN')} capture${s.total === 1 ? '' : 's'} on ${s.days} day${s.days === 1 ? '' : 's'}.`;
  }

  // ------------------------------------------------------------------ quick selections and templates
  function quickRange(kind, today) {
    const wd = weekday(today), toSunday = (7 - wd) % 7;
    switch (kind) {
      case 'today': return { from: today, to: today };
      case 'tomorrow': return { from: addDays(today, 1), to: addDays(today, 1) };
      case 'next7': return { from: today, to: addDays(today, 6) };
      case 'next14': return { from: today, to: addDays(today, 13) };
      case 'next30': return { from: today, to: addDays(today, 29) };
      case 'thisWeek': return { from: today, to: addDays(today, toSunday) };
      case 'nextWeek': { const mon = addDays(today, toSunday + 1); return { from: mon, to: addDays(mon, 6) }; }
      default: return null;
    }
  }
  const QUICK = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['next7', 'Next 7 days'], ['next14', 'Next 14 days'], ['next30', 'Next 30 days'], ['thisWeek', 'This week'], ['nextWeek', 'Next week']];
  // Suggested time windows: editable starting points, not verified local peak periods.
  const WINDOW_TEMPLATES = [
    { id: 'morning', name: 'Morning peak', start: '08:00', end: '11:00', intervalMin: 5 },
    { id: 'afternoon', name: 'Afternoon', start: '13:00', end: '15:00', intervalMin: 5 },
    { id: 'evening', name: 'Evening peak', start: '17:00', end: '20:00', intervalMin: 5 },
    { id: 'night', name: 'Night-time', start: '21:00', end: '23:00', intervalMin: 15 },
    { id: 'fullday', name: 'Full day', start: '00:00', end: '23:45', intervalMin: 15 },
  ];
  const WT = id => Object.assign({}, WINDOW_TEMPLATES.find(w => w.id === id));
  // start: first day relative to today; lengthDays: calendar days of the range.
  const PLAN_TEMPLATES = [
    { id: 'single-day', name: 'Single-day traffic study', description: 'One day, from 8 AM to 8 PM every 15 minutes.', start: 'tomorrow', lengthDays: 1, days: EVERY_DAY, windows: [{ name: 'Day', start: '08:00', end: '20:00', intervalMin: 15 }] },
    { id: 'weekday-peaks', name: 'Weekday peak-hour study', description: 'Monday to Friday of next week, morning (8–11 AM) and evening (5–8 PM), every 5 minutes.', start: 'nextMonday', lengthDays: 5, days: WEEKDAYS, windows: [WT('morning'), WT('evening')] },
    { id: 'weekend', name: 'Weekend traffic study', description: 'The next Saturday and Sunday, from 9 AM to 9 PM every 15 minutes.', start: 'nextSaturday', lengthDays: 2, days: WEEKEND, windows: [{ name: 'Day', start: '09:00', end: '21:00', intervalMin: 15 }] },
    { id: 'seven-day', name: 'Seven-day monitoring', description: 'Seven days in a row from tomorrow, from 6 AM to 10 PM every 15 minutes.', start: 'tomorrow', lengthDays: 7, days: EVERY_DAY, windows: [{ name: 'Day', start: '06:00', end: '22:00', intervalMin: 15 }] },
    { id: 'am-pm-peaks', name: 'Morning and evening peak study', description: 'Seven days from tomorrow, morning (8–11 AM) and evening (5–8 PM), every 5 minutes.', start: 'tomorrow', lengthDays: 7, days: EVERY_DAY, windows: [WT('morning'), WT('evening')] },
    { id: 'full-day', name: 'Full-day monitoring', description: 'One whole day from midnight, every 15 minutes (96 captures).', start: 'tomorrow', lengthDays: 1, days: EVERY_DAY, windows: [WT('fullday')] },
    { id: 'custom', name: 'Custom schedule', description: 'Start empty and choose your own dates and times.', start: 'tomorrow', lengthDays: 0, days: EVERY_DAY, windows: [] },
  ];
  function startOf(kind, today) {
    const wd = weekday(today);
    if (kind === 'today') return today;
    if (kind === 'nextMonday') return addDays(today, ((8 - wd) % 7) || 7);
    if (kind === 'nextSaturday') return addDays(today, ((6 - wd + 7) % 7) || 7);
    return addDays(today, 1);
  }
  // A plan from a template (built-in or saved by the user), dated from today in the plan's time zone.
  function fromTemplate(tpl, today, tz) {
    const from = startOf(tpl.start, today);
    const plan = { version: VERSION, timezone: tz || 'UTC', dateRanges: [], windows: [] };
    if (tpl.lengthDays > 0) plan.dateRanges.push({ id: 'dr1', name: tpl.rangeName || tpl.name, from, to: addDays(from, tpl.lengthDays - 1), days: (tpl.days || EVERY_DAY).slice(), excluded: [], enabled: true });
    (tpl.windows || []).forEach((w, i) => plan.windows.push({ id: 'tw' + (i + 1), name: w.name, start: w.start, end: w.end, intervalMin: w.intervalMin, ranges: null, days: w.days || null, enabled: true }));
    return normalize(plan);
  }
  // A reusable template from the current plan (first range's length and weekdays; all windows).
  function toTemplate(plan, name, description) {
    const p = normalize(plan);
    const r = p.dateRanges.find(x => x.enabled) || p.dateRanges[0];
    return {
      id: 'user-' + Date.now().toString(36), name: String(name || 'My schedule').trim(), description: description || describe(p), custom: true, start: 'tomorrow',
      lengthDays: r && parseDate(r.from) != null && parseDate(r.to) != null ? datesBetween(r.from, r.to).length : 7, days: r ? r.days.slice() : EVERY_DAY.slice(),
      windows: p.windows.filter(w => w.enabled).map(w => ({ name: w.name, start: w.start, end: w.end, intervalMin: w.intervalMin, days: w.days })),
    };
  }

  // ------------------------------------------------------------------ legacy schedule (v0.1–v0.3)
  // Summary written to project.schedule (enabled false) so older builds open the project without capturing.
  function legacySummary(plan) {
    const p = normalize(plan);
    const wins = p.windows.filter(w => w.enabled && windowOk(w));
    const days = [...collectionDays(p).keys()];
    if (!wins.length || !days.length) return null;
    return { intervalMin: Math.min(...wins.map(w => w.intervalMin)), start: fmtHM(Math.min(...wins.map(w => hm(w.start)))), end: fmtHM(Math.max(...wins.map(w => (overnight(w) ? 1439 : hm(w.end))))), fromDate: days[0], toDate: days[days.length - 1], enabled: false, fromPlan: true };
  }
  // A plan equivalent to a legacy schedule (every day between two dates, one window). The legacy scheduler aligns
  // the first slot to a multiple of the interval from midnight, so the window starts there: same capture times.
  function fromLegacy(schedule, tz, today) {
    const sc = schedule || {};
    const I = Math.max(1, sc.intervalMin | 0) || 15;
    const s = hm(sc.start) == null ? 480 : Math.ceil(hm(sc.start) / I) * I;
    const e = hm(sc.end) == null ? 1200 : hm(sc.end);
    const from = sc.fromDate || today, to = sc.toDate || addDays(from, 6);
    return normalize({ timezone: tz, dateRanges: [{ id: 'dr1', name: 'Imported schedule', from, to, days: EVERY_DAY, excluded: [] }], windows: [{ id: 'tw1', name: 'Daily window', start: fmtHM(s), end: fmtHM(e), intervalMin: I }] });
  }

  return {
    VERSION, MAX_SLOTS, MB_PER_TILE, MB_PER_SHOWN_TILE, SEC_FIXED, SEC_PER_8, snapshotMb, snapshotSec, WEEK, DAY_SHORT, DAY_LONG, EVERY_DAY, WEEKDAYS, WEEKEND, INTERVALS, REASONS, QUICK, WINDOW_TEMPLATES, PLAN_TEMPLATES,
    zones, tzName, sameTz, parseDate, fmtDate, addDays, weekday, datesBetween, toDMY, fromDMY, hm, fmtHM, fmt12, parseTime,
    validTz, localParts, offsetMin, instant, todayIn,
    normalize, windowOk, windowSpan, windowCount, overnight, rangeDates, rangeStats, windowApplies, collectionDays,
    expand, nextAfter, slotIso, summarize, explainCount, validate, dayList, describe, quickRange, fromTemplate, toTemplate, legacySummary, fromLegacy,
  };
});
