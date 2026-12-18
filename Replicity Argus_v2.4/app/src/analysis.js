'use strict';
// Cross-frame analysis: corridor ranking, junction hotspots, recurrence of congested stretches,
// spot-over-the-day profiles, day summaries.

const path = require('path');
// Electron's nativeImage, loaded on first use: this module also loads in the analytics worker, which has no Electron APIs.
const NI = () => require('electron').nativeImage;
const P = require('./projects');
const img = require('./imaging');
const osm = require('./osm');
const aoi = require('./aoi');
const platform = require('./platform');
const { BIN } = require('./context');

let memory = platform.memoryProfile();
function setMemoryProfile(m) { memory = m || memory; maskCacheTrim(); }
// Junctions count as hotspots only inside a masked study area (v0.1 projects are not masked: all count).
function junctionFilter(id) {
  const p = P.load(id);
  const sa = p && aoi.studyAreaOf(p);
  if (!sa || !sa.mask) return () => true;
  const prep = aoi.prepare(sa.geometry);
  return (lat, lon) => lat == null || prep.contains(lon, lat);
}

const hm = s => +s.slice(0, 2) * 60 + +s.slice(2);
function inWindow(hhmm, from, to) { const m = hm(hhmm); return (!from || m >= hm(from)) && (!to || m <= hm(to)); }

function selectFrames(id, q = {}) {
  return P.analysisFrames(id).filter(f => (!q.dates || !q.dates.length || q.dates.includes(f.date)) && inWindow(f.hhmm, q.from, q.to));
}
function intervalMin(frames) {
  if (frames.length < 2) return 15;
  const d = [];
  for (let i = 1; i < frames.length; i++) if (frames[i].date === frames[i - 1].date) d.push(hm(frames[i].hhmm) - hm(frames[i - 1].hhmm));
  d.sort((a, b) => a - b);
  return d.length ? Math.max(1, d[Math.floor(d.length / 2)]) : 15;
}

function corridorKey(l) { return l.name || l.ref || `Unnamed ${osm.classLabel(l.hw).toLowerCase()} (way ${l.rid})`; }

