'use strict';
// Cross-frame analysis: corridor ranking, junction hotspots, recurrence of congested stretches and
// spot-over-the-day profiles.

const P = require('../../../core/lib/projects');
const { corridorKey, junctionKey, classLabel, functional } = require('../../../core/lib/roads');
const aoi = require('../../../core/lib/aoi');
const { loadMask } = require('../../../core/lib/masks');
const { BIN } = require('../../../core/lib/obs');
const { selectFrames, hasTraffic, usable, intervalMin } = require('../../../core/lib/frameset');

const hm = s => +s.slice(0, 2) * 60 + +s.slice(2);

// Junctions count as hotspots only inside a masked study area (v0.1 projects are not masked: all count).
function junctionFilter(id) {
  const p = P.load(id);
  const sa = p && aoi.studyAreaOf(p);
  if (!sa || !sa.mask) return () => true;
  const prep = aoi.prepare(sa.geometry);
  return (lat, lon) => lat == null || prep.contains(lon, lat);
}


// Junctions that share a label (e.g. several "X Road junction") get the nearest named place
// appended, so a table row can be told apart from its namesakes.
function disambiguate(id, list) {
  const count = new Map();
  for (const j of list) count.set(j.label, (count.get(j.label) || 0) + 1);
  if (![...count.values()].some(n => n > 1)) return;
  let c;
  try { c = require('../../roads/lib/context').get(P.load(id)); } catch { return; }
  if (!c || !c.pois || !c.L) return;
  for (const j of list) {
    if (count.get(j.label) < 2 || j.lat == null) continue;
    const [x, y] = c.L.fwd(j.lat, j.lon);
    let best = null;
    for (const p of c.pois) {
      if (!p.name) continue;
      const d = Math.hypot(p.xy[0] - x, p.xy[1] - y);
      if (d < 300 && (!best || d < best.d)) best = { d, name: p.name };
    }
    j.label += best ? ` (near ${best.name})` : ` (${j.lat.toFixed(4)}, ${j.lon.toFixed(4)})`;
  }
}

// A junction is known by its place. Its number belongs to one download of the road network: after a new download the same
// number can mean another junction, until every snapshot is matched again.

// Rank corridors (roads grouped by name) by congestion-hours over the selected frames.
// used: how many of them the shares count; a corridor's series has null where nothing is known about roads.
function hotspots(id, q = {}) {
  const frames = selectFrames(id, q), ok = frames.map(usable), used = ok.filter(Boolean).length;
  const I = intervalMin(frames) / 60;
  const inArea = junctionFilter(id);
  const map = new Map();
  const junc = new Map(), within = new Map();
  frames.forEach((f, fi) => {
    const fr = P.frameRoads(id, f.date, f.hhmm);
    if (!fr) return;
    const seen = new Map();
    for (const l of fr.links) {
      const k = corridorKey(l);
      const s = seen.get(k) || { congM: 0, heavyM: 0, severeM: 0, maxClass: 0, hw: l.hw, ref: l.ref, rank: l.rank, rids: new Set() };
      s.congM += l.congM; s.heavyM += l.heavyM; s.severeM += l.severeM; s.maxClass = Math.max(s.maxClass, l.maxClass);
      if (l.rank > s.rank) { s.rank = l.rank; s.hw = l.hw; }
      s.rids.add(l.rid);
      seen.set(k, s);
    }
    for (const [k, s] of seen) {
      let c = map.get(k);
      if (!c) map.set(k, c = { name: k, hw: s.hw, ref: s.ref, rank: s.rank, kmh: 0, heavyKmh: 0, framesCong: 0, peak: null, maxClass: 0, series: new Array(frames.length).fill(0), rids: new Set(), days: new Set() });
      c.kmh += s.congM / 1000 * I; c.heavyKmh += s.heavyM / 1000 * I;
      if (s.congM >= 100) { c.framesCong++; c.days.add(f.date); }
      if (!c.peak || s.congM > c.peak.congM) c.peak = { date: f.date, hhmm: f.hhmm, congM: s.congM };
      c.maxClass = Math.max(c.maxClass, s.maxClass);
      c.series[fi] = s.congM;
      if (s.rank > c.rank) { c.rank = s.rank; c.hw = s.hw; }
      s.rids.forEach(r => c.rids.add(r));
    }
    for (const sp of fr.spots) {   // only spots with a junction within 150 m
      if (!within.has(sp.junction)) within.set(sp.junction, inArea(sp.junction.lat, sp.junction.lon));
      if (!within.get(sp.junction)) continue;
      const k = junctionKey(sp.junction);
      let j = junc.get(k);
      const generic = sp.junction.label === sp.junction.shape && sp.junction.hierarchy;
      if (!j) junc.set(k, j = { id: sp.junction.id, label: generic ? `${sp.junction.shape} (${sp.junction.hierarchy})` : sp.junction.label, shape: sp.junction.shape, control: sp.junction.control, frames: 0, weight: 0, peak: null, lat: sp.junction.lat != null ? sp.junction.lat : sp.lat, lon: sp.junction.lon != null ? sp.junction.lon : sp.lon, seen: new Set(), by: new Map() });
      const key = f.date + f.hhmm;
      if (!j.seen.has(key)) { j.frames++; j.seen.add(key); }
      j.weight += sp.weight;
      const at = j.by.get(fi) || [fi, 0, 0]; at[1] += sp.weight; at[2]++; j.by.set(fi, at);
      if (!j.peak || sp.weight > j.peak.weight) j.peak = { date: f.date, hhmm: f.hhmm, weight: sp.weight, spot: sp.id };
    }
  });
  const corridors = [...map.values()].map(c => ({
    name: c.name, hw: c.hw, ref: c.ref, classLabel: classLabel(c.hw), functional: functional(c.hw),
    kmh: +c.kmh.toFixed(2), heavyKmh: +c.heavyKmh.toFixed(2), recurrence: used ? +(c.framesCong / used).toFixed(3) : 0, framesCong: c.framesCong,
    days: c.days.size, peak: c.peak, maxClass: c.maxClass, series: c.series.map((v, i) => (ok[i] ? v : null)), rids: [...c.rids],
  })).sort((a, b) => b.kmh - a.kmh);
  const junctions = [...junc.values()].map(j => ({ id: j.id, label: j.label, shape: j.shape, control: j.control, frames: j.frames, recurrence: used ? +(j.frames / used).toFixed(3) : 0, weight: j.weight, peak: j.peak, lat: j.lat, lon: j.lon, hits: [...j.by.values()] }))
    .sort((a, b) => b.frames - a.frames || b.weight - a.weight);
  // The spots at a junction, per snapshot [index in frames, weight, number]: for the rows a screen lists.
  junctions.forEach((j, i) => { if (i >= 40) delete j.hits; });
  disambiguate(id, junctions.slice(0, 100));
  return {
    frames: frames.map((f, i) => (hasTraffic(f) ? { date: f.date, hhmm: f.hhmm, congKm: f.links ? f.links.congKm : null, ci: f.stats.ci, spots: f.spots, usable: ok[i] } : { date: f.date, hhmm: f.hhmm, congKm: null, ci: null, spots: null, noData: true, usable: false })),
    used, intervalMin: I * 60, corridors: corridors.slice(0, 300), junctions: junctions.slice(0, 100),
  };
}

