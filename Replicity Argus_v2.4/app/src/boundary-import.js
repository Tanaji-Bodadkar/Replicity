'use strict';
// Study-area boundary import: GeoJSON (.geojson/.json), KML (.kml) and KMZ (.kmz).
// Returns every polygon found as a candidate (name, geometry, area) so the user can pick one or merge
// several. Coordinates must be WGS84 longitude/latitude; legacy GeoJSON with a Web Mercator "crs" member
// is re-projected; any other projected CRS is refused with a clear message instead of being guessed.
const aoi = require('./aoi');
const { readZip } = require('./zip');

const MAX_BYTES = 64 * 1024 * 1024;
const R_MERC = 6378137;
const mercToLonLat = ([x, y]) => [x / R_MERC * 180 / Math.PI, (2 * Math.atan(Math.exp(y / R_MERC)) - Math.PI / 2) * 180 / Math.PI];

// ---------- GeoJSON ----------
function crsOf(obj) {
  const name = obj && obj.crs && obj.crs.properties && obj.crs.properties.name;
  if (!name) return 'lonlat';
  const n = String(name).toUpperCase();
  if (/CRS84|EPSG::?4326\b|EPSG:4326$|4326$/.test(n)) return 'lonlat';
  if (/3857|900913|102100|102113|3785/.test(n)) return 'mercator';
  return 'other:' + name;
}
function nameOf(props, i) {
  const p = props || {};
  for (const k of ['name', 'NAME', 'Name', 'ward_name', 'WARD_NAME', 'title', 'label', 'id', 'ID']) if (p[k] != null && String(p[k]).trim()) return String(p[k]).trim();
  return `Polygon ${i + 1}`;
}
function parseGeoJSON(text) {
  let obj;
  try { obj = JSON.parse(String(text).replace(/^﻿/, '')); } catch (e) { throw new Error('Not valid JSON: ' + e.message); }
  const crs = crsOf(obj);
  if (crs.startsWith('other:')) throw new Error(`The file uses the coordinate system ${crs.slice(6)}. Re-project it to WGS84 (EPSG:4326) — for example with QGIS "Export → Save Features As" — and import again.`);
  const conv = crs === 'mercator' ? mercToLonLat : p => [p[0], p[1]];
  const out = [], skipped = { points: 0, lines: 0, other: 0 };
  const warnings = [];
  if (crs === 'mercator') warnings.push('Coordinates were converted from Web Mercator (EPSG:3857) to WGS84.');
  const take = (geom, props, i) => {
    if (!geom) return;
    const t = geom.type;
    if (t === 'GeometryCollection') { (geom.geometries || []).forEach(g => take(g, props, i)); return; }
    if (t === 'Polygon' || t === 'MultiPolygon') {
      const polys = (t === 'Polygon' ? [geom.coordinates] : geom.coordinates).map(poly => poly.map(ring => ring.map(conv)));
      out.push({ name: nameOf(props, i), geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys }, props: props || {} });
    } else if (t === 'LineString' || t === 'MultiLineString') {
      const lines = t === 'LineString' ? [geom.coordinates] : geom.coordinates;
      const closed = lines.filter(l => l.length >= 4 && l[0][0] === l[l.length - 1][0] && l[0][1] === l[l.length - 1][1]);
      if (closed.length) {
        warnings.push('Closed lines were read as polygon boundaries.');
        const polys = closed.map(l => [l.map(conv)]);
        out.push({ name: nameOf(props, i), geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys }, props: props || {} });
      } else skipped.lines++;
    } else if (t === 'Point' || t === 'MultiPoint') skipped.points++;
    else skipped.other++;
  };
  if (obj.type === 'FeatureCollection') (obj.features || []).forEach((f, i) => take(f && f.geometry, f && f.properties, i));
  else if (obj.type === 'Feature') take(obj.geometry, obj.properties, 0);
  else if (obj.type) take(obj, null, 0);
  else throw new Error('No GeoJSON object found in the file.');
  return { candidates: out, skipped, warnings };
}