// Junctions that share a label (e.g. several "X Road junction") get the nearest named place
// appended, so a table row can be told apart from its namesakes.
function disambiguate(id, list) {
  const count = new Map();
  for (const j of list) count.set(j.label, (count.get(j.label) || 0) + 1);
  if (![...count.values()].some(n => n > 1)) return;
  let c;
  try { c = require('./context').get(P.load(id)); } catch { return; }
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

// Rank corridors (roads grouped by name) by congestion-hours over the selected frames.
function hotspots(id, q = {}) {
  const frames = selectFrames(id, q);
  const I = intervalMin(frames) / 60;
  const inArea = junctionFilter(id);
  const map = new Map();
  const junc = new Map();
  frames.forEach((f, fi) => {
    const fr = P.frame(id, f.date, f.hhmm);
    if (!fr) return;
    const seen = new Map();
    for (const l of fr.links || []) {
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
    for (const sp of fr.spots || []) {
      if (!sp.junction || sp.junction.dist > 150) continue;
      if (!inArea(sp.junction.lat, sp.junction.lon)) continue;
      const k = sp.junction.id != null ? 'j' + sp.junction.id : sp.junction.label;
      let j = junc.get(k);
      const generic = sp.junction.label === sp.junction.shape && sp.junction.hierarchy;
      if (!j) junc.set(k, j = { id: sp.junction.id, label: generic ? `${sp.junction.shape} (${sp.junction.hierarchy})` : sp.junction.label, shape: sp.junction.shape, control: sp.junction.control, frames: 0, weight: 0, peak: null, lat: sp.junction.lat != null ? sp.junction.lat : sp.lat, lon: sp.junction.lon != null ? sp.junction.lon : sp.lon, seen: new Set() });
      const key = f.date + f.hhmm;
      if (!j.seen.has(key)) { j.frames++; j.seen.add(key); }
      j.weight += sp.weight;
      if (!j.peak || sp.weight > j.peak.weight) j.peak = { date: f.date, hhmm: f.hhmm, weight: sp.weight, spot: sp.id };
    }
  });
  const corridors = [...map.values()].map(c => ({
    name: c.name, hw: c.hw, ref: c.ref, classLabel: osm.classLabel(c.hw), functional: osm.functional(c.hw),
    kmh: +c.kmh.toFixed(2), heavyKmh: +c.heavyKmh.toFixed(2), recurrence: frames.length ? +(c.framesCong / frames.length).toFixed(3) : 0,
    days: c.days.size, peak: c.peak, maxClass: c.maxClass, series: c.series, rids: [...c.rids],
  })).sort((a, b) => b.kmh - a.kmh);
  const junctions = [...junc.values()].map(j => ({ id: j.id, label: j.label, shape: j.shape, control: j.control, frames: j.frames, recurrence: frames.length ? +(j.frames / frames.length).toFixed(3) : 0, weight: j.weight, peak: j.peak, lat: j.lat, lon: j.lon }))
    .sort((a, b) => b.frames - a.frames || b.weight - a.weight);
  disambiguate(id, junctions.slice(0, 100));
  return {
    frames: frames.map(f => ({ date: f.date, hhmm: f.hhmm, congKm: f.links ? f.links.congKm : null, ci: f.stats.ci, spots: f.spots })),
    intervalMin: I * 60, corridors: corridors.slice(0, 300), junctions: junctions.slice(0, 100),
  };
}

// Share of selected frames in which each 20 m stretch of road was congested.
function recurrence(id, q = {}) {
  const frames = selectFrames(id, q);
  const bins = new Map(); // rid -> Map(bin -> count)
  const meta = new Map();
  for (const f of frames) {
    const fr = P.frame(id, f.date, f.hhmm);
    if (!fr) continue;
    for (const l of fr.links || []) {
      let b = bins.get(l.rid);
      if (!b) { bins.set(l.rid, b = new Map()); meta.set(l.rid, { name: l.name || l.ref, hw: l.hw }); }
      for (const s of l.stretches || []) for (let k = Math.floor(s.a / BIN); k < Math.ceil(s.b / BIN); k++) b.set(k, (b.get(k) || 0) + 1);
    }
  }
  return { n: frames.length, bins, meta };
}

// Congested-pixel weight inside a mosaic box for every frame of a day (or selection).
// Decoded masks (1 byte per mask pixel) kept within a byte budget rather than a count: v0.1 kept 160,
// which for a large study area could reach about 1.9 GB.
const maskCache = new Map();
let maskBytes = 0;
function maskCacheTrim() {
  while (maskBytes > memory.maskCacheBytes && maskCache.size) {
    const [k, v] = maskCache.entries().next().value;
    maskCache.delete(k); maskBytes -= v.mask.length;
  }
}
function loadMask(id, date, hhmm) {
  const k = id + date + hhmm;
  const hit = maskCache.get(k);
  if (hit) { maskCache.delete(k); maskCache.set(k, hit); return hit; }
  const im = NI().createFromPath(path.join(P.framePath(id, date, hhmm), 'mask.png'));
  if (im.isEmpty()) return null;
  const s = im.getSize();
  const m = { mask: img.bgraToMask(im.toBitmap(), s.width, s.height), w: s.width, h: s.height };
  maskCache.set(k, m); maskBytes += m.mask.length;
  maskCacheTrim();
  return m;
}
function clearCaches() { maskCache.clear(); maskBytes = 0; }
function boxTimeline(id, q, box) {
  const frames = selectFrames(id, q);
  return frames.map(f => {
    const m = loadMask(id, f.date, f.hhmm);
    if (!m) return { date: f.date, hhmm: f.hhmm, w: 0 };
    const x0 = Math.max(0, Math.floor(box.x / 2)), y0 = Math.max(0, Math.floor(box.y / 2));
    const x1 = Math.min(m.w, Math.ceil((box.x + box.w) / 2)), y1 = Math.min(m.h, Math.ceil((box.y + box.h) / 2));
    let w = 0, slow = 0, heavy = 0, severe = 0, free = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = m.mask[y * m.w + x];
      if (k === 1) free++; else if (k === 2) slow++; else if (k === 3) heavy++; else if (k === 4) severe++;
    }
    w = slow + 2 * heavy + 3 * severe;
    return { date: f.date, hhmm: f.hhmm, w, slow, heavy, severe, free };
  });
}

function days(id) {
  const fr = P.analysisFrames(id);
  const by = new Map();
  for (const f of fr) {
    let d = by.get(f.date);
    if (!d) by.set(f.date, d = { date: f.date, frames: 0, first: f.hhmm, last: f.hhmm, peak: null, sumKm: 0, nKm: 0 });
    d.frames++; d.last = f.hhmm;
    const km = f.links ? f.links.congKm : null;
    if (km != null) { d.sumKm += km; d.nKm++; }
    const v = km != null ? km : f.stats.ci;
    if (!d.peak || v > d.peak.v) d.peak = { hhmm: f.hhmm, v, km, ci: f.stats.ci };
  }
  return [...by.values()].map(d => ({ date: d.date, frames: d.frames, first: d.first, last: d.last, peak: d.peak, meanKm: d.nKm ? +(d.sumKm / d.nKm).toFixed(2) : null }));
}

module.exports = { hotspots, recurrence, boxTimeline, days, selectFrames, intervalMin, loadMask, setMemoryProfile, clearCaches, junctionFilter, corridorKey };
