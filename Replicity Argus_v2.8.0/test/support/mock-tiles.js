'use strict';
// Simulated traffic tile server for automated tests and the sample exports. NOT real traffic data.
//
// Renders 256 px Web Mercator tiles from a real OSM road network (Argus network.json):
//   /normal/{z}/{x}/{y}.png             grey base map with white roads
//   /traffic/{z}/{x}/{y}.png?t=<ISO>    the same plus traffic-coloured lines on tertiary-and-above roads
//   &scale=2                            the same tile at double resolution (512 px), for the pictures on the screen
// Congestion follows a deterministic model of the slot time (AM and PM peaks, weekday/weekend) so every
// run is repeatable. Colours are the calibrated Google traffic colours Argus classifies.
// CLI: node test/support/mock-tiles.js --network <network.json[.gz]> [--port 0]   (prints the base URL)
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');
const { crc32 } = require('../../app/core/lib/zip');

function encodePng(w, h, rgba) {
  const stride = w * 4 + 1;
  const raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) { raw[y * stride] = 0; rgba.copy(raw, y * stride + 1, y * w * 4, (y + 1) * w * 4); }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]);
}

// A picture with a table of colours, as the map service sends its tiles.
function encodeTable(w, h, idx, colours) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) idx.copy(raw, y * (w + 1) + 1, y * w, (y + 1) * w);
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 3;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', Buffer.from(colours.flat())), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

const COLORS = { bg: [238, 240, 242], casing: [214, 217, 221], road: [255, 255, 255], free: [0x16, 0xE0, 0x98], slow: [0xF8, 0xC8, 0x40], heavy: [0xE8, 0x18, 0x18], severe: [0x78, 0x20, 0x20] };
function hash(...a) { let h = 2166136261; for (const v of a) { const s = String(v); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } } return (h >>> 0) / 4294967296; }
const gauss = (m, mu, sd) => Math.exp(-0.5 * ((m - mu) / sd) ** 2);

// Congestion level 0..1 for a road chunk at a local time.
function level(road, chunk, when) {
  const m = when.getHours() * 60 + when.getMinutes();
  const dow = when.getDay();
  const profile = 0.10 + 0.78 * gauss(m, 9 * 60 + 40, 70) + 0.88 * gauss(m, 18 * 60 + 45, 95) + 0.26 * gauss(m, 13 * 60 + 30, 120);
  const day = dow === 0 ? 0.55 : dow === 6 ? 0.8 : 1;
  const propensity = 0.25 + 0.75 * hash('p', road.id) * (road.rank >= 5 ? 1.15 : road.rank >= 4 ? 1 : 0.8);
  const hot = 0.45 + 1.05 * hash('c', road.id, chunk);
  const noise = (hash('n', road.id, chunk, Math.floor(m / 15), when.getDate()) - 0.5) * 0.18;
  return propensity * profile * day * hot + noise;
}
function classOf(v) { return v < 0.32 ? 'free' : v < 0.52 ? 'slow' : v < 0.74 ? 'heavy' : 'severe'; }