// ---------- KML ----------
function decodeEntities(s) {
  return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k === 'lt') return '<'; if (k === 'gt') return '>'; if (k === 'amp') return '&'; if (k === 'quot') return '"'; if (k === 'apos') return "'";
    const cp = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : '';
  });
}
function attrsOf(s) {
  const out = {};
  if (!s) return out;
  const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) out[m[1].replace(/^.*:/, '')] = decodeEntities(m[2] != null ? m[2] : m[3]);
  return out;
}
// Tiny non-validating XML parser: elements (namespace prefixes dropped), text and CDATA. Enough for KML.
function parseXml(text) {
  const root = { name: '#root', children: [], text: '' };
  const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![A-Za-z][^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>|([^<]+)/g;
  const local = n => n.replace(/^.*:/, '');
  let m;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m[1] != null) top.text += m[1];
    else if (m[2]) {
      const name = local(m[2]);
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].name === name) { stack.length = i; break; }
    } else if (m[3]) {
      const el = { name: local(m[3]), children: [], text: '', attrs: attrsOf(m[4] || '') };
      top.children.push(el);
      if (!m[5]) stack.push(el);
    } else if (m[6] != null) top.text += decodeEntities(m[6]);
  }
  return root;
}
const kids = (el, name) => el.children.filter(c => c.name === name);
const kid = (el, name) => el.children.find(c => c.name === name);
function descendants(el, name, out = []) { for (const c of el.children) { if (c.name === name) out.push(c); descendants(c, name, out); } return out; }
function coordsOf(el) {
  const c = el && descendants(el, 'coordinates')[0];
  if (!c) return [];
  const text = c.text.trim();
  // Standard KML: whitespace-separated "lon,lat[,alt]" tuples (tolerating a stray comma after a tuple).
  const groups = text.split(/\s+/).map(t => t.replace(/^,+|,+$/g, '')).filter(Boolean).map(t => t.split(',').map(Number));
  if (groups.length && groups.every(g => g.length >= 2 && g.length <= 3 && g.every(Number.isFinite))) return groups.map(g => [g[0], g[1]]);
  // Irregular spacing ("lon, lat, alt lon, lat, alt"): read all numbers and infer 2-D or 3-D tuples
  // from the closed ring (the first tuple repeats at the end).
  const flat = (text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(Number);
  for (const d of [2, 3]) {
    if (flat.length >= d * 3 && flat.length % d === 0 && flat.slice(0, d).every((v, i) => v === flat[flat.length - d + i])) {
      const out = [];
      for (let i = 0; i < flat.length; i += d) out.push([flat[i], flat[i + 1]]);
      return out;
    }
  }
  return [];
}
function polygonOf(polyEl) {
  const outer = coordsOf(kid(polyEl, 'outerBoundaryIs'));
  if (outer.length < 3) return null;
  return [outer, ...kids(polyEl, 'innerBoundaryIs').map(coordsOf).filter(r => r.length >= 3)];
}
// KML attributes: <ExtendedData><Data name><value>, <SchemaData><SimpleData name>, plus <description> and the id.
function kmlProps(pm) {
  const props = {};
  for (const d of descendants(pm, 'Data')) {
    const nm = (d.attrs && d.attrs.name) || '';
    const v = kid(d, 'value');
    if (nm) props[nm] = (v ? v.text : d.text).trim();
  }
  for (const d of descendants(pm, 'SimpleData')) { const nm = d.attrs && d.attrs.name; if (nm) props[nm] = d.text.trim(); }
  const desc = kid(pm, 'description');
  if (desc && desc.text.trim() && !props.description) props.description = desc.text.trim().slice(0, 2000);
  if (pm.attrs && pm.attrs.id && !props.kml_id) props.kml_id = pm.attrs.id;
  return props;
}
function parseKML(text) {
  const doc = parseXml(String(text).replace(/^﻿/, ''));
  if (!descendants(doc, 'kml').length && !descendants(doc, 'Placemark').length) throw new Error('No KML document found in the file.');
  const out = [], skipped = { points: 0, lines: 0, other: 0 }, warnings = [];
  const placemarks = descendants(doc, 'Placemark');
  const holders = placemarks.length ? placemarks : [doc];
  holders.forEach((pm, i) => {
    const nm = pm !== doc && kid(pm, 'name') ? kid(pm, 'name').text.trim() : '';
    const polys = descendants(pm, 'Polygon').map(polygonOf).filter(Boolean);
    const lines = descendants(pm, 'LineString').map(coordsOf);
    const closed = lines.filter(l => l.length >= 4 && l[0][0] === l[l.length - 1][0] && l[0][1] === l[l.length - 1][1]);
    if (!polys.length && closed.length) { warnings.push('Closed lines were read as polygon boundaries.'); closed.forEach(l => polys.push([l])); }
    const props = pm !== doc ? kmlProps(pm) : {};
    if (polys.length) out.push({ name: nm || nameOf(props, i), geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys }, props });
    else if (descendants(pm, 'Point').length) skipped.points++;
    else if (lines.length) skipped.lines++;
  });
  return { candidates: out, skipped, warnings };
}

