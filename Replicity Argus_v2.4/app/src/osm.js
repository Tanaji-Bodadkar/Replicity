'use strict';
// OpenStreetMap context for a study area: road hierarchy, junctions (legs, control, name),
// land-use polygons and trip-generating places. Fetched from Overpass with mirror fallback,
// processed once into context/network.json.

const path = require('path');
const fs = require('fs');
const geo = require('./geo');
const P = require('./projects');
const UA = `ReplicityArgus/${P.APP_VERSION} (desktop traffic analytics)`;

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
// ARGUS_OVERPASS_URL replaces the public servers (a private Overpass instance, or the test server).
const servers = () => (process.env.ARGUS_OVERPASS_URL ? [process.env.ARGUS_OVERPASS_URL] : MIRRORS);
// Pause between queries: the public servers allow few slots per user (ARGUS_OVERPASS_GAP_MS for tests).
const gapMs = () => (process.env.ARGUS_OVERPASS_GAP_MS != null ? +process.env.ARGUS_OVERPASS_GAP_MS : 2000);
let lastQueryAt = 0;
const sleep = (ms, signal) => new Promise((res, rej) => {
  if (signal && signal.aborted) return rej(abortError());
  const t = setTimeout(() => { if (signal) signal.removeEventListener('abort', on); res(); }, ms);
  const on = () => { clearTimeout(t); rej(abortError()); };
  if (signal) signal.addEventListener('abort', on, { once: true });
});
function abortError() { const e = new Error('Cancelled'); e.name = 'AbortError'; e.cancelled = true; return e; }

// Errors carry { transient, retryAfterMs } so the job manager can retry later (HTTP 429 / 5xx / time-outs /
// network errors) or give up (bad request). signal cancels the request.
async function overpass(query, onStatus, signal) {
  let last = null, transient = false, retryAfterMs = 0;
  for (const url of servers()) {
    if (signal && signal.aborted) throw abortError();
    const host = new URL(url).host;
    const wait = lastQueryAt + gapMs() - Date.now();
    if (wait > 0) await sleep(wait, signal);
    lastQueryAt = Date.now();
    const ac = new AbortController();
    const onAbort = () => ac.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), 240000);
    try {
      onStatus && onStatus(`Asking ${host}`);
      // Node's fetch, not Electron net.fetch: Overpass front-ends answer net.fetch with 406/502.
      const r = await fetch(url, {
        method: 'POST', signal: ac.signal,
        // Overpass refuses generic browser user agents (HTTP 406); identify the app.
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json', 'User-Agent': UA },
        body: 'data=' + encodeURIComponent(query),
      });
      if (!r.ok) {
        const e = new Error(`${host}: HTTP ${r.status}`);
        e.status = r.status;
        e.transient = r.status === 429 || r.status >= 500;
        const ra = r.headers.get('retry-after');
        if (ra) e.retryAfterMs = /^\d+$/.test(ra.trim()) ? +ra * 1000 : Math.max(0, Date.parse(ra) - Date.now()) || 0;
        throw e;
      }
      const txt = await r.text();
      if (!txt.trim().startsWith('{')) {
        const msg = (txt.match(/<remark>([^<]+)/) || txt.match(/<p><strong[^>]*>Error<\/strong>:([^<]+)/) || [null, 'server returned a non-JSON reply'])[1];
        const e = new Error(`${host}: ${msg.trim().slice(0, 140)}`);
        e.transient = /timeout|too busy|rate_limited|load/i.test(msg);
        throw e;
      }
      const j = JSON.parse(txt);
      if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark)) { const e = new Error(`${host}: ${j.remark}`); e.transient = true; throw e; }
      return j;
    } catch (e) {
      if (signal && signal.aborted) throw abortError();
      if (e.name === 'AbortError') e.message = `${host}: no answer within 4 minutes`;
      else if (e.message === 'fetch failed') e.message = `${host}: cannot connect (${(e.cause && (e.cause.code || e.cause.message)) || 'network error'})`;
      if (e.name === 'AbortError' || e.transient === undefined) e.transient = true; // time-out or network error
      last = e;
      transient = transient || e.transient;
      retryAfterMs = Math.max(retryAfterMs, e.retryAfterMs || 0);
      onStatus && onStatus(`${host} failed (${e.message})${servers().length > 1 ? '; trying the next server' : ''}`);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }
  const err = new Error((servers().length > 1 ? 'All Overpass servers failed: ' : 'Overpass failed: ') + (last && last.message));
  err.transient = transient;
  err.retryAfterMs = retryAfterMs;
  throw err;
}

