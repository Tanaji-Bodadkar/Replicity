'use strict';
// Pixel work on raw BGRA buffers: stitching tiles, classifying traffic colours,
// finding congested spots, and building preview / "congested roads marked" images.

const TILE = 256;

// Traffic classes stored in masks.
const NONE = 0, FREE = 1, SLOW = 2, HEAVY = 3, SEVERE = 4;
const WEIGHT = [0, 0, 1, 2, 3];

function stitch(tiles, nx, ny) {
  const W = nx * TILE, H = ny * TILE;
  const out = Buffer.alloc(W * H * 4, 0);
  for (let ty = 0; ty < ny; ty++) {
    for (let tx = 0; tx < nx; tx++) {
      const t = tiles[ty * nx + tx];
      if (!t) {
        // Missing tile: neutral grey so it is obvious, never mistaken for traffic.
        for (let y = 0; y < TILE; y++) {
          const row = ((ty * TILE + y) * W + tx * TILE) * 4;
          for (let x = 0; x < TILE; x++) { const p = row + x * 4; out[p] = out[p + 1] = out[p + 2] = 205; out[p + 3] = 255; }
        }
        continue;
      }
      for (let y = 0; y < TILE; y++) {
        t.copy(out, ((ty * TILE + y) * W + tx * TILE) * 4, y * TILE * 4, (y + 1) * TILE * 4);
      }
    }
  }
  return { buf: out, width: W, height: H };
}

// Hue in degrees, saturation 0-1, value 0-1 from 8-bit RGB.
function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (mx === 0) return [0, 0, 0];
  let h = 0;
  if (d > 0) {
    if (mx === r) h = 60 * (((g - b) / d) % 6);
    else if (mx === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
  }
  return [h, d / mx, mx / 255];
}

// Calibrated on Google traffic tiles over Chh. Sambhajinagar (12 Dec 2026):
// line pixels free #16E098, slow #F8C840/#F8C028, heavy #F04840/#E81818, severe #A82020/#782020.
// Food/shop label colours (#F89040, #F8B080, #D0A870, pink #F86068) fall outside these bands.
function classOf(r, g, b) {
  const [h, s, v] = hsv(r, g, b);
  if (s < 0.40 || v < 0.28) return NONE;
  if (h >= 125 && h <= 180) return v >= 0.45 ? FREE : NONE;
  if (h >= 38 && h <= 60) return (s >= 0.45 && v >= 0.80) ? SLOW : NONE;
  if (h < 15 || h >= 345) {
    if (s < 0.55) return NONE;
    if (v >= 0.72) return s >= 0.66 ? HEAVY : NONE;
    return v >= 0.30 ? SEVERE : NONE;
  }
  return NONE;
}

// Traffic lines are long connected strokes; label glyphs and pins are tiny blobs.
// Remove 8-connected coloured components whose bounding box is under minExt px.
// Memory: v0.1 allocated 9 bytes per pixel here (seen + two Int32 work arrays). Now the "seen" flag is
// the top bit of the class byte (classes are 0-4), the stack grows on demand, and only components that
// can still be small are recorded (at most minExt² pixels). Results are identical.
const SEEN = 0x80;
function grow(a) { const b = new Int32Array(a.length * 2); b.set(a); return b; }
function removeSmallComponents(cls, w, h, minExt = 14) {
  const n = w * h;
  let stack = new Int32Array(1 << 15);
  const comp = new Int32Array(minExt * minExt + 1);
  let removed = 0;
  for (let s = 0; s < n; s++) {
    if (!cls[s] || (cls[s] & SEEN)) continue;
    let sp = 0, cn = 0, small = true, minx = w, maxx = -1, miny = h, maxy = -1;
    stack[sp++] = s; cls[s] |= SEEN;
    while (sp) {
      const q = stack[--sp];
      const qx = q % w, qy = (q / w) | 0;
      if (small) {
        if (qx < minx) minx = qx; if (qx > maxx) maxx = qx; if (qy < miny) miny = qy; if (qy > maxy) maxy = qy;
        if (maxx - minx + 1 >= minExt || maxy - miny + 1 >= minExt || cn >= comp.length) small = false;
        else comp[cn++] = q;
      }
      for (let dy = -1; dy <= 1; dy++) {
        const yy = qy + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = qx + dx;
          if (xx < 0 || xx >= w) continue;
          const t = yy * w + xx;
          if (cls[t] && !(cls[t] & SEEN)) {
            cls[t] |= SEEN;
            if (sp === stack.length) stack = grow(stack);
            stack[sp++] = t;
          }
        }
      }
    }
    if (small) { for (let k = 0; k < cn; k++) cls[comp[k]] = 0; removed += cn; }
  }
  for (let i = 0; i < n; i++) cls[i] &= 0x7F;
  return removed;
}

