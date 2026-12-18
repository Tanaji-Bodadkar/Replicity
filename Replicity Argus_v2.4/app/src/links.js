'use strict';
// Links: road sections between real junctions, derived from the OSM network (context/network.json).
//
// A link ends where three or more road ends meet (a junction), at a dead end, and where the road's attributes
// change (class, name, ref, one-way, bridge / tunnel / layer, roundabout, lanes, speed limit). OSM ways that
// continue each other with the same attributes are merged into one link.
//
// Junctions come from shared OSM node IDs (network v2): a flyover that crosses a road without a shared node
// never creates a junction. Version 1 networks (no node IDs) fall back to shared coordinates; there two ways that
// only touch at interior points on different levels (bridge / tunnel / layer) are not joined.
//
// Link IDs (LK000001…) are stable: links/registry.json maps each link's topology signature (OSM way IDs and end
// nodes) to its ID. A refreshed network keeps the ID of every unchanged link; changed links get new IDs and a
// crosswalk records which new links cover each retired one (share of its length).
//
// Every way is also cut into elementary intervals (one link × one ward × inside / outside the study area) in the
// same chainage as the observation bins of context.js, so lengths are attributed exactly once.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const geo = require('./geo');
const aoi = require('./aoi');
const { PolygonIndex } = require('./geomops');
const osm = require('./osm');

const ALGO = 2; // bump when the derivation rules change (links are rebuilt; IDs are kept through the registry)
const BIN = 20; // metres per observation bin (= context.BIN)
const AMB_DIST = 10; // another road this close and parallel makes the traffic colour ambiguous
const AMB_COS = 0.85; // |cos| of the angle between the two roads (about 32 degrees)
const AMB_JOIN = 30; // ... unless the two roads meet within this distance (merges, slip roads)

const levelOf = r => (r.bridge ? 'b' : r.tunnel ? 't' : '') + (r.layer || 0);
const attrKey = r => [r.hw, r.name || '', r.ref || '', r.oneway ? 1 : 0, levelOf(r), r.roundabout ? 1 : 0, r.lanes || '', r.maxspeed || ''].join('|');
const ck = g => g[0].toFixed(6) + ',' + g[1].toFixed(6);
const fmtId = n => 'LK' + String(n).padStart(6, '0');

// Node key of every vertex: the OSM node ID (v2) or a coordinate key with the level guard (v1).
function vertexKeys(roads) {
  const coordNode = new Map();
  let withNodes = 0;
  for (const r of roads) if (Array.isArray(r.nodes) && r.nodes.length === r.geom.length) { withNodes++; r.geom.forEach((g, i) => coordNode.set(ck(g), r.nodes[i])); }
  const mode = withNodes === roads.length ? 'osm-nodes' : withNodes ? 'mixed' : 'coordinates';
  const keys = roads.map(() => null);
  // Coordinate keys: occurrences at one coordinate are joined when one of them is a way end; interior points
  // are joined only with interior points on the same level.
  const groups = new Map();
  roads.forEach((r, wi) => {
    if (Array.isArray(r.nodes) && r.nodes.length === r.geom.length) { keys[wi] = r.nodes.map(String); return; }
    keys[wi] = new Array(r.geom.length);
    r.geom.forEach((g, i) => {
      const c = ck(g);
      if (coordNode.has(c)) { keys[wi][i] = String(coordNode.get(c)); return; }
      let l = groups.get(c); if (!l) groups.set(c, l = []);
      l.push([wi, i, i === 0 || i === r.geom.length - 1]);
    });
  });
  for (const [c, l] of groups) {
    const anyEnd = l.some(o => o[2]);
    for (const [wi, i] of l) keys[wi][i] = anyEnd ? 'c' + c : 'c' + c + '@' + levelOf(roads[wi]);
  }
  return { keys, mode };
}