const RANK = { motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 1, living_street: 1, service: 0 };
function rankOf(hw) {
  if (!hw) return 0;
  if (hw.endsWith('_link')) return (RANK[hw.replace('_link', '')] || 1) - 0.5;
  return RANK[hw] ?? 0;
}
const CLASS_LABEL = {
  motorway: 'Expressway', trunk: 'Trunk road', primary: 'Primary road', secondary: 'Secondary road', tertiary: 'Tertiary road',
  unclassified: 'Minor road', residential: 'Residential street', living_street: 'Living street', service: 'Service road',
};
function functional(hw) {
  const r = rankOf(hw);
  if (r >= 6) return 'Arterial (highway)';
  if (r >= 5) return 'Arterial';
  if (r >= 4) return 'Sub-arterial';
  if (r >= 3) return 'Collector';
  return 'Local';
}
function classLabel(hw) {
  if (!hw) return 'Road';
  if (hw.endsWith('_link')) return (CLASS_LABEL[hw.replace('_link', '')] || 'Road') + ' link (slip road)';
  return CLASS_LABEL[hw] || hw;
}

// ---------- land use ----------
const LU = {
  residential: { label: 'Residential', color: '#F2C14E' },
  commercial: { label: 'Commercial & retail', color: '#E4572E' },
  industrial: { label: 'Industrial', color: '#7B5EA7' },
  education: { label: 'Education', color: '#3B82F6' },
  health: { label: 'Health', color: '#EC4899' },
  religious: { label: 'Religious', color: '#A78BFA' },
  civic: { label: 'Public & civic', color: '#64748B' },
  recreation: { label: 'Parks & recreation', color: '#4CAF50' },
  agriculture: { label: 'Agriculture', color: '#C5D86D' },
  natural: { label: 'Forest & natural', color: '#2E7D32' },
  water: { label: 'Water', color: '#38BDF8' },
  transport: { label: 'Transport & parking', color: '#A1887F' },
  heritage: { label: 'Heritage & tourism', color: '#D97706' },
  other: { label: 'Other / vacant', color: '#BDBDBD' },
};
function luClass(t) {
  const a = t.amenity, l = t.landuse, n = t.natural, le = t.leisure;
  if (/^(school|college|university|kindergarten)$/.test(a) || l === 'education') return 'education';
  if (/^(hospital|clinic)$/.test(a)) return 'health';
  if (a === 'place_of_worship' || l === 'religious') return 'religious';
  if (a === 'marketplace') return 'commercial';
  if (/^(bus_station|parking)$/.test(a) || t.aeroway === 'aerodrome' || l === 'railway') return 'transport';
  if (a === 'grave_yard' || l === 'cemetery') return 'other';
  if (a === 'prison' || t.military || l === 'military') return 'civic';
  if (t.tourism || t.historic) return 'heritage';
  if (le) return /nature_reserve/.test(le) ? 'natural' : 'recreation';
  if (n === 'water' || t.waterway === 'riverbank' || /^(reservoir|basin)$/.test(l)) return 'water';
  if (n) return 'natural';
  switch (l) {
    case 'residential': return 'residential';
    case 'commercial': case 'retail': return 'commercial';
    case 'industrial': case 'quarry': return 'industrial';
    case 'institutional': case 'government': return 'civic';
    case 'recreation_ground': case 'grass': case 'village_green': return 'recreation';
    case 'farmland': case 'orchard': case 'meadow': case 'plant_nursery': case 'farmyard': case 'greenhouse_horticulture': case 'vineyard': return 'agriculture';
    case 'forest': return 'natural';
    case 'construction': case 'brownfield': case 'greenfield': case 'landfill': return 'other';
    default: return l ? 'other' : null;
  }
}

