'use strict';
// A project on disk for the tests: subpaths, a week of travel-time readings made with a fixed formula (every reading is
// marked as simulated), the history of the capture that would have collected them, and two scheduled captures.
//   const s = build(projectsRoot, { days: 7 }); s.id, s.pdir, s.items, s.expected(id, slot)
// still: true makes the last round one without live traffic: travel time = typical time, no congestion level known.
const fs = require('fs');
const path = require('path');
const P = require('../../app/core/lib/projects');
const SPS = require('../../app/modules/subpaths/lib/subpaths');
const ST = require('../../app/modules/traveltimes/lib/ttstore');
const SCH = require('../../app/core/lib/schedule');
const CJ = require('../../app/core/lib/capturejob');
const { CaptureRunner } = require('../../app/modules/captures/lib/capturerunner');

const TZ = 'Asia/Kolkata';
const SUB = [['N1', 'North road', 'Mill Corner', 'Station', [19.8800, 75.3200], [19.8800, 75.3350], 1600], ['N2', 'North road', 'Station', 'Fort Gate', [19.8800, 75.3350], [19.8850, 75.3480], 1500],
  ['S1', 'South road', 'Fort Gate', 'Mill Corner', [19.8850, 75.3480], [19.8740, 75.3210], 3200], ['S2', 'South road', 'Mill Corner', 'Lake', [19.8740, 75.3210], [19.8660, 75.3100], null]];
const line = d => { const [a, b] = [d.start, d.end], out = []; for (let i = 0; i <= 12; i++) { const t = i / 12, w = Math.sin(t * Math.PI) * 0.06; out.push([+(a.lon + (b.lon - a.lon) * t - (b.lat - a.lat) * w).toFixed(6), +(a.lat + (b.lat - a.lat) * t + (b.lon - a.lon) * w).toFixed(6)]); } return out; };
// Travel time as a multiple of the typical time: a morning and an evening peak, stronger on the south road.
function factor(k, min) { const h = min / 60, bump = (c, w) => Math.exp(-(((h - c) / w) ** 2)); return +(0.95 + (0.15 + 0.12 * k) * bump(9, 1) + (0.25 + 0.2 * k) * bump(18.5, 1.2)).toFixed(4); }
const typicalOf = (dist, min) => +(dist / (min < 360 ? 11.5 : 8.2)).toFixed(3);