// Land use at a point (smallest polygon containing it), from the network's land-use polygons.
function landUseIndex(net, L) {
  const polys = (net.landuse || []).map(p => {
    const rings = p.rings.map(ring => ring.map(g => L.fwd(g[0], g[1])));
    let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12;
    for (const ring of rings) for (const [x, y] of ring) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { cls: p.cls, area: p.area, rings, bb: [x0, y0, x1, y1] };
  });
  const C = 300, grid = new Map();
  polys.forEach((p, i) => {
    for (let gx = Math.floor(p.bb[0] / C); gx <= Math.floor(p.bb[2] / C); gx++)
      for (let gy = Math.floor(p.bb[1] / C); gy <= Math.floor(p.bb[3] / C); gy++) { const k = gx * 1048576 + gy; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(i); }
  });
  const inRing = (ring, x, y) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  return (x, y) => {
    const a = grid.get(Math.floor(x / C) * 1048576 + Math.floor(y / C));
    if (!a) return null;
    let best = null;
    for (const i of a) {
      const p = polys[i];
      if (x < p.bb[0] || x > p.bb[2] || y < p.bb[1] || y > p.bb[3] || (best && p.area >= best.area)) continue;
      if (p.rings.some(r => inRing(r, x, y))) best = p;
    }
    return best ? best.cls : null;
  };
}

