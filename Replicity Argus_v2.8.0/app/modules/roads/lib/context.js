'use strict';
// Spatial engine: map-matches congested pixels to OSM roads, enriches spots, and builds
// buffer profiles (road, junctions, land use, land cover, places, preliminary signals).

const fs = require('fs');
const path = require('path');
// Electron's nativeImage, loaded on first use: this module also loads in the analytics worker, which has no Electron APIs.
const NI = () => require('electron').nativeImage;
const geo = require('../../../core/lib/geo');
const P = require('../../../core/lib/projects');
const osm = require('./osm');
const lc = require('./landcover');
const img = require('../../../core/lib/imaging');
const aoi = require('../../../core/lib/aoi');
const obs = require('../../../core/lib/obs');

const { BIN } = obs; // metres per chainage bin

class Context {
  constructor(project) {
    this.project = project;
    const cdir = path.join(P.dir(project.id), 'context');
    this.net = P.readJSON(path.join(cdir, 'network.json'));
    this.lcMeta = P.readJSON(path.join(cdir, 'landcover.json'));
    this.lc = null;
    if (this.lcMeta && fs.existsSync(path.join(cdir, 'landcover.bin'))) this.lc = new Uint8Array(fs.readFileSync(path.join(cdir, 'landcover.bin')));
    const b = project.bbox;
    this.L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2);
    if (this.net) this.index();
  }
  get hasOsm() { return !!this.net; }
  get hasLandcover() { return !!this.lc; }

  index() {
    const L = this.L;
    const roads = this.net.roads;
    this.roadById = new Map();
    const segs = [];
    this.segGrid = new Map();
    const C = 60;
    roads.forEach((r, ri) => {
      this.roadById.set(r.id, ri);
      let ch = 0;
      r.xy = r.geom.map(g => L.fwd(g[0], g[1]));
      r.chain = [0];
      for (let k = 0; k < r.xy.length - 1; k++) {
        const [x1, y1] = r.xy[k], [x2, y2] = r.xy[k + 1];
        const len = Math.hypot(x2 - x1, y2 - y1);
        const si = segs.length;
        segs.push({ ri, k, x1, y1, x2, y2, len, ch });
        const minx = Math.floor(Math.min(x1, x2) / C), maxx = Math.floor(Math.max(x1, x2) / C);
        const miny = Math.floor(Math.min(y1, y2) / C), maxy = Math.floor(Math.max(y1, y2) / C);
        for (let gx = minx; gx <= maxx; gx++) for (let gy = miny; gy <= maxy; gy++) {
          const key = gx * 100000 + gy;
          let a = this.segGrid.get(key); if (!a) this.segGrid.set(key, a = []); a.push(si);
        }
        ch += len;
        r.chain.push(ch);
      }
      r.length = ch;
    });
    this.segs = segs;
    // Land-use polygons in local metres.
    this.polys = this.net.landuse.map(p => {
      const rings = p.rings.map(ring => { const f = new Float64Array(ring.length * 2); ring.forEach((g, i) => { const [x, y] = L.fwd(g[0], g[1]); f[i * 2] = x; f[i * 2 + 1] = y; }); return f; });
      let minx = 1e12, miny = 1e12, maxx = -1e12, maxy = -1e12;
      for (const f of rings) for (let i = 0; i < f.length; i += 2) { minx = Math.min(minx, f[i]); maxx = Math.max(maxx, f[i]); miny = Math.min(miny, f[i + 1]); maxy = Math.max(maxy, f[i + 1]); }
      return { cls: p.cls, name: p.name, tag: p.tag, area: p.area, rings, bb: [minx, miny, maxx, maxy] };
    });
    const PC = 300;
    this.polyGrid = new Map();
    this.polys.forEach((p, i) => {
      for (let gx = Math.floor(p.bb[0] / PC); gx <= Math.floor(p.bb[2] / PC); gx++)
        for (let gy = Math.floor(p.bb[1] / PC); gy <= Math.floor(p.bb[3] / PC); gy++) {
          const key = gx * 100000 + gy; let a = this.polyGrid.get(key); if (!a) this.polyGrid.set(key, a = []); a.push(i);
        }
    });
    this.pois = this.net.pois.map(p => Object.assign({ xy: L.fwd(p.lat, p.lon) }, p));
    this.junctions = this.net.junctions.map(j => Object.assign({ xy: L.fwd(j.lat, j.lon) }, j));
    this.controls = (this.net.controls || []).map(c => Object.assign({ xy: L.fwd(c.lat, c.lon) }, c));
  }

  nearestRoad(x, y, maxD = 20, minRank = -1) {
    const C = 60;
    const gx = Math.floor(x / C), gy = Math.floor(y / C);
    let best = null, bestScore = 1e9;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const a = this.segGrid.get((gx + dx) * 100000 + gy + dy);
      if (!a) continue;
      for (const si of a) {
        const s = this.segs[si];
        const r = this.net.roads[s.ri];
        if (r.rank < minRank) continue;
        const vx = s.x2 - s.x1, vy = s.y2 - s.y1;
        const L2 = vx * vx + vy * vy || 1;
        let t = ((x - s.x1) * vx + (y - s.y1) * vy) / L2;
        t = Math.max(0, Math.min(1, t));
        const px = s.x1 + t * vx, py = s.y1 + t * vy;
        const d = Math.hypot(x - px, y - py);
        if (d > maxD) continue;
        const score = d - r.rank * 1.2; // prefer the main road when two are equally close
        if (score < bestScore) { bestScore = score; best = { ri: s.ri, d, chain: s.ch + t * s.len }; }
      }
    }
    return best;
  }

  pointOnRoad(ri, chain) {
    const r = this.net.roads[ri];
    let k = 0;
    while (k < r.chain.length - 2 && r.chain[k + 1] < chain) k++;
    const seg = r.chain[k + 1] - r.chain[k] || 1;
    const t = Math.max(0, Math.min(1, (chain - r.chain[k]) / seg));
    const x = r.xy[k][0] + t * (r.xy[k + 1][0] - r.xy[k][0]), y = r.xy[k][1] + t * (r.xy[k + 1][1] - r.xy[k][1]);
    return this.L.inv(x, y);
  }
  stretchGeom(ri, a, b) {
    const r = this.net.roads[ri];
    const pts = [this.pointOnRoad(ri, a)];
    for (let k = 0; k < r.chain.length; k++) if (r.chain[k] > a && r.chain[k] < b) pts.push({ lat: r.geom[k][0], lon: r.geom[k][1] });
    pts.push(this.pointOnRoad(ri, b));
    return pts.map(p => [+p.lat.toFixed(6), +p.lon.toFixed(6)]);
  }

  // ---------- frame matching ----------
  matchFrame(frame, mask, mw, mh) {
    const f = frame.mask.factor;
    const grid = frame.grid;
    const lat = new Float64Array(mh), lon = new Float64Array(mw);
    for (let y = 0; y < mh; y++) lat[y] = geo.y2lat(grid.y0 + (y * f + f / 2) / 256, grid.z);
    for (let x = 0; x < mw; x++) lon[x] = geo.x2lon(grid.x0 + (x * f + f / 2) / 256, grid.z);
    const L = this.L;
    const ys = Array.from(lat, la => L.fwd(la, lon[0])[1]);
    const xs = Array.from(lon, lo => L.fwd(lat[0], lo)[0]);
    const bins = new Map(); // ri -> Uint8Array of max class per bin
    const spotHits = frame.spots.map(() => new Map());
    const spotNear = frame.spots.map(() => new Map()); // ri -> congested pixel nearest the spot centre
    const centres = frame.spots.map(s => [s.cx != null ? s.cx : s.x + s.w / 2, s.cy != null ? s.cy : s.y + s.h / 2]);
    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        const k = mask[y * mw + x];
        if (!k) continue;
        const m = this.nearestRoad(xs[x], ys[y], 22);
        if (!m) continue;
        let b = bins.get(m.ri);
        if (!b) { b = new Uint8Array(Math.ceil(this.net.roads[m.ri].length / BIN) + 1); bins.set(m.ri, b); }
        const bi = Math.floor(m.chain / BIN);
        if (k > b[bi]) b[bi] = k;
        if (k >= img.SLOW) {
          const fx = x * f, fy = y * f;
          frame.spots.forEach((s, i) => {
            if (fx >= s.x - 8 && fx <= s.x + s.w + 8 && fy >= s.y - 8 && fy <= s.y + s.h + 8) {
              spotHits[i].set(m.ri, (spotHits[i].get(m.ri) || 0) + k - 1);
              const d2 = (fx - centres[i][0]) ** 2 + (fy - centres[i][1]) ** 2;
              const cur = spotNear[i].get(m.ri);
              if (!cur || d2 < cur.d2) spotNear[i].set(m.ri, { d2, chain: m.chain });
            }
          });
        }
      }
    }
    const links = [];
    let congKm = 0, heavyKm = 0, coveredKm = 0;
    for (const [ri, b] of bins) {
      const r = this.net.roads[ri];
      let cov = 0, cong = 0, heavy = 0, severe = 0, maxc = 0;
      for (let i = 0; i < b.length; i++) {
        if (b[i]) cov++;
        if (b[i] >= 2) cong++;
        if (b[i] >= 3) heavy++;
        if (b[i] >= 4) severe++;
        if (b[i] > maxc) maxc = b[i];
      }
      coveredKm += cov * BIN / 1000; congKm += cong * BIN / 1000; heavyKm += heavy * BIN / 1000;
      if (cong * BIN < 40) continue;
      // Congested stretches: runs of bins >= 2, bridging single-bin gaps.
      const stretches = [];
      let i = 0;
      while (i < b.length) {
        if (b[i] < 2) { i++; continue; }
        let j = i, mc = b[i], gap = 0;
        while (j + 1 < b.length && (b[j + 1] >= 2 || (gap < 1 && j + 2 < b.length && b[j + 2] >= 2))) {
          if (b[j + 1] < 2) gap++; else gap = 0;
          j++; if (b[j] > mc) mc = b[j];
        }
        const a = i * BIN, e = Math.min(r.length, (j + 1) * BIN);
        if (e - a >= 40) stretches.push({ a: Math.round(a), b: Math.round(e), c: mc, geom: this.stretchGeom(ri, a, e) });
        i = j + 1;
      }
      links.push({
        rid: r.id, name: r.name, ref: r.ref, hw: r.hw, rank: r.rank,
        congM: cong * BIN, heavyM: heavy * BIN, severeM: severe * BIN, coveredM: cov * BIN, maxClass: maxc, stretches,
      });
    }
    links.sort((a, b) => (b.congM - a.congM) || (b.heavyM - a.heavyM));
    frame.spots.forEach((s, i) => {
      const hits = [...spotHits[i].entries()].sort((a, b) => b[1] - a[1]);
      const names = [];
      for (const [ri] of hits) { const r = this.net.roads[ri]; const nm = r.name || r.ref; if (nm && !names.includes(nm)) names.push(nm); if (names.length >= 3) break; }
      s.roads = names;
      // Main road of the spot: the most congested one, but a named road carrying at least half as
      // much is preferred (unnamed ways are often slip roads or one carriageway of a named road).
      const topScore = hits.length ? hits[0][1] : 0;
      const pick = hits.find(([ri, sc]) => { const r = this.net.roads[ri]; return (r.name || r.ref) && sc >= topScore * 0.5; }) || hits[0];
      const top = pick ? this.net.roads[pick[0]] : null;
      s.roadClass = top ? osm.classLabel(top.hw) : null;
      // Anchor: the congested point on that road nearest the spot centre. Context, junction and
      // label are read here, not at the box centre (which can fall in a park).
      const near = top ? spotNear[i].get(pick[0]) : null;
      if (near) { const p = this.pointOnRoad(pick[0], near.chain); s.anchor = { lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), rid: top.id }; }
      else delete s.anchor;
      const [x, y] = s.anchor ? L.fwd(s.anchor.lat, s.anchor.lon) : L.fwd(s.lat, s.lon);
      const j = this.nearestJunction(x, y, 300);
      s.junction = j ? { id: j.id, label: j.label, shape: j.shape, control: j.control, hierarchy: j.hierarchy, dist: Math.round(j.d), lat: j.lat, lon: j.lon } : null;
      const roadName = top ? (top.name || top.ref || osm.classLabel(top.hw)) : 'Unnamed road';
      s.label = roadName + (j ? (j.d < 60 ? ' at ' : ' near ') + junctionPhrase(j, roadName) : '');
    });
    // Per-bin classes of every observed way, for link and ward analysis (written to obs.bin, not frame.json).
    Object.defineProperty(frame, '_bins', { value: bins, enumerable: false, configurable: true });
    frame.links = links;
    frame.linkSummary = {
      congKm: +congKm.toFixed(2), heavyKm: +heavyKm.toFixed(2), coveredKm: +coveredKm.toFixed(1),
      top: links.slice(0, 5).map(l => ({ name: l.name || l.ref || osm.classLabel(l.hw), congM: l.congM })),
    };
    frame.matchedAt = new Date().toISOString();
    return frame;
  }

  nearestJunction(x, y, maxD) {
    let best = null;
    for (const j of this.junctions) {
      const d = Math.hypot(j.xy[0] - x, j.xy[1] - y);
      if (d <= maxD && (!best || d < best.d)) best = Object.assign({ d }, j);
    }
    return best;
  }

  luAt(x, y) {
    const a = this.polyGrid.get(Math.floor(x / 300) * 100000 + Math.floor(y / 300));
    if (!a) return null;
    let best = null;
    for (const i of a) {
      const p = this.polys[i];
      if (x < p.bb[0] || x > p.bb[2] || y < p.bb[1] || y > p.bb[3]) continue;
      if (best && p.area >= best.area) continue;
      for (const f of p.rings) if (pip(f, x, y)) { best = p; break; }
    }
    return best;
  }

  lcAt(lat, lon) {
    if (!this.lc) return 0;
    const m = this.lcMeta;
    const x = Math.floor((lon - m.bbox.w) / m.res), y = Math.floor((m.bbox.n - lat) / m.res);
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) return 0;
    return this.lc[y * m.width + x];
  }

  // ---------- study-area composition (exports) ----------
  // Land-use and land-cover shares by lattice sampling inside the polygon, places by category, road length
  // by class clipped to the boundary, junctions by control. Shares are derived from OSM / WorldCover.
  composition(geom) {
    const prep = aoi.prepare(geom);
    const b = prep.bbox, L = this.L;
    const [x0, y0] = L.fwd(b.s, b.w), [x1, y1] = L.fwd(b.n, b.e);
    const step = Math.max(12, Math.sqrt(Math.abs((x1 - x0) * (y1 - y0)) / 80000));
    const lu = {}, lcc = {};
    let n = 0, nlc = 0;
    for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
      const ll = L.inv(x, y);
      if (!prep.contains(ll.lon, ll.lat)) continue;
      n++;
      if (this.net) { const p = this.luAt(x, y); const k = p ? p.cls : 'unmapped'; lu[k] = (lu[k] || 0) + 1; }
      if (this.lc) { const v = this.lcAt(ll.lat, ll.lon); if (v) { lcc[v] = (lcc[v] || 0) + 1; nlc++; } }
    }
    const areaKm2 = aoi.area(geom) / 1e6;
    const out = { areaKm2, samples: n, stepM: Math.round(step), landuse: [], landcover: [], pois: [], roads: [], junctions: null };
    if (this.net && n) {
      out.landuse = Object.entries(lu).map(([k, c]) => ({ cls: k, label: k === 'unmapped' ? 'Not mapped in OSM' : (osm.LU[k] || {}).label || k, pct: +(100 * c / n).toFixed(2), areaKm2: +(areaKm2 * c / n).toFixed(3) }))
        .sort((a, b2) => (a.cls === 'unmapped') - (b2.cls === 'unmapped') || b2.pct - a.pct);
      const pc = {};
      for (const p of this.pois) if (prep.contains(p.lon, p.lat)) pc[p.cat] = (pc[p.cat] || 0) + 1;
      out.pois = Object.entries(pc).map(([cat, count]) => ({ cat, label: (osm.POI[cat] || {}).label || cat, count, perKm2: +(count / areaKm2).toFixed(2) })).sort((a, b2) => b2.count - a.count);
      const rl = {};
      for (const r of this.net.roads) {
        const g = r.geom.map(q => [q[1], q[0]]);
        const rb = r.bbox || (r.bbox = g.reduce((a, q) => [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[0]), Math.max(a[3], q[1])], [180, 90, -180, -90]));
        if (rb[2] < b.w || rb[0] > b.e || rb[3] < b.s || rb[1] > b.n) continue;
        const m = aoi.lengthInside(g, prep, 20).inside;
        if (m > 0) rl[r.hw] = (rl[r.hw] || 0) + m;
      }
      out.roads = Object.entries(rl).map(([hw, m]) => ({ hw, classLabel: osm.classLabel(hw), functional: osm.functional(hw), rank: osm.rankOf(hw), km: +(m / 1000).toFixed(3) })).sort((a, b2) => b2.rank - a.rank || b2.km - a.km);
      const inside = this.junctions.filter(j => prep.contains(j.lon, j.lat));
      const by = (f) => inside.reduce((o, j) => { o[f(j)] = (o[f(j)] || 0) + 1; return o; }, {});
      out.junctions = { total: inside.length, byControl: by(j => j.control), byShape: by(j => j.shape), signalised: inside.filter(j => j.signal).length, flyover: inside.filter(j => j.flyover).length };
    }
    if (this.lc && nlc) out.landcover = Object.entries(lcc).map(([k, c]) => ({ cls: +k, label: (lc.CLASSES[k] || {}).label || k, pct: +(100 * c / nlc).toFixed(2), areaKm2: +(areaKm2 * c / n).toFixed(3) })).sort((a, b2) => b2.pct - a.pct);
    return out;
  }

  // ---------- buffer profile ----------
  profile(lat, lon, radius = 300, opts = {}) {
    const L = this.L;
    const [cx, cy] = L.fwd(lat, lon);
    const out = { lat, lon, radius, road: null, junctions: [], landuse: [], landcover: [], pois: { counts: {}, nearest: [] }, controls: {}, signals: [] };
    if (this.net) {
      const m = opts.rid != null && this.roadById.has(opts.rid) ? { ri: this.roadById.get(opts.rid), d: 0 } : this.nearestRoad(cx, cy, 60);
      if (m) {
        const r = this.net.roads[m.ri];
        out.road = {
          id: r.id, name: r.name || '', ref: r.ref || '', hw: r.hw, classLabel: osm.classLabel(r.hw), functional: osm.functional(r.hw),
          highwayType: /\bNH\b|NH ?\d/i.test(r.ref) ? 'National Highway' : /\bSH\b|SH ?\d/i.test(r.ref) ? 'State Highway' : /MDR/i.test(r.ref) ? 'Major District Road' : null,
          lanes: r.lanes, oneway: r.oneway, divided: !!r.divided, maxspeed: r.maxspeed, surface: r.surface, bridge: r.bridge, width: r.width,
          lengthM: Math.round(r.length), dist: Math.round(m.d),
        };
      }
      out.junctions = this.junctions
        .map(j => Object.assign({ d: Math.hypot(j.xy[0] - cx, j.xy[1] - cy) }, j))
        .filter(j => j.d <= radius + 100).sort((a, b) => a.d - b.d).slice(0, 6)
        .map(j => ({ id: j.id, label: j.label, shape: j.shape, control: j.control, legs: j.legs, flyover: j.flyover, hierarchy: j.hierarchy, dist: Math.round(j.d), lat: j.lat, lon: j.lon }));
      // Land-use mix from the points of a lattice inside the circle (n: points of the class).
      const step = Math.max(12, radius / 18);
      const cnt = {}; let tot = 0;
      for (let dy = -radius; dy <= radius; dy += step) for (let dx = -radius; dx <= radius; dx += step) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const p = this.luAt(cx + dx, cy + dy);
        const k = p ? p.cls : 'unmapped';
        cnt[k] = (cnt[k] || 0) + 1; tot++;
      }
      out.landuse = Object.entries(cnt).map(([k, n]) => ({ cls: k, label: k === 'unmapped' ? 'Not mapped in OSM' : osm.LU[k].label, color: k === 'unmapped' ? '#E5E7EB' : osm.LU[k].color, n, pct: +(100 * n / tot).toFixed(1) }))
        .sort((a, b) => (a.cls === 'unmapped') - (b.cls === 'unmapped') || b.pct - a.pct);
      // Places.
      const near = this.pois.map(p => Object.assign({ d: Math.hypot(p.xy[0] - cx, p.xy[1] - cy) }, p)).filter(p => p.d <= radius);
      for (const p of near) out.pois.counts[p.cat] = (out.pois.counts[p.cat] || 0) + 1;
      out.pois.nearest = near.filter(p => p.name).sort((a, b) => a.d - b.d).slice(0, 14).map(p => ({ cat: p.cat, sub: p.sub, name: p.name, dist: Math.round(p.d), lat: p.lat, lon: p.lon }));
      out.pois.total = near.length;
      out.pois.list = near.sort((a, b) => a.d - b.d).slice(0, 400).map(p => ({ cat: p.cat, sub: p.sub, name: p.name, dist: Math.round(p.d) }));
      for (const c of this.controls) { const d = Math.hypot(c.xy[0] - cx, c.xy[1] - cy); if (d <= radius) out.controls[c.kind] = (out.controls[c.kind] || 0) + 1; }
    }
    if (this.lc) {
      const cnt = {}; let tot = 0;
      const stepDeg = Math.max(lc.RES, (radius / 22) / 111320);
      const rLat = radius / 111320, rLon = radius / (111320 * Math.cos(lat * Math.PI / 180));
      for (let la = lat - rLat; la <= lat + rLat; la += stepDeg) for (let lo = lon - rLon; lo <= lon + rLon; lo += stepDeg / Math.cos(lat * Math.PI / 180)) {
        const nx = (lo - lon) / rLon, ny = (la - lat) / rLat;
        if (nx * nx + ny * ny > 1) continue;
        const v = this.lcAt(la, lo);
        if (!v) continue;
        cnt[v] = (cnt[v] || 0) + 1; tot++;
      }
      out.landcover = Object.entries(cnt).map(([k, n]) => ({ cls: +k, label: (lc.CLASSES[k] || {}).label || k, color: (lc.CLASSES[k] || {}).color || '#999', n, pct: +(100 * n / tot).toFixed(1) })).sort((a, b) => b.pct - a.pct);
    }
    out.signals = signals(out, opts.hhmm, opts.date);
    return out;
  }
}

