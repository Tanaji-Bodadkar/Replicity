'use strict';
// Subpaths: spreadsheet reading (XLSX with shared strings and merged cells, CSV), column detection for the layouts
// seen in practice (one header row, two header rows, a results file with one row per collection time), routing over
// a synthetic network (one-way streets, same-road paths, via points, errors), measurement along the route
// (lengths by class, unobserved ≠ free flow, coverage and congestion rules), and the exports.
// No network access; the real project data are not used.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ZipWriter } = require('../../../app/core/lib/zip');
const T = require('../../../app/core/lib/tableread');
const SP = require('../../../app/modules/subpaths/lib/subpaths');
const geo = require('../../../app/core/lib/geo');

// ---------- a minimal XLSX built in memory ----------
function xlsx(sheetRows, opts = {}) {
  const shared = [];
  const si = s => { let i = shared.indexOf(s); if (i < 0) { i = shared.length; shared.push(s); } return i; };
  const col = c => { let t = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) t = String.fromCharCode(65 + ((n - 1) % 26)) + t; return t; };
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const rowsXml = sheetRows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => v == null ? '' : typeof v === 'number'
    ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="s"><v>${si(v)}</v></c>`).join('')}</row>`).join('');
  const merges = (opts.merges || []).map(m => `<mergeCell ref="${m}"/>`).join('');
  const z = new ZipWriter();
  z.add('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  z.add('xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${opts.name || 'Subpaths'}" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  z.add('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
  z.add('xl/sharedStrings.xml', `<?xml version="1.0"?><sst>${shared.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`);
  z.add('xl/worksheets/sheet1.xml', `<?xml version="1.0"?><worksheet><sheetData>${rowsXml}</sheetData>${merges ? `<mergeCells>${merges}</mergeCells>` : ''}</worksheet>`);
  return z.toBuffer();
}