// opts: { project (bbox, studyArea), wards: [{ id, properties, geometry }] | null }
function derive(net, opts = {}) {
  const t0 = Date.now();
  const project = opts.project || {};
  const b = project.bbox || net.bbox;
  const L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2);
  const roads = net.roads;
  const { keys, mode } = vertexKeys(roads);

  // Way geometry in local metres and chainage (same projection and maths as context.js).
  const W = roads.map(r => {
    const xy = r.geom.map(g => L.fwd(g[0], g[1]));
    const chain = [0];
    for (let k = 0; k < xy.length - 1; k++) chain.push(chain[k] + Math.hypot(xy[k + 1][0] - xy[k][0], xy[k + 1][1] - xy[k][1]));
    return { xy, chain, len: chain[chain.length - 1] };
  });

  // Arms at each node: a way end counts 1, a way passing through counts 2.
  const arms = new Map();
  roads.forEach((r, wi) => keys[wi].forEach((k, i) => arms.set(k, (arms.get(k) || 0) + (i === 0 || i === r.geom.length - 1 ? 1 : 2))));

  // Segments: ways cut at junction nodes (three or more arms).
  const segs = [];
  roads.forEach((r, wi) => {
    const n = r.geom.length;
    if (n < 2) return;
    let s = 0;
    for (let i = 1; i < n; i++) {
      if (i === n - 1 || arms.get(keys[wi][i]) >= 3) {
        if (W[wi].chain[i] - W[wi].chain[s] > 0 || i === n - 1) segs.push({ w: wi, i0: s, i1: i, a: W[wi].chain[s], b: W[wi].chain[i], k0: keys[wi][s], k1: keys[wi][i] });
        s = i;
      }
    }
  });
  const attrs = roads.map(attrKey);
  const ends = new Map();
  const push = (k, v) => { let l = ends.get(k); if (!l) ends.set(k, l = []); l.push(v); };
  segs.forEach((s, si) => { push(s.k0, [si, 0]); push(s.k1, [si, 1]); });
  // Two segment ends continue each other: exactly two ends meet, same attributes, compatible one-way direction.
  const mergeAt = k => {
    const l = ends.get(k);
    if (!l || l.length !== 2 || arms.get(k) !== 2) return false;
    const [[s1, e1], [s2, e2]] = l;
    if (s1 === s2) return false;
    const w1 = segs[s1].w, w2 = segs[s2].w;
    if (attrs[w1] !== attrs[w2]) return false;
    if (roads[w1].oneway && e1 === e2) return false;
    return true;
  };
  const other = (k, si, e) => { const l = ends.get(k); return l[0][0] === si && l[0][1] === e ? l[1] : l[0]; };

  const used = new Uint8Array(segs.length);
  const segLink = new Int32Array(segs.length).fill(-1);
  const links = [];
  for (let s0 = 0; s0 < segs.length; s0++) {
    if (used[s0]) continue;
    // Walk back to the head of the chain (stops on a cycle).
    let si = s0, fwd = true;
    const guard = new Set([s0]);
    for (;;) {
      const entry = fwd ? segs[si].k0 : segs[si].k1;
      if (!mergeAt(entry)) break;
      const [sj, ej] = other(entry, si, fwd ? 0 : 1);
      if (guard.has(sj) || used[sj]) break;
      si = sj; fwd = ej === 1; guard.add(sj);
    }
    const pieces = [];
    let cur = si, cf = fwd;
    for (;;) {
      used[cur] = 1;
      pieces.push({ s: cur, rev: !cf });
      const exit = cf ? segs[cur].k1 : segs[cur].k0;
      if (!mergeAt(exit)) break;
      const [sj, ej] = other(exit, cur, cf ? 1 : 0);
      if (used[sj]) break;
      cur = sj; cf = ej === 0;
    }
    const li = links.length;
    pieces.forEach(p => { segLink[p.s] = li; });
    links.push(buildLink(pieces));
  }
  function buildLink(pieces) {
    const geom = [];
    let length = 0;
    const ps = pieces.map(({ s, rev }) => {
      const g = segs[s], r = roads[g.w];
      const pts = r.geom.slice(g.i0, g.i1 + 1);
      if (rev) pts.reverse();
      if (geom.length) pts.shift();
      for (const p of pts) geom.push(p);
      length += g.b - g.a;
      return { w: g.w, wid: r.id, a: +g.a.toFixed(2), b: +g.b.toFixed(2), rev: rev || undefined, sig: `${r.id}:${g.k0}>${g.k1}` };
    });
    const first = segs[pieces[0].s], last = segs[pieces[pieces.length - 1].s];
    const from = pieces[0].rev ? first.k1 : first.k0;
    const to = pieces[pieces.length - 1].rev ? last.k0 : last.k1;
    const r = roads[first.w];
    return {
      id: null, sig: ps.map(p => p.sig).sort().join('|'),
      name: r.name || '', ref: r.ref || '', hw: r.hw, rank: r.rank, oneway: !!r.oneway, dir: r.oneway ? 'forward' : 'both',
      bridge: !!r.bridge, tunnel: !!r.tunnel, layer: r.layer || 0, roundabout: !!r.roundabout, lanes: r.lanes || null, maxspeed: r.maxspeed || null,
      length: +length.toFixed(2), from, to, geom, ways: [...new Set(ps.map(p => p.wid))],
      pieces: ps.map(p => ({ w: p.w, wid: p.wid, a: p.a, b: p.b, rev: p.rev })),
    };
  }

  // Junction names for the ends (nearest network junction within 40 m).
  const jIdx = new Map();
  const JC = 60;
  for (const j of net.junctions || []) {
    const [x, y] = L.fwd(j.lat, j.lon);
    const k = Math.floor(x / JC) * 1048576 + Math.floor(y / JC);
    let a = jIdx.get(k); if (!a) jIdx.set(k, a = []); a.push({ j, x, y });
  }
  const nearJunction = (lat, lon) => {
    const [x, y] = L.fwd(lat, lon);
    let best = null, bd = 40;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const o of jIdx.get((Math.floor(x / JC) + dx) * 1048576 + Math.floor(y / JC) + dy) || []) {
        const d = Math.hypot(o.x - x, o.y - y);
        if (d < bd) { bd = d; best = o.j; }
      }
    }
    return best;
  };

  // Static matching ambiguity: bins where another, unconnected road runs parallel within AMB_DIST.
  const SC = 30;
  const segGrid = new Map();
  W.forEach((w, wi) => {
    for (let k = 0; k < w.xy.length - 1; k++) {
      const [x1, y1] = w.xy[k], [x2, y2] = w.xy[k + 1];
      for (let gx = Math.floor((Math.min(x1, x2) - AMB_DIST) / SC); gx <= Math.floor((Math.max(x1, x2) + AMB_DIST) / SC); gx++)
        for (let gy = Math.floor((Math.min(y1, y2) - AMB_DIST) / SC); gy <= Math.floor((Math.max(y1, y2) + AMB_DIST) / SC); gy++) {
          const key = gx * 1048576 + gy; let a = segGrid.get(key); if (!a) segGrid.set(key, a = []); a.push(wi, k);
        }
    }
  });
  // Nodes shared by two ways (where they meet).
  const nodeWays = new Map();
  roads.forEach((r, wi) => keys[wi].forEach((k, i) => { let s = nodeWays.get(k); if (!s) nodeWays.set(k, s = []); s.push(wi, i); }));
  const meet = new Map(); // "w1,w2" -> [[x, y], ...]
  for (const l of nodeWays.values()) {
    if (l.length < 4) continue;
    for (let p = 0; p < l.length; p += 2) for (let q = p + 2; q < l.length; q += 2) {
      if (l[p] === l[q]) continue;
      const a = Math.min(l[p], l[q]), c = Math.max(l[p], l[q]);
      const k = a + ',' + c;
      let m = meet.get(k); if (!m) meet.set(k, m = []);
      m.push(W[l[p]].xy[l[p + 1]]);
    }
  }
  const ambBins = W.map(w => new Uint8Array(Math.ceil(w.len / BIN) + 1));
  W.forEach((w, wi) => {
    const nb = Math.ceil(w.len / BIN);
    let k = 0;
    for (let bi = 0; bi < nb; bi++) {
      const c = Math.min(w.len, (bi + 0.5) * BIN);
      while (k < w.xy.length - 2 && w.chain[k + 1] < c) k++;
      const sl = w.chain[k + 1] - w.chain[k] || 1;
      const t = (c - w.chain[k]) / sl;
      const [x1, y1] = w.xy[k], [x2, y2] = w.xy[k + 1];
      const px = x1 + (x2 - x1) * t, py = y1 + (y2 - y1) * t;
      const ux = (x2 - x1) / sl, uy = (y2 - y1) / sl;
      const cell = segGrid.get(Math.floor(px / SC) * 1048576 + Math.floor(py / SC));
      if (!cell) continue;
      for (let q = 0; q < cell.length; q += 2) {
        const wj = cell[q];
        if (wj === wi) continue;
        const o = W[wj], kk = cell[q + 1];
        const [ax, ay] = o.xy[kk], [bx, by] = o.xy[kk + 1];
        const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
        if (!l2) continue;
        let tt = ((px - ax) * vx + (py - ay) * vy) / l2; tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
        const d = Math.hypot(px - (ax + vx * tt), py - (ay + vy * tt));
        if (d > AMB_DIST) continue;
        const cos = Math.abs((ux * vx + uy * vy) / Math.sqrt(l2));
        if (cos < AMB_COS && levelOf(roads[wi]) === levelOf(roads[wj])) continue;
        const m = meet.get(Math.min(wi, wj) + ',' + Math.max(wi, wj));
        if (m && m.some(([mx, my]) => Math.hypot(mx - px, my - py) < AMB_JOIN)) continue;
        ambBins[wi][bi] = 1;
        break;
      }
    }
  });

  // Wards and study area: elementary intervals per way.
  const wardFeats = (opts.wards || []).filter(f => f && f.geometry);
  const wIndex = wardFeats.length ? new PolygonIndex(wardFeats, L) : null;
  const sa = project.studyArea ? aoi.studyAreaOf(project) : null;
  const saIndex = sa && sa.geometry ? new PolygonIndex([{ geometry: sa.geometry }], L) : null;
  const segsByWay = W.map(() => []);
  segs.forEach((s, si) => segsByWay[s.w].push([s, si]));
  const ways = W.map((w, wi) => {
    const cuts = new Set([0, w.len]);
    const lk = segsByWay[wi];
    for (const [s] of lk) { cuts.add(s.a); cuts.add(s.b); }
    const wr = wIndex ? wIndex.clipXY(w.xy).runs : [];
    const sr = saIndex ? saIndex.clipXY(w.xy).runs : [];
    for (const r of wr) { cuts.add(r.from); cuts.add(r.to); }
    for (const r of sr) { cuts.add(r.from); cuts.add(r.to); }
    const cs = [...cuts].filter(c => c >= 0 && c <= w.len).sort((a, c) => a - c);
    const iv = [];
    const at = (runs, m, dflt) => { for (const r of runs) if (m >= r.from && m < r.to) return r.fi; return dflt; };
    for (let i = 0; i < cs.length - 1; i++) {
      const a = cs[i], c = cs[i + 1];
      if (c - a < 1e-6) continue;
      const m = (a + c) / 2;
      const seg = lk.find(([s]) => m >= s.a && m <= s.b);
      const li = seg ? segLink[seg[1]] : -1;
      const ward = wIndex ? at(wr, m, -1) : -1;
      const inSa = saIndex ? (at(sr, m, -1) === 0 ? 1 : 0) : 1;
      const last = iv[iv.length - 1];
      if (last && last[2] === li && last[3] === ward && last[4] === inSa && Math.abs(last[1] - a) < 1e-6) last[1] = c;
      else iv.push([a, c, li, ward, inSa]);
    }
    return { wid: roads[wi].id, len: +w.len.toFixed(2), iv: iv.map(v => [+v[0].toFixed(2), +v[1].toFixed(2), v[2], v[3], v[4]]) };
  });

  // Per-link ward lengths, study-area length, ambiguity, land use at the middle, end junctions.
  const lu = net.landuse && net.landuse.length ? landUseIndex(net, L) : null;
  const wardLen = links.map(() => new Map());
  const inArea = new Float64Array(links.length);
  const ambLen = new Float64Array(links.length);
  ways.forEach((w, wi) => {
    const amb = ambBins[wi];
    for (const [a, c, li, ward, inSa] of w.iv) {
      if (li < 0) continue;
      const m = wardLen[li];
      m.set(ward, (m.get(ward) || 0) + (c - a));
      if (inSa) inArea[li] += c - a;
      for (let bi = Math.floor(a / BIN); bi * BIN < c && bi < amb.length; bi++) if (amb[bi]) ambLen[li] += Math.min(c, (bi + 1) * BIN) - Math.max(a, bi * BIN);
    }
  });
  links.forEach((l, li) => {
    l.wards = [...wardLen[li].entries()].filter(([k, v]) => k >= 0 && v >= 0.5).map(([k, v]) => [wardFeats[k].id, +v.toFixed(1)]).sort((x, y) => y[1] - x[1]);
    l.ward = l.wards.length ? l.wards[0][0] : null;
    l.inArea = +inArea[li].toFixed(1);
    l.amb = l.length ? +Math.min(1, ambLen[li] / l.length).toFixed(3) : 0;
    l.match = l.amb < 0.1 ? 'high' : l.amb < 0.4 ? 'medium' : 'low';
    const mid = midPoint(l.geom, L);
    l.mid = mid;
    l.landuse = lu ? lu(...L.fwd(mid[0], mid[1])) || 'unmapped' : null;
    const jf = nearJunction(l.geom[0][0], l.geom[0][1]), jt = nearJunction(l.geom[l.geom.length - 1][0], l.geom[l.geom.length - 1][1]);
    l.fromJunction = jf ? { id: jf.id, label: jf.label } : null;
    l.toJunction = jt ? { id: jt.id, label: jt.label } : null;
    l.functional = osm.functional(l.hw);
  });

  // Ward road lengths by functional class (inside the study area or not).
  const wardStats = wardFeats.map(f => ({ ward_id: f.id, name: (f.properties && f.properties.name) || f.id, roadM: 0, inAreaM: 0, byClass: {} }));
  ways.forEach((w, wi) => {
    const fc = osm.functional(roads[wi].hw);
    for (const [a, c, , ward, inSa] of w.iv) {
      if (ward < 0) continue;
      const s = wardStats[ward];
      s.roadM += c - a; if (inSa) s.inAreaM += c - a;
      s.byClass[fc] = (s.byClass[fc] || 0) + (c - a);
    }
  });
  for (const s of wardStats) { s.roadM = +s.roadM.toFixed(1); s.inAreaM = +s.inAreaM.toFixed(1); for (const k of Object.keys(s.byClass)) s.byClass[k] = +s.byClass[k].toFixed(1); }

  return {
    mode, ms: Date.now() - t0, links, ways, wards: wardStats,
    totals: { ways: roads.length, links: links.length, lengthKm: +(links.reduce((s, l) => s + l.length, 0) / 1000).toFixed(3), inAreaKm: +(links.reduce((s, l) => s + l.inArea, 0) / 1000).toFixed(3) },
  };
}

