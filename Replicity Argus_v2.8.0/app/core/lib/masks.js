'use strict';
/* The colour classes of a stored snapshot, pixel by pixel (mask.png), kept in memory within the limit of the memory profile. */
const path = require('path');
// Electron's nativeImage, loaded on first use: this file also loads in worker threads, which have no Electron APIs.
const NI = () => require('electron').nativeImage;
const P = require('./projects');
const img = require('./imaging');
const platform = require('./platform');

let memory = platform.memoryProfile();
function setMemoryProfile(m) { memory = m || memory; maskCacheTrim(); }

const maskCache = new Map();
let maskBytes = 0;
function maskCacheTrim() {
  while (maskBytes > memory.maskCacheBytes && maskCache.size) {
    const [k, v] = maskCache.entries().next().value;
    maskCache.delete(k); maskBytes -= v.mask.length;
  }
}
function loadMask(id, date, hhmm) {
  const k = id + date + hhmm;
  const hit = maskCache.get(k);
  if (hit) { maskCache.delete(k); maskCache.set(k, hit); return hit; }
  const im = NI().createFromPath(path.join(P.framePath(id, date, hhmm), 'mask.png'));
  if (im.isEmpty()) return null;
  const s = im.getSize();
  const m = { mask: img.bgraToMask(im.toBitmap(), s.width, s.height), w: s.width, h: s.height };
  maskCache.set(k, m); maskBytes += m.mask.length;
  maskCacheTrim();
  return m;
}
function clearCaches() { maskCache.clear(); maskBytes = 0; }

module.exports = { loadMask, setMemoryProfile, clearCaches };