function build(projectsRoot, o = {}) {
  const days = o.days == null ? 7 : o.days, now = Date.now(), today = SCH.todayIn(TZ);
  P.setRoot(projectsRoot);
  const p = P.create({ name: o.name || 'Sample travel times', city: 'Chh. Sambhajinagar', timezone: TZ, bbox: { s: 19.855, w: 75.300, n: 19.895, e: 75.355 }, provider: 'mock', zoom: 15 }), pdir = P.dir(p.id);
  const store = SPS.load(pdir), items = SUB.map(([ref, route, from, to, a, b, len]) => SPS.addItem(store, { ref, route, from, to, name: `${from} to ${to}`, start: { lat: a[0], lon: a[1] }, end: { lat: b[0], lon: b[1] }, refLengthM: len }, { kind: 'manual' }));
  SPS.save(pdir, store);
  const cdir = path.join(pdir, 'capture'); fs.mkdirSync(cdir, { recursive: true });
  const from = SCH.addDays(today, -days), expected = new Map();
  if (days) {
    const job = Object.assign(CJ.normalize({ name: 'Week of readings', source: 'mapbox', mode: 'recurring', timezone: TZ, plan: { dateRanges: [{ id: 'd', from, to: SCH.addDays(today, -1) }], windows: [{ id: 'n', name: 'Night', start: '01:00', end: '03:00', intervalMin: 20 }, { id: 'w', name: 'Day', start: '07:00', end: '21:00', intervalMin: 20 }] } }), { id: 'C0001', state: 'completed', createdAt: now - (days + 1) * 864e5 });
    const slots = CJ.slots(job, 0, now), hist = [], c = { rounds: 0, partial: 0, failedRounds: 0, missed: 0, skipped: 0, ok: 0, failed: 0, requests: 0 };
    slots.forEach((s, n) => {
      if (n % 53 === 11) { hist.push({ job: 'C0001', t: s.t, key: s.key, st: 'missed', n: 1, to: s.t, why: 'Argus was not running' }); c.missed++; return; }
      const still = o.still && n === slots.length - 1, w = new ST.RoundWriter(pdir, items, { slot: s.t, round: s.t + 300, tz: TZ, job: 'C0001', src: 'simulated', profile: 'driving-traffic' }), min = SCH.localParts(s.t, TZ).min; let bad = 0;
      items.forEach((it, k) => {
        const g = line(it), dist = (it.refLengthM || 1500) * (1 + 0.01 * k), typ = typicalOf(dist, min), dur = still ? typ : +(typ * factor(k, min)).toFixed(3), fail = (n * 4 + k) % 97 === 5;
        if (fail) bad++; else expected.set(it.id + '|' + s.t, { dur, typ, dist });
        const lv = Array.from({ length: 12 }, (_, i) => (still || i === 3 ? 'unknown' : dur / typ > 1.3 && i % 3 === 0 ? 'heavy' : dur / typ > 1.1 && i % 2 === 0 ? 'moderate' : 'low'));
        w.add(it, fail ? { status: 'ReadTimeout', tries: 3, req: s.t + 400, res: s.t + 900 } : { status: 'OK', tries: 1, req: s.t + 400 + k, res: s.t + 900 + k, dur, typ, dist, snapS: 3, snapE: 4, geometry: g, cong: require('../../app/modules/traveltimes/lib/ttmath').congestionSummary({ distance: lv.map(() => dist / 12), congestion: lv, numeric: lv.map(x => ({ low: 8, moderate: 42, heavy: 70, unknown: null }[x])) }) });
      });
      w.close(); c.rounds++; if (bad) c.partial++; c.ok += items.length - bad; c.failed += bad; c.requests += items.length;
      hist.push({ job: 'C0001', t: s.t, key: s.key, st: bad ? 'partial' : 'ok', at: s.t + 300, end: s.t + 1500, n: items.length, ok: items.length - bad, failed: bad, req: items.length, err: bad ? 'Mapbox did not answer in time' : undefined });
    });
    Object.assign(job, { counts: c, startedAt: slots[0].t + 300, endedAt: slots[slots.length - 1].t + 1500, lastOk: slots[slots.length - 1].t, cursor: slots[slots.length - 1].t });
    fs.writeFileSync(path.join(cdir, 'jobs.json'), JSON.stringify({ version: 1, seq: 1, jobs: [job] }));
    fs.writeFileSync(path.join(cdir, 'history.jsonl'), hist.map(h => JSON.stringify(h)).join('\n') + '\n');
  }
  if (o.scheduled) {
    const r = new CaptureRunner({ projects: { ids: () => [p.id], load: P.load, dir: P.dir, log: P.log }, exec: {}, context: () => ({ subpaths: items.length, hasToken: true, ratePerMin: 280 }) });
    r.start([p.id]);
    r.create(p.id, { name: 'Tomorrow morning', source: 'mapbox', mode: 'later', timezone: TZ, start: SCH.instant(SCH.addDays(today, 1), 480, TZ), intervalMin: 10, end: { kind: 'duration', minutes: 60 } });
    r.create(p.id, { name: 'Evening peaks', source: 'mapbox', mode: 'recurring', timezone: TZ, plan: { dateRanges: [{ id: 'd', from: SCH.addDays(today, 2), to: SCH.addDays(today, 8) }], windows: [{ id: 'w', start: '17:00', end: '20:00', intervalMin: 15 }] } });
    r.shutdown();
  }
  return { id: p.id, pdir, items, from, to: SCH.addDays(today, -1), expected };
}
module.exports = { build, TZ, factor, typicalOf };