// How a junction reads after "<road> at ...": its own name, the cross road(s), or "a T-junction"
// when the label only repeats the road ("Jalgaon Road junction") or is the bare shape.
function junctionPhrase(j, roadName) {
  const shape = /^[A-Z][a-z]/.test(j.shape) ? j.shape.charAt(0).toLowerCase() + j.shape.slice(1) : j.shape; // keep "T-junction"
  const generic = () => (/^[aeiou]/i.test(shape) ? 'an ' : 'a ') + shape;
  if (!j.label || j.label === j.shape || j.label === roadName + ' junction') return generic();
  if (j.label.includes(' × ')) {
    const others = j.label.split(' × ').filter(x => x !== roadName);
    return others.length ? others.join(' × ') : generic();
  }
  return j.label;
}

function pip(f, x, y) {
  let inside = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- preliminary context signals (not causes: evidence to check on site) ----------
function inWin(hhmm, a, b) { if (!hhmm) return false; const m = +hhmm.slice(0, 2) * 60 + +hhmm.slice(2); return m >= a * 60 && m <= b * 60; }
function signals(p, hhmm, date) {
  const out = [];
  const c = p.pois.counts || {};
  const near = cat => (p.pois.nearest || []).find(x => x.cat === cat);
  const lu = Object.fromEntries((p.landuse || []).map(x => [x.cls, x.pct]));
  const dow = date ? new Date(date + 'T12:00:00').getDay() : null;
  // `short` is the phrase used in one-line briefs (chat lists, digest); `title` heads the full card.
  const add = (id, title, detail, w, short) => out.push({ id, title, detail, short: short || title.toLowerCase(), weight: w, strength: w >= 3 ? 'Strong' : w >= 2 ? 'Moderate' : 'Possible' });
  const timed = (base, win) => base + (win ? 1 : 0);
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  if (c.education) {
    const n = near('education');
    add('school', 'School / college traffic', `${pl(c.education, 'education place', 'education places')} within ${p.radius} m${n ? ` (nearest: ${n.name}, ${n.dist} m)` : ''}. Drop-off, pick-up, kerbside stopping and U-turns at school times.`,
      timed(c.education >= 3 ? 2 : 1, inWin(hhmm, 7, 10.5) || inWin(hhmm, 12, 14.5) || inWin(hhmm, 16, 18)), `school traffic (${pl(c.education, 'school or college', 'schools and colleges')})`);
  }
  if ((c.market || 0) >= 8 || (lu.commercial || 0) >= 20) {
    add('commercial', 'Commercial frontage', `${c.market || 0} shops/markets nearby${lu.commercial ? `, ${lu.commercial}% commercial land use` : ''}. Frequent access, on-street and double parking, pedestrians in the carriageway.`,
      timed((c.market || 0) >= 25 || (lu.commercial || 0) >= 35 ? 2 : 1, inWin(hhmm, 11, 21.5)), 'commercial frontage and kerbside parking');
  }
  // Junction leads describe the nearest junction of each control type, with its distance, so an
  // uncontrolled junction next to the stretch and a signal further along never read as one claim.
  const sig = (p.junctions || []).find(j => /Signal/.test(j.control) && j.dist <= 180);
  if (sig) add('signal', 'Signal queue / phase capacity', `${sig.label} (${sig.shape.toLowerCase()}, signalised) ${sig.dist} m away. Queues from the red phase can spill back along this stretch.`, sig.dist <= 80 ? 3 : 2, `queue from the signal ${sig.dist} m away`);
  const unc = (p.junctions || []).find(j => /Uncontrolled/.test(j.control) && j.legs >= 4 && j.dist <= 150);
  if (unc) add('uncontrolled', 'Uncontrolled major junction', `${unc.label}: ${unc.legs}-leg junction without signal control, ${unc.dist} m away. Conflicting turning movements force stop-start flow.`, unc.dist <= 70 ? 3 : 2, `uncontrolled ${unc.legs}-leg junction ${unc.dist} m away`);
  const rb = (p.junctions || []).find(j => /Roundabout/.test(j.control) && j.dist <= 150);
  if (rb) add('rotary', 'Rotary entry / weaving', `${rb.label} rotary ${rb.dist} m away. Entry capacity and weaving limit throughput at peaks.`, 2, `rotary entry and weaving ${rb.dist} m away`);
  if (c.busstop) add('bus', 'Bus stops (kerbside stopping)', `${pl(c.busstop, 'bus stop', 'bus stops')} within ${p.radius} m. Buses and shared autos stopping in the carriageway reduce capacity.`, c.busstop >= 3 ? 2 : 1, `${pl(c.busstop, 'bus stop', 'bus stops')} (stopping in the carriageway)`);
  if (c.transit) { const n = near('transit'); add('transit', 'Transit hub', `${n ? n.name : 'Bus/railway station'} nearby. Auto-rickshaws, taxis, feeder buses and pedestrian surges.`, 2, `transit hub${n ? ` (${n.name})` : ''}`); }
  if (c.religious) {
    const n = near('religious');
    const fri = dow === 5 && inWin(hhmm, 12, 14.5);
    add('religious', 'Place of worship', `${c.religious} within ${p.radius} m${n ? ` (nearest: ${n.name}, ${n.dist} m)` : ''}. Crowding and parking at prayer, aarti and festival times.`, timed(1, fri || inWin(hhmm, 6, 8) || inWin(hhmm, 18, 21)), pl(c.religious, 'place of worship', 'places of worship'));
  }
  if (c.health) { const n = near('health'); add('hospital', 'Hospital / clinic access', `${pl(c.health, 'health facility', 'health facilities')}${n ? ` (nearest: ${n.name}, ${n.dist} m)` : ''}. Drop-offs, ambulances and visitor parking.`, c.health >= 3 ? 2 : 1, `hospital / clinic access (${c.health})`); }
  if (c.events) add('events', 'Event venues (lawns, halls)', `${pl(c.events, 'event venue', 'event venues')} nearby. Evening wedding and function traffic, parking on the road.`, timed(1, inWin(hhmm, 18, 23.5)), pl(c.events, 'event venue', 'event venues'));
  // Only real draws count as attractions (not artworks, memorials or wayside shrines).
  const major = (p.pois.list || []).filter(x => x.cat === 'tourism' && /attraction|museum|zoo|theme_park|fort|monument|archaeological|castle|city_gate|palace|ruins|tomb|gallery/.test(x.sub || ''));
  if (major.length) { const n = major.find(x => x.name) || major[0]; add('tourism', 'Tourist / heritage attraction', `${n.name || 'Attraction'} (${n.dist} m) nearby. Visitor vehicles, tour buses and parking search.`, timed(1, dow === 0 || dow === 6), `visitors to ${n.name || 'an attraction'}`); }
  if ((lu.industrial || 0) >= 15 || c.industry) add('industrial', 'Industrial area', `${lu.industrial ? lu.industrial + '% industrial land use' : 'Industrial premises'} nearby. Shift-change surges and heavy vehicles.`, timed(1, inWin(hhmm, 7, 9.5) || inWin(hhmm, 16.5, 19.5)), 'industrial shift changes and heavy vehicles');
  if ((c.office || 0) >= 5) add('office', 'Office cluster', `${c.office} offices nearby. Commuter peaks.`, timed(1, inWin(hhmm, 9, 11) || inWin(hhmm, 17, 20)), 'office commuter peak');
  if ((c.food || 0) >= 6) add('food', 'Eateries and hotels', `${c.food} restaurants, cafés or hotels nearby. Roadside parking, especially in the evening.`, timed(1, inWin(hhmm, 19, 23)), 'roadside parking at eateries');
  if (p.controls && p.controls.level_crossing) add('levelx', 'Railway level crossing', `${pl(p.controls.level_crossing, 'level crossing', 'level crossings')} within ${p.radius} m. Gate closures release platoons and queues.`, 3, 'railway level crossing');
  if (p.road) {
    const r = p.road;
    if (r.bridge || (p.junctions || []).some(j => j.flyover && j.dist < 120)) add('bridge', 'Bridge / flyover approach', 'Merging and lane drops at the structure.', 2, 'merging at a bridge / flyover');
    const ln = parseInt(r.lanes, 10);
    if ((r.hw || '').match(/primary|secondary|trunk/) && !r.divided && !r.oneway && (!ln || ln <= 2)) add('capacity', 'Limited cross-section', `${r.classLabel} ${ln ? `with ${ln} lane${ln > 1 ? 's' : ''}` : '(lanes not mapped)'} and no median. Opposing flow, turning and parking share a narrow carriageway.`, 2, 'narrow undivided carriageway');
  }
  return out.sort((a, b) => b.weight - a.weight);
}

// Cache contexts per project, most recently used last. A city context can take 100 MB or more, so only the open
// project and the one before it are kept (main process and analytics worker alike).
const cache = new Map();
const CACHE_MAX = 2;
function get(project) {
  const c = cache.get(project.id);
  const cdir = path.join(P.dir(project.id), 'context');
  const stamp = ['network.json', 'landcover.json'].map(f => { try { return fs.statSync(path.join(cdir, f)).mtimeMs; } catch { return 0; } }).join('|');
  cache.delete(project.id);
  if (c && c.stamp === stamp) { cache.set(project.id, c); return c.ctx; }
  const ctx = new Context(project);
  cache.set(project.id, { stamp, ctx });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return ctx;
}

function readMask(fdir, frame) {
  const im = NI().createFromPath(path.join(fdir, 'mask.png'));
  const s = im.getSize();
  return { mask: img.bgraToMask(im.toBitmap(), s.width, s.height), w: s.width, h: s.height };
}

function matchStoredFrame(project, date, hhmm) {
  const ctx = get(project);
  if (!ctx.hasOsm) return null;
  const fdir = P.framePath(project.id, date, hhmm);
  const frame = P.frame(project.id, date, hhmm);
  if (!frame) return null;
  const { mask, w, h } = readMask(fdir, frame);
  ctx.matchFrame(frame, mask, w, h);
  P.writeJSON(path.join(fdir, 'frame.json'), frame);
  writeObs(ctx, fdir, frame);
  return frame;
}
// obs.bin: bins keyed by OSM way ID, stamped with the network they were matched against.
function writeObs(ctx, fdir, frame) {
  const bins = frame._bins;
  if (!bins) return;
  const ways = new Map();
  for (const [ri, b] of bins) ways.set(ctx.net.roads[ri].id, b);
  const b = ctx.project.bbox;
  obs.write(fdir, {
    net: ctx.net.fetched || null, bin: BIN, bbox: [b.s, b.w, b.n, b.e], takenAt: frame.takenAt || null,
    spots: (frame.spots || []).map(s => [s.anchor ? s.anchor.lat : s.lat, s.anchor ? s.anchor.lon : s.lon, s.weight || 0, s.junction && s.junction.dist <= 150 ? s.junction.id : null]),
  }, ways);
}

module.exports = { Context, get, matchStoredFrame, signals, BIN };
