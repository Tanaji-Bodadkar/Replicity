'use strict';
/* The stored snapshots as a set: choosing them by day and time, and what they can say. Shared by every analysis. */
const P = require('./projects');

const hm = s => +s.slice(0, 2) * 60 + +s.slice(2);
function inWindow(hhmm, from, to) { const m = hm(hhmm); return (!from || m >= hm(from)) && (!to || m <= hm(to)); }

function selectFrames(id, q = {}) {
  return P.analysisFrames(id).filter(f => (!q.dates || !q.dates.length || q.dates.includes(f.date)) && inWindow(f.hhmm, q.from, q.to));
}
// Missing data is never clear traffic. A snapshot without a single traffic-coloured pixel holds no observation; one that is
// not matched to the road network says nothing about roads yet. Shares of snapshots are taken over the usable ones only.
const hasTraffic = f => !(f.stats && f.stats.trafficPx === 0);
const usable = f => hasTraffic(f) && !!f.links;
function intervalMin(frames) {
  if (frames.length < 2) return 15;
  const d = [];
  for (let i = 1; i < frames.length; i++) if (frames[i].date === frames[i - 1].date) d.push(hm(frames[i].hhmm) - hm(frames[i - 1].hhmm));
  d.sort((a, b) => a - b);
  return d.length ? Math.max(1, d[Math.floor(d.length / 2)]) : 15;
}

// One row per day. Peak and mean use the congested road length; the congestion index only on a day without any.
function days(id) {
  const by = new Map();
  for (const f of P.analysisFrames(id)) { if (!by.has(f.date)) by.set(f.date, []); by.get(f.date).push(f); }
  return [...by].map(([date, fr]) => {
    const km = fr.filter(usable), seen = km.length ? km : fr.filter(hasTraffic), v = f => (km.length ? f.links.congKm : f.stats.ci);
    const p = seen.length ? seen.reduce((a, b) => (v(b) > v(a) ? b : a)) : null;
    return {
      date, frames: fr.length, noData: fr.filter(f => !hasTraffic(f)).length, first: fr[0].hhmm, last: fr[fr.length - 1].hhmm,
      peak: p ? { hhmm: p.hhmm, v: v(p), km: p.links ? p.links.congKm : null, ci: p.stats.ci } : null,
      meanKm: km.length ? +(km.reduce((a, f) => a + f.links.congKm, 0) / km.length).toFixed(2) : null,
    };
  });
}

// The snapshots of a screen query { dates, dateFrom, dateTo, from, to, dows } (Dashboard, Wards, Links, Subpaths).
const dowOf = d => new Date(d + 'T12:00:00Z').getUTCDay();
function byQuery(id, q = {}) {
  let fr = selectFrames(id, { dates: q.dates, from: q.from, to: q.to });
  if (q.dateFrom) fr = fr.filter(f => f.date >= q.dateFrom);
  if (q.dateTo) fr = fr.filter(f => f.date <= q.dateTo);
  if (Array.isArray(q.dows) && q.dows.length) fr = fr.filter(f => q.dows.includes(dowOf(f.date)));
  return fr;
}

module.exports = { selectFrames, byQuery, inWindow, hasTraffic, usable, intervalMin, days };
