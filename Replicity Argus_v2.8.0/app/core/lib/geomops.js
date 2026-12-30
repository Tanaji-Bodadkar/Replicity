'use strict';
// Exact polygon operations for wards and road links (no dependencies beyond aoi.js):
//   dissolve(geoms)               union of polygons that share edges (adjacent wards), by cancelling every edge
//                                 that two polygons traverse in opposite directions. Falls back to keeping the
//                                 parts as a MultiPolygon when nothing is shared or the result is not valid.
//   PolygonIndex(features, L)     point location and exact clipping of polylines against many polygons
//                                 (segments are split at every boundary crossing, so lengths are not sampled).
// Coordinates are GeoJSON [lon, lat]. Lengths are metres in the local equirectangular projection L
// (geo.makeLocal), the same projection the road matching uses for chainage, so clipped chainages line up
// exactly with the 20 m observation bins.
const aoi = require('./aoi');

const Q = 1e6; // vertex identity at 1e-6° — the precision aoi.orient rounds to
const vkey = p => Math.round(p[0] * Q) + ',' + Math.round(p[1] * Q);

function planarSigned(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return a / 2;
}
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function partsResult(polys, inputArea, method, reason) {
  const geometry = polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys };
  return { geometry, method, reason: reason || null, parts: polys.length, holes: polys.reduce((s, p) => s + p.length - 1, 0), inputParts: polys.length, areaM2: inputArea, inputAreaM2: inputArea };
}

// geoms: Polygon / MultiPolygon geometries. opts.minHoleM2 drops gaps smaller than that (digitising slivers);
// opts.minRingM2 drops degenerate rings. Returns { geometry, method: 'single' | 'dissolve' | 'parts', ... }.
function dissolve(geoms, opts = {}) {
  const polys = [];
  for (const g of geoms) { if (g) for (const poly of aoi.polygonsOf(aoi.orient(g))) polys.push(poly); }
  if (!polys.length) return null;
  const inputArea = polys.reduce((s, p) => s + aoi.area({ type: 'Polygon', coordinates: p }), 0);
  if (polys.length === 1) return Object.assign(partsResult(polys, inputArea, 'single'), { method: 'single' });
  const pos = new Map(), cnt = new Map();
  for (const poly of polys) for (const ring of poly) {
    const r = aoi.openRing(ring);
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const ka = vkey(a), kb = vkey(b);
      if (ka === kb) continue;
      if (!pos.has(ka)) pos.set(ka, a);
      if (!pos.has(kb)) pos.set(kb, b);
      const e = ka + '>' + kb;
      cnt.set(e, (cnt.get(e) || 0) + 1);
    }
  }
  let shared = 0;
  for (const [e, c] of cnt) {
    if (c <= 0) continue;
    const i = e.indexOf('>');
    const rev = e.slice(i + 1) + '>' + e.slice(0, i);
    const rc = cnt.get(rev);
    if (rc > 0) { const m = Math.min(c, rc); cnt.set(e, c - m); cnt.set(rev, rc - m); shared += m; }
  }
  if (!shared) return partsResult(polys, inputArea, 'parts', 'no shared edges');
  const out = new Map();
  let remaining = 0;
  for (const [e, c] of cnt) {
    if (c <= 0) continue;
    const i = e.indexOf('>');
    const ka = e.slice(0, i), kb = e.slice(i + 1);
    let l = out.get(ka);
    if (!l) out.set(ka, l = []);
    for (let j = 0; j < c; j++) l.push(kb);
    remaining += c;
  }
  const lat0 = (aoi.bbox({ type: 'MultiPolygon', coordinates: polys }).s + aoi.bbox({ type: 'MultiPolygon', coordinates: polys }).n) / 2;
  const kx = Math.cos(lat0 * Math.PI / 180);
  const ang = (a, b) => Math.atan2(b[1] - a[1], (b[0] - a[0]) * kx);
  const rings = [];
  let guard = 0;
  while (remaining > 0) {
    let start = null;
    for (const [ka, l] of out) if (l.length) { start = ka; break; }
    const ring = [start];
    let prev = start, cur = out.get(start).pop();
    remaining--;
    while (cur !== start) {
      if (++guard > 5e6) return partsResult(polys, inputArea, 'parts', 'boundary walk did not close');
      ring.push(cur);
      const l = out.get(cur);
      if (!l || !l.length) return partsResult(polys, inputArea, 'parts', 'open boundary');
      let pick = 0;
      if (l.length > 1) {
        // Keep the interior on the left: take the sharpest left turn, a U-turn last. At a vertex where two
        // polygons only touch, this closes each outline separately instead of tracing a figure of eight.
        const pp = pos.get(prev), pc = pos.get(cur);
        const din = ang(pp, pc);
        let best = -Infinity;
        l.forEach((kb, j) => {
          let t = ang(pc, pos.get(kb)) - din;
          while (t <= -Math.PI) t += 2 * Math.PI;
          while (t > Math.PI) t -= 2 * Math.PI;
          if (kb === prev) t = -10;
          if (t > best) { best = t; pick = j; }
        });
      }
      prev = cur; cur = l.splice(pick, 1)[0];
      remaining--;
    }
    rings.push(ring.map(k => pos.get(k)));
  }
  const ext = [], holes = [];
  const minRing = opts.minRingM2 != null ? opts.minRingM2 : 1, minHole = opts.minHoleM2 != null ? opts.minHoleM2 : 100;
  let dropped = 0;
  for (const r of rings) {
    if (r.length < 3) { dropped++; continue; }
    const closed = r.concat([r[0]]);
    const a = aoi.ringArea(closed);
    const ccw = planarSigned(closed) > 0;
    if (a < minRing || (!ccw && a < minHole)) { dropped++; continue; }
    (ccw ? ext : holes).push({ ring: closed, a });
  }
  if (!ext.length) return partsResult(polys, inputArea, 'parts', 'no outline found');
  const outPolys = ext.map(e => [e.ring]);
  let orphan = 0;
  for (const h of holes) {
    // A hole lies inside exactly one outline; test several of its corners (one may sit on the outline).
    let best = -1, bestA = Infinity;
    ext.forEach((e, i) => {
      if (e.a < h.a || e.a >= bestA) return;
      let votes = 0, n = 0;
      for (let k = 0; k < h.ring.length - 1 && n < 7; k += Math.max(1, Math.floor(h.ring.length / 7))) { n++; if (inRing(e.ring, h.ring[k][0], h.ring[k][1])) votes++; }
      if (votes * 2 > n) { best = i; bestA = e.a; }
    });
    if (best >= 0) outPolys[best].push(h.ring); else orphan++;
  }
  if (orphan) return partsResult(polys, inputArea, 'parts', 'unassigned holes');
  let geometry = outPolys.length === 1 ? { type: 'Polygon', coordinates: outPolys[0] } : { type: 'MultiPolygon', coordinates: outPolys };
  geometry = aoi.orient(geometry);
  const v = aoi.validate(geometry, { minArea: 1 });
  const areaM2 = aoi.area(geometry);
  // Shared-edge cancellation keeps the total area exactly (only dropped slivers change it).
  if (!v.ok) return partsResult(polys, inputArea, 'parts', v.errors[0]);
  if (Math.abs(areaM2 - inputArea) > Math.max(5000, inputArea * 0.003)) return partsResult(polys, inputArea, 'parts', 'area check failed');
  return { geometry, method: 'dissolve', reason: null, parts: outPolys.length, holes: holes.length - orphan, droppedSlivers: dropped, sharedEdges: shared, inputParts: polys.length, areaM2, inputAreaM2: inputArea };
}