function createRenderer(network) {
  const roads = network.roads.map(r => ({ id: r.id, rank: r.rank, geom: r.geom }));
  const perZoom = new Map();
  function prepared(z) {
    if (perZoom.has(z)) return perZoom.get(z);
    const n = 2 ** z * 256;
    const px = (lat, lon) => [(lon + 180) / 360 * n, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n];
    const list = roads.map(r => {
      const pts = r.geom.map(g => px(g[0], g[1]));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      // Chunk index along the road (about 150 m) for every segment start.
      const mpp = 156543.034 * Math.cos(r.geom[0][0] * Math.PI / 180) / 2 ** z;
      let acc = 0;
      const chunks = pts.map((p, i) => { if (i) acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) * mpp; return Math.floor(acc / 150); });
      return { r, pts, bbox: [x0, y0, x1, y1], chunks };
    });
    perZoom.set(z, list);
    return list;
  }
  const width = (rank, z) => (rank >= 5 ? 7 : rank >= 4 ? 6 : rank >= 3 ? 5 : rank >= 1 ? 3 : 2) * (z >= 16 ? 1.25 : 1);
  // size: 256 or 512 pixels; k: 1 or 2 pixels of the picture per pixel of the map; img: a colour number per pixel
  function line(img, size, k, ox, oy, a0, b0, w0, col) {
    const a = [a0[0] * k, a0[1] * k], b = [b0[0] * k, b0[1] * k], w = w0 * k, last = size - 1;
    const hw = w / 2;
    const minx = Math.max(0, Math.floor(Math.min(a[0], b[0]) - ox - hw)), maxx = Math.min(last, Math.ceil(Math.max(a[0], b[0]) - ox + hw));
    const miny = Math.max(0, Math.floor(Math.min(a[1], b[1]) - oy - hw)), maxy = Math.min(last, Math.ceil(Math.max(a[1], b[1]) - oy + hw));
    const vx = b[0] - a[0], vy = b[1] - a[1], L2 = vx * vx + vy * vy || 1;
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const gx = x + ox + 0.5, gy = y + oy + 0.5;
      const t = Math.max(0, Math.min(1, ((gx - a[0]) * vx + (gy - a[1]) * vy) / L2));
      const dx = gx - (a[0] + t * vx), dy = gy - (a[1] + t * vy);
      if (dx * dx + dy * dy <= hw * hw) img[y * size + x] = col;
    }
  }
  const NAMES = Object.keys(COLORS), N = Object.fromEntries(NAMES.map((c, i) => [c, i]));
  const bases = new Map();   // the map without traffic is drawn once
  function hits(z, x, y) {
    const ox = x * 256, oy = y * 256, m = 12;
    return prepared(z).filter(o => o.bbox[2] >= ox - m && o.bbox[0] <= ox + 256 + m && o.bbox[3] >= oy - m && o.bbox[1] <= oy + 256 + m).sort((a, b) => a.r.rank - b.r.rank);
  }
  function baseOf(z, x, y, k) {
    const key = `${z}/${x}/${y}/${k}`, size = 256 * k;
    if (bases.has(key)) return bases.get(key);
    const img = Buffer.alloc(size * size, N.bg), hit = hits(z, x, y);
    for (const pass of ['casing', 'road']) for (const o of hit) {
      const w = width(o.r.rank, z) + (pass === 'casing' ? 2 : 0);
      for (let i = 1; i < o.pts.length; i++) line(img, size, k, x * size, y * size, o.pts[i - 1], o.pts[i], w, N[pass]);
    }
    const b = { img, main: hit.filter(o => o.r.rank >= 3) };
    bases.set(key, b);
    if (bases.size > 300) bases.delete(bases.keys().next().value);
    return b;
  }
  return function tile(z, x, y, when, k = 1) {
    const size = 256 * k, b = baseOf(z, x, y, k), img = when ? Buffer.from(b.img) : b.img;
    if (when) for (const o of b.main) {
      const w = Math.max(3, width(o.r.rank, z) - 1);
      for (let i = 1; i < o.pts.length; i++) line(img, size, k, x * size, y * size, o.pts[i - 1], o.pts[i], w, N[classOf(level(o.r, o.chunks[i - 1], when))]);
    }
    if (k > 1) return encodeTable(size, size, img, NAMES.map(c => COLORS[c]));
    const rgba = Buffer.alloc(size * size * 4);
    for (let i = 0; i < img.length; i++) { const c = COLORS[NAMES[img[i]]]; rgba[i * 4] = c[0]; rgba[i * 4 + 1] = c[1]; rgba[i * 4 + 2] = c[2]; rgba[i * 4 + 3] = 255; }
    return encodePng(size, size, rgba);
  };
}

function loadNetwork(file) {
  const buf = fs.readFileSync(file);
  return JSON.parse((file.endsWith('.gz') ? zlib.gunzipSync(buf) : buf).toString('utf8'));
}

