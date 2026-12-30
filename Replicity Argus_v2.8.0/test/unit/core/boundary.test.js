'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { importBoundary, merge } = require('../../../app/core/lib/boundary-import');
const { ZipWriter } = require('../../../app/core/lib/zip');
const A = require('../../../app/core/lib/aoi');

const sq = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n], [w, s]];

test('GeoJSON FeatureCollection with several named polygons', () => {
  const fc = {
    type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { ward_name: 'Ward 12' }, geometry: { type: 'Polygon', coordinates: [sq(75.30, 19.86, 75.33, 19.89)] } },
      { type: 'Feature', properties: { name: 'Ward 13' }, geometry: { type: 'MultiPolygon', coordinates: [[sq(75.33, 19.86, 75.36, 19.89)], [sq(75.40, 19.86, 75.41, 19.87)]] } },
      { type: 'Feature', properties: { name: 'A school' }, geometry: { type: 'Point', coordinates: [75.31, 19.87] } },
    ],
  };
  const r = importBoundary(Buffer.from(JSON.stringify(fc)), 'wards.geojson');
  assert.equal(r.format, 'GeoJSON');
  assert.deepEqual(r.candidates.map(c => c.name), ['Ward 12', 'Ward 13']);
  assert.equal(r.candidates[1].polygons, 2);
  assert.equal(r.skipped.points, 1);
  assert.ok(r.candidates[0].areaKm2 > 9 && r.candidates[0].areaKm2 < 11);
  const m = merge(r.candidates);
  assert.equal(m.type, 'MultiPolygon');
  assert.equal(m.coordinates.length, 3);
});

test('GeoJSON in Web Mercator is re-projected; other projections are refused', () => {
  const x = 75.3 * 6378137 * Math.PI / 180, y = 6378137 * Math.log(Math.tan(Math.PI / 4 + 19.88 * Math.PI / 360));
  const merc = { type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::3857' } }, features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [sq(x, y, x + 3000, y + 3000)] } }] };
  const r = importBoundary(Buffer.from(JSON.stringify(merc)), 'm.geojson');
  const b = r.candidates[0].bbox;
  assert.ok(Math.abs(b.w - 75.3) < 1e-6 && Math.abs(b.s - 19.88) < 1e-6);
  assert.ok(r.warnings.some(w => /Web Mercator/.test(w)));
  const utm = { type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::32643' } }, features: [] };
  assert.throws(() => importBoundary(Buffer.from(JSON.stringify(utm)), 'u.geojson'), /Re-project/);
  const projectedNoCrs = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [sq(300000, 2200000, 301000, 2201000)] } };
  assert.throws(() => importBoundary(Buffer.from(JSON.stringify(projectedNoCrs)), 'p.json'), /No polygon/);
});

const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
<Document><name>Study &amp; areas</name>
 <Folder><name>Zones</name>
  <Placemark><name><![CDATA[Zone <A>]]></name>
   <Polygon><outerBoundaryIs><LinearRing><coordinates>
     75.30,19.86,0 75.33,19.86,0 75.33,19.89,0 75.30,19.89,0 75.30,19.86,0
   </coordinates></LinearRing></outerBoundaryIs>
   <innerBoundaryIs><LinearRing><coordinates>75.31,19.87 75.315,19.87 75.315,19.875 75.31,19.875 75.31,19.87</coordinates></LinearRing></innerBoundaryIs>
   </Polygon></Placemark>
  <Placemark><name>Zone B</name><MultiGeometry>
   <Polygon><outerBoundaryIs><LinearRing><coordinates>75.34,19.86 75.35,19.86 75.35,19.87 75.34,19.87 75.34,19.86</coordinates></LinearRing></outerBoundaryIs></Polygon>
   <Polygon><outerBoundaryIs><LinearRing><coordinates>75.36,19.86, 75.37,19.86, 75.37,19.87, 75.36,19.87, 75.36,19.86</coordinates></LinearRing></outerBoundaryIs></Polygon>
  </MultiGeometry></Placemark>
  <Placemark><name>Pin</name><Point><coordinates>75.31,19.87,0</coordinates></Point></Placemark>
  <Placemark><name>Ring road</name><LineString><coordinates>75.2,19.8 75.4,19.8 75.4,19.95 75.2,19.95 75.2,19.8</coordinates></LineString></Placemark>
 </Folder></Document></kml>`;

test('KML placemarks with holes, MultiGeometry, CDATA names and closed lines', () => {
  const r = importBoundary(Buffer.from(KML), 'zones.kml');
  assert.equal(r.format, 'KML');
  assert.deepEqual(r.candidates.map(c => c.name), ['Zone <A>', 'Zone B', 'Ring road']);
  assert.equal(r.candidates[0].holes, 1);
  assert.equal(r.candidates[1].polygons, 2);
  assert.ok(r.warnings.some(w => /Closed lines/.test(w)));
  assert.equal(r.skipped.points, 1);
  assert.ok(A.contains(r.candidates[0].geometry, 75.305, 19.865));
  assert.ok(!A.contains(r.candidates[0].geometry, 75.312, 19.872), 'inside the hole');
});

test('KMZ archives and round trip of the app\'s own KML export', () => {
  const g = A.fromBbox({ s: 19.85, w: 75.30, n: 19.90, e: 75.36 });
  const kmz = new ZipWriter(null).add('doc.kml', A.toKml(g, 'Exported area')).finish();
  const r = importBoundary(kmz, 'area.kmz');
  assert.equal(r.format, 'KMZ');
  assert.equal(r.candidates[0].name, 'Exported area');
  assert.ok(Math.abs(r.candidates[0].areaKm2 - A.area(g) / 1e6) < 1e-6);
});

test('files without polygons explain what they contain', () => {
  assert.throws(() => importBoundary(Buffer.from('<kml><Placemark><Point><coordinates>75,19</coordinates></Point></Placemark></kml>'), 'p.kml'), /1 point/);
  assert.throws(() => importBoundary(Buffer.from('{not json'), 'x.geojson'), /Not valid JSON/);
});
