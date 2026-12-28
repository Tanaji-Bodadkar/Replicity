'use strict';
// Collection plan engine (app/core/lib/schedule.js): the acceptance counts of the V3 brief (tests 06–11), overnight
// windows, daylight-saving gaps and repeats, per-weekday windows, validation messages, templates, legacy schedules.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../../../app/core/lib/schedule');

const NOW = Date.parse('2026-12-18T00:00:00Z');   // Friday 18/12/2026
const peaks = (extra = {}) => Object.assign({
  timezone: 'Asia/Kolkata',
  dateRanges: [{ id: 'dr1', name: 'Weekday study', from: '2026-12-21', to: '2026-12-27', days: [1, 2, 3, 4, 5] }],
  windows: [{ id: 'tw1', name: 'Morning peak', start: '08:00', end: '11:00', intervalMin: 5 }, { id: 'tw2', name: 'Evening peak', start: '17:00', end: '20:00', intervalMin: 5 }],
}, extra);

test('TEST 08: 13:00 to 14:00 every 5 minutes gives 13 captures', () => {
  const p = { timezone: 'Asia/Kolkata', dateRanges: [{ from: '2026-12-19', to: '2026-12-19' }], windows: [{ start: '13:00', end: '14:00', intervalMin: 5 }] };
  const s = S.summarize(p, { now: NOW });
  assert.equal(s.total, 13);
  assert.equal(S.windowCount({ start: '13:00', end: '14:00', intervalMin: 5 }), 13);
  const e = S.expand(p);
  assert.deepEqual(e.slots.map(x => x.hhmm), ['1300', '1305', '1310', '1315', '1320', '1325', '1330', '1335', '1340', '1345', '1350', '1355', '1400']);
  assert.equal(new Date(e.slots[0].t).toISOString(), '2026-12-19T07:30:00.000Z', '13:00 IST is 07:30 UTC');
});

test('TEST 09: five weekdays, 08:00–11:00 and 17:00–20:00 every 5 minutes gives 370 unique captures', () => {
  const s = S.summarize(peaks(), { now: NOW });
  assert.equal(s.total, 370);
  assert.equal(s.days, 5);
  assert.deepEqual(s.perDay, { min: 74, max: 74, typical: 74 });
  assert.equal(s.activeHours, 30);
  assert.deepEqual(s.weekdays, [1, 2, 3, 4, 5]);
  const ex = S.explainCount(peaks());
  assert.deepEqual(ex.lines.map(l => [l.perDay, l.days, l.total]), [[37, 5, 185], [37, 5, 185]]);
  assert.equal(ex.total, 370);
  assert.equal(S.legacySummary(peaks()).fromPlan, true);
});

test('TEST 10: excluding one of the five weekdays gives 296 captures', () => {
  const p = peaks();
  p.dateRanges[0].excluded = [{ date: '2026-12-25', reason: 'Public holiday' }];
  const s = S.summarize(p, { now: NOW });
  assert.equal(s.total, 296);
  assert.equal(s.days, 4);
  assert.equal(s.excluded, 1);
  assert.ok(!S.expand(p).slots.some(x => x.date === '2026-12-25'));
  assert.match(S.describe(p, { now: NOW, place: 'Lucknow' }), /^Argus will monitor the selected area in Lucknow every Monday to Friday between 8 AM and 11 AM, and between 5 PM and 8 PM, from 21\/12\/2026 to 27\/12\/2026 except 25\/12\/2026 \(public holiday\)\. Traffic information will be collected every 5 minutes: 296 captures on 4 days\.$/);
});

test('TEST 11: overlapping windows and date ranges give no duplicate capture times', () => {
  const p = {
    timezone: 'Asia/Kolkata',
    dateRanges: [{ id: 'a', from: '2026-12-21', to: '2026-12-23' }, { id: 'b', name: 'Overlap', from: '2026-12-22', to: '2026-12-24' }],
    windows: [{ id: 'w1', start: '08:00', end: '10:00', intervalMin: 5 }, { id: 'w2', start: '09:00', end: '11:00', intervalMin: 10 }],
  };
  const e = S.expand(p);
  const ts = e.slots.map(x => x.t);
  assert.equal(new Set(ts).size, ts.length);
  assert.equal(new Set(e.slots.map(x => x.date + x.hhmm)).size, ts.length);
  assert.equal(e.slots.length, 4 * 31);   // 4 dates × (25 + 13 − 7 shared times)
  assert.equal(e.merged, 4 * 7);
  const shared = e.slots.find(x => x.date === '2026-12-22' && x.hhmm === '0900');
  assert.deepEqual([shared.windows.sort(), shared.ranges.sort()], [['w1', 'w2'], ['a', 'b']]);
  assert.ok(S.validate(p, { now: NOW }).warnings.some(w => /captured once/.test(w.message)));
});

