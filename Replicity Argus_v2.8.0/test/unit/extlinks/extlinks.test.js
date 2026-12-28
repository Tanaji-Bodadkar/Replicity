'use strict';
// External link sets: parsing (GeoJSON, KML), ID fields, automatic crosswalk to Argus links, manual edits with an
// audit trail, derived metrics and exports, removal without deletion.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const geo = require('../../../app/core/lib/geo');
const EX = require('../../../app/modules/extlinks/lib/extlinks');

const BBOX = { s: 19.86, w: 75.32, n: 19.88, e: 75.34 };
const L = geo.makeLocal((BBOX.s + BBOX.n) / 2, (BBOX.w + BBOX.e) / 2);
const lonlat = (x, y) => { const p = L.inv(x, y); return [+p.lon.toFixed(7), +p.lat.toFixed(7)]; };
const latlon = (x, y) => { const p = L.inv(x, y); return [+p.lat.toFixed(7), +p.lon.toFixed(7)]; };
// Argus links: a two-way avenue W-E at y = 0 (two links split at x = 0), a one-way street W-E at y = 40 and a
// short N-S road at x = -300.
const argus = [
  { id: 'LK000001', dir: 'both', geom: [latlon(-400, 0), latlon(0, 0)] },
  { id: 'LK000002', dir: 'both', geom: [latlon(0, 0), latlon(400, 0)] },
  { id: 'LK000003', dir: 'forward', geom: [latlon(-400, 40), latlon(400, 40)] },
  { id: 'LK000004', dir: 'both', geom: [latlon(-300, 300), latlon(-300, 500)] },
];
const gj = feats => Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: feats }));
const line = (props, pts) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: pts.map(([x, y]) => lonlat(x, y)) } });

function sample() {
  return gj([
    line({ LINK_ID: 'A-1', NAME: 'Avenue', lanes: 4 }, [[-400, 3], [400, 3]]),        // 3 m off the avenue centre line
    line({ LINK_ID: 'S-1', NAME: 'One-way street' }, [[400, 42], [-400, 42]]),         // drawn against the one-way
    line({ LINK_ID: 'P-1', NAME: 'Half match' }, [[300, -2], [700, -2]]),               // only its first quarter is on an Argus link
    line({ LINK_ID: 'F-1', NAME: 'Far away' }, [[2000, 2000], [2400, 2000]]),
    { type: 'Feature', properties: { LINK_ID: 'M-1', NAME: 'Two parts' }, geometry: { type: 'MultiLineString', coordinates: [[lonlat(-300, 290), lonlat(-300, 400)], [lonlat(-300, 400), lonlat(-300, 510)]] } },
    { type: 'Feature', properties: { LINK_ID: 'Z-1' }, geometry: { type: 'Point', coordinates: lonlat(0, 0) } },
    { type: 'Feature', properties: { LINK_ID: 'Z-2' }, geometry: { type: 'Polygon', coordinates: [[lonlat(0, 0), lonlat(10, 0), lonlat(10, 10), lonlat(0, 0)]] } },
  ]);
}

test('external links: GeoJSON lines are read with their attributes; ID and name fields are detected', () => {
  const p = EX.parse(sample(), 'links.geojson');
  assert.equal(p.format, 'GeoJSON');
  assert.equal(p.features.length, 5);
  assert.deepEqual({ points: p.skipped.points, polygons: p.skipped.polygons }, { points: 1, polygons: 1 });
  assert.equal(p.idDefault, 'LINK_ID');
  assert.equal(p.nameDefault, 'NAME');
  assert.ok(!p.idFields.includes('lanes'), 'a field missing on some lines is not offered as the ID');
  assert.equal(p.features[4].parts.length, 2, 'MultiLineString keeps its parts');
  assert.ok(Math.abs(p.features[0].length - 800) < 2, `length ${p.features[0].length}`);
  assert.ok(EX.shareInBbox(p.features, BBOX) > 0.7);
  assert.throws(() => EX.parse(gj([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [75.33, 19.87] } }]), 'p.geojson'), /No line features.*1 point/);
  assert.throws(() => EX.parse(Buffer.from(JSON.stringify({ type: 'FeatureCollection', crs: { type: 'name', properties: { name: 'EPSG:32643' } }, features: [] })), 'utm.geojson'), /EPSG:32643.*WGS84/);
});

