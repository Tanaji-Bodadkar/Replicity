'use strict';
// The v0.2 imaging pipeline uses less memory; this proves it classifies exactly like v0.1 by running the
// original v0.1 module (kept in Replicity-Argus-0.1-Windows-x64/) on the same randomised traffic images.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const v2 = require('../../../app/core/lib/imaging');

const V01 = path.join(__dirname, '..', '..', '..', 'Replicity-Argus-0.1-Windows-x64', 'Replicity Argus', 'resources', 'app', 'core', 'lib', 'imaging.js');
const v1 = fs.existsSync(V01) ? require(V01) : null;

// Deterministic PRNG.
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const COLORS = { free: [0x16, 0xE0, 0x98], slow: [0xF8, 0xC8, 0x40], heavy: [0xE8, 0x18, 0x18], severe: [0x78, 0x20, 0x20], label: [0xF8, 0x90, 0x40] };

// Synthetic traffic mosaic: grey base map, coloured road strokes, icon blobs, label specks.
function makeImages(W, H, seed) {
  const R = rng(seed);
  const normal = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) { normal[i * 4] = 0xE9; normal[i * 4 + 1] = 0xEB; normal[i * 4 + 2] = 0xEE; normal[i * 4 + 3] = 255; }
  const traffic = Buffer.from(normal);
  const put = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const p = (y * W + x) * 4; traffic[p] = c[2]; traffic[p + 1] = c[1]; traffic[p + 2] = c[0]; };
  const kinds = ['free', 'slow', 'heavy', 'severe'];
  for (let k = 0; k < 40; k++) { // roads
    let x = R() * W, y = R() * H; const a = R() * Math.PI * 2, len = 30 + R() * 300, wd = 2 + Math.floor(R() * 4);
    let c = COLORS[kinds[Math.floor(R() * 4)]];
    for (let t = 0; t < len; t++) {
      if (R() < 0.02) c = COLORS[kinds[Math.floor(R() * 4)]];
      for (let d = -wd; d <= wd; d++) put(Math.round(x - Math.sin(a) * d * 0.5), Math.round(y + Math.cos(a) * d * 0.5), c);
      x += Math.cos(a); y += Math.sin(a);
    }
  }
  for (let k = 0; k < 12; k++) { // incident icons: filled blobs ~20 px
    const cx = Math.floor(R() * W), cy = Math.floor(R() * H), c = COLORS[R() < 0.5 ? 'heavy' : 'slow'];
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) if (dx * dx + dy * dy <= 100) put(cx + dx, cy + dy, c);
  }
  for (let k = 0; k < 300; k++) { const c = COLORS[R() < 0.5 ? 'label' : 'severe']; const x = Math.floor(R() * W), y = Math.floor(R() * H); for (let d = 0; d < 4; d++) put(x + d, y, c); }
  return { normal, traffic };
}

test('v0.2 classification, spots and pooling are identical to v0.1', { skip: !v1 && 'v0.1 source not present' }, () => {
  for (const [W, H, seed] of [[512, 384, 1], [777, 513, 42], [256, 256, 7], [1024, 640, 2026]]) {
    const { normal, traffic } = makeImages(W, H, seed);
    const a = v1.classify(traffic, normal, W, H, {});
    const b = v2.classify(traffic, normal, W, H, {});
    assert.ok(Buffer.from(a).equals(Buffer.from(b)), `classes differ for ${W}x${H} seed ${seed}`);
    assert.deepEqual(v2.stats(b), v1.stats(a));
    for (const sens of [{ minBlockWeight: 3, minSpotWeight: 55 }, { minBlockWeight: 6, minSpotWeight: 160 }]) assert.deepEqual(v2.findSpots(b, W, H, sens), v1.findSpots(a, W, H, sens));
    const pa = v1.poolMax(a, W, H, 2), pb = v2.poolMax(b, W, H, 2);
    assert.ok(Buffer.from(pa.cls).equals(Buffer.from(pb.cls)));
    // Overlay-style (alpha) classification as well.
    const ov = Buffer.from(traffic);
    for (let i = 3; i < ov.length; i += 4) ov[i] = (ov[i - 1] === 0xEE && ov[i - 2] === 0xEB) ? 0 : 255;
    assert.ok(Buffer.from(v1.classify(ov, null, W, H, { overlay: true })).equals(Buffer.from(v2.classify(ov, null, W, H, { overlay: true }))));
  }
});

test('small-component removal leaves no flag bits behind and handles huge components', () => {
  const W = 2000, H = 1500;
  const cls = new Uint8Array(W * H);
  for (let y = 100; y < 1400; y++) for (let x = 100; x < 1900; x++) if (x % 7 === 0 || y % 7 === 0) cls[y * W + x] = 2; // one connected grid of lines
  cls[5 * W + 5] = 3; // isolated speck
  const before = cls.reduce((s, v) => s + (v ? 1 : 0), 0);
  const removed = v2.removeSmallComponents(cls, W, H, 14);
  assert.equal(removed, 1);
  assert.equal(cls[5 * W + 5], 0);
  assert.ok(cls.every(v => v <= 4), 'no SEEN bits left');
  assert.equal(cls.reduce((s, v) => s + (v ? 1 : 0), 0), before - 1);
});