// Raw Overpass replies rebuilt from a processed network: ways with geometry and node IDs (one ID per distinct
// coordinate, so roads that meet share a node, as in OSM), plus control nodes. Land use and places are empty.
function overpassReplies(net) {
  const ids = new Map();
  let next = 1000;
  const nid = g => { const k = g[0].toFixed(6) + ',' + g[1].toFixed(6); if (!ids.has(k)) ids.set(k, next++); return ids.get(k); };
  const tagsOf = r => {
    const t = { highway: r.hw };
    if (r.name) t.name = r.name;
    if (r.ref) t.ref = r.ref;
    if (r.oneway) t.oneway = 'yes';
    if (r.lanes) t.lanes = String(r.lanes);
    if (r.bridge) t.bridge = 'yes';
    if (r.tunnel) t.tunnel = 'yes';
    if (r.layer) t.layer = String(r.layer);
    if (r.roundabout) t.junction = 'roundabout';
    return t;
  };
  const roads = net.roads.map(r => ({ type: 'way', id: r.id, nodes: r.geom.map(nid), geometry: r.geom.map(g => ({ lat: g[0], lon: g[1] })), tags: tagsOf(r) }));
  const ctl = (net.controls || []).map((c, i) => ({ type: 'node', id: 900000000 + i, lat: c.lat, lon: c.lon, tags: c.kind === 'signal' ? { highway: 'traffic_signals' } : c.kind === 'level_crossing' ? { railway: 'level_crossing' } : { traffic_calming: 'yes' } }));
  const base = { version: 0.6, generator: 'Argus test Overpass', osm3s: { timestamp_osm_base: '2026-12-01T00:00:00Z' } };
  return { roads: Object.assign({}, base, { elements: roads.concat(ctl) }), land: Object.assign({}, base, { elements: [] }), poi: Object.assign({}, base, { elements: [] }) };
}

// opts: { network (object) | networkFile, port, failTraffic (bool), log }
// state.blank: the traffic tiles come without any traffic colour (the plain map), as a source does now and then.
// state.failTile(kind, z, x, y, k): true for a tile that does not arrive (k 2: at double resolution).
// state.failView: the tiles at double resolution are refused. state.viewRequests: how many of them were asked for.
// state.overpassFail: the next N Overpass requests answer HTTP 429 with Retry-After: 1.
function start(opts = {}) {
  const network = opts.network || loadNetwork(opts.networkFile);
  const tile = createRenderer(network);
  const state = { requests: 0, viewRequests: 0, failTraffic: !!opts.failTraffic, failView: false, failTile: null, blank: false, overpassFail: 0, overpassRequests: 0 };
  let replies = null;
  const server = http.createServer((req, res) => {
    state.requests++;
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname === '/api/interpreter' && req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        state.overpassRequests++;
        if (state.overpassFail > 0) { state.overpassFail--; res.writeHead(429, { 'Retry-After': '1', 'Content-Type': 'text/plain' }); res.end('rate limited'); return; }
        if (!replies) replies = overpassReplies(network);
        const q = decodeURIComponent(body.replace(/^data=/, '').replace(/\+/g, ' '));
        const r = /way\["highway"~/.test(q) ? replies.roads : /way\["landuse"\]/.test(q) ? replies.land : replies.poi;
        const txt = JSON.stringify(r);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(txt) });
        res.end(txt);
      });
      return;
    }
    const m = u.pathname.match(/^\/(normal|traffic)\/(\d+)\/(\d+)\/(\d+)\.png$/);
    if (!m) { res.writeHead(404); res.end(); return; }
    if (m[1] === 'traffic' && state.failTraffic) { res.writeHead(503); res.end('simulated outage'); return; }
    const k = u.searchParams.get('scale') === '2' ? 2 : 1;
    if (k === 2) { state.viewRequests++; if (state.failView) { res.writeHead(403); res.end('simulated refusal'); return; } }
    if (state.failTile && state.failTile(m[1], +m[2], +m[3], +m[4], k)) { res.writeHead(503); res.end('simulated gap'); return; }
    const t = u.searchParams.get('t');
    const when = m[1] === 'traffic' && !state.blank ? (t ? new Date(t) : new Date()) : null;
    try {
      const png = tile(+m[2], +m[3], +m[4], when, k);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'no-store' });
      res.end(png);
    } catch (e) { res.writeHead(500); res.end(e.message); }
  });
  return new Promise(resolve => server.listen(opts.port || 0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}`;
    resolve({ url, state, close: () => new Promise(r => server.close(r)) });
  }));
}

module.exports = { start, createRenderer, loadNetwork, encodePng, level, classOf, overpassReplies };

if (require.main === module) {
  const arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
  start({ networkFile: arg('network'), port: +(arg('port') || 0) }).then(s => { console.log(s.url); });
}