// ---------- places (POIs) ----------
const POI = {
  education: { label: 'Education', icon: 'edu' },
  health: { label: 'Health', icon: 'health' },
  religious: { label: 'Religious', icon: 'worship' },
  market: { label: 'Markets & shops', icon: 'shop' },
  food: { label: 'Food & hotels', icon: 'food' },
  leisure: { label: 'Leisure & entertainment', icon: 'leisure' },
  tourism: { label: 'Tourism & heritage', icon: 'tourism' },
  transit: { label: 'Transit hubs', icon: 'transit' },
  busstop: { label: 'Bus stops', icon: 'bus' },
  parking: { label: 'Parking & fuel', icon: 'parking' },
  civic: { label: 'Civic & government', icon: 'civic' },
  finance: { label: 'Banks', icon: 'bank' },
  office: { label: 'Offices & IT', icon: 'office' },
  events: { label: 'Event venues', icon: 'events' },
  industry: { label: 'Industry', icon: 'industry' },
};
function poiClass(t) {
  const a = t.amenity, s = t.shop, tr = t.tourism, le = t.leisure, nm = (t.name || '').toLowerCase();
  if (/^(school|college|university|kindergarten|prep_school|training|music_school|language_school|driving_school)$/.test(a) || /coaching|classes|academy/.test(nm) && !s) return ['education', a || 'coaching'];
  if (/^(hospital|clinic|doctors|dentist|nursing_home)$/.test(a) || t.healthcare === 'hospital') return ['health', a || 'hospital'];
  if (a === 'place_of_worship') return ['religious', t.religion || 'worship'];
  if (/^(bus_station|ferry_terminal|taxi)$/.test(a) || /^(station|halt)$/.test(t.railway) || t.public_transport === 'station' || t.aeroway === 'terminal') return ['transit', a || t.railway || 'station'];
  if (t.highway === 'bus_stop' || t.public_transport === 'platform' && t.bus === 'yes') return ['busstop', 'bus_stop'];
  if (/^(parking|fuel|charging_station)$/.test(a)) return ['parking', a];
  if (a === 'marketplace' || /^(mall|supermarket|department_store|wholesale)$/.test(s)) return ['market', a || s];
  if (/^(restaurant|fast_food|cafe|food_court|bar|pub|ice_cream)$/.test(a) || /^(hotel|motel|guest_house|hostel)$/.test(tr)) return ['food', a || tr];
  if (/^(cinema|theatre|arts_centre|nightclub|community_centre)$/.test(a) || /^(stadium|sports_centre|park|water_park|swimming_pool|amusement_arcade|fitness_centre|playground)$/.test(le)) return ['leisure', a || le];
  if (/^(attraction|museum|viewpoint|zoo|theme_park|gallery|artwork)$/.test(tr) || t.historic) return ['tourism', tr || t.historic];
  if (/^(events_venue|conference_centre|exhibition_centre)$/.test(a) || /lawns|mangal karyalay|marriage hall|banquet/.test(nm)) return ['events', a || 'venue'];
  if (/^(townhall|courthouse|police|fire_station|post_office|library)$/.test(a) || t.office === 'government') return ['civic', a || 'government'];
  if (/^(bank|atm|bureau_de_change)$/.test(a)) return a === 'atm' ? null : ['finance', a];
  if (t.office) return ['office', t.office];
  if (t.man_made === 'works' || t.industrial) return ['industry', t.industrial || 'works'];
  if (s) return ['market', s];
  return null;
}

