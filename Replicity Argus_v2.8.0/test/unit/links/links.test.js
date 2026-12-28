'use strict';
// Link derivation, stable IDs, ward attribution and ward / link metrics on small synthetic networks.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const geo = require('../../../app/core/lib/geo');
const links = require('../../../app/modules/links/lib/links');
const LA = require('../../../app/modules/links/lib/linkanalytics');
const obs = require('../../../app/core/lib/obs');

const BBOX = { s: 19.86, w: 75.32, n: 19.88, e: 75.34 };
const L = geo.makeLocal((BBOX.s + BBOX.n) / 2, (BBOX.w + BBOX.e) / 2);
const ll = (x, y) => { const p = L.inv(x, y); return [+p.lat.toFixed(6), +p.lon.toFixed(6)]; };
const road = (id, pts, o = {}) => Object.assign({ id, name: '', ref: '', hw: 'secondary', rank: 4, oneway: false, bridge: false, tunnel: false, layer: 0, roundabout: false, lanes: null, maxspeed: null, geom: pts.map(([x, y]) => ll(x, y)) }, o);
const withNodes = (r, nodes) => Object.assign(r, { nodes });
const net = (roads, v = 2) => ({ version: v, fetched: '2026-12-01T00:00:00Z', bbox: BBOX, roads, junctions: [], landuse: [], pois: [] });
const project = { bbox: BBOX };
const byName = (d, n) => d.links.filter(l => l.name === n);

function cross(v2) {
  // Main road W-E through a crossroads at (0, 0); a flyover N-S at x = 300 passes over it without a junction.
  const main = road(1, [[-500, 0], [0, 0], [300, 0], [500, 0]], { name: 'Main', hw: 'primary', rank: 5 });
  const side = road(2, [[0, -500], [0, 0], [0, 500]], { name: 'Side' });
  const fly = road(3, [[300, -400], [300, 0], [300, 400]], { name: 'Flyover', bridge: true, layer: 1 });
  if (v2) { withNodes(main, [1, 2, 9, 3]); withNodes(side, [4, 2, 5]); withNodes(fly, [6, 7, 8]); }
  return net([main, side, fly], v2 ? 2 : 1);
}

test('links split at real junctions only: crossroads yes, flyover crossing no (node IDs and coordinates)', () => {
  for (const v2 of [true, false]) {
    const d = links.derive(cross(v2), { project });
    assert.equal(d.mode, v2 ? 'osm-nodes' : 'coordinates');
    assert.equal(byName(d, 'Main').length, 2, 'main road: two links either side of the crossroads');
    assert.equal(byName(d, 'Side').length, 2);
    assert.equal(byName(d, 'Flyover').length, 1, 'no junction where the flyover passes over the main road');
    const east = byName(d, 'Main').find(l => l.length > 450);
    assert.ok(Math.abs(east.length - 500) < 0.5 && Math.abs(byName(d, 'Main').find(l => l !== east).length - 500) < 0.5);
    assert.ok(byName(d, 'Flyover')[0].bridge);
  }
});

test('ways that continue each other merge; attribute changes and one-way conflicts split', () => {
  const a = withNodes(road(10, [[0, 100], [200, 100]], { name: 'Ring' }), [10, 11]);
  const b = withNodes(road(11, [[200, 100], [400, 100]], { name: 'Ring' }), [11, 12]);
  const c = withNodes(road(12, [[400, 100], [600, 100]], { name: 'Ring', lanes: 4 }), [12, 13]);
  // Two one-ways pointing at each other: not one link.
  const d1 = withNodes(road(20, [[0, 300], [200, 300]], { name: 'One', oneway: true }), [20, 21]);
  const d2 = withNodes(road(21, [[400, 300], [200, 300]], { name: 'One', oneway: true }), [22, 21]);
  // Reversed two-way way still merges.
  const e1 = withNodes(road(30, [[0, 500], [200, 500]], { name: 'Two' }), [30, 31]);
  const e2 = withNodes(road(31, [[400, 500], [200, 500]], { name: 'Two' }), [32, 31]);
  const d = links.derive(net([a, b, c, d1, d2, e1, e2]), { project });
  const ring = byName(d, 'Ring').sort((x, y) => y.length - x.length);
  assert.equal(ring.length, 2, 'A+B merged; C (lanes changed) separate');
  assert.deepEqual(ring[0].ways.sort(), [10, 11]);
  assert.ok(Math.abs(ring[0].length - 400) < 0.5);
  assert.equal(byName(d, 'One').length, 2);
  const two = byName(d, 'Two');
  assert.equal(two.length, 1);
  assert.ok(two[0].pieces.some(p => p.rev), 'second way traversed against its drawing direction');
  assert.equal(two[0].geom.length, 3);
});