// Share of the usable selected frames in which each 20 m stretch of road was congested.
function recurrence(id, q = {}) {
  const frames = selectFrames(id, q).filter(usable);
  const bins = new Map(); // rid -> Map(bin -> count)
  const meta = new Map();
  for (const f of frames) {
    const fr = P.frameRoads(id, f.date, f.hhmm);
    if (!fr) continue;
    for (const l of fr.links) {
      let b = bins.get(l.rid);
      if (!b) { bins.set(l.rid, b = new Map()); meta.set(l.rid, { name: l.name || l.ref, hw: l.hw }); }
      for (let i = 0; i < l.ab.length; i += 2) for (let k = Math.floor(l.ab[i] / BIN); k < Math.ceil(l.ab[i + 1] / BIN); k++) b.set(k, (b.get(k) || 0) + 1);
    }
  }
  return { n: frames.length, bins, meta };
}
// Neighbouring 20 m sections of a road that were congested about equally often (within 10% of the snapshots) form one
// stretch; share = mean over its sections. sum and sections are the numbers behind the share.
function stretches(r, minShare = 0.05) {
  const out = [];
  for (const [rid, bins] of r.bins) {
    const keys = [...bins.keys()].sort((a, b) => a - b), m = r.meta.get(rid);
    let i = 0;
    while (i < keys.length) {
      let j = i, sum = bins.get(keys[i]);
      while (j + 1 < keys.length && keys[j + 1] === keys[j] + 1 && Math.abs(bins.get(keys[j + 1]) - bins.get(keys[i])) <= Math.max(1, r.n * 0.1)) { j++; sum += bins.get(keys[j]); }
      const sections = j - i + 1, share = sum / sections / r.n;
      if (share >= minShare) out.push({ rid, name: m.name, hw: m.hw, share: +share.toFixed(3), a: keys[i] * BIN, b: (keys[j] + 1) * BIN, sum, sections });
      i = j + 1;
    }
  }
  return out;
}

// Congested-pixel weight inside a mosaic box for every frame of a day (or selection).
// Decoded masks (1 byte per mask pixel) kept within a byte budget rather than a count: v0.1 kept 160,
// which for a large study area could reach about 1.9 GB.
function boxTimeline(id, q, box) {
  const frames = selectFrames(id, q);
  return frames.map(f => {
    const m = loadMask(id, f.date, f.hhmm), none = { date: f.date, hhmm: f.hhmm, w: null, noData: true };
    if (!m) return none;
    const x0 = Math.max(0, Math.floor(box.x / 2)), y0 = Math.max(0, Math.floor(box.y / 2));
    const x1 = Math.min(m.w, Math.ceil((box.x + box.w) / 2)), y1 = Math.min(m.h, Math.ceil((box.y + box.h) / 2));
    let w = 0, slow = 0, heavy = 0, severe = 0, free = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = m.mask[y * m.w + x];
      if (k === 1) free++; else if (k === 2) slow++; else if (k === 3) heavy++; else if (k === 4) severe++;
    }
    if (!(free + slow + heavy + severe)) return none;   // not one traffic colour here: unknown, not clear
    w = slow + 2 * heavy + 3 * severe;
    return { date: f.date, hhmm: f.hhmm, w, slow, heavy, severe, free };
  });
}

module.exports = { hotspots, recurrence, stretches, boxTimeline, junctionFilter };
