'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ZipWriter, readZip, crc32 } = require('../../app/src/zip');
const { toCsv } = require('../../app/src/csv');
const G = require('../../app/src/geojson');

test('crc32 matches the reference value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xCBF43926);
});

test('zip round trip in memory and on disk, with UTF-8 names and streamed files', () => {
  const big = Buffer.alloc(3 * 1024 * 1024);
  for (let i = 0; i < big.length; i++) big[i] = (i * 31) & 255;
  const w = new ZipWriter(null);
  w.add('hello.txt', 'Hello, Argus!\n'.repeat(50));
  w.add('छत्रपती संभाजीनगर/नकाशा.json', JSON.stringify({ a: 1 }));
  w.add('bin.dat', big, { compress: false });
  const buf = w.finish();
  const files = readZip(buf);
  assert.equal(files.get('hello.txt').toString(), 'Hello, Argus!\n'.repeat(50));
  assert.deepEqual(JSON.parse(files.get('छत्रपती संभाजीनगर/नकाशा.json').toString()), { a: 1 });
  assert.ok(files.get('bin.dat').equals(big));
  assert.throws(() => new ZipWriter(null).add('a', 'x').add('a', 'y'), /Duplicate/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'argus-zip-'));
  const src = path.join(dir, 'big.bin');
  const large = Buffer.alloc(40 * 1024 * 1024, 3);
  fs.writeFileSync(src, large);
  const out = path.join(dir, 'out.zip');
  const z = new ZipWriter(out);
  z.add('readme.txt', 'raw files follow');
  z.addFile('frames/big.bin', src); // > 32 MiB: streamed and stored
  z.finish();
  const back = readZip(fs.readFileSync(out));
  assert.ok(back.get('frames/big.bin').equals(large));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('readZip rejects corrupt data', () => {
  const buf = new ZipWriter(null).add('a.txt', 'x'.repeat(500)).finish();
  const bad = Buffer.from(buf);
  bad[40] ^= 0xFF; // flip a byte inside the deflated data
  assert.throws(() => readZip(bad));
  assert.throws(() => readZip(Buffer.from('not a zip')), /Not a ZIP/);
});

test('csv quoting, BOM and formula-injection guard', () => {
  const s = toCsv(['name', 'value', 'note'], [
    { name: 'Jalna Road', value: 12.5, note: 'ok' },
    { name: 'Road, "A"', value: -3, note: 'line1\nline2' },
    { name: '=HYPERLINK("x")', value: null, note: '-12.5' },
    ['@cmd', true, ' padded '],
  ]);
  assert.ok(s.startsWith('﻿name,value,note\r\n'));
  const lines = s.slice(1).split('\r\n');
  assert.equal(lines[1], 'Jalna Road,12.5,ok');
  assert.equal(lines[2], '"Road, ""A""",-3,"line1\nline2"');
  assert.equal(lines[3], '"\'=HYPERLINK(""x"")",,-12.5');
  assert.equal(lines[4], "'@cmd,true,\" padded \"");
  assert.ok(!toCsv(['a'], [], { bom: false }).startsWith('﻿'));
});

test('geojson builders produce valid RFC 7946 collections', () => {
  const feats = [
    G.feature(G.point(19.87612345, 75.34331234), { name: 'Kranti Chowk', count: 3, tags: ['a', 'b'], at: new Date('2026-12-14T04:00:00Z'), nested: { x: 1 } }),
    G.feature(G.lineFromLatLon([[19.87, 75.34], [19.87, 75.34], [19.88, 75.35]]), { road: 'Jalna Road' }),
    G.feature(G.polygonFromLatLonRings([[[19.8, 75.2], [19.8, 75.3], [19.9, 75.3], [19.9, 75.2], [19.8, 75.2]]]), { cls: 'residential' }),
  ];
  const fc = G.collection(feats, { name: 'test' });
  assert.deepEqual(G.validate(fc), []);
  assert.deepEqual(fc.features[0].geometry.coordinates, [75.343312, 19.876123]);
  assert.equal(fc.features[0].properties.tags, 'a; b');
  assert.equal(fc.features[0].properties.at, '2026-12-14T04:00:00.000Z');
  assert.equal(typeof fc.features[0].properties.nested, 'string');
  assert.equal(fc.features[1].geometry.coordinates.length, 2, 'duplicate positions removed');
  assert.deepEqual(fc.bbox, [75.2, 19.8, 75.35, 19.9]);
  assert.equal(G.lineFromLatLon([[1, 2], [1, 2]]), null);
  const cw = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]] } }] };
  assert.ok(G.validate(cw).some(e => /clockwise/.test(e)));
});