// ---------- geometry helpers ----------
function ringArea(ring, L) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = L.fwd(ring[j][0], ring[j][1]), [x2, y2] = L.fwd(ring[i][0], ring[i][1]);
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a / 2);
}
// Stitch relation member ways into closed rings.
function assembleRings(segs) {
  const rings = [];
  const pool = segs.filter(s => s.length >= 2).map(s => s.slice());
  const key = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
  while (pool.length) {
    let ring = pool.shift();
    let guard = 0;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && guard++ < 500) {
      const end = key(ring[ring.length - 1]);
      const i = pool.findIndex(s => key(s[0]) === end || key(s[s.length - 1]) === end);
      if (i < 0) break;
      const s = pool.splice(i, 1)[0];
      ring = ring.concat(key(s[0]) === end ? s.slice(1) : s.reverse().slice(1));
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}
function bearing(a, b) {
  const toR = Math.PI / 180;
  const y = Math.sin((b[1] - a[1]) * toR) * Math.cos(b[0] * toR);
  const x = Math.cos(a[0] * toR) * Math.sin(b[0] * toR) - Math.sin(a[0] * toR) * Math.cos(b[0] * toR) * Math.cos((b[1] - a[1]) * toR);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
const r6 = v => Math.round(v * 1e6) / 1e6;

// ---------- fetch + process ----------
// opts: { signal } cancels the fetch; nothing is written unless all three queries succeed.
async function fetchContext(project, onStatus, opts = {}) {
  const signal = opts.signal;
  const b = project.bbox;
  const pad = 0.01;
  const bb = `${(b.s - pad).toFixed(5)},${(b.w - pad).toFixed(5)},${(b.n + pad).toFixed(5)},${(b.e + pad).toFixed(5)}`;
  const cdir = path.join(P.dir(project.id), 'context');
  fs.mkdirSync(cdir, { recursive: true });

  const qRoads = `[out:json][timeout:200];
(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"](${bb});
 way["highway"="service"]["name"](${bb}););
out body geom qt;
(node["highway"~"^(traffic_signals|mini_roundabout|stop|give_way|speed_camera)$"](${bb});
 node["railway"="level_crossing"](${bb});
 node["traffic_calming"](${bb}););
out qt;`;
  const qLand = `[out:json][timeout:200];
(way["landuse"](${bb}); relation["landuse"]["type"="multipolygon"](${bb});
 way["natural"~"^(water|wood|scrub|grassland|wetland|heath|bare_rock|sand)$"](${bb}); relation["natural"~"^(water|wood|wetland)$"](${bb});
 way["leisure"~"^(park|garden|playground|stadium|sports_centre|pitch|golf_course|nature_reserve|recreation_ground)$"](${bb}); relation["leisure"~"^(park|stadium|nature_reserve)$"](${bb});
 way["amenity"~"^(school|college|university|kindergarten|hospital|clinic|place_of_worship|marketplace|bus_station|parking|grave_yard|prison)$"](${bb});
 relation["amenity"~"^(school|college|university|hospital)$"](${bb});
 way["aeroway"="aerodrome"](${bb}); relation["aeroway"="aerodrome"](${bb});
 way["waterway"="riverbank"](${bb}); way["military"](${bb});
 way["tourism"~"^(zoo|theme_park|attraction)$"](${bb}); way["historic"~"^(fort|monument|archaeological_site|castle|city_gate)$"](${bb}););
out geom qt;`;
  const qPoi = `[out:json][timeout:200];
(node["amenity"](${bb}); node["shop"](${bb}); node["tourism"](${bb}); node["leisure"](${bb}); node["historic"](${bb});
 node["office"](${bb}); node["railway"~"^(station|halt)$"](${bb}); node["highway"="bus_stop"](${bb}); node["public_transport"="station"](${bb});
 node["man_made"="works"](${bb});
 way["amenity"](${bb}); way["shop"](${bb}); way["tourism"](${bb}); way["historic"](${bb}); way["railway"="station"](${bb});
 way["leisure"~"^(stadium|sports_centre|park|water_park)$"](${bb}); way["man_made"="works"](${bb});
 node["name"~"(Chowk|Circle|Square|Naka|Phata|Corner|T-Point|Junction)$",i](${bb}););
out center tags qt;`;

  onStatus && onStatus('Roads and junctions…', 1);
  const roadsRaw = await overpass(qRoads, onStatus, signal);
  onStatus && onStatus(`Roads: ${roadsRaw.elements.length} elements. Land use…`, 2);
  const landRaw = await overpass(qLand, onStatus, signal);
  onStatus && onStatus(`Land use: ${landRaw.elements.length} elements. Places…`, 3);
  const poiRaw = await overpass(qPoi, onStatus, signal);
  onStatus && onStatus(`Places: ${poiRaw.elements.length} elements. Processing…`, 4);
  if (signal && signal.aborted) throw abortError();
  const net_ = processAll(project, roadsRaw, landRaw, poiRaw);
  net_.counts = { roadElements: roadsRaw.elements.length, landElements: landRaw.elements.length, poiElements: poiRaw.elements.length };
  net_.timestamps = { roads: (roadsRaw.osm3s && roadsRaw.osm3s.timestamp_osm_base) || null };
  P.writeJSON(path.join(cdir, 'network.json'), net_);
  onStatus && onStatus(`OSM ready: ${net_.roads.length} roads, ${net_.junctions.length} junctions, ${net_.landuse.length} land-use areas, ${net_.pois.length} places.`);
  return net_;
}

function processAll(project, roadsRaw, landRaw, poiRaw) {
  const b = project.bbox;
  const L = geo.makeLocal((b.s + b.n) / 2, (b.w + b.e) / 2);
  // --- roads
  const roads = [];
  const nodeCtl = new Map(); // node id -> tags of control nodes
  for (const e of roadsRaw.elements) {
    if (e.type === 'node') { nodeCtl.set(e.id, { lat: e.lat, lon: e.lon, tags: e.tags || {} }); continue; }
    if (e.type !== 'way' || !e.geometry) continue;
    const t = e.tags || {};
    // oneway=-1: traffic runs against the drawing direction. The way is stored in travel direction
    // (reversed: true), so "forward" always means the direction of travel.
    const rev = t.oneway === '-1' || t.oneway === 'reverse';
    const geomIn = rev ? e.geometry.slice().reverse() : e.geometry;
    const nodesIn = rev && e.nodes ? e.nodes.slice().reverse() : e.nodes;
    roads.push({
      id: e.id, name: t.name || t['name:en'] || '', ref: t.ref || '', hw: t.highway,
      rank: rankOf(t.highway), lanes: t.lanes ? +t.lanes || t.lanes : null,
      oneway: rev || t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' || t.junction === 'roundabout' || (t.highway === 'motorway' && t.oneway !== 'no'),
      reversed: rev || undefined, onewayTag: t.oneway || null,
      'lanes:forward': t['lanes:forward'] ? +t['lanes:forward'] || null : null, 'lanes:backward': t['lanes:backward'] ? +t['lanes:backward'] || null : null,
      maxspeed: t.maxspeed || null, surface: t.surface || null, bridge: t.bridge && t.bridge !== 'no' ? true : false,
      tunnel: t.tunnel && t.tunnel !== 'no' ? true : false, layer: t.layer ? +t.layer : 0,
      roundabout: t.junction === 'roundabout' || t.junction === 'circular', width: t.width || null,
      lit: t.lit || null, sidewalk: t.sidewalk || null,
      nodes: nodesIn, geom: geomIn.map(g => [r6(g.lat), r6(g.lon)]),
    });
  }
  // Divided carriageway: a one-way road with a same-named one-way road within ~45 m.
  const byName = new Map();
  for (const r of roads) if (r.oneway && (r.name || r.ref) && r.rank >= 3) {
    const k = r.name || r.ref; if (!byName.has(k)) byName.set(k, []); byName.get(k).push(r);
  }
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    for (const r of list) {
      const mid = r.geom[Math.floor(r.geom.length / 2)];
      const [mx, my] = L.fwd(mid[0], mid[1]);
      r.divided = list.some(o => o !== r && o.geom.some(g => { const [x, y] = L.fwd(g[0], g[1]); return Math.hypot(x - mx, y - my) < 45; }));
    }
  }
  // --- junctions
  const nodePos = new Map();
  const nodeWays = new Map();
  for (const r of roads) {
    r.nodes.forEach((nid, i) => {
      nodePos.set(nid, r.geom[i]);
      if (!nodeWays.has(nid)) nodeWays.set(nid, []);
      nodeWays.get(nid).push([r, i]);
    });
  }
  const cand = [];
  for (const [nid, list] of nodeWays) {
    if (list.length < 2) continue;
    let arms = 0, major = false;
    for (const [r, i] of list) {
      arms += (i === 0 || i === r.nodes.length - 1) ? 1 : 2;
      if (r.rank >= 3 || r.roundabout) major = true;
    }
    const ctlTag = nodeCtl.get(nid);
    if (arms >= 3 && (major || (ctlTag && /traffic_signals|mini_roundabout/.test(ctlTag.tags.highway || '')))) cand.push(nid);
  }
  const bridges = roads.filter(r => r.bridge && r.rank >= 4).map(r => ({ id: r.id, pts: r.geom.map(g => L.fwd(g[0], g[1])) }));
  // Cluster candidate nodes within 30 m (dual carriageways make several nodes per junction).
  const pos = cand.map(n => L.fwd(...nodePos.get(n)));
  const parent = cand.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const cell = 30, grid = new Map();
  pos.forEach(([x, y], i) => {
    const k = Math.floor(x / cell) + ',' + Math.floor(y / cell);
    if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i);
  });
  pos.forEach(([x, y], i) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get((cx + dx) + ',' + (cy + dy)) || []) {
        if (j <= i) continue;
        if (Math.hypot(pos[j][0] - x, pos[j][1] - y) < 30) parent[find(j)] = find(i);
      }
    }
  });
  const clusters = new Map();
  cand.forEach((n, i) => { const r = find(i); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r).push(n); });

  const ctlNodes = [...nodeCtl.values()];
  const ctlIdx = new Map();
  ctlNodes.forEach(c => {
    const [x, y] = L.fwd(c.lat, c.lon);
    const k = Math.floor(x / 60) + ',' + Math.floor(y / 60);
    if (!ctlIdx.has(k)) ctlIdx.set(k, []); ctlIdx.get(k).push([x, y, c]);
  });
  const nearCtl = (x, y, rad) => {
    const out = [];
    const cx = Math.floor(x / 60), cy = Math.floor(y / 60);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++)
      for (const [px, py, c] of ctlIdx.get((cx + dx) + ',' + (cy + dy)) || []) if (Math.hypot(px - x, py - y) <= rad) out.push(c);
    return out;
  };
  // Named places that label junctions ("Kranti Chowk").
  const jnNames = [];
  for (const e of poiRaw.elements) {
    const t = e.tags || {};
    if (t.name && /(chowk|circle|square|naka|phata|corner|t-point|junction)$/i.test(t.name.trim())) {
      const lat = e.lat ?? (e.center && e.center.lat), lon = e.lon ?? (e.center && e.center.lon);
      if (lat != null) jnNames.push({ name: t.name.trim(), xy: L.fwd(lat, lon) });
    }
  }
  for (const [nid, c] of nodeCtl) if (c.tags.name && /(chowk|circle|square|naka|phata|corner)$/i.test(c.tags.name)) jnNames.push({ name: c.tags.name, xy: L.fwd(c.lat, c.lon) });

  const junctions = [];
  for (const nodes of clusters.values()) {
    const set = new Set(nodes);
    let sx = 0, sy = 0;
    nodes.forEach(n => { const [x, y] = L.fwd(...nodePos.get(n)); sx += x; sy += y; });
    const cx = sx / nodes.length, cy = sy / nodes.length;
    const armsRaw = [];
    let roundabout = false, maxRank = 0;
    const roadsHere = new Map();
    for (const n of nodes) {
      for (const [r, i] of nodeWays.get(n)) {
        if (r.roundabout) roundabout = true;
        roadsHere.set(r.id, r);
        for (const j of [i - 1, i + 1]) {
          if (j < 0 || j >= r.nodes.length) continue;
          if (set.has(r.nodes[j])) continue;
          // Walk out ~40 m for a stable bearing.
          let k = j, d = 0;
          const step = j > i ? 1 : -1;
          while (k + step >= 0 && k + step < r.nodes.length && d < 40) {
            const a = L.fwd(...r.geom[k]), bb2 = L.fwd(...r.geom[k + step]);
            d += Math.hypot(bb2[0] - a[0], bb2[1] - a[1]); k += step;
          }
          armsRaw.push({ br: bearing(r.geom[i], r.geom[k]), rank: r.rank, name: r.name || r.ref, hw: r.hw, roundabout: r.roundabout });
        }
      }
    }
    // Merge arms with similar bearing (two carriageways of one approach).
    const approaches = [];
    armsRaw.filter(a => !a.roundabout).sort((a, b) => b.rank - a.rank).forEach(a => {
      const m = approaches.find(o => Math.min(Math.abs(o.br - a.br), 360 - Math.abs(o.br - a.br)) < 28);
      if (m) { m.n++; if (!m.name && a.name) m.name = a.name; } else approaches.push(Object.assign({ n: 1 }, a));
    });
    let legs = approaches.length;
    if (roundabout) legs = Math.max(legs, armsRaw.filter(a => !a.roundabout).length ? legs : 3);
    if (legs < 3) continue;
    maxRank = Math.max(...approaches.map(a => a.rank), 0);
    const ranks = approaches.map(a => a.rank).sort((a, b) => b - a);
    const ctl = nearCtl(cx, cy, 45 + Math.sqrt(nodes.length) * 8);
    const signal = ctl.some(c => c.tags.highway === 'traffic_signals');
    const mini = ctl.some(c => c.tags.highway === 'mini_roundabout');
    const stop = ctl.some(c => c.tags.highway === 'stop' || c.tags.highway === 'give_way');
    // Keep junctions that matter for traffic: on a collector or above, or controlled.
    if (!(ranks[0] >= 3 || signal || roundabout || mini)) continue;
    // Grade separation: a bridge of a major road passing within 30 m that does not connect here.
    let flyover = false;
    for (const br of bridges) {
      if (roadsHere.has(br.id)) continue;
      if (br.pts.some(([x, y]) => Math.hypot(x - cx, y - cy) < 30)) { flyover = true; break; }
    }
    let shape;
    if (roundabout) shape = 'Roundabout / rotary';
    else if (mini) shape = 'Mini-roundabout';
    else if (legs === 3) {
      const brs = approaches.map(a => a.br).sort((a, b) => a - b);
      const gaps = [brs[1] - brs[0], brs[2] - brs[1], 360 - brs[2] + brs[0]];
      shape = Math.max(...gaps) > 150 && Math.max(...gaps) < 210 ? 'T-junction' : 'Y-junction';
    } else if (legs === 4) shape = 'Four-arm crossroads';
    else shape = `Multi-arm junction (${legs} legs)`;
    const control = roundabout || mini ? 'Roundabout (yield on entry)' : signal ? 'Signalised' : stop ? 'Stop / give-way signs' : 'Uncontrolled (priority by custom)';
    let name = '';
    let best = 140;
    for (const jn of jnNames) { const d = Math.hypot(jn.xy[0] - cx, jn.xy[1] - cy); if (d < best) { best = d; name = jn.name; } }
    const roadNames = [...new Set(approaches.filter(a => a.name).sort((a, b) => b.rank - a.rank).map(a => a.name))];
    const ll = L.inv(cx, cy);
    junctions.push({
      id: junctions.length + 1, lat: r6(ll.lat), lon: r6(ll.lon), legs, shape, control, signal, roundabout: roundabout || mini, flyover,
      name, roads: roadNames.slice(0, 4), maxRank, minorRank: ranks[1] ?? 0,
      hierarchy: approaches.slice(0, 6).map(a => classLabel(a.hw).replace(' road', '')).filter((v, i, s) => s.indexOf(v) === i).join(' × '),
      label: name || (roadNames.length >= 2 ? `${roadNames[0]} × ${roadNames[1]}` : roadNames[0] ? `${roadNames[0]} junction` : `${shape}`),
    });
  }
  // --- land use polygons
  const landuse = [];
  for (const e of landRaw.elements) {
    const t = e.tags || {};
    const cls = luClass(t);
    if (!cls) continue;
    let rings = [];
    if (e.type === 'way' && e.geometry && e.geometry.length >= 4) {
      const g = e.geometry.map(p => [r6(p.lat), r6(p.lon)]);
      if (g[0][0] === g[g.length - 1][0] && g[0][1] === g[g.length - 1][1]) rings = [g];
    } else if (e.type === 'relation' && e.members) {
      rings = assembleRings(e.members.filter(m => m.role !== 'inner' && m.geometry).map(m => m.geometry.map(p => [r6(p.lat), r6(p.lon)])));
    }
    if (!rings.length) continue;
    let area = 0, s = 90, w = 180, n = -90, ee = -180;
    for (const ring of rings) {
      area += ringArea(ring, L);
      for (const [la, lo] of ring) { if (la < s) s = la; if (la > n) n = la; if (lo < w) w = lo; if (lo > ee) ee = lo; }
    }
    if (area < 150) continue;
    landuse.push({ cls, tag: t.landuse || t.amenity || t.leisure || t.natural || t.aeroway || t.tourism || t.historic || t.waterway || 'area', name: t.name || '', rings, area: Math.round(area), bbox: [s, w, n, ee] });
  }
  // --- POIs
  const pois = [];
  const seenPoi = new Set();
  for (const e of poiRaw.elements) {
    const t = e.tags || {};
    const c = poiClass(t);
    if (!c) continue;
    const lat = e.lat ?? (e.center && e.center.lat), lon = e.lon ?? (e.center && e.center.lon);
    if (lat == null) continue;
    const k = (t.name || '') + '|' + lat.toFixed(4) + '|' + lon.toFixed(4);
    if (seenPoi.has(k)) continue; seenPoi.add(k);
    pois.push({ cat: c[0], sub: String(c[1]).replace(/_/g, ' '), name: t.name || t['name:en'] || '', lat: r6(lat), lon: r6(lon) });
  }
  // Control nodes kept for the map (signals, level crossings, calming).
  const controls = ctlNodes.map(c => ({
    kind: c.tags.highway === 'traffic_signals' ? 'signal' : c.tags.railway === 'level_crossing' ? 'level_crossing' : c.tags.traffic_calming ? 'calming' : c.tags.highway || 'other',
    lat: r6(c.lat), lon: r6(c.lon),
  }));
  // v2 keeps each road's OSM node IDs: links are split at shared nodes (real junctions), so roads that only
  // cross on a bridge or in a tunnel (no shared node) are never joined.
  for (const r of roads) { if (!r.nodes || r.nodes.length !== r.geom.length) delete r.nodes; for (const k of ['lanes:forward', 'lanes:backward', 'reversed']) if (r[k] == null) delete r[k]; }
  return {
    version: 2, fetched: new Date().toISOString(), bbox: project.bbox, source: 'OpenStreetMap contributors (ODbL), via Overpass API',
    roads, junctions, landuse, pois, controls,
  };
}

module.exports = { fetchContext, processAll, overpass, LU, POI, rankOf, classLabel, functional, MIRRORS, abortError };