test('TESTS 06–07: calendar figures for a date range, weekdays and an exclusion', () => {
  const r = { from: '2026-12-01', to: '2026-12-31', days: [1, 2, 3, 4, 5], excluded: [] };
  assert.deepEqual(S.rangeStats(r), { calendarDays: 31, selected: 23, excluded: 0, nonSelected: 8, effective: 23, outside: 0 });
  assert.ok(S.rangeDates(r).every(d => ![0, 6].includes(S.weekday(d))));
  r.excluded = [{ date: '2026-12-25', reason: 'Public holiday' }, { date: '2026-12-26', reason: 'Other' }];   // the 26th is a Saturday
  assert.deepEqual(S.rangeStats(r), { calendarDays: 31, selected: 23, excluded: 1, nonSelected: 8, effective: 22, outside: 1 });
  const v = S.validate({ timezone: 'Asia/Kolkata', dateRanges: [r], windows: [{ start: '08:00', end: '09:00', intervalMin: 15 }] }, { now: Date.parse('2026-11-30T00:00:00Z') });
  assert.ok(v.ok);
  assert.ok(v.warnings.some(w => /outside the range or on a day that is not selected/.test(w.message)));
});

test('overnight window runs to the next day; per-weekday and per-range windows', () => {
  const p = { timezone: 'Asia/Kolkata', dateRanges: [{ id: 'dr1', from: '2026-12-19', to: '2026-12-19' }], windows: [{ start: '22:00', end: '02:00', intervalMin: 60 }] };
  const e = S.expand(p);
  assert.deepEqual(e.slots.map(x => `${x.date} ${x.hhmm}`), ['2026-12-19 2200', '2026-12-19 2300', '2026-12-20 0000', '2026-12-20 0100', '2026-12-20 0200']);
  assert.ok(e.slots.every((x, i) => !i || x.t - e.slots[i - 1].t === 3600000));
  assert.equal(S.summarize(p, { now: NOW }).activeHours, 4);
  // Monday to Friday 08–11 and 17–20; Saturday 09–13; Sunday nothing.
  const wk = {
    timezone: 'Asia/Kolkata', dateRanges: [{ id: 'dr1', from: '2026-12-21', to: '2026-12-27', days: [0, 1, 2, 3, 4, 5, 6] }],
    windows: [
      { id: 'am', start: '08:00', end: '11:00', intervalMin: 5, days: [1, 2, 3, 4, 5] }, { id: 'pm', start: '17:00', end: '20:00', intervalMin: 5, days: [1, 2, 3, 4, 5] },
      { id: 'sat', start: '09:00', end: '13:00', intervalMin: 5, days: [6] },
    ],
  };
  const s = S.summarize(wk, { now: NOW });
  assert.equal(s.total, 370 + 49);
  assert.equal(s.days, 7, 'Sunday is a collection day of the range, with no window');
  assert.equal(s.perDay.min, 0);
  assert.ok(!S.expand(wk).slots.some(x => x.date === '2026-12-27'));
  // A window limited to one of two ranges.
  const two = { timezone: 'UTC', dateRanges: [{ id: 'a', from: '2026-12-21', to: '2026-12-21' }, { id: 'b', from: '2026-12-22', to: '2026-12-22' }], windows: [{ start: '10:00', end: '10:30', intervalMin: 15, ranges: ['b'] }] };
  assert.deepEqual(S.expand(two).slots.map(x => x.date), ['2026-12-22', '2026-12-22', '2026-12-22']);
});

