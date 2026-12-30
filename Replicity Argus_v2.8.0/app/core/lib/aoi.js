'use strict';
/* Study-area (area of interest) geometry, shared by the main process (require) and the renderer
   (<script src="core/lib/aoi.js">, global ArgusAoi).

   Conventions
   - Geometries are GeoJSON Polygon or MultiPolygon in WGS84 (EPSG:4326), positions [longitude, latitude].
   - Bounding boxes use the project's existing shape { s, w, n, e } (south, west, north, east, degrees).
   - Areas are computed on the WGS84 authalic sphere after mapping geodetic latitudes to authalic
     latitudes, which preserves ellipsoidal area; errors stay far below 0.1 % at city scale.
   - Lines between vertices are straight on the Web Mercator map the user draws on. Pixel masks are
     rasterised in the same Web Mercator pixel space as the captured tiles, so the mask matches what the
     user saw on screen exactly. Study areas that cross the antimeridian (±180°) are not supported. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusAoi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const D2R = Math.PI / 180;
  const WGS84_A = 6378137;
  const WGS84_F = 1 / 298.257223563;
  const E2 = WGS84_F * (2 - WGS84_F);
  const E = Math.sqrt(E2);
  const MEAN_R = 6371008.8; // IUGG mean radius, for lengths
  const MERC_MAX_LAT = 85.05112878;

  // ---------- authalic latitude (equal-area mapping of the ellipsoid onto a sphere) ----------
  function qOf(sinPhi) {
    return (1 - E2) * (sinPhi / (1 - E2 * sinPhi * sinPhi) - (1 / (2 * E)) * Math.log((1 - E * sinPhi) / (1 + E * sinPhi)));
  }
  const QP = qOf(1);
  const R_AUTHALIC = WGS84_A * Math.sqrt(QP / 2); // ≈ 6 371 007.18 m
  function sinAuthalic(latDeg) { return qOf(Math.sin(latDeg * D2R)) / QP; }

  // ---------- structure helpers ----------
  function polygonsOf(geom) {
    if (!geom) return [];
    if (geom.type === 'Polygon') return [geom.coordinates];
    if (geom.type === 'MultiPolygon') return geom.coordinates;
    return [];
  }
  function same(a, b) { return a[0] === b[0] && a[1] === b[1]; }
  function closeRing(ring) {
    if (!ring.length) return ring;
    return same(ring[0], ring[ring.length - 1]) ? ring : ring.concat([ring[0].slice()]);
  }
  function openRing(ring) {
    return ring.length > 1 && same(ring[0], ring[ring.length - 1]) ? ring.slice(0, -1) : ring.slice();
  }
  function round6(v) { return Math.round(v * 1e6) / 1e6; }
  function eachPosition(geom, fn) { for (const poly of polygonsOf(geom)) for (const ring of poly) for (const p of ring) fn(p); }
  function vertexCount(geom) { let n = 0; for (const poly of polygonsOf(geom)) for (const ring of poly) n += openRing(ring).length; return n; }

  // Planar signed area in lon/lat (positive = counter-clockwise), used for orientation only.
  function planarSigned(ring) {
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    return a / 2;
  }
  // RFC 7946 §3.1.6 right-hand rule: exterior rings counter-clockwise, holes clockwise.
  function orient(geom) {
    const fix = poly => poly.map((ring, i) => {
      const r = closeRing(ring.map(p => [round6(p[0]), round6(p[1])]));
      const ccw = planarSigned(r) > 0;
      return (i === 0) === ccw ? r : r.slice().reverse();
    });
    if (geom.type === 'Polygon') return { type: 'Polygon', coordinates: fix(geom.coordinates) };
    return { type: 'MultiPolygon', coordinates: geom.coordinates.map(fix) };
  }

  // ---------- measurement ----------
  // Ring area on the authalic sphere (Chamberlain & Duquette form of the spherical-excess sum).
  // Σ (λᵢ₊₁ − λᵢ₋₁) · sin βᵢ over the corners: twice the area of the outline on a sphere of radius 1.
  function ringSum(ring) {
    const r = openRing(ring);
    const n = r.length;
    if (n < 3) return 0;
    let total = 0;
    for (let i = 0; i < n; i++) {
      const lower = r[i], middle = r[(i + 1) % n], upper = r[(i + 2) % n];
      total += (upper[0] - lower[0]) * D2R * sinAuthalic(middle[1]);
    }
    return total;
  }
  function ringArea(ring) { return Math.abs(ringSum(ring) * R_AUTHALIC * R_AUTHALIC / 2); }
  function area(geom) {
    let a = 0;
    for (const poly of polygonsOf(geom)) poly.forEach((ring, i) => { a += i === 0 ? ringArea(ring) : -ringArea(ring); });
    return Math.max(0, a);
  }
  function haversine(a, b) {
    const dLat = (b[1] - a[1]) * D2R, dLon = (b[0] - a[0]) * D2R;
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.sin(dLon / 2) ** 2;
    return 2 * MEAN_R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function lineLength(coords) { let m = 0; for (let i = 1; i < coords.length; i++) m += haversine(coords[i - 1], coords[i]); return m; }
  function perimeter(geom) { let m = 0; for (const poly of polygonsOf(geom)) for (const ring of poly) m += lineLength(closeRing(ring)); return m; }
  function bbox(geom) {
    let s = 90, w = 180, n = -90, e = -180;
    eachPosition(geom, p => { if (p[1] < s) s = p[1]; if (p[1] > n) n = p[1]; if (p[0] < w) w = p[0]; if (p[0] > e) e = p[0]; });
    return { s, w, n, e };
  }
  // Area-weighted centroid of the exterior rings (planar in lon/lat: adequate at city scale).
  function centroid(geom) {
    let ax = 0, ay = 0, at = 0;
    for (const poly of polygonsOf(geom)) {
      const r = closeRing(poly[0]);
      let a = 0, cx = 0, cy = 0;
      for (let i = 0; i < r.length - 1; i++) {
        const f = r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
        a += f; cx += (r[i][0] + r[i + 1][0]) * f; cy += (r[i][1] + r[i + 1][1]) * f;
      }
      if (Math.abs(a) < 1e-15) continue;
      const sg = a < 0 ? -1 : 1; // normalise ring orientation so polygons never cancel each other
      ax += sg * cx / 3; ay += sg * cy / 3; at += sg * a;
    }
    if (!at) { const b = bbox(geom); return { lat: (b.s + b.n) / 2, lon: (b.w + b.e) / 2 }; }
    return { lon: ax / at, lat: ay / at };
  }

  // ---------- point and line tests ----------
  function inRing(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function contains(geom, lon, lat) {
    for (const poly of polygonsOf(geom)) {
      if (!inRing(poly[0], lon, lat)) continue;
      let hole = false;
      for (let k = 1; k < poly.length; k++) if (inRing(poly[k], lon, lat)) { hole = true; break; }
      if (!hole) return true;
    }
    return false;
  }
  // Prepared geometry: bbox pre-check for many point tests.
  function prepare(geom) {
    const b = bbox(geom);
    return { geom, bbox: b, contains: (lon, lat) => lon >= b.w && lon <= b.e && lat >= b.s && lat <= b.n && contains(geom, lon, lat) };
  }
  // Length of a polyline ([lon, lat] positions) inside the geometry, by sampling every stepM metres.
  function lengthInside(coords, prepared, stepM = 10) {
    let total = 0, inside = 0;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1], b = coords[i];
      const len = haversine(a, b);
      total += len;
      if (!len) continue;
      const n = Math.max(1, Math.ceil(len / stepM));
      let hit = 0;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        if (prepared.contains(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) hit++;
      }
      inside += len * hit / n;
    }
    return { total, inside };
  }

  // Parts of a polyline inside the geometry (positions densified every stepM metres; boundary error
  // at most stepM / 2). Returns an array of [lon, lat] lines, each with at least two positions.
  function clipLine(coords, prepared, stepM = 10) {
    const out = [];
    let cur = null;
    const visit = (p, inside) => {
      if (inside) { if (!cur) { cur = []; out.push(cur); } cur.push(p); } else cur = null;
    };
    for (let i = 0; i < coords.length; i++) {
      const a = coords[i];
      if (i === 0) { visit([a[0], a[1]], prepared.contains(a[0], a[1])); continue; }
      const b0 = coords[i - 1];
      const n = Math.max(1, Math.ceil(haversine(b0, a) / stepM));
      for (let k = 1; k <= n; k++) {
        const t = k / n, p = [b0[0] + (a[0] - b0[0]) * t, b0[1] + (a[1] - b0[1]) * t];
        visit(p, prepared.contains(p[0], p[1]));
      }
    }
    // Keep only the original vertices plus run end points, so clipped lines are not over-dense.
    return out.filter(l => l.length >= 2).map(l => l.length <= 2 ? l : [l[0], ...l.slice(1, -1).filter(p => coords.some(q => Math.abs(q[0] - p[0]) < 1e-9 && Math.abs(q[1] - p[1]) < 1e-9)), l[l.length - 1]]);
  }

  // ---------- construction and validation ----------
  function fromBbox(b) {
    return { type: 'Polygon', coordinates: [[[b.w, b.s], [b.e, b.s], [b.e, b.n], [b.w, b.n], [b.w, b.s]]] };
  }
  function isRectangle(geom) {
    if (!geom || geom.type !== 'Polygon' || geom.coordinates.length !== 1) return false;
    const r = openRing(geom.coordinates[0]);
    if (r.length !== 4) return false;
    const xs = new Set(r.map(p => p[0])), ys = new Set(r.map(p => p[1]));
    return xs.size === 2 && ys.size === 2;
  }
  function segIntersect(p1, p2, p3, p4) {
    const d = (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
    if (d === 0) return false;
    const t = ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) / d;
    const u = ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) / d;
    return t > 1e-12 && t < 1 - 1e-12 && u > 1e-12 && u < 1 - 1e-12;
  }
  // Number of crossing edge pairs in one ring (O(n²); checked up to 1500 vertices).
  function selfIntersections(ring) {
    const r = openRing(ring);
    const n = r.length;
    if (n > 1500) return -1;
    let count = 0;
    for (let i = 0; i < n; i++) {
      const a1 = r[i], a2 = r[(i + 1) % n];
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue; // adjacent through the closing edge
        if (segIntersect(a1, a2, r[j], r[(j + 1) % n])) count++;
      }
    }
    return count;
  }
  function validate(geom, opts = {}) {
    const errors = [], warnings = [];
    if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) { errors.push('The boundary must be a polygon.'); return { ok: false, errors, warnings }; }
    const polys = polygonsOf(geom);
    if (!polys.length) errors.push('The boundary has no polygon.');
    let bad = false;
    eachPosition(geom, p => { if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) bad = true; });
    if (bad) { errors.push('The boundary has invalid coordinates.'); return { ok: false, errors, warnings }; }
    polys.forEach((poly, pi) => poly.forEach((ring, ri) => {
      if (openRing(ring).length < 3) errors.push(`Ring ${ri + 1} of polygon ${pi + 1} needs at least 3 corners.`);
      else {
        const x = selfIntersections(ring);
        if (x > 0) errors.push(`The boundary crosses itself (${x} crossing${x === 1 ? '' : 's'}). Move the corners so that edges do not cross.`);
        else if (x < 0) warnings.push('The boundary has many corners; self-crossing was not checked.');
      }
    }));
    const b = bbox(geom);
    if (b.n > MERC_MAX_LAT || b.s < -MERC_MAX_LAT) errors.push('The boundary reaches beyond ±85° latitude, outside the web map.');
    if (b.w < -180 || b.e > 180) errors.push('Longitudes must be between −180° and 180°.');
    if (b.e - b.w > 180) errors.push('Study areas that span more than 180° of longitude or cross the antimeridian are not supported.');
    const a = area(geom);
    if (!errors.length && a < (opts.minArea || 10000)) errors.push('The area is too small (under 0.01 km²).');
    if (a > (opts.warnArea || 2500e6)) warnings.push(`Very large area (${Math.round(a / 1e6).toLocaleString('en-IN')} km²): captures will be slow and use many map tiles.`);
    return { ok: !errors.length, errors, warnings };
  }

  // ---------- simplification (Douglas-Peucker in local metres) ----------
  function simplifyRing(ring, tolM) {
    const r = openRing(ring);
    if (r.length <= 4) return closeRing(r);
    const lat0 = r.reduce((s, p) => s + p[1], 0) / r.length;
    const kx = Math.cos(lat0 * D2R) * 111320, ky = 110540;
    const pts = r.concat([r[0]]).map(p => [p[0] * kx, p[1] * ky]);
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i0, i1] = stack.pop();
      let best = -1, bd = tolM;
      const [x1, y1] = pts[i0], [x2, y2] = pts[i1];
      const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
      for (let i = i0 + 1; i < i1; i++) {
        let t = L2 ? ((pts[i][0] - x1) * dx + (pts[i][1] - y1) * dy) / L2 : 0;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(pts[i][0] - (x1 + t * dx), pts[i][1] - (y1 + t * dy));
        if (d > bd) { bd = d; best = i; }
      }
      if (best > 0) { keep[best] = 1; stack.push([i0, best], [best, i1]); }
    }
    let out = r.concat([r[0]]).filter((_, i) => keep[i]);
    if (out.length < 4) out = closeRing(r.slice(0, 3));
    return out;
  }
  function simplify(geom, tolM) {
    const f = poly => poly.map(ring => simplifyRing(ring, tolM)).filter(r => r.length >= 4);
    if (geom.type === 'Polygon') return { type: 'Polygon', coordinates: f(geom.coordinates) };
    return { type: 'MultiPolygon', coordinates: geom.coordinates.map(f).filter(p => p.length) };
  }
  // Smallest tolerance that brings the vertex count to at most maxVertices.
  function simplifyTo(geom, maxVertices) {
    if (vertexCount(geom) <= maxVertices) return { geom, tolM: 0 };
    let lo = 0.1, hi = 2000, best = simplify(geom, hi);
    for (let k = 0; k < 22; k++) {
      const mid = Math.sqrt(lo * hi);
      const s = simplify(geom, mid);
      if (vertexCount(s) <= maxVertices) { hi = mid; best = s; } else lo = mid;
    }
    return { geom: best, tolM: Math.round(hi * 10) / 10 };
  }

  // ---------- raster masks in Web Mercator pixel space ----------
  // Spans of pixel centres inside the geometry for an image whose pixel (px, py) maps to lon/lat through
  // toPx(lon, lat) -> [x, y]. Non-zero winding rule over every ring of every polygon: holes (oriented against
  // their exterior, as orient() guarantees) are cut out, and overlapping parts of a multipolygon are a union —
  // the same answer contains() gives (v0.2 used even-odd, which dropped the overlap of overlapping parts).
  // Returns { width, height, rowStart: Int32Array(height + 1), spans: Int32Array } where row y has spans
  // spans[rowStart[y] .. rowStart[y + 1]) as [x0, x1) pairs.
  function rasterSpans(geom, width, height, toPx) {
    const edges = [];
    for (const poly of polygonsOf(geom)) for (const ring of poly) {
      const r = closeRing(ring).map(p => toPx(p[0], p[1]));
      for (let i = 0; i < r.length - 1; i++) {
        const [x1, y1] = r[i], [x2, y2] = r[i + 1];
        if (y1 === y2) continue;
        const up = y1 < y2;
        edges.push({ ymin: up ? y1 : y2, ymax: up ? y2 : y1, x0: up ? x1 : x2, dxdy: (x2 - x1) / (y2 - y1), dir: up ? 1 : -1 });
      }
    }
    edges.sort((a, b) => a.ymin - b.ymin);
    const rowStart = new Int32Array(height + 1);
    let spans = new Int32Array(1024), ns = 0;
    let ei = 0;
    const active = [];
    const xs = [];
    const emit = (x0, x1) => {
      // pixel x is inside when x0 <= x + 0.5 < x1
      const a = Math.max(0, Math.ceil(x0 - 0.5)), b = Math.min(width, Math.ceil(x1 - 0.5));
      if (b <= a) return;
      if (ns + 2 > spans.length) { const n2 = new Int32Array(spans.length * 2); n2.set(spans); spans = n2; }
      spans[ns++] = a; spans[ns++] = b;
    };
    for (let y = 0; y < height; y++) {
      rowStart[y] = ns;
      const yc = y + 0.5;
      while (ei < edges.length && edges[ei].ymin <= yc) active.push(edges[ei++]);
      xs.length = 0;
      for (let k = active.length - 1; k >= 0; k--) {
        const e = active[k];
        if (e.ymax <= yc) { active.splice(k, 1); continue; }
        if (e.ymin <= yc) xs.push([e.x0 + (yc - e.ymin) * e.dxdy, e.dir]);
      }
      xs.sort((a, b) => a[0] - b[0]);
      let w = 0, start = 0, rowFirst = ns;
      for (let k = 0; k < xs.length; k++) {
        const prev = w;
        w += xs[k][1];
        if (prev === 0 && w !== 0) start = xs[k][0];
        else if (prev !== 0 && w === 0) {
          // Touching runs (parts sharing an edge) are joined into one span.
          const a = Math.max(0, Math.ceil(start - 0.5));
          if (ns > rowFirst && spans[ns - 1] >= a) { const b = Math.min(width, Math.ceil(xs[k][0] - 0.5)); if (b > spans[ns - 1]) spans[ns - 1] = b; }
          else emit(start, xs[k][0]);
        }
      }
    }
    rowStart[height] = ns;
    return { width, height, rowStart, spans: spans.slice(0, ns) };
  }
  // Zero every element of a width×height array (stride = elements per pixel) outside the spans.
  function maskOutside(arr, raster, stride = 1, fill = 0) {
    const { width, height, rowStart, spans } = raster;
    for (let y = 0; y < height; y++) {
      let x = 0;
      const base = y * width;
      for (let k = rowStart[y]; k < rowStart[y + 1]; k += 2) {
        if (spans[k] > x) arr.fill(fill, (base + x) * stride, (base + spans[k]) * stride);
        x = spans[k + 1];
      }
      if (x < width) arr.fill(fill, (base + x) * stride, (base + width) * stride);
    }
  }
  function insidePixels(raster) { let n = 0; for (let k = 0; k < raster.spans.length; k += 2) n += raster.spans[k + 1] - raster.spans[k]; return n; }

  // ---------- conversions ----------
  function toLatLngs(geom) { // Leaflet nested [lat, lng] arrays (rings without the closing point)
    return polygonsOf(geom).map(poly => poly.map(ring => openRing(ring).map(p => [p[1], p[0]])));
  }
  function fromLatLngs(polys) { // inverse of toLatLngs
    const P = polys.map(poly => poly.map(ring => closeRing(ring.map(ll => [round6(ll[1] != null ? ll[1] : ll.lng), round6(ll[0] != null ? ll[0] : ll.lat)]))));
    return orient(P.length === 1 ? { type: 'Polygon', coordinates: P[0] } : { type: 'MultiPolygon', coordinates: P });
  }
  function hash(geom) { // short FNV-1a hash of the rounded coordinates: identifies a boundary version
    let h = 0x811c9dc5;
    const s = JSON.stringify(polygonsOf(geom).map(p => p.map(r => r.map(q => [round6(q[0]), round6(q[1])]))));
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }
  function toWkt(geom) {
    const ring = r => '(' + closeRing(r).map(p => `${round6(p[0])} ${round6(p[1])}`).join(', ') + ')';
    const poly = p => '(' + p.map(ring).join(', ') + ')';
    return geom.type === 'Polygon' ? 'POLYGON ' + poly(geom.coordinates) : 'MULTIPOLYGON (' + geom.coordinates.map(poly).join(', ') + ')';
  }
  function xmlEsc(s) { return String(s == null ? '' : s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c])); }
  function toKml(geom, name, description) {
    const coords = r => closeRing(r).map(p => `${round6(p[0])},${round6(p[1])},0`).join(' ');
    const poly = p => `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coords(p[0])}</coordinates></LinearRing></outerBoundaryIs>${p.slice(1).map(h => `<innerBoundaryIs><LinearRing><coordinates>${coords(h)}</coordinates></LinearRing></innerBoundaryIs>`).join('')}</Polygon>`;
    const g = polygonsOf(geom);
    const body = g.length === 1 ? poly(g[0]) : `<MultiGeometry>${g.map(poly).join('')}</MultiGeometry>`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xmlEsc(name)}</name>` +
      `<Style id="studyArea"><LineStyle><color>ff2b95e8</color><width>2</width></LineStyle><PolyStyle><color>332b95e8</color></PolyStyle></Style>` +
      `<Placemark><name>${xmlEsc(name)}</name><description>${xmlEsc(description || '')}</description><styleUrl>#studyArea</styleUrl>${body}</Placemark></Document></kml>\n`;
  }

  // Summary used by the selection panel and exports.
  function describe(geom) {
    const b = bbox(geom);
    let holes = 0;
    for (const p of polygonsOf(geom)) holes += Math.max(0, p.length - 1);
    return {
      type: isRectangle(geom) ? 'rectangle' : 'polygon', areaM2: area(geom), perimeterM: perimeter(geom), bbox: b,
      centroid: centroid(geom), vertices: vertexCount(geom), polygons: polygonsOf(geom).length, holes,
    };
  }

  // A project's study area: v0.2 projects store project.studyArea; v0.1 projects only have project.bbox.
  // Legacy areas are reported as rectangles and are NOT masked, so v0.1 results stay exactly as they were.
  function studyAreaOf(project) {
    if (project && project.studyArea && project.studyArea.geometry) {
      const sa = project.studyArea;
      return { kind: sa.kind || (isRectangle(sa.geometry) ? 'rectangle' : 'polygon'), geometry: sa.geometry, mask: sa.mask !== false, legacy: false, source: sa.source || 'drawn', name: sa.name || '' };
    }
    if (project && project.bbox) return { kind: 'rectangle', geometry: fromBbox(project.bbox), mask: false, legacy: true, source: 'v0.1 bounding box', name: '' };
    return null;
  }

  return {
    R_AUTHALIC, MEAN_R, MERC_MAX_LAT,
    polygonsOf, closeRing, openRing, orient, vertexCount, round6,
    ringSum, ringArea, area, perimeter, lineLength, haversine, bbox, centroid,
    contains, prepare, lengthInside, clipLine,
    fromBbox, isRectangle, selfIntersections, validate, simplify, simplifyTo,
    rasterSpans, maskOutside, insidePixels,
    toLatLngs, fromLatLngs, hash, toWkt, toKml, describe, studyAreaOf,
  };
});