function midPoint(geom, L) {
  const xy = geom.map(g => L.fwd(g[0], g[1]));
  let tot = 0;
  for (let i = 1; i < xy.length; i++) tot += Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
  let h = tot / 2;
  for (let i = 1; i < xy.length; i++) {
    const d = Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
    if (h <= d && d > 0) { const t = h / d; const p = L.inv(xy[i - 1][0] + (xy[i][0] - xy[i - 1][0]) * t, xy[i - 1][1] + (xy[i][1] - xy[i - 1][1]) * t); return [+p.lat.toFixed(6), +p.lon.toFixed(6)]; }
    h -= d;
  }
  return geom[0];
}

// ---------- stable IDs ----------
// registry: { version: 1, next, generation, links: { sig: id }, retired: { id: { sig, until, name } },
//             generations: [{ g, net, at, created, retired, kept }], crosswalk: [{ g, from: id, to: [[id, share]] }] }
function assignIds(links, registry, ctx = {}) {
  const reg = registry && registry.version === 1 ? registry : { version: 1, next: 1, generation: 0, links: {}, retired: {}, generations: [], crosswalk: [] };
  const active = new Map(Object.entries(reg.links));
  const seen = new Set();
  let created = 0, kept = 0;
  const newOnes = [];
  for (const l of links) {
    const id = active.get(l.sig);
    if (id) { l.id = id; kept++; } else { l.id = fmtId(reg.next++); created++; newOnes.push(l); }
    seen.add(l.sig);
  }
  const retiredNow = [];
  for (const [sig, id] of active) if (!seen.has(sig)) retiredNow.push({ sig, id });
  if (created || retiredNow.length || !reg.generations.length) {
    reg.generation++;
    const g = reg.generation;
    for (const r of retiredNow) { reg.retired[r.id] = { sig: r.sig, until: g }; delete reg.links[r.sig]; }
    for (const l of newOnes) reg.links[l.sig] = l.id;
    // Crosswalk: which new links cover each retired link (needs the retired geometry from the previous links file).
    if (retiredNow.length && ctx.previous) {
      const prev = new Map(ctx.previous.map(l => [l.id, l]));
      const cw = crosswalk(retiredNow.map(r => prev.get(r.id)).filter(Boolean), newOnes.length ? newOnes : links, ctx.L);
      for (const c of cw) { reg.crosswalk.push(Object.assign({ g }, c)); if (reg.retired[c.from]) reg.retired[c.from].name = c.name; }
    }
    reg.generations.push({ g, net: ctx.net || null, at: new Date().toISOString(), created, retired: retiredNow.length, kept });
    if (reg.generations.length > 200) reg.generations = reg.generations.slice(-200);
    if (reg.crosswalk.length > 20000) reg.crosswalk = reg.crosswalk.slice(-20000);
  }
  return { registry: reg, created, retired: retiredNow.length, kept };
}