test('stable IDs: unchanged links keep their ID; changed links get new IDs and a crosswalk', () => {
  const n1 = cross(true);
  const d1 = links.derive(n1, { project });
  const r1 = links.assignIds(d1.links, null, { L });
  assert.equal(r1.created, d1.links.length);
  const ids1 = new Map(d1.links.map(l => [l.sig, l.id]));
  // Same network again: nothing changes, no new generation.
  const d1b = links.derive(n1, { project });
  const r1b = links.assignIds(d1b.links, JSON.parse(JSON.stringify(r1.registry)), { L, previous: d1.links });
  assert.equal(r1b.created, 0); assert.equal(r1b.retired, 0);
  assert.equal(r1b.registry.generation, r1.registry.generation);
  assert.deepEqual(d1b.links.map(l => l.id), d1.links.map(l => ids1.get(l.sig)));
  // OSM edit: the east half of Main becomes its own way (id 99).
  const n2 = cross(true);
  const main = n2.roads[0];
  n2.roads[0] = withNodes(road(1, [[-500, 0], [0, 0]], { name: 'Main', hw: 'primary', rank: 5 }), [1, 2]);
  n2.roads.push(withNodes(road(99, [[0, 0], [300, 0], [500, 0]], { name: 'Main', hw: 'primary', rank: 5 }), [2, 9, 3]));
  void main;
  const d2 = links.derive(n2, { project });
  const r2 = links.assignIds(d2.links, JSON.parse(JSON.stringify(r1.registry)), { L, previous: d1.links });
  assert.equal(r2.created, 1); assert.equal(r2.retired, 1);
  const west1 = d1.links.find(l => l.name === 'Main' && l.geom[0][1] < 75.33);
  const west2 = d2.links.find(l => l.name === 'Main' && l.geom[0][1] < 75.33);
  assert.equal(west2.id, west1.id, 'west half unchanged');
  const east1 = d1.links.find(l => l.name === 'Main' && l !== west1);
  const east2 = d2.links.find(l => l.name === 'Main' && l !== west2);
  assert.notEqual(east2.id, east1.id);
  const cw = r2.registry.crosswalk.find(c => c.from === east1.id);
  assert.ok(cw && cw.to[0][0] === east2.id && cw.to[0][1] > 0.95, JSON.stringify(cw));
  assert.equal(r2.registry.retired[east1.id].until, 2);
});

test('a way that runs twice between the same two nodes: each of its links keeps an ID of its own', () => {
  // Two loops at one node: both links would have the signature "way:node>node".
  const loops = () => net([withNodes(road(40, [[0, 0], [100, 0], [100, 100], [0, 0], [-200, 0], [-200, 100], [0, 0]], { name: 'Loops' }), [1, 2, 3, 1, 4, 5, 1])]);
  const d = links.derive(loops(), { project });
  assert.equal(d.links.length, 2); assert.equal(new Set(d.links.map(l => l.sig)).size, 2);
  const r = links.assignIds(d.links, null, { L }), ids = d.links.map(l => l.id);
  assert.equal(new Set(ids).size, 2);
  const again = links.derive(loops(), { project });
  const r2 = links.assignIds(again.links, JSON.parse(JSON.stringify(r.registry)), { L, previous: d.links });
  assert.deepEqual(again.links.map(l => l.id), ids, 'the same network gives the same IDs'); assert.equal(r2.created, 0); assert.equal(r2.retired, 0);
});

test('ward attribution: every metre once, split exactly at the ward boundary', () => {
  const W = [
    { id: 'W001', properties: { name: 'West' }, geometry: { type: 'Polygon', coordinates: [[[-600, -600], [100, -600], [100, 600], [-600, 600], [-600, -600]].map(([x, y]) => ll(x, y).reverse())] } },
    { id: 'W002', properties: { name: 'East' }, geometry: { type: 'Polygon', coordinates: [[[100, -600], [600, -600], [600, 600], [100, 600], [100, -600]].map(([x, y]) => ll(x, y).reverse())] } },
  ];
  const d = links.derive(cross(true), { project, wards: W });
  const total = d.links.reduce((s, l) => s + l.length, 0);
  const inWards = d.wards.reduce((s, w) => s + w.roadM, 0);
  assert.ok(Math.abs(total - inWards) < 1, `${total} vs ${inWards}`);
  const east = byName(d, 'Main').find(l => l.geom[l.geom.length - 1][1] > 75.33);
  const m = new Map(east.wards);
  assert.ok(Math.abs(m.get('W001') - 100) < 0.5 && Math.abs(m.get('W002') - 400) < 0.5, JSON.stringify(east.wards));
  assert.equal(east.ward, 'W002');
});

