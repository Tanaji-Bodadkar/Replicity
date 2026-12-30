'use strict';
/* Which traffic-map snapshots were planned on each day: the reference of "collection completeness".

   Since Argus 2.7 every round that was due has an entry in capture/history.jsonl (capturerunner.js), also a missed, failed
   or skipped one, so the plan is read from there. Days before the first entry follow the daily schedule of earlier versions
   (project.schedule), if one was ever set up. Without either there was no plan, and the completeness is unknown, not 100 %. */
const fs = require('fs');
const path = require('path');
const SCH = require('./schedule');
const CJ = require('./capturejob');

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const label = min => String(Math.floor(min / 60)).padStart(2, '0') + String(min % 60).padStart(2, '0');
const zoneOf = p => (SCH.validTz(p.timezone) ? p.timezone : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
function tileJobs(dir) {
  const b = readJSON(path.join(dir, 'capture', 'jobs.json'), {}) || {};
  return [...(b.jobs || []), ...(b.removed || [])].filter(j => j && j.source === 'tiles');
}
// The scheduled time of every round of a history line. Missed and skipped rounds of one session are one line with the
// first time, the last time and their number; inside a session they are evenly spaced.
function timesOf(r) {
  const n = r.st === 'missed' || r.st === 'skipped' ? Math.max(1, r.n | 0) : 1;
  return n === 1 || !(r.to > r.t) ? [r.t] : Array.from({ length: n }, (_, k) => r.t + Math.round((r.to - r.t) * k / (n - 1) / 60000) * 60000);
}

/* plan(project, dir).day('2026-12-24') -> { slots: Set of 'HHMM', source: 'history' | 'schedule' } | null (nothing planned) */
function plan(project, dir) {
  const tz = zoneOf(project), ids = new Set(tileJobs(dir).map(j => j.id)), days = new Map();
  let first = null;
  if (ids.size) {
    let text = '';
    try { text = fs.readFileSync(path.join(dir, 'capture', 'history.jsonl'), 'utf8'); } catch { /* no round was due yet */ }
    for (const l of text.split('\n')) {
      if (!l) continue;
      let r; try { r = JSON.parse(l); } catch { continue; } // a line cut off by a crash
      if (!ids.has(r.job) || !Number.isFinite(r.t)) continue;
      for (const t of timesOf(r)) {
        const p = SCH.localParts(t, tz);
        if (!days.has(p.date)) days.set(p.date, new Set());
        days.get(p.date).add(label(p.min));
        if (first == null || t < first) first = t;
      }
    }
  }
  const start = first == null ? null : SCH.localParts(first, tz);
  const sc = project.schedule || {}, used = !!(sc.enabled || sc.fromDate) && sc.intervalMin > 0, daily = [];
  if (used) { const a = SCH.hm(sc.start || '08:00'), b = SCH.hm(sc.end || '20:00'); for (let m = Math.ceil(a / sc.intervalMin) * sc.intervalMin; m <= b; m += sc.intervalMin) daily.push(m); }
  const day = date => {
    const h = days.get(date);
    if (h) return { slots: start.date === date ? new Set([...daily.filter(m => m < start.min).map(label), ...h]) : h, source: 'history' };
    if ((start && date > start.date) || !daily.length) return null;
    return { slots: new Set(daily.map(label)), source: 'schedule' };
  };
  return { day };
}

/* Completeness of one day: { planned, taken, share } or null without a plan. hhmm: labels of the day's snapshots;
   from, to ('HHMM', optional): only this time window. Snapshots taken by hand between the planned times do not count,
   except for the daily schedule of earlier versions, whose changes were not recorded. */
function completeness(p, hhmm, from, to) {
  if (!p) return null;
  const slots = [...p.slots].filter(s => (!from || s >= from) && (!to || s <= to));
  if (!slots.length) return null;
  const have = new Set(hhmm), taken = p.source === 'history' ? slots.filter(s => have.has(s)).length : Math.min(slots.length, have.size);
  return { planned: slots.length, taken, share: taken / slots.length };
}

// The traffic-map captures of a project in words, for exports and Ask Argus; the daily schedule when there is none.
function describe(project, dir) {
  const jobs = tileJobs(dir);
  if (jobs.length) return jobs.map(j => `${j.id} ${j.name}: ${CJ.timesText(j)}`);
  const sc = project.schedule || {};
  if (!sc.enabled && !sc.fromDate) return [];
  return [`Daily schedule: ${sc.start}–${sc.end} every ${sc.intervalMin} min${sc.fromDate ? `, ${SCH.toDMY(sc.fromDate)} to ${sc.toDate ? SCH.toDMY(sc.toDate) : 'open'}` : ''}`];
}

module.exports = { plan, completeness, describe, timesOf };
