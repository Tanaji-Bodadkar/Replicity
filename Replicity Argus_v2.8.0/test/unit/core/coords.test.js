'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../../app/core/lib/coords');

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
const CASES = [
  ['19.8762, 75.3433', 19.8762, 75.3433],
  ['19.8762 75.3433', 19.8762, 75.3433],
  ['(19.8762,75.3433)', 19.8762, 75.3433],
  ['-33.8688;151.2093', -33.8688, 151.2093],
  ['19.8762N 75.3433E', 19.8762, 75.3433],
  ['N 19.8762, E 75.3433', 19.8762, 75.3433],
  ['19.8762° N, 75.3433° E', 19.8762, 75.3433],
  ['19°52\'34.3"N 75°20\'36.0"E', 19 + 52 / 60 + 34.3 / 3600, 75 + 20 / 60 + 36 / 3600],
  ['19 52 34.3 N 75 20 36 E', 19 + 52 / 60 + 34.3 / 3600, 75 + 20 / 60 + 36 / 3600],
  ['19°52.572\'N 75°20.600\'E', 19 + 52.572 / 60, 75 + 20.6 / 60],
  ['33°52′07.7″S 151°12′33.5″E', -(33 + 52 / 60 + 7.7 / 3600), 151 + 12 / 60 + 33.5 / 3600],
  ['40.7128 north, 74.0060 west', 40.7128, -74.006],
  ['https://www.google.com/maps/@19.8762,75.3433,15z', 19.8762, 75.3433],
  ['https://www.openstreetmap.org/#map=16/19.8762/75.3433', 19.8762, 75.3433],
  ['https://www.openstreetmap.org/?mlat=19.8762&mlon=75.3433', 19.8762, 75.3433],
  ['https://maps.google.com/?q=19.8762,75.3433', 19.8762, 75.3433],
  ['geo:19.8762,75.3433', 19.8762, 75.3433],
];

test('recognises the common coordinate notations', () => {
  for (const [s, lat, lon] of CASES) {
    const r = C.parse(s);
    assert.ok(r, `parsed: ${s}`);
    assert.ok(near(r.lat, lat) && near(r.lon, lon), `${s} -> ${JSON.stringify(r)}`);
  }
});

test('longitude-first input is detected from hemispheres or ranges', () => {
  const a = C.parse('75°20\'36"E 19°52\'34"N');
  assert.ok(a.swapped && near(a.lat, 19 + 52 / 60 + 34 / 3600, 1e-6));
  const b = C.parse('151.2093, -33.8688');
  assert.ok(b.swapped && near(b.lat, -33.8688) && near(b.lon, 151.2093));
});

test('place names and ambiguous numbers are not coordinates', () => {
  for (const s of ['Pune', 'Kranti Chowk', 'MG Road 12', '19 75', '100, 200', 'N19.5 N20.1', '', '   ', 'Sector 21, Navi Mumbai', '91.5, 181']) assert.equal(C.parse(s), null, s);
});

test('formatting', () => {
  assert.equal(C.format(19.8762, 75.3433, 4), '19.8762° N, 75.3433° E');
  assert.equal(C.formatDms(19.876194, 75.343333), '19°52′34.3″N 75°20′36.0″E');
  assert.equal(C.formatDms(-0.999999, -0.999999), '1°00′00.0″S 1°00′00.0″W');
});