test('XLSX: shared strings, numbers, merged cells and a title above the header', () => {
  const rows = [
    ['Phase 1 subpaths (title row)'],
    [],
    ['Route', 'Subpath', 'Direction', 'From', 'To', 'Start Lat', 'Start Long', 'End Lat', 'End Long', 'Length (km)'],
    ['1. A - B', 143952, 'A to B', 'A', 'B', 26.900392, 80.873282, 26.872926, 80.910974, 5.67],
    [null, 143955, 'B to A', 'B', 'A', 26.872832, 80.910895, 26.900151, 80.873093, 5.67],
  ];
  const t = T.readTable(xlsx(rows, { merges: ['A4:A5'] }), 'p.xlsx');
  assert.equal(t.format, 'XLSX');
  assert.equal(t.sheets[0].merged, 1);
  assert.equal(t.sheets[0].rows[4][0], '1. A - B', 'merged route name filled into the second row');
  const p = SP.parseFile(xlsx(rows, { merges: ['A4:A5'] }), 'p.xlsx', { bbox: { s: 26.8, w: 80.8, n: 27, e: 81 } });
  assert.equal(p.ok, true);
  assert.equal(p.headerRow, 2);
  assert.deepEqual([p.roles.ref, p.roles.route, p.roles.name, p.roles.from, p.roles.to, p.roles.startLat, p.roles.startLon, p.roles.endLat, p.roles.endLon, p.roles.length], [1, 0, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(p.lengthUnit, 'km');
  assert.equal(p.defs.length, 2);
  assert.deepEqual(p.defs[0], { row: 4, ref: '143952', route: '1. A - B', name: 'A to B', from: 'A', to: 'B', start: { lat: 26.900392, lon: 80.873282 }, end: { lat: 26.872926, lon: 80.910974 }, refLengthM: 5670 });
  assert.equal(p.defs[1].route, '1. A - B');
  assert.ok(p.warnings.some(w => /merged cell/.test(w)));
});

test('Two header rows ("Start" over "Latitude") and a metres column preferred over km', () => {
  const rows = [
    ['Subpath Name', 'Start', null, 'End', null, 'Distance(m)', 'Distance (Km)'],
    ['Subpath Name', 'Latitude', 'Longitude', 'Latitude', 'Longitude', 'Distance(m)', 'Distance (Km)'],
    ['R01', 26.8599478172539, 80.968383607803, 26.8606656358392, 80.9389717469372, 3181, 3.18],
  ];
  const p = SP.parseFile(xlsx(rows, { merges: ['B1:C1', 'D1:E1'] }), 'v45.xlsx');
  assert.equal(p.ok, true);
  assert.equal(p.headerRow, 1);
  assert.equal(p.twoRow, true);
  assert.deepEqual([p.roles.startLat, p.roles.startLon, p.roles.endLat, p.roles.endLon, p.roles.ref, p.roles.length], [1, 2, 3, 4, 0, 5]);
  assert.equal(p.lengthUnit, 'm');
  assert.equal(p.defs[0].ref, 'R01');
  assert.equal(p.defs[0].refLengthM, 3181);
  assert.equal(p.defs[0].start.lat, 26.859948);
});

test('CSV results file: one row per collection time is merged, unit read from values, quotes and semicolons', () => {
  const csv = 'subpath_id,route,subpath,start_lat,start_lon,end_lat,end_lon,travel_time,distance,api_distance\r\n' +
    '143952,"1. A - B, north",143952,26.900392,80.873282,26.872926,80.910974,16.81,5670.0,5663.4\r\n' +
    '143952,"1. A - B, north",143952,26.900392,80.873282,26.872926,80.910974,17.20,5670.0,5660.1\r\n' +
    '143955,"1. A - B, north",143955,26.872832,80.910895,26.900151,80.873093,17.94,5670.0,5732.12\r\n';
  const p = SP.parseFile(Buffer.from(csv), 'tt.csv');
  assert.equal(p.ok, true);
  assert.equal(p.format, 'CSV');
  assert.equal(p.roles.ref, 0, 'subpath_id preferred over subpath');
  assert.equal(p.roles.length, 8, 'distance, not api_distance');
  assert.equal(p.lengthUnit, 'm');
  assert.equal(p.defs.length, 2);
  assert.equal(p.defs[0].route, '1. A - B, north');
  assert.ok(p.warnings.some(w => /repeats an earlier subpath/.test(w)));
  const semi = T.readTable(Buffer.from('a;b;c\n"x;y";2;"he said ""hi"""\n'), 's.csv');
  assert.deepEqual(semi.sheets[0].rows[1], ['x;y', '2', 'he said "hi"']);
});

test('Swapped latitude/longitude fixed with the project area; map links used when coordinate columns are missing; bad rows skipped', () => {
  const bbox = { s: 26.8, w: 80.8, n: 27, e: 81 };
  const csv = 'id,start lat,start lon,end lat,end lon\nS1,80.873282,26.900392,80.910974,26.872926\nS2,abc,1,2,3\n';
  const p = SP.parseFile(Buffer.from(csv), 'x.csv', { bbox });
  assert.equal(p.defs.length, 1);
  assert.deepEqual(p.defs[0].start, { lat: 26.900392, lon: 80.873282 });
  assert.ok(p.warnings.some(w => /wrong way round/.test(w)));
  assert.deepEqual(p.skipped, [{ row: 3, reason: 'No start and end coordinates' }]);
  const u = SP.parseFile(Buffer.from('name,link\nX,"https://www.google.com/maps/dir/26.900392,80.873282/26.872926,80.910974"\n'), 'u.csv');
  assert.equal(u.ok, true);
  assert.equal(u.defs[0].end.lon, 80.910974);
  const none = SP.parseFile(Buffer.from('a,b\n1,2\n'), 'n.csv');
  assert.equal(none.ok, false);
  assert.match(none.error, /No start and end coordinate columns/);
});

test('Store: add, update by ID on re-import, reverse, remove keeps a copy', () => {
  const s = { seq: 0, items: [], removed: [], imports: [] };
  const parsed = { ok: true, format: 'CSV', sheet: 'x', skipped: [], defs: [{ row: 2, ref: 'P1', route: 'R', name: 'A to B', from: 'A', to: 'B', start: { lat: 26.9, lon: 80.87 }, end: { lat: 26.87, lon: 80.91 }, refLengthM: 5000 }] };
  let r = SP.applyImport(s, parsed, { file: 'a.csv' });
  assert.equal(r.added, 1);
  assert.equal(s.items[0].id, 'SP0001');
  parsed.defs[0].refLengthM = 5100;
  r = SP.applyImport(s, parsed, { file: 'a.csv', mode: 'update' });
  assert.equal(r.updated, 1);
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].refLengthM, 5100);
  r = SP.applyImport(s, parsed, { file: 'a.csv', mode: 'add' });
  assert.equal(s.items.length, 2);
  const rev = SP.reverseOf(s.items[0]);
  assert.deepEqual([rev.ref, rev.start, rev.from, rev.name], ['P1-R', s.items[0].end, 'B', 'B to A']);
  assert.equal(SP.removeItems(s, ['SP0002'], 'test'), 1);
  assert.equal(s.items.length, 1);
  assert.equal(s.removed[0].id, 'SP0002');
  assert.throws(() => SP.clean({ start: { lat: 26.9, lon: 80.87 }, end: { lat: 26.9, lon: 80.87 } }), /same place/);
  assert.throws(() => SP.clean({ start: { lat: 95, lon: 80.87 }, end: { lat: 26.9, lon: 80.8 } }), /start point/);
});

