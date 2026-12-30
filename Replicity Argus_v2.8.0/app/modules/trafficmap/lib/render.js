'use strict';
// Full-resolution crops for spot views: traffic, normal map, and "congested roads marked" (JPEG); "marks" are the congested
// roads alone on a transparent ground (PNG). exact: a PNG too, pixel by pixel as captured.

const path = require('path');
const fs = require('fs');
const { nativeImage } = require('electron');
const P = require('../../../core/lib/projects');
const img = require('../../../core/lib/imaging');
const capture = require('./capture');
const geo = require('../../../core/lib/geo');

// Decoded full-resolution snapshots for zoomed crops. Each can be tens of MB (4 bytes per pixel), so the
// number kept follows the memory profile and the cache empties after a short idle period.
const platform = require('../../../core/lib/platform');
let memory = platform.memoryProfile();
function setMemoryProfile(m) { memory = m || memory; while (cache.size > memory.renderCacheEntries) cache.delete(cache.keys().next().value); }
const cache = new Map(); // key -> { buf, width, height }
let lastUse = 0;
setInterval(() => { if (cache.size && Date.now() - lastUse > memory.renderIdleMs) cache.clear(); }, 30000).unref();
function bitmap(file) {
  lastUse = Date.now();
  if (cache.has(file)) { const v = cache.get(file); cache.delete(file); cache.set(file, v); return v; }
  const im = nativeImage.createFromPath(file);
  if (im.isEmpty()) return null;
  const s = im.getSize();
  const v = { buf: im.toBitmap(), width: s.width, height: s.height };
  cache.set(file, v);
  while (cache.size > memory.renderCacheEntries) cache.delete(cache.keys().next().value);
  return v;
}

function cropBGRA(src, x, y, w, h) {
  const out = Buffer.alloc(w * h * 4, 235);
  for (let yy = 0; yy < h; yy++) {
    const sy = y + yy;
    if (sy < 0 || sy >= src.height) continue;
    const x0 = Math.max(0, x), x1 = Math.min(src.width, x + w);
    if (x1 <= x0) continue;
    src.buf.copy(out, (yy * w + (x0 - x)) * 4, (sy * src.width + x0) * 4, (sy * src.width + x1) * 4);
  }
  return out;
}

// Of the congested pixels of a part, only those that the analysis counted (mask.png, half the size): without the ones outside
// the study area and the specks and signs that it left out.
function onlyFound(cls, mask, x, y, w, h) {
  if (!mask) return;
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const p = yy * w + xx, mx = (x + xx) >> 1, my = (y + yy) >> 1;
    if (cls[p] >= img.SLOW && !(mx >= 0 && my >= 0 && mx < mask.width && my < mask.height && mask.buf[(my * mask.width + mx) * 4 + 2] >= 2 * 50 - 25)) cls[p] = img.NONE;
  }
}

async function crop(project, q) {
  const fdir = P.framePath(project.id, q.date, q.hhmm);
  const frame = P.frame(project.id, q.date, q.hhmm);
  if (!frame) throw new Error('frame not found');
  const x = Math.round(q.x), y = Math.round(q.y), w = Math.max(16, Math.round(q.w)), h = Math.max(16, Math.round(q.h));
  const base = await capture.ensureBase(project, frame.grid);
  let out;
  if (q.mode === 'normal') {
    out = cropBGRA(base.normal, x, y, w, h);
  } else {
    const t = bitmap(path.join(fdir, 'traffic.png'));
    if (!t) throw new Error('traffic image missing');
    const tc = cropBGRA(t, x, y, w, h);
    if (q.mode === 'marked' || q.mode === 'marks') {
      const nc = cropBGRA(base.normal, x, y, w, h);
      const prov = capture.PROVIDERS[project.provider] || capture.PROVIDERS.google;
      const src = prov.overlay ? cropBGRA(bitmap(path.join(fdir, 'overlay.png')), x, y, w, h) : tc;
      const cls = img.classify(src, prov.overlay ? null : nc, w, h, { overlay: prov.overlay });
      onlyFound(cls, bitmap(path.join(fdir, 'mask.png')), x, y, w, h);
      out = q.mode === 'marks' ? img.marksImage(cls, w, h) : img.markedImage(nc, cls, w, h);
    } else out = tc;
  }
  let im = nativeImage.createFromBitmap(out, { width: w, height: h });
  if (q.outW && q.outW !== w) im = im.resize({ width: Math.round(q.outW), height: Math.round(h * q.outW / w), quality: 'best' });
  return q.mode === 'marks' || q.exact ? im.toPNG() : im.toJPEG(q.quality || 90);
}

module.exports = { crop, bitmap, setMemoryProfile, clearCache: () => cache.clear() };