test('daylight saving: a missing local time is skipped and reported, a repeated one is captured once', () => {
  const tz = 'Europe/London';
  // 29/03/2026: clocks go from 01:00 to 02:00 GMT → BST; 01:00 and 01:30 do not exist.
  const spring = { timezone: tz, dateRanges: [{ from: '2026-03-29', to: '2026-03-29' }], windows: [{ start: '00:30', end: '02:30', intervalMin: 30 }] };
  const a = S.expand(spring);
  assert.deepEqual(a.slots.map(x => x.hhmm), ['0030', '0200', '0230']);
  assert.deepEqual(a.skipped.map(x => x.hhmm), ['0100', '0130']);
  assert.equal(new Date(a.slots[1].t).toISOString(), '2026-03-29T01:00:00.000Z');
  // 25/10/2026: 01:00–01:59 happens twice (BST, then GMT); each local time once, at its first occurrence.
  const autumn = { timezone: tz, dateRanges: [{ from: '2026-10-25', to: '2026-10-25' }], windows: [{ start: '00:30', end: '02:30', intervalMin: 30 }] };
  const b = S.expand(autumn);
  assert.deepEqual(b.slots.map(x => x.hhmm), ['0030', '0100', '0130', '0200', '0230']);
  assert.deepEqual(b.slots.map(x => new Date(x.t).toISOString().slice(11, 16)), ['23:30', '00:00', '00:30', '02:00', '02:30']);
  assert.equal(S.instant('2026-12-19', 13 * 60, 'Asia/Kolkata'), Date.parse('2026-12-19T07:30:00Z'));
  assert.equal(S.instant('2026-07-01', 9 * 60, 'America/New_York'), Date.parse('2026-07-01T13:00:00Z'));
});

test('local date and time agree with the time-zone rules of the system, also right at a change of the clocks', () => {
  const intl = (ms, tz) => { const o = {}; for (const p of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms))) o[p.type] = p.value; return `${o.year}-${o.month}-${o.day} ${(+o.hour % 24) * 60 + +o.minute} ${+o.second}`; };
  // A change at a full hour, one of half an hour, one at 00:01 (St. John's until 2011), zones of :30 and :45, and one west of UTC.
  const at = { 'Europe/Berlin': '2026-03-29T01:00:00Z', 'Australia/Lord_Howe': '2026-04-04T15:00:00Z', 'America/St_Johns': '2006-10-29T02:31:00Z', 'Asia/Kolkata': '2026-12-24T18:30:00Z', 'Asia/Kathmandu': '2026-12-24T18:15:00Z', 'America/New_York': '2026-11-01T06:00:00Z' };
  for (const [tz, iso] of Object.entries(at)) for (let d = -40; d <= 40; d++) for (const e of [-1, 0, 1]) {
    const ms = Date.parse(iso) + d * 60000 + e, p = S.localParts(ms, tz);
    assert.equal(`${p.date} ${p.min} ${p.sec}`, intl(ms, tz), `${tz} ${new Date(ms).toISOString()}`);
  }
  assert.throws(() => S.localParts(NaN, 'Asia/Kolkata')); assert.throws(() => S.localParts(NOW, 'No/Zone'));
});