// ---------- a synthetic network ----------
// A 3 × 3 grid of 500 m blocks around (26.85, 80.95). Horizontal streets run west→east, vertical streets south→north.
// The middle horizontal street (row 1) is one-way eastbound; everything else is two-way.
const LAT0 = 26.85, LON0 = 80.95;
const L0 = geo.makeLocal(LAT0, LON0);
const P = (x, y) => { const q = L0.inv(x, y); return [+q.lat.toFixed(7), +q.lon.toFixed(7)]; };
function grid() {
  const roads = [];
  let id = 1000;
  const node = (i, j) => 1 + i * 10 + j;   // node (column i, row j)
  for (let j = 0; j < 3; j++) for (let i = 0; i < 2; i++) roads.push({ id: id++, name: `Row ${j}`, ref: '', hw: 'secondary', rank: 4, oneway: j === 1, nodes: [node(i, j), node(i + 1, j)], geom: [P(i * 500, j * 500), P((i + 1) * 500, j * 500)] });
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) roads.push({ id: id++, name: `Col ${i}`, ref: '', hw: 'residential', rank: 1, oneway: false, nodes: [node(i, j), node(i, j + 1)], geom: [P(i * 500, j * 500), P(i * 500, (j + 1) * 500)] });
  const q0 = L0.inv(-100, -100), q1 = L0.inv(1100, 1100);
  return { net: { fetched: 'NET1', roads }, bbox: { s: q0.lat, w: q0.lon, n: q1.lat, e: q1.lon } };
}
const at = (x, y) => { const [lat, lon] = P(x, y); return { lat, lon }; };

test('Routing: one-way streets respected, same-road path, via point, errors', () => {
  const { net, bbox } = grid();
  const G = SP.buildGraph(net, bbox, 'shortest');
  // Along the one-way middle row eastbound: direct, 800 m (from x=100 to x=900 at y=500).
  const east = SP.route(G, { start: at(100, 500), end: at(900, 500), refLengthM: 800 });
  assert.equal(east.ok, true);
  assert.ok(Math.abs(east.lengthM - 800) < 1, `eastbound ${east.lengthM}`);
  assert.equal(east.check, 'Within 5%');
  assert.equal(east.onewayShare, 1);
  // Westbound on the same street is not allowed: the route leaves it, uses a parallel row and comes back.
  const west = SP.route(G, { start: at(900, 500), end: at(100, 500), refLengthM: 800 });
  assert.equal(west.ok, true);
  assert.ok(west.lengthM > 1700, `westbound detour ${west.lengthM}`);
  assert.equal(west.check, 'Mismatch (over 10%)');
  assert.ok(west.names.some(n => /Col/.test(n.name)));
  // Two-way bottom row, both directions direct.
  const b1 = SP.route(G, { start: at(900, 0), end: at(100, 0) });
  assert.ok(Math.abs(b1.lengthM - 800) < 1);
  assert.equal(b1.onewayShare, 0);
  assert.equal(b1.check, 'No reference length');
  // A via point forces the route through the top row.
  const via = SP.route(G, { start: at(0, 250), end: at(1000, 250), via: [at(500, 1000)] });
  assert.equal(via.ok, true);
  assert.ok(Math.abs(via.lengthM - (750 + 1000 + 750)) < 2, `via ${via.lengthM}`);
  // Snap distance and errors.
  const off = SP.route(G, { start: at(100, 520), end: at(900, 520) }, { snapRadius: 50 });
  assert.ok(Math.abs(off.snapStartM - 20) < 0.5);
  const far = SP.route(G, { start: at(250, 250), end: at(900, 0) }, { snapRadius: 50 });
  assert.equal(far.ok, false);
  assert.match(far.message, /No mapped road within 50 m of the start/);
  // Preference for main roads: the residential columns count 1.25×, which never makes a route shorter in metres.
  const Gm = SP.buildGraph(net, bbox, 'main');
  const m = SP.route(Gm, { start: at(900, 500), end: at(100, 500) });
  assert.ok(m.ok && m.lengthM >= west.lengthM - 1);
});