// Share of each old link covered by new links: points every 10 m, matched to a new link within 8 m running the
// same way (|cos| >= 0.7).
// Length overlap between two sets of polylines (geometry [[lat, lon], …]). Every `step` metres along a source line,
// the nearest target segment within `tol` metres that runs roughly parallel (|cos| ≥ minCos) receives the sample.
// Returns, per source: { n: samples, hits: Map(targetIndex → samples), sign: Map(targetIndex → Σ cos) }; the sign
// tells whether the source runs with (> 0) or against (< 0) the target's drawing direction.
function overlap(srcLines, dstLines, L, o = {}) {
  const tol = o.tol || 8, step = o.step || 10, minCos = o.minCos || 0.7, C = Math.max(40, tol * 3), grid = new Map();
  const NX = dstLines.map(l => l.geom.map(g => L.fwd(g[0], g[1])));
  NX.forEach((xy, li) => {
    for (let k = 0; k < xy.length - 1; k++) {
      const [x1, y1] = xy[k], [x2, y2] = xy[k + 1];
      for (let gx = Math.floor((Math.min(x1, x2) - tol) / C); gx <= Math.floor((Math.max(x1, x2) + tol) / C); gx++)
        for (let gy = Math.floor((Math.min(y1, y2) - tol) / C); gy <= Math.floor((Math.max(y1, y2) + tol) / C); gy++) { const key = gx * 1048576 + gy; let a = grid.get(key); if (!a) grid.set(key, a = []); a.push(li, k); }
    }
  });
  return srcLines.map(sl => {
    const hits = new Map(), sign = new Map();
    let n = 0;
    for (const part of sl.parts || [sl.geom]) {
      const xy = part.map(g => L.fwd(g[0], g[1]));
      let carry = step / 2;
      for (let k = 0; k < xy.length - 1; k++) {
        const [x1, y1] = xy[k], [x2, y2] = xy[k + 1];
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (!len) continue;
        const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
        let s = carry;
        for (; s < len; s += step) {
          const px = x1 + ux * s, py = y1 + uy * s;
          n++;
          let best = -1, bd = tol, bc = 0;
          const cell = grid.get(Math.floor(px / C) * 1048576 + Math.floor(py / C)) || [];
          for (let q = 0; q < cell.length; q += 2) {
            const li = cell[q], kk = cell[q + 1];
            const [ax, ay] = NX[li][kk], [bx, by] = NX[li][kk + 1];
            const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
            if (!l2) continue;
            const cos = (ux * vx + uy * vy) / Math.sqrt(l2);
            if (Math.abs(cos) < minCos) continue;
            let t = ((px - ax) * vx + (py - ay) * vy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
            const d = Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
            if (d < bd) { bd = d; best = li; bc = cos; }
          }
          if (best >= 0) { hits.set(best, (hits.get(best) || 0) + 1); sign.set(best, (sign.get(best) || 0) + bc); }
        }
        carry = s - len;
      }
    }
    return { n, hits, sign };
  });
}
// Old link → new links sharing its course (within 8 m), with the share of the old link's length each covers.
function crosswalk(oldLinks, newLinks, L) {
  return overlap(oldLinks, newLinks, L, { tol: 8 }).map((r, i) => {
    const ol = oldLinks[i];
    const to = [...r.hits.entries()].map(([li, c]) => [newLinks[li].id, +(c / Math.max(1, r.n)).toFixed(3)]).filter(x => x[1] >= 0.05).sort((a, b) => b[1] - a[1]);
    return { from: ol.id, name: ol.name || ol.ref || '', to };
  });
}

// ---------- files ----------
// <project>/links/links.json.gz: { version, algo, stamp, generatedAt, mode, totals, wards, links, ways }
// <project>/links/registry.json: stable IDs (see assignIds)
function stampOf(net, project, wardsData) {
  const b = project.bbox || {};
  const sa = project.studyArea && project.studyArea.geometry ? aoi.hash(project.studyArea.geometry) : 'none';
  return [ALGO, net.fetched || '', [b.s, b.w, b.n, b.e].join(','), sa, wardsData && wardsData.meta ? wardsData.meta.hash || '' : 'none'].join('|');
}
function readGz(file) { try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString('utf8')); } catch { return null; } }
function writeAtomic(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
}

