'use strict';
// Stand-in for the Mapbox Directions and token services, for the tests only: it answers on 127.0.0.1 in the documented
// format with made-up travel times. ARGUS marks every reading taken from another address than api.mapbox.com as
// simulated, so nothing collected from here can pass for real traffic.
//   const m = await start({ scenario: (key, nth) => 'ok' | …, routeOf, factor }); m.url; m.requests; await m.close();
const http = require('http');

const R = 6371000, rad = Math.PI / 180;
function hav(a, b) { const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(Math.min(1, h))); }
// A bent line of 13 points through the requested coordinates, so that the route is longer than the straight line.
function bent(pts) {
  const out = [pts[0]];
  for (let k = 1; k < pts.length; k++) {
    const [a, b] = [pts[k - 1], pts[k]];
    for (let i = 1; i <= 12; i++) { const t = i / 12, w = Math.sin(t * Math.PI) * 0.12; out.push([+(a[0] + (b[0] - a[0]) * t - (b[1] - a[1]) * w).toFixed(6), +(a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) * w).toFixed(6)]); }
  }
  return out;
}
const VALID = 'pk.test.valid', REFUSED = 'pk.test.refused';

function start(opts = {}) {
  const requests = [], seen = new Map();
  const st = { factor: opts.factor || (() => 1.25), scenario: opts.scenario || (() => 'ok'), routeOf: opts.routeOf || bent, delayMs: opts.delayMs || 0 };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const send = (code, body, head = {}) => { res.writeHead(code, Object.assign({ 'content-type': 'application/json' }, head)); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    const token = u.searchParams.get('access_token') || '';
    if (u.pathname === '/tokens/v2') return send(200, token === VALID ? { code: 'TokenValid', token: { usage: 'pk', user: 'test', authorization: 'test' } } : { code: 'TokenInvalid' });
    const m = /^\/directions\/v5\/mapbox\/([a-z-]+)\/([-\d.,;]+)$/.exec(u.pathname);
    if (!m) return send(404, { message: 'Not Found' });
    const coords = m[2], n = (seen.get(coords) || 0) + 1;
    seen.set(coords, n);
    requests.push({ at: Date.now(), profile: m[1], coords, n, params: Object.fromEntries([...u.searchParams].filter(([k]) => k !== 'access_token')), token });
    if (token !== VALID) return send(401, { message: 'Not Authorized - Invalid Token' });
    const pts = coords.split(';').map(p => p.split(',').map(Number));
    const sc = st.scenario(coords, n, pts);
    const line = st.routeOf(pts);
    const seg = line.slice(1).map((p, i) => +hav(line[i], p).toFixed(3));
    const dist = +seg.reduce((a, b) => a + b, 0).toFixed(3);
    const typical = +(dist / 8.2).toFixed(3), f = sc === 'typicalonly' ? 1 : st.factor(coords, n, requests.length);
    const lv = seg.map((_, i) => (sc === 'nolevels' || sc === 'typicalonly' ? 'unknown' : i % 6 === 5 ? 'unknown' : f > 1.6 && i % 3 === 0 ? 'severe' : f > 1.3 && i % 2 === 0 ? 'heavy' : f > 1.1 && i % 4 === 1 ? 'moderate' : 'low'));
    const NUM = { low: 8, moderate: 42, heavy: 70, severe: 95, unknown: null };
    const route = { weight_name: 'auto', weight: dist / 7, duration: +(typical * f).toFixed(3), duration_typical: typical, weight_typical: dist / 7.5, distance: dist, legs: [], geometry: { type: 'LineString', coordinates: line } };
    // Annotations per leg, only when asked for.
    const ann = (u.searchParams.get('annotations') || '').split(',').filter(Boolean);
    const legN = pts.length - 1, per = seg.length / legN;
    for (let l = 0; l < legN; l++) {
      const a = Math.round(l * per), b = Math.round((l + 1) * per), leg = { duration: route.duration / legN, distance: dist / legN, steps: [], summary: '' };
      if (ann.length) leg.annotation = Object.assign({}, ann.includes('distance') ? { distance: seg.slice(a, b) } : {}, ann.includes('congestion') ? { congestion: lv.slice(a, b) } : {}, ann.includes('congestion_numeric') ? { congestion_numeric: lv.slice(a, b).map(x => NUM[x]) } : {});
      route.legs.push(leg);
    }
    const ok = { code: 'Ok', uuid: 'test', routes: [route], waypoints: pts.map((p, i) => ({ name: '', location: i === 0 ? line[0] : i === pts.length - 1 ? [+(p[0] + 0.00003).toFixed(6), p[1]] : p, distance: 0 })) };
    const reply = () => {
      switch (sc) {
        // nolevels: as Mapbox answers in India, every congestion level unknown. typicalonly: no live traffic, so the
        // travel time is the typical one.
        case 'ok': case 'nolevels': case 'typicalonly': return send(200, ok);
        case 'notypical': delete route.duration_typical; return send(200, ok);
        case 'noroute': return send(200, { code: 'NoRoute', message: 'No route found', routes: [] });
        case 'emptyroutes': return send(200, { code: 'Ok', routes: [], waypoints: [] });
        case 'zero': route.duration = 0; return send(200, ok);
        case '422': return send(422, { code: 'InvalidInput', message: 'Coordinate is invalid' });
        case '500': return send(500, 'server error');
        case '500once': return n === 1 ? send(500, 'server error') : send(200, ok);
        case '429once': return n === 1 ? send(429, { message: 'Too Many Requests' }, { 'retry-after': '0.05' }) : send(200, ok);
        case 'badjson': return send(200, '{"routes": [');
        case 'drop': return req.socket.destroy();
        case 'droponce': return n === 1 ? req.socket.destroy() : send(200, ok);
        default: return send(200, ok);
      }
    };
    if (st.delayMs) setTimeout(reply, st.delayMs); else reply();
  });
  return new Promise(res => server.listen(0, '127.0.0.1', () => res(Object.assign(st, { url: `http://127.0.0.1:${server.address().port}`, requests, seen, reset: () => { requests.length = 0; seen.clear(); }, close: () => new Promise(r => { server.closeAllConnections && server.closeAllConnections(); server.close(() => r()); }) }))));
}
module.exports = { start, VALID, REFUSED, bent, hav };