test('Measurement: lengths by class, unobserved is not free flow, coverage and congestion thresholds', () => {
  const { net, bbox } = grid();
  const G = SP.buildGraph(net, bbox, 'shortest');
  const it = { id: 'SP0001', start: at(0, 0), end: at(1000, 0) };   // bottom row, ways 1000 (0–500 m) and 1001 (500–1000 m)
  const rt = SP.route(G, it);
  assert.ok(Math.abs(rt.lengthM - 1000) < 0.5);
  const cells = SP.cellsOf(rt);
  assert.equal(cells.length, 50, '25 bins of 20 m on each way');
  // Way 1000: bins 0–9 free, 10–14 slow, 15–19 heavy, 20–24 not observed. Way 1001: bins 0–4 severe, rest free.
  const w1 = new Uint8Array(26); w1.fill(1, 0, 10); w1.fill(2, 10, 15); w1.fill(3, 15, 20);
  const w2 = new Uint8Array(26); w2.fill(4, 0, 5); w2.fill(1, 5, 25);
  const ways = new Map([[1000, w1], [1001, w2]]);
  const ms = SP.measure(rt, cells, ways, { 1: 0, 2: 0.4, 3: 0.75, 4: 1 });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.6, `${a} vs ${b}`);
  near(ms.len[0], 100); near(ms.len[1], 600); near(ms.len[2], 100); near(ms.len[3], 100); near(ms.len[4], 100);
  near(ms.observedM, 900);
  assert.ok(Math.abs(ms.coverage - 0.9) < 0.001);
  assert.ok(Math.abs(ms.congShare - 300 / 900) < 0.002);
  assert.ok(Math.abs(ms.index - 100 * (0.4 * 100 + 0.75 * 100 + 1 * 100) / 900) < 0.2);
  assert.equal(ms.worst, 4);
  near(ms.longestM, 200);   // slow + heavy run on way 1000 (bins 10–19)
  // analyse(): a snapshot without observations is "missing", one from another network is "stale", neither is free flow.
  const frames = [
    { date: '2026-12-18', hhmm: '1300', obs: () => ({ header: { net: 'NET1', takenAt: '2026-12-18T07:30:00Z' }, ways }) },
    { date: '2026-12-18', hhmm: '1305', obs: () => ({ header: { net: 'NET1' }, ways: new Map([[1000, new Uint8Array(26).fill(1)]]) }) },   // only half the route coloured
    { date: '2026-12-18', hhmm: '1310', obs: () => null },
    { date: '2026-12-18', hhmm: '1315', obs: () => ({ header: { net: 'OLD' }, ways }) },
  ];
  const res = SP.analyse(G, [it], frames, { net: 'NET1', intervalMin: 5, settings: { linkMinCoverage: 0.5, linkCongShare: 0.3 }, detail: { id: 'SP0001', key: '2026-12-18 1300' } });
  assert.deepEqual([res.frames, res.used, res.missing, res.stale], [4, 2, 1, 1]);
  const s = res.items[0].summary;
  assert.equal(s.valid, 2, 'coverage 0.9 and 0.5 both reach the 50% threshold');
  assert.equal(s.congested, 1, 'only the first snapshot has a congested share of at least 30%');
  assert.equal(s.freq, 0.5);
  assert.equal(s.congHours, 0.08);
  assert.deepEqual(res.items[0].series.map(x => x.status), ['ok', 'ok', 'missing', 'stale']);
  assert.ok(res.detail.runs.length >= 5);
  assert.deepEqual(res.detail.runs[0], [0, 200, 1]);
  const prof = res.items[0].profile;
  assert.equal(prof[0][2], 0, 'first 200 m observed twice, never congested');
  assert.ok(prof.some(p => p[2] === 100), 'the slow/heavy/severe bins were congested whenever observed');
  // Exports.
  const items = [Object.assign({ ref: 'P1', route: 'Bottom', name: 'W to E', from: 'W', to: 'E', refLengthM: 1000 }, it)];
  const csv = SP.seriesCsv(items, res, { timezone: 'Asia/Kolkata' });
  const lines = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(lines.length, 1 + 4);
  assert.match(lines[0], /^subpath_id,argus_id,route/);
  assert.match(lines[1], /2026-12-18T13:00:00\+05:30/);
  assert.match(lines[3], /no road observations yet/);
  const sum = SP.summaryCsv(items, res).replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(sum.length, 2);
  const gj = JSON.parse(SP.geojson(items, res, { project: 'T' }));
  assert.equal(gj.features.length, 1);
  assert.equal(gj.features[0].geometry.type, 'LineString');
});

test('Local time with offset for exports', () => {
  assert.equal(SP.localIso('2026-12-18', '1300', 'Asia/Kolkata'), '2026-12-18T13:00:00+05:30');
  assert.equal(SP.localIso('2026-12-18', '1300', null), '2026-12-18T13:00:00');
});