test('external links: KML placemarks with ExtendedData', () => {
  const c = pts => pts.map(([x, y]) => lonlat(x, y).join(',')).join(' ');
  const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
    <Placemark><name>Avenue</name><ExtendedData><Data name="seg"><value>101</value></Data></ExtendedData><LineString><coordinates>${c([[-400, 2], [400, 2]])}</coordinates></LineString></Placemark>
    <Placemark><name>Street</name><ExtendedData><SchemaData schemaUrl="#s"><SimpleData name="seg">102</SimpleData></SchemaData></ExtendedData><MultiGeometry><LineString><coordinates>${c([[-400, 40], [0, 40]])}</coordinates></LineString><LineString><coordinates>${c([[0, 40], [400, 40]])}</coordinates></LineString></MultiGeometry></Placemark>
    <Placemark><name>Pin</name><Point><coordinates>75.33,19.87</coordinates></Point></Placemark>
  </Document></kml>`;
  const p = EX.parse(Buffer.from(kml), 'net.kml');
  assert.equal(p.format, 'KML');
  assert.equal(p.features.length, 2);
  assert.equal(p.skipped.points, 1);
  assert.deepEqual(p.features.map(f => f.props.seg), ['101', '102']);
  assert.equal(p.features[0].props.name, 'Avenue');
  assert.equal(p.features[1].parts.length, 2);
  assert.ok(p.idFields.includes('seg'));
});

test('external links: automatic crosswalk, direction, parts, and no match far away', () => {
  const p = EX.parse(sample(), 'links.geojson');
  const feats = p.features.map((f, i) => ({ id: String(f.props.LINK_ID), name: f.props.NAME || '', length: f.length, parts: f.parts, props: f.props }));
  const auto = EX.autoMatch(feats, argus, L, 15);
  // The avenue splits evenly over its two Argus links.
  const av = auto['A-1'];
  assert.deepEqual(av.to.map(t => t[0]).sort(), ['LK000001', 'LK000002']);
  assert.ok(av.covered > 0.95, `covered ${av.covered}`);
  for (const t of av.to) assert.ok(Math.abs(t[1] - 0.5) < 0.05 && Math.abs(t[2] - 400) < 25, JSON.stringify(t));
  // The street drawn against the one-way is matched and flagged.
  assert.equal(auto['S-1'].to[0][0], 'LK000003');
  assert.equal(auto['S-1'].to[0][3], 'against');
  assert.ok(!auto['A-1'].to.some(t => t[3]), 'two-way links never get a direction flag');
  // Partial and unmatched.
  assert.equal(EX.statusOf(auto['P-1'].covered), 'partial');
  assert.ok(Math.abs(auto['P-1'].covered - 0.25) < 0.05, `P-1 ${auto['P-1'].covered}`);
  assert.equal(auto['F-1'].to.length, 0);
  assert.equal(EX.statusOf(auto['F-1'].covered), 'unmatched');
  assert.equal(auto['M-1'].to[0][0], 'LK000004');
  assert.ok(auto['M-1'].covered > 0.85, `M-1 ${auto['M-1'].covered}`);
});

test('external links: stored sets, manual edits with audit trail, stale IDs, derived metrics, exports, removal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-ext-'));
  try {
    const p = EX.parse(sample(), 'city links.geojson');
    assert.throws(() => EX.save(dir, p, { idField: 'LINK_ID' }), /source and permission/);
    const src = EX.save(dir, p, { idField: 'LINK_ID', nameField: 'NAME', source: 'City GIS cell, licence for project use (test)', tolerance: 15 }, { fileName: '/x/city links.geojson', by: 'tester' });
    assert.equal(src.id, 'X01');
    assert.equal(src.label, 'city links');
    assert.deepEqual(EX.setIds(dir), ['X01']);
    const feats = EX.readFeatures(dir, 'X01');
    assert.deepEqual(feats.map(f => f.id), ['A-1', 'S-1', 'P-1', 'F-1', 'M-1']);
    assert.equal(feats[0].props.lanes, 4, 'original attributes are kept');
    assert.ok(EX.needsMatch(null, 1));
    EX.storeAuto(dir, 'X01', EX.autoMatch(feats, argus, L, src.tolerance), { generation: 1, tolerance: 15 });
    let m = EX.readMatches(dir, 'X01');
    assert.ok(!EX.needsMatch(m, 1) && EX.needsMatch(m, 2));
    let eff = EX.effective(m, feats, new Set(argus.map(l => l.id)));
    assert.deepEqual(EX.counts(eff), { matched: 3, partial: 1, unmatched: 1, manual: 0, none: 0, stale: 0 });

    // Manual edits: reason required; every edit records what it replaced.
    assert.throws(() => EX.addEdit(dir, 'X01', { extId: 'F-1', action: 'set', to: [['LK000004', null, null]] }), /reason/);
    const e1 = EX.addEdit(dir, 'X01', { extId: 'F-1', action: 'set', to: [['LK000004', 0.9, 360]], reason: 'Same road; the city layer is offset' }, { by: 'tester' });
    assert.equal(e1.seq, 1);
    assert.deepEqual(e1.before, { source: 'auto', to: [] });
    const e2 = EX.addEdit(dir, 'X01', { extId: 'P-1', action: 'none', reason: 'Proposed road, not built' }, { by: 'tester' });
    assert.equal(e2.seq, 2);
    m = EX.readMatches(dir, 'X01');
    eff = EX.effective(m, feats, new Set(['LK000001', 'LK000002', 'LK000003']));   // LK000004 retired in a new network
    assert.equal(eff.get('F-1').source, 'manual');
    assert.deepEqual(eff.get('F-1').stale, ['LK000004']);
    assert.equal(eff.get('P-1').status, 'none');
    const c = EX.counts(eff);
    assert.equal(c.manual, 1); assert.equal(c.none, 1); assert.equal(c.stale, 1);
    EX.addEdit(dir, 'X01', { extId: 'F-1', action: 'auto' });
    eff = EX.effective(EX.readMatches(dir, 'X01'), feats);
    assert.equal(eff.get('F-1').source, 'auto');
    assert.equal(EX.readMatches(dir, 'X01').edits.length, 3, 'edits are appended, never removed');

    // A new network generation re-matches automatically but keeps the edits and the history.
    EX.storeAuto(dir, 'X01', EX.autoMatch(feats, argus, L, 15), { generation: 2, tolerance: 15 });
    m = EX.readMatches(dir, 'X01');
    assert.equal(m.edits.length, 3);
    assert.deepEqual(m.history.map(h => [h.fromGeneration, h.toGeneration]), [[1, 2]]);

    // Derived metrics: length-weighted means over matched links with valid observations; excluded links left out.
    const rows = new Map([
      ['LK000001', { id: 'LK000001', length: 400, valid: 10, freq: 1, meanCong: 0.8, index: 60, heavyFreq: 0.5, peakHour: 18 }],
      ['LK000002', { id: 'LK000002', length: 400, valid: 4, freq: 0.5, meanCong: 0.4, index: 30, heavyFreq: 0, peakHour: 9 }],
      ['LK000003', { id: 'LK000003', length: 800, valid: 10, freq: 1, meanCong: 1, index: 100, heavyFreq: 1, excluded: true }],
      ['LK000004', { id: 'LK000004', length: 200, valid: 0, freq: null, meanCong: null, index: null, heavyFreq: null }],
    ]);
    eff = EX.effective(m, feats);
    const av = EX.metricsOf(eff.get('A-1'), rows);
    assert.ok(Math.abs(av.freq - 0.75) < 0.02, `freq ${av.freq}`);
    assert.equal(av.minValid, 4);
    const st = EX.metricsOf(eff.get('S-1'), rows);
    assert.equal(st.freq, null, 'only an excluded link: no value');
    assert.ok(st.excludedM > 700);
    const mm = EX.metricsOf(eff.get('M-1'), rows);
    assert.equal(mm.freq, null, 'a link without valid observations is never read as uncongested');
    assert.equal(mm.observedM, 0);

    // Exports.
    const cw = EX.crosswalkCsv(src, feats, EX.effective(m, feats, new Set(['LK000001', 'LK000002', 'LK000003'])), m.edits);
    const lines = cw.replace(/^﻿/, '').trim().split('\r\n');
    assert.match(lines[0], /^set_id,external_id,external_name/);
    assert.ok(lines.some(l => /^X01,S-1,One-way street,.*,LK000003,.*against the one-way/.test(l)), 'direction note');
    assert.ok(lines.some(l => /^X01,F-1,Far away,[\d.]+,unmatched,auto,,/.test(l)), 'unmatched row');
    assert.ok(lines.some(l => /^X01,P-1,Half match,[\d.]+,none,manual,,.*Proposed road, not built|^X01,P-1,Half match,[\d.]+,none,manual,,.*"Proposed road, not built"/.test(l)), 'manual "none" row with its reason');
    const g = JSON.parse(EX.geojson(src, feats, EX.rowsOf(feats, eff, rows)));
    assert.equal(g.features.length, 5);
    assert.equal(g.features[4].geometry.type, 'MultiLineString');
    assert.equal(g.features[0].properties.src_lanes, 4);
    assert.match(g.metadata.method, /derived/);
    assert.match(EX.metricsCsv(src, EX.rowsOf(feats, eff, rows)), /congestion_frequency_derived/);

    // Removal moves the set aside; the next set gets a new ID.
    const kept = EX.remove(dir, 'X01');
    assert.ok(fs.existsSync(path.join(kept, 'matches.json')));
    assert.deepEqual(EX.setIds(dir), []);
    assert.equal(EX.save(dir, p, { source: 'test' }).id, 'X02');
    assert.throws(() => EX.readSource(dir, '../x'), /Unknown link set/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
