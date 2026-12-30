'use strict';
// ESA WorldCover 2021 v200 (10 m land cover, CC BY 4.0), read straight from the public
// cloud-optimised GeoTIFFs on AWS with HTTP range requests: only the study-area window is downloaded.

const fs = require('fs');
const path = require('path');
// Electron's nativeImage, loaded on first use: this module also loads in the analytics worker, which has no Electron APIs.
const NI = () => require('electron').nativeImage;
const P = require('../../../core/lib/projects');

const CLASSES = {
  10: { label: 'Tree cover', color: '#006400' },
  20: { label: 'Shrubland', color: '#FFBB22' },
  30: { label: 'Grassland', color: '#FFFF4C' },
  40: { label: 'Cropland', color: '#F096FF' },
  50: { label: 'Built-up', color: '#FA0000' },
  60: { label: 'Bare / sparse vegetation', color: '#B4B4B4' },
  70: { label: 'Snow and ice', color: '#F0F0F0' },
  80: { label: 'Permanent water', color: '#0064C8' },
  90: { label: 'Herbaceous wetland', color: '#0096A0' },
  95: { label: 'Mangroves', color: '#00CF75' },
  100: { label: 'Moss and lichen', color: '#FAE6A0' },
};
const RES = 1 / 12000; // degrees per pixel (~9.3 m)

function tileName(lat, lon) {
  const la = Math.floor(lat / 3) * 3, lo = Math.floor(lon / 3) * 3;
  const ns = (la >= 0 ? 'N' : 'S') + String(Math.abs(la)).padStart(2, '0');
  const ew = (lo >= 0 ? 'E' : 'W') + String(Math.abs(lo)).padStart(3, '0');
  return { name: ns + ew, la, lo };
}
const urlFor = name => (process.env.ARGUS_WORLDCOVER_URL || 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map') + `/ESA_WorldCover_10m_2021_v200_${name}_Map.tif`;
function abortError() { const e = new Error('Cancelled'); e.name = 'AbortError'; e.cancelled = true; return e; }

// opts: { signal } cancels between and during range reads. Files are written only when every tile was read.
async function fetchLandcover(project, onStatus, opts = {}) {
  const signal = opts.signal;
  const { fromUrl } = await import('geotiff');
  const pad = 0.01;
  const b = { s: project.bbox.s - pad, w: project.bbox.w - pad, n: project.bbox.n + pad, e: project.bbox.e + pad };
  const W = Math.round((b.e - b.w) / RES), H = Math.round((b.n - b.s) / RES);
  const out = new Uint8Array(W * H);
  const names = new Map();
  for (const lat of [b.s, b.n]) for (const lon of [b.w, b.e]) { const t = tileName(lat, lon); names.set(t.name, t); }
  let ti = 0;
  for (const t of names.values()) {
    if (signal && signal.aborted) throw abortError();
    onStatus && onStatus(`Land cover: reading WorldCover tile ${t.name}…`, ++ti, names.size);
    let tiff, image, data;
    try {
      tiff = await fromUrl(urlFor(t.name), { allowFullFile: false }, signal);
      image = await tiff.getImage();
    } catch (e) {
      if (signal && signal.aborted) throw abortError();
      // A tile that does not exist (open sea) is not an error; network problems are retried later.
      if (/40[34]/.test(e.message)) continue;
      e.transient = true; throw e;
    }
    const [ox, oy] = image.getOrigin();
    const [rx, ry] = image.getResolution();
    const iw = image.getWidth(), ih = image.getHeight();
    const x0 = Math.max(0, Math.floor((b.w - ox) / rx)), x1 = Math.min(iw, Math.ceil((b.e - ox) / rx));
    const y0 = Math.max(0, Math.floor((b.n - oy) / ry)), y1 = Math.min(ih, Math.ceil((b.s - oy) / ry));
    if (x1 <= x0 || y1 <= y0) continue;
    try { data = await image.readRasters({ window: [x0, y0, x1, y1], interleave: true, signal }); } catch (e) { if (signal && signal.aborted) throw abortError(); e.transient = true; throw e; }
    const ww = x1 - x0;
    for (let yy = y0; yy < y1; yy++) {
      const lat = oy + (yy + 0.5) * ry;
      const oyy = Math.floor((b.n - lat) / RES);
      if (oyy < 0 || oyy >= H) continue;
      for (let xx = x0; xx < x1; xx++) {
        const lon = ox + (xx + 0.5) * rx;
        const oxx = Math.floor((lon - b.w) / RES);
        if (oxx < 0 || oxx >= W) continue;
        out[oyy * W + oxx] = data[(yy - y0) * ww + (xx - x0)];
      }
    }
  }
  if (signal && signal.aborted) throw abortError();
  const cdir = path.join(P.dir(project.id), 'context');
  require('../../../core/lib/jsonfile').subfolder(cdir);
  // Written as temporary files, then renamed: an interrupted fetch never leaves a half-written layer.
  const put = (name, data) => { const tmp = path.join(cdir, name + '.tmp'); fs.writeFileSync(tmp, data); fs.renameSync(tmp, path.join(cdir, name)); };
  put('landcover.bin', Buffer.from(out.buffer));
  // Colour overlay for the map.
  const rgba = Buffer.alloc(W * H * 4);
  const counts = {};
  for (let i = 0; i < out.length; i++) {
    const c = CLASSES[out[i]];
    counts[out[i]] = (counts[out[i]] || 0) + 1;
    if (!c) continue;
    const hex = parseInt(c.color.slice(1), 16);
    rgba[i * 4] = hex & 255; rgba[i * 4 + 1] = (hex >> 8) & 255; rgba[i * 4 + 2] = (hex >> 16) & 255; rgba[i * 4 + 3] = 255;
  }
  put('landcover.png', NI().createFromBitmap(rgba, { width: W, height: H }).toPNG());
  const meta = { bbox: b, width: W, height: H, res: RES, source: 'ESA WorldCover 2021 v200 (10 m), CC BY 4.0', fetched: new Date().toISOString(), counts };
  P.writeJSON(path.join(cdir, 'landcover.json'), meta);
  onStatus && onStatus(`Land cover ready (${W} × ${H} cells).`);
  return meta;
}

module.exports = { fetchLandcover, CLASSES, RES };