// traffic, normal: BGRA buffers of the same size. normal may be null (overlay-only providers use alpha).
function classify(traffic, normal, width, height, opts = {}) {
  const n = width * height;
  const cls = new Uint8Array(n);
  const overlay = !!opts.overlay;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const b = traffic[p], g = traffic[p + 1], r = traffic[p + 2];
    if (overlay) {
      if (traffic[p + 3] < 110) continue;
    } else if (normal) {
      const d = Math.abs(b - normal[p]) + Math.abs(g - normal[p + 1]) + Math.abs(r - normal[p + 2]);
      if (d < 30) continue;
    }
    cls[i] = classOf(r, g, b);
  }
  removeIcons(cls, width, height);
  removeSmallComponents(cls, width, height, opts.minExtent || 14);
  return cls;
}

// Incident markers (cones, crash icons) are filled blobs ~20 px across; traffic lines
// are 4-7 px wide, so even two crossing lines fill < 75% of a 13x13 window.
// Find blob cores, then clear coloured pixels around them.
// Window counts come from running column sums slid down the image (O(width) memory) instead of a
// full-size integral image (4 bytes per pixel in v0.1); the windows and the result are the same.
function removeIcons(cls, w, h) {
  const r = 7, win = 2 * r + 1, lim = Math.round(0.70 * win * win);
  if (w < win || h < win) return 0;
  const colSum = new Int32Array(w);
  for (let y = 0; y < win; y++) { const row = y * w; for (let x = 0; x < w; x++) if (cls[row + x] >= SLOW) colSum[x]++; }
  const cores = [];
  for (let y = r; y < h - r; y++) {
    if (y > r) {
      const add = (y + r) * w, rem = (y - r - 1) * w;
      for (let x = 0; x < w; x++) colSum[x] += (cls[add + x] >= SLOW ? 1 : 0) - (cls[rem + x] >= SLOW ? 1 : 0);
    }
    let sum = 0;
    for (let x = 0; x < win; x++) sum += colSum[x];
    const row = y * w;
    for (let x = r; x < w - r; x++) {
      if (x > r) sum += colSum[x + r] - colSum[x - r - 1];
      if (cls[row + x] >= SLOW && sum >= lim) cores.push(x, y);
    }
  }
  const R2 = 9;
  for (let k = 0; k < cores.length; k += 2) {
    const cx = cores[k], cy = cores[k + 1];
    for (let y = Math.max(0, cy - R2); y <= Math.min(h - 1, cy + R2); y++)
      for (let x = Math.max(0, cx - R2); x <= Math.min(w - 1, cx + R2); x++)
        if (cls[y * w + x] >= SLOW) cls[y * w + x] = 0;
  }
  return cores.length / 2;
}

function stats(cls) {
  const c = [0, 0, 0, 0, 0];
  for (let i = 0; i < cls.length; i++) c[cls[i]]++;
  const traffic = c[1] + c[2] + c[3] + c[4];
  const cong = c[2] + c[3] + c[4];
  return {
    trafficPx: traffic, freePx: c[1], slowPx: c[2], heavyPx: c[3], severePx: c[4],
    ci: traffic ? +((c[2] + 2 * c[3] + 3 * c[4]) / traffic).toFixed(3) : 0,
    slowShare: traffic ? +(cong / traffic).toFixed(4) : 0,
  };
}