// Loads links for a project folder, rebuilding them when the network, bbox, study area, wards or rules changed.
// io: { pdir, project, net (optional, else read), wards ({ meta, features } or null) }. Returns the links data.
function ensure(io) {
  const ldir = path.join(io.pdir, 'links');
  const file = path.join(ldir, 'links.json.gz');
  const net = io.net || readNetwork(io.pdir);
  if (!net) return null;
  const stamp = stampOf(net, io.project, io.wards);
  const cur = readGz(file);
  if (cur && cur.stamp === stamp && cur.version === 1) return cur;
  const d = derive(net, { project: io.project, wards: io.wards ? io.wards.features : null });
  const regFile = path.join(ldir, 'registry.json');
  let reg = null;
  try { reg = JSON.parse(fs.readFileSync(regFile, 'utf8')); } catch { reg = null; }
  const b = io.project.bbox || net.bbox;
  const ids = assignIds(d.links, reg, { previous: cur && cur.links, net: net.fetched || null, L: geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2) });
  writeAtomic(regFile, JSON.stringify(ids.registry));
  const out = {
    version: 1, algo: ALGO, stamp, generatedAt: new Date().toISOString(), mode: d.mode, ms: d.ms, generation: ids.registry.generation,
    changes: { created: ids.created, retired: ids.retired, kept: ids.kept }, totals: d.totals, wards: d.wards,
    links: d.links.map(l => { const o = Object.assign({}, l); delete o.from; delete o.to; return o; }),
    ways: d.ways,
    junctions: (net.junctions || []).map(j => [j.id, j.label, j.lat, j.lon]),
  };
  writeAtomic(file, zlib.gzipSync(JSON.stringify(out)));
  return out;
}
function readNetwork(pdir) {
  try { return JSON.parse(fs.readFileSync(path.join(pdir, 'context', 'network.json'), 'utf8')); } catch { return null; }
}
function readRegistry(pdir) { try { return JSON.parse(fs.readFileSync(path.join(pdir, 'links', 'registry.json'), 'utf8')); } catch { return null; } }

module.exports = { derive, assignIds, crosswalk, overlap, ensure, stampOf, readRegistry, readGz, writeAtomic, vertexKeys, ALGO, BIN, fmtId };