test('validation: actionable messages for the common mistakes', () => {
  const msgs = p => S.validate(p, { now: NOW }).errors.map(e => e.message).join(' | ');
  assert.match(msgs({ timezone: 'Asia/Kolkata', dateRanges: [], windows: [] }), /No collection dates selected yet.*Add a time window/);
  assert.match(msgs({ timezone: 'Asia/Kolkata', dateRanges: [{ name: 'Study', from: '2026-12-27', to: '2026-12-21' }], windows: [{ start: '08:00', end: '09:00', intervalMin: 5 }] }), /Study: the end date 21\/12\/2026 is before the start date 27\/12\/2026/);
  assert.match(msgs({ timezone: 'Asia/Kolkata', dateRanges: [{ from: '2026-12-21', to: '2026-12-27', days: [] }], windows: [{ start: '08:00', end: '09:00', intervalMin: 5 }] }), /select at least one day of the week/);
  assert.match(msgs({ timezone: 'Asia/Kolkata', dateRanges: [{ from: '2026-12-21', to: '2026-12-21', excluded: [{ date: '2026-12-21' }] }], windows: [{ start: '08:00', end: '09:00', intervalMin: 5 }] }), /every selected day is excluded/);
  assert.match(msgs({ timezone: 'Asia/Kolkata', dateRanges: [{ from: '2026-12-21', to: '2026-12-21' }], windows: [{ start: '08:00', end: '08:00', intervalMin: 5 }] }), /start and end are the same time/);
  assert.match(msgs({ timezone: 'Asia/Kolkata', dateRanges: [{ from: '2026-12-01', to: '2026-12-10' }], windows: [{ start: '08:00', end: '09:00', intervalMin: 5 }] }), /All scheduled times are in the past.*past traffic cannot be collected/);
  assert.match(msgs({ timezone: 'Mars/Olympus', dateRanges: [{ from: '2026-12-21', to: '2026-12-21' }], windows: [{ start: '08:00', end: '09:00', intervalMin: 5 }] }), /Unknown time zone/);
  const w = S.validate({ timezone: 'Asia/Kolkata', dateRanges: [{ from: '2026-12-21', to: '2026-12-21' }], windows: [{ name: 'Fast', start: '08:00', end: '08:10', intervalMin: 1 }, { name: 'Long', start: '09:00', end: '09:10', intervalMin: 30 }] }, { now: NOW, captureSec: 55 });
  assert.ok(w.ok);
  assert.ok(w.warnings.some(x => /Fast: one capture of this area takes about 55 s/.test(x.message)));
  assert.ok(w.warnings.some(x => /Long: the interval is longer than the window/.test(x.message)));
  const part = S.validate(peaks(), { now: Date.parse('2026-12-21T04:00:00Z') });   // 09:30 IST on the first day
  assert.ok(part.ok && part.warnings.some(x => /19 of the 370 capture times are already past/.test(x.message)));
});

test('dates, times, quick selections, templates and legacy schedules', () => {
  assert.equal(S.toDMY('2026-12-25'), '25/12/2026');
  assert.equal(S.fromDMY('25/12/2026'), '2026-12-25');
  assert.equal(S.fromDMY('31/02/2026'), null);
  assert.deepEqual(['8 PM', '12 AM', '12:30 pm', '7:05am', '23:59', '24:00'].map(S.parseTime), ['20:00', '00:00', '12:30', '07:05', '23:59', null]);
  assert.equal(S.fmt12(S.hm('17:00')), '5 PM');
  assert.deepEqual(S.quickRange('thisWeek', '2026-12-18'), { from: '2026-12-18', to: '2026-12-20' });
  assert.deepEqual(S.quickRange('nextWeek', '2026-12-18'), { from: '2026-12-21', to: '2026-12-27' });
  assert.deepEqual(S.quickRange('next7', '2026-12-18'), { from: '2026-12-18', to: '2026-12-24' });
  const tpl = id => S.PLAN_TEMPLATES.find(t => t.id === id);
  const wp = S.fromTemplate(tpl('weekday-peaks'), '2026-12-18', 'Asia/Kolkata');
  assert.deepEqual([wp.dateRanges[0].from, wp.dateRanges[0].to], ['2026-12-21', '2026-12-25']);
  assert.equal(S.summarize(wp, { now: NOW }).total, 370);
  assert.equal(S.summarize(S.fromTemplate(tpl('full-day'), '2026-12-18', 'Asia/Kolkata'), { now: NOW }).total, 96);
  assert.equal(S.fromTemplate(tpl('weekend'), '2026-12-18', 'UTC').dateRanges[0].from, '2026-12-19');
  const mine = S.toTemplate(peaks(), 'Peaks');
  assert.equal(S.summarize(S.fromTemplate(mine, '2026-12-20', 'Asia/Kolkata'), { now: NOW }).total, 370, 'a saved template reproduces the schedule');
  // A legacy schedule starting off the interval grid keeps its clock-aligned capture times.
  const lg = S.fromLegacy({ intervalMin: 5, start: '08:02', end: '09:00', fromDate: '2026-12-21', toDate: '2026-12-21' }, 'Asia/Kolkata', '2026-12-18');
  assert.equal(lg.windows[0].start, '08:05');
  assert.equal(S.summarize(lg, { now: NOW }).total, 12);
  assert.deepEqual(S.legacySummary(peaks()), { intervalMin: 5, start: '08:00', end: '20:00', fromDate: '2026-12-21', toDate: '2026-12-25', enabled: false, fromPlan: true });
});