// Congested spots: block grid -> threshold -> dilate -> connected components.
function findSpots(cls, w, h, opts = {}) {
  const BS = opts.block || 8;
  const minBlock = opts.minBlockWeight || 4;
  const minSpot = opts.minSpotWeight || 90;
  const dil = opts.dilate || 3;
  const bw = Math.ceil(w / BS), bh = Math.ceil(h / BS);
  const wt = new Float32Array(bw * bh);
  const cnt = new Int32Array(bw * bh * 3);
  for (let y = 0; y < h; y++) {
    const by = (y / BS) | 0;
    for (let x = 0; x < w; x++) {
      const k = cls[y * w + x];
      if (k < SLOW) continue;
      const bi = by * bw + ((x / BS) | 0);
      wt[bi] += WEIGHT[k];
      cnt[bi * 3 + (k - 2)]++;
    }
  }
  const marked = new Uint8Array(bw * bh);
  for (let i = 0; i < marked.length; i++) marked[i] = wt[i] >= minBlock ? 1 : 0;
  // Dilation with a square structuring element.
  const dl = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (!marked[y * bw + x]) continue;
    for (let yy = Math.max(0, y - dil); yy <= Math.min(bh - 1, y + dil); yy++)
      for (let xx = Math.max(0, x - dil); xx <= Math.min(bw - 1, x + dil); xx++) dl[yy * bw + xx] = 1;
  }
  const label = new Int32Array(bw * bh).fill(-1);
  const spots = [];
  const stack = [];
  for (let s = 0; s < dl.length; s++) {
    if (!dl[s] || label[s] >= 0) continue;
    const id = spots.length;
    let minx = 1e9, miny = 1e9, maxx = -1, maxy = -1, weight = 0, sl = 0, hv = 0, sv = 0, sx = 0, sy = 0;
    label[s] = id; stack.push(s);
    while (stack.length) {
      const q = stack.pop();
      const qx = q % bw, qy = (q / bw) | 0;
      if (marked[q]) {
        if (qx < minx) minx = qx; if (qy < miny) miny = qy; if (qx > maxx) maxx = qx; if (qy > maxy) maxy = qy;
        weight += wt[q]; sl += cnt[q * 3]; hv += cnt[q * 3 + 1]; sv += cnt[q * 3 + 2];
        sx += (qx + 0.5) * wt[q]; sy += (qy + 0.5) * wt[q];
      }
      const nb = [q - 1, q + 1, q - bw, q + bw];
      for (let j = 0; j < 4; j++) {
        const t = nb[j];
        if (t < 0 || t >= dl.length) continue;
        if ((j === 0 && qx === 0) || (j === 1 && qx === bw - 1)) continue;
        if (dl[t] && label[t] < 0) { label[t] = id; stack.push(t); }
      }
    }
    spots.push({ minx, miny, maxx, maxy, weight, sl, hv, sv, sx, sy });
  }
  const out = spots
    .filter(s => s.maxx >= 0 && s.weight >= minSpot)
    .sort((a, b) => b.weight - a.weight)
    .map((s, i) => {
      const tot = s.sl + s.hv + s.sv;
      const idx = tot ? (s.sl + 2 * s.hv + 3 * s.sv) / tot : 0;
      return {
        id: i + 1,
        x: s.minx * BS, y: s.miny * BS,
        w: (s.maxx - s.minx + 1) * BS, h: (s.maxy - s.miny + 1) * BS,
        cx: Math.round(s.sx / s.weight * BS), cy: Math.round(s.sy / s.weight * BS),
        weight: Math.round(s.weight), slowPx: s.sl, heavyPx: s.hv, severePx: s.sv,
        index: +idx.toFixed(2),
        level: idx >= 2.2 ? 'Severe' : idx >= 1.5 ? 'Heavy' : 'Moderate',
      };
    });
  return out;
}

// Max-pool the class grid by factor f (keeps thin congested lines visible when shrunk).
function poolMax(cls, w, h, f) {
  const W = Math.ceil(w / f), H = Math.ceil(h / f);
  const out = new Uint8Array(W * H);
  for (let y = 0; y < h; y++) {
    const oy = ((y / f) | 0) * W;
    for (let x = 0; x < w; x++) {
      const k = cls[y * w + x];
      const o = oy + ((x / f) | 0);
      if (k > out[o]) out[o] = k;
    }
  }
  return { cls: out, width: W, height: H };
}

const MARK = { 2: [255, 176, 0], 3: [229, 57, 53], 4: [128, 22, 27] };

// Faded, colourless base map with congested classes painted on top (BGRA out).
function markedImage(normalSmall, poolCls, W, H) {
  const out = Buffer.alloc(W * H * 4);
  for (let i = 0, p = 0; i < W * H; i++, p += 4) {
    const k = poolCls[i];
    if (k >= SLOW) {
      const c = MARK[k];
      out[p] = c[2]; out[p + 1] = c[1]; out[p + 2] = c[0]; out[p + 3] = 255;
    } else {
      const g = 0.11 * normalSmall[p] + 0.59 * normalSmall[p + 1] + 0.30 * normalSmall[p + 2];
      const v = 255 - (255 - g) * 0.62;
      out[p] = out[p + 1] = out[p + 2] = v; out[p + 3] = 255;
    }
  }
  return out;
}

// Class grid -> BGRA (grey levels = class * 50) for lossless PNG storage.
// The congested classes alone, on nothing (BGRA out): laid over a map that is drawn by someone else.
function marksImage(cls, W, H) {
  const out = Buffer.alloc(W * H * 4);
  for (let i = 0, p = 0; i < W * H; i++, p += 4) if (cls[i] >= SLOW) { const c = MARK[cls[i]]; out[p] = c[2]; out[p + 1] = c[1]; out[p + 2] = c[0]; out[p + 3] = 255; }
  return out;
}
function maskToBGRA(cls, w, h) {
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const v = cls[i] * 50; out[p] = out[p + 1] = out[p + 2] = v; out[p + 3] = 255;
  }
  return out;
}
function bgraToMask(buf, w, h) {
  const out = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) out[i] = Math.round(buf[p + 2] / 50);
  return out;
}

module.exports = { TILE, NONE, FREE, SLOW, HEAVY, SEVERE, stitch, classify, classOf, stats, findSpots, poolMax, markedImage, marksImage, maskToBGRA, bgraToMask, removeSmallComponents, removeIcons };