// ---------- entry point ----------
// buf: file contents (Buffer); fileName decides the format, with content sniffing as a fallback.
function importBoundary(buf, fileName) {
  if (buf.length > MAX_BYTES) throw new Error('The file is larger than 64 MB. Simplify or clip the boundary first.');
  const ext = String(fileName || '').toLowerCase().replace(/^.*\./, '');
  let res, format;
  if (ext === 'kmz' || (buf[0] === 0x50 && buf[1] === 0x4B)) {
    const files = readZip(buf, { maxBytes: 256 * 1024 * 1024 });
    const kmlName = [...files.keys()].find(n => /(^|\/)doc\.kml$/i.test(n)) || [...files.keys()].find(n => /\.kml$/i.test(n));
    if (!kmlName) throw new Error('The KMZ archive contains no .kml file.');
    res = parseKML(files.get(kmlName).toString('utf8')); format = 'KMZ';
  } else {
    const text = buf.toString('utf8');
    const head = text.replace(/^﻿/, '').trimStart().slice(0, 1);
    if (ext === 'kml' || head === '<') { res = parseKML(text); format = 'KML'; }
    else { res = parseGeoJSON(text); format = 'GeoJSON'; }
  }
  const candidates = [], skippedFeatures = [];
  res.candidates.forEach((c, i) => {
    let g;
    try { g = aoi.orient(c.geometry); } catch (e) { skippedFeatures.push({ name: c.name, reason: 'unreadable geometry' }); return; }
    const v = aoi.validate(g, { minArea: 1 });
    const bad = !v.ok && v.errors.find(e => /coordinates|longitude|latitude|antimeridian|85/.test(e));
    if (bad) { res.warnings.push(`${c.name}: ${bad}`); skippedFeatures.push({ name: c.name, reason: bad }); return; }
    const d = aoi.describe(g);
    if (!(d.areaM2 > 1)) { skippedFeatures.push({ name: c.name, reason: 'zero area' }); return; }
    candidates.push({ index: i, name: c.name, number: wardNumber(c.props, c.name), props: c.props || {}, geometry: g, areaKm2: d.areaM2 / 1e6, vertices: d.vertices, polygons: d.polygons, holes: d.holes, bbox: d.bbox, centroid: d.centroid, valid: v.ok, problems: v.errors });
  });
  if (!candidates.length) {
    const s = res.skipped;
    const found = [s.points && `${s.points} point${s.points === 1 ? '' : 's'}`, s.lines && `${s.lines} open line${s.lines === 1 ? '' : 's'}`].filter(Boolean).join(' and ');
    throw new Error(`No polygon boundary found in this ${format} file${found ? ` (it contains ${found})` : ''}.${res.warnings.length ? ' ' + res.warnings[0] : ''}`);
  }
  const bb = candidates.reduce((a, c) => ({ s: Math.min(a.s, c.bbox.s), w: Math.min(a.w, c.bbox.w), n: Math.max(a.n, c.bbox.n), e: Math.max(a.e, c.bbox.e) }), { s: 90, w: 180, n: -90, e: -180 });
  return { format, candidates, warnings: [...new Set(res.warnings)], skipped: res.skipped, skippedFeatures, bbox: bb, totalKm2: candidates.reduce((a, c) => a + c.areaKm2, 0) };
}

// Ward number from attributes (ward_no, ward, number…) or from the name ("Ward 12", "W-12", "12 - Civil Lines").
function wardNumber(props, name) {
  const p = props || {};
  for (const k of Object.keys(p)) {
    if (/^(ward_?no|ward_?num(ber)?|wardno|ward_?id|ward|number|no|num)$/i.test(k)) {
      const m = String(p[k]).match(/\d+/);
      if (m) return +m[0];
    }
  }
  const m = String(name || '').match(/(?:^|\b)(?:ward|w)[\s#:._-]*(\d+)|^(\d+)\b/i);
  return m ? +(m[1] || m[2]) : null;
}

// Merges several candidates into one MultiPolygon (polygons are kept as separate parts, not dissolved).
function merge(candidates) {
  const polys = [];
  for (const c of candidates) polys.push(...aoi.polygonsOf(c.geometry));
  return aoi.orient(polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys });
}

module.exports = { importBoundary, merge, parseGeoJSON, parseKML, parseXml, wardNumber, crsOf, mercToLonLat, coordsOf, kmlProps, descendants, kid };