test('ambiguity: a road running parallel within 10 m is flagged; a crossing road is not', () => {
  const a = withNodes(road(40, [[-300, 0], [300, 0]], { name: 'A' }), [40, 41]);
  const b = withNodes(road(41, [[-300, 6], [300, 6]], { name: 'B', hw: 'service', rank: 0 }), [42, 43]);
  const c = withNodes(road(42, [[0, -300], [0, 300]], { name: 'C' }), [44, 45]);
  const d = links.derive(net([a, b, c]), { project });
  assert.equal(byName(d, 'A')[0].match, 'low');
  assert.equal(byName(d, 'C')[0].match, 'high');
});

test('metrics: missing observations are never uncongested; frequency, coverage, WCI', () => {
  const W = [{ id: 'W001', properties: { name: 'All' }, geometry: { type: 'Polygon', coordinates: [[[-700, -700], [700, -700], [700, 700], [-700, 700], [-700, -700]].map(([x, y]) => ll(x, y).reverse())] } }];
  const n = cross(true);
  const d = links.derive(n, { project, wards: W });
  links.assignIds(d.links, null, { L });
  const mainW = d.links.find(l => l.name === 'Main' && l.geom[0][1] < 75.33);
  // Main is way 1, 1000 m = 50 bins; bins 0-24 are the west link.
  const mk = (cls) => { const b = new Uint8Array(51); for (let i = 0; i < 25; i++) b[i] = cls; return b; };
  const frames = [
    { date: '2026-12-14', hhmm: '0900', ways: new Map([[1, mk(3)]]) }, // heavy
    { date: '2026-12-14', hhmm: '0915', ways: new Map([[1, mk(1)]]) }, // free flow
    { date: '2026-12-14', hhmm: '0930', ways: new Map() }, // traffic layer missing: no colour at all
    { date: '2026-12-14', hhmm: '0945', ways: new Map([[1, mk(2)]]) }, // slow
  ].map(f => ({ date: f.date, hhmm: f.hhmm, obs: () => obs.decode(obs.encode({ net: n.fetched, bin: 20 }, f.ways)) }));
  const r = LA.analyse({ links: d.links, ways: d.ways, wards: d.wards }, frames, { net: n.fetched });
  const lr = r.links.find(x => x.id === mainW.id);
  assert.equal(lr.seen, 3); assert.equal(lr.valid, 3, 'the snapshot without colour is not a valid observation');
  assert.equal(lr.cong, 2); assert.equal(lr.freq, 0.667);
  assert.equal(lr.index, +(100 * (0.75 + 0 + 0.4) / 3).toFixed(1));
  const w = r.wards[0];
  assert.equal(w.analysedKm, 0.5);
  assert.equal(w.valid, 3, 'ward snapshot without data is left out, not counted as free flow');
  assert.equal(w.pctCongested, 0.667);
  assert.equal(w.wci, +(100 * (0.75 + 0 + 0.4) / 3).toFixed(1));
  assert.equal(w.frequency, 0.667);
  assert.ok(Math.abs(w.coverage - 0.5 / w.roadKm) < 0.002);
  assert.equal(r.totals.used, 4);
  // Excluding the link removes it from both the link table ranking and the ward.
  const r2 = LA.analyse({ links: d.links, ways: d.ways, wards: d.wards }, frames, { net: n.fetched, excluded: new Set([mainW.id]) });
  assert.equal(r2.links.find(x => x.id === mainW.id).conf, 'excluded');
  assert.equal(r2.wards[0].valid, 0);
  assert.equal(r2.wards[0].pctCongested, null);
  // Stale observation files (other network) are reported, not used.
  const r3 = LA.analyse({ links: d.links, ways: d.ways, wards: d.wards }, frames, { net: 'other' });
  assert.equal(r3.totals.staleObs, 4); assert.equal(r3.totals.used, 0);
  // Per-snapshot series of the link.
  const s = LA.linkSeries({ links: d.links, ways: d.ways }, frames, mainW.id);
  assert.deepEqual(s.series.map(x => x.congested), [true, false, false, true]);
  assert.deepEqual(s.series.map(x => x.valid), [true, true, false, true]);
});

test('fixture network: links cover every metre once; bins match context.BIN', () => {
  const n = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'sample-area', 'network.json.gz'))));
  const d = links.derive(n, { project: { bbox: n.bbox } });
  const wayLen = d.ways.reduce((s, w) => s + w.len, 0);
  const linkLen = d.links.reduce((s, l) => s + l.length, 0);
  assert.ok(Math.abs(wayLen - linkLen) < 1, `${wayLen} vs ${linkLen}`);
  assert.ok(d.ways.every(w => w.iv.every(v => v[2] >= 0)), 'every interval belongs to a link');
  assert.ok(d.links.length > 10000 && d.links.length < 20000, String(d.links.length));
  assert.equal(links.BIN, 20); assert.equal(require('../../../app/core/lib/obs').BIN, 20);
  const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'app', 'modules', 'roads', 'lib', 'context.js'), 'utf8');
  assert.match(src, /const \{ BIN \} = obs;/, 'one value for both, of core/lib/obs.js');
});