// ---------- polygon index: point location and exact line clipping ----------
function segParam(x1, y1, x2, y2, x3, y3, x4, y4) {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (d === 0) return -1; // parallel or collinear: classified by the midpoint test
  const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  if (u < -1e-12 || u > 1 + 1e-12) return -1;
  return t;
}
function inRingXY(f, x, y) {
  let inside = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const xi = f[i], yi = f[i + 1], xj = f[j], yj = f[j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

class PolygonIndex {
  // features: [{ geometry }]; L: geo.makeLocal(lat0, lon0). The first feature containing a point wins, so
  // overlapping polygons never count the same metre twice.
  constructor(features, L, opts = {}) {
    this.L = L;
    this.C = opts.cell || 250;
    this.polys = [];
    this.bb = [];
    this.edgeGrid = new Map();
    this.featGrid = new Map();
    const ex = [];
    features.forEach((f, fi) => {
      const polys = aoi.polygonsOf(f.geometry).map(poly => poly.map(ring => {
        const r = aoi.closeRing(ring);
        const a = new Float64Array(r.length * 2);
        r.forEach((p, i) => { const q = L.fwd(p[1], p[0]); a[2 * i] = q[0]; a[2 * i + 1] = q[1]; });
        return a;
      }));
      let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
      for (const poly of polys) for (const a of poly) {
        for (let i = 0; i < a.length; i += 2) { if (a[i] < minx) minx = a[i]; if (a[i] > maxx) maxx = a[i]; if (a[i + 1] < miny) miny = a[i + 1]; if (a[i + 1] > maxy) maxy = a[i + 1]; }
        for (let i = 0; i + 3 < a.length; i += 2) ex.push(a[i], a[i + 1], a[i + 2], a[i + 3]);
      }
      this.polys.push(polys);
      this.bb.push([minx, miny, maxx, maxy]);
      if (minx === Infinity) return;
      for (let gx = Math.floor(minx / this.C); gx <= Math.floor(maxx / this.C); gx++)
        for (let gy = Math.floor(miny / this.C); gy <= Math.floor(maxy / this.C); gy++) {
          const k = gx * 1048576 + gy;
          let l = this.featGrid.get(k); if (!l) this.featGrid.set(k, l = []); l.push(fi);
        }
    });
    this.edges = Float64Array.from(ex);
    for (let e = 0; e < this.edges.length; e += 4) {
      const x1 = this.edges[e], y1 = this.edges[e + 1], x2 = this.edges[e + 2], y2 = this.edges[e + 3];
      for (let gx = Math.floor(Math.min(x1, x2) / this.C); gx <= Math.floor(Math.max(x1, x2) / this.C); gx++)
        for (let gy = Math.floor(Math.min(y1, y2) / this.C); gy <= Math.floor(Math.max(y1, y2) / this.C); gy++) {
          const k = gx * 1048576 + gy;
          let l = this.edgeGrid.get(k); if (!l) this.edgeGrid.set(k, l = []); l.push(e);
        }
    }
  }
  get size() { return this.polys.length; }
  containsXY(fi, x, y) {
    const b = this.bb[fi];
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false;
    for (const poly of this.polys[fi]) {
      if (!inRingXY(poly[0], x, y)) continue;
      let hole = false;
      for (let k = 1; k < poly.length; k++) if (inRingXY(poly[k], x, y)) { hole = true; break; }
      if (!hole) return true;
    }
    return false;
  }
  locateXY(x, y) {
    const l = this.featGrid.get(Math.floor(x / this.C) * 1048576 + Math.floor(y / this.C));
    if (!l) return -1;
    for (const fi of l) if (this.containsXY(fi, x, y)) return fi;
    return -1;
  }
  locate(lon, lat) { const q = this.L.fwd(lat, lon); return this.locateXY(q[0], q[1]); }
  // xy: polyline in local metres ([[x, y], ...]). Returns { total, runs: [{ fi, from, to }] } with chainages in
  // metres; runs cover [0, total] without gaps (fi = -1 outside every polygon).
  clipXY(xy) {
    const runs = [];
    let ch = 0;
    const ts = [];
    for (let k = 0; k < xy.length - 1; k++) {
      const x1 = xy[k][0], y1 = xy[k][1], x2 = xy[k + 1][0], y2 = xy[k + 1][1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (!(len > 0)) continue;
      ts.length = 0; ts.push(0, 1);
      const seen = new Set();
      for (let gx = Math.floor(Math.min(x1, x2) / this.C); gx <= Math.floor(Math.max(x1, x2) / this.C); gx++)
        for (let gy = Math.floor(Math.min(y1, y2) / this.C); gy <= Math.floor(Math.max(y1, y2) / this.C); gy++) {
          const l = this.edgeGrid.get(gx * 1048576 + gy);
          if (!l) continue;
          for (const e of l) {
            if (seen.has(e)) continue;
            seen.add(e);
            const E = this.edges;
            const t = segParam(x1, y1, x2, y2, E[e], E[e + 1], E[e + 2], E[e + 3]);
            if (t > 1e-12 && t < 1 - 1e-12) ts.push(t);
          }
        }
      ts.sort((a, b) => a - b);
      for (let i = 0; i < ts.length - 1; i++) {
        const ta = ts[i], tb = ts[i + 1];
        if ((tb - ta) * len < 1e-6) continue;
        const tm = (ta + tb) / 2;
        const fi = this.locateXY(x1 + (x2 - x1) * tm, y1 + (y2 - y1) * tm);
        const from = ch + ta * len, to = ch + tb * len;
        const last = runs[runs.length - 1];
        if (last && last.fi === fi && Math.abs(last.to - from) < 1e-6) last.to = to; else runs.push({ fi, from, to });
      }
      ch += len;
    }
    return { total: ch, runs };
  }
  // Same for a [lon, lat] polyline.
  clip(coords) { return this.clipXY(coords.map(p => this.L.fwd(p[1], p[0]))); }
}

module.exports = { dissolve, PolygonIndex, planarSigned, vkey };
