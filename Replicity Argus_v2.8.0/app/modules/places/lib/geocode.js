'use strict';
// Place search (geocoding) for the map search bars.
//
// Providers
// - nominatim (default): the public OpenStreetMap Nominatim server. Its usage policy
//   (https://operations.osmfoundation.org/policies/nominatim/) allows at most one request per second,
//   requires an identifying User-Agent, requires results to be cached and forbids autocomplete, so Argus
//   only searches when the user presses Enter, spaces requests 1.1 s apart and caches answers on disk.
// - photon: Komoot's public Photon server, built for search-as-you-type (fair use). Suggestions are
//   requested after a pause in typing, at most two per second.
// - custom: a Nominatim-compatible server you run or license yourself; autocomplete is your choice.
// Coordinates typed into the search bar are parsed locally and never sent anywhere.
const fs = require('fs');
const path = require('path');
const coords = require('../../../core/lib/coords');
const P = require('../../../core/lib/projects');

const UA = `ReplicityArgus/${P.APP_VERSION} (desktop traffic-analytics application)`;
const INDIA_BOX = { w: 68.1, s: 6.5, e: 97.4, n: 35.7 };

const PROVIDERS = {
  nominatim: {
    label: 'OpenStreetMap Nominatim (public server)', kind: 'nominatim', base: 'https://nominatim.openstreetmap.org', autocomplete: false, minIntervalMs: 1100,
    attribution: 'Search © OpenStreetMap contributors (ODbL) · Nominatim', policy: 'Press Enter to search. The public server allows one search per second and no search-as-you-type; results are cached.',
  },
  photon: {
    label: 'Photon by Komoot (public server, suggestions while typing)', kind: 'photon', base: 'https://photon.komoot.io', autocomplete: true, minIntervalMs: 500,
    attribution: 'Search © OpenStreetMap contributors (ODbL) · Photon by Komoot', policy: 'Suggestions appear after a short pause in typing. Fair use of a free public server; heavy use is throttled.',
  },
  custom: {
    label: 'Your own Nominatim-compatible server', kind: 'nominatim', base: '', autocomplete: false, minIntervalMs: 250,
    attribution: 'Search © OpenStreetMap contributors (ODbL)', policy: 'Requests go to the server set in Settings.',
  },
};

let config = { provider: 'nominatim', url: '', autocomplete: false };
let cacheFile = null, cache = new Map(), cacheDirty = false;
const TTL = 14 * 864e5, MAX_CACHE = 800;

function configure(c, userDataDir) {
  config = Object.assign({ provider: 'nominatim', url: '', autocomplete: false }, c || {});
  if (userDataDir && !cacheFile) {
    cacheFile = path.join(userDataDir, 'geocode-cache.json');
    try {
      const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      for (const [k, v] of raw) if (Date.now() - v.at < TTL) cache.set(k, v);
    } catch { /* no cache yet */ }
  }
}
function provider() {
  const id = PROVIDERS[config.provider] ? config.provider : 'nominatim';
  const p = Object.assign({ id }, PROVIDERS[id]);
  if (id === 'custom') {
    p.base = String(config.url || '').replace(/\/+$/, '');
    p.autocomplete = !!config.autocomplete;
  }
  return p;
}
function publicInfo() {
  const p = provider();
  return { id: p.id, label: p.label, autocomplete: p.autocomplete, attribution: p.attribution, policy: p.policy, configured: p.id !== 'custom' || /^https?:\/\//.test(p.base), providers: Object.entries(PROVIDERS).map(([id, v]) => ({ id, label: v.label, autocomplete: v.autocomplete })) };
}

// ---------- rate limiting (one queue per server) ----------
const queues = new Map();
function throttle(key, minMs) {
  const prev = queues.get(key) || Promise.resolve(0);
  const run = prev.then(async last => {
    const wait = last + minMs - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    return Date.now();
  });
  queues.set(key, run.catch(() => Date.now()));
  return run;
}
function persistSoon() {
  if (!cacheFile || cacheDirty) return;
  cacheDirty = true;
  setTimeout(() => {
    cacheDirty = false;
    try {
      const entries = [...cache.entries()].slice(-MAX_CACHE);
      fs.writeFileSync(cacheFile, JSON.stringify(entries));
    } catch { /* cache is best effort */ }
  }, 2000).unref();
}

// ---------- result normalisation ----------
const JUNCTION_NAME = /\b(chowk|circle|square|naka|phata|junction|crossing|corner|t-point|signal)\b/i;
function kindOf(cls, type, addresstype, name) {
  const t = String(type || ''), c = String(cls || ''), a = String(addresstype || '');
  if (/^(city|town|municipality)$/.test(t) || /^(city|town)$/.test(a)) return 'city';
  if (/^(village|hamlet|isolated_dwelling|farm)$/.test(t) || /^(village|hamlet)$/.test(a)) return 'village';
  if (/^(state|country|state_district|county|district|region|province)$/.test(t) || /^(state|country|state_district|county|district)$/.test(a)) return 'region';
  if (c === 'highway' && /^(traffic_signals|motorway_junction|mini_roundabout|turning_circle|crossing|stop)$/.test(t)) return 'junction';
  if (c === 'junction' || t === 'junction' || (c === 'place' && t === 'square') || JUNCTION_NAME.test(name || '')) return 'junction';
  if (c === 'highway' || /^(road|street|motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street)$/.test(a)) return 'road';
  if (/^(suburb|neighbourhood|quarter|locality|borough|city_block|residential|allotments|plot|commercial|industrial)$/.test(t) || /^(suburb|neighbourhood|quarter|city_district|borough)$/.test(a) || (c === 'boundary' && t === 'administrative')) return 'locality';
  return 'landmark';
}
const ZOOM = { city: 12, village: 14, locality: 15, road: 16, junction: 17, landmark: 17, region: 8, coordinates: 16 };
function contextOf(addr) {
  if (!addr) return '';
  const parts = [addr.suburb || addr.neighbourhood, addr.city || addr.town || addr.village || addr.county || addr.district, addr.state_district, addr.state, addr.country];
  return [...new Set(parts.filter(Boolean))].join(', ');
}
function fromNominatim(r) {
  const name = r.name || String(r.display_name || '').split(',')[0];
  const bb = r.boundingbox;
  const kind = kindOf(r.category || r.class, r.type, r.addresstype, name);
  return {
    id: `${(r.osm_type || 'x')[0]}${r.osm_id || r.place_id}`, name, label: r.display_name || name, kind,
    category: r.category || r.class || '', type: r.type || '', lat: +r.lat, lon: +r.lon,
    bbox: bb && bb.length === 4 ? { s: +bb[0], n: +bb[1], w: +bb[2], e: +bb[3] } : null,
    context: contextOf(r.address), countryCode: r.address && r.address.country_code || '', zoom: ZOOM[kind], source: 'nominatim',
    osm: r.osm_type && r.osm_id ? `${r.osm_type}/${r.osm_id}` : '',
  };
}
function fromPhoton(f) {
  const p = f.properties || {};
  const [lon, lat] = f.geometry && f.geometry.coordinates || [NaN, NaN];
  const ext = p.extent;
  const kind = kindOf(p.osm_key, p.osm_value, p.type, p.name);
  const ctx = [p.district, p.city !== p.name ? p.city : null, p.county, p.state, p.country].filter(Boolean);
  const typeMap = { N: 'node', W: 'way', R: 'relation' };
  return {
    id: `${(p.osm_type || 'x').toLowerCase()}${p.osm_id}`, name: p.name || p.street || ctx[0] || 'Unnamed place', label: [p.name, p.street, ...ctx].filter(Boolean).join(', '), kind,
    category: p.osm_key || '', type: p.osm_value || '', lat, lon,
    bbox: Array.isArray(ext) && ext.length === 4 ? { w: ext[0], n: ext[1], e: ext[2], s: ext[3] } : null,
    context: [...new Set(ctx)].join(', '), countryCode: (p.countrycode || '').toLowerCase(), zoom: ZOOM[kind], source: 'photon',
    osm: p.osm_type && p.osm_id ? `${typeMap[p.osm_type] || p.osm_type}/${p.osm_id}` : '',
  };
}

// ---------- search ----------
// opts: { scope: 'world' | 'india' | 'view', view: {s,w,n,e} (current map, used as a bias), limit, suggest }
async function search(query, opts = {}) {
  const q = String(query || '').trim().replace(/\s+/g, ' ');
  if (!q) return { results: [], provider: publicInfo() };
  if (q.length > 250) throw new Error('The search text is too long.');
  const c = coords.parse(q);
  if (c) {
    const res = [{ id: 'coords', name: coords.format(c.lat, c.lon), label: `${coords.formatDms(c.lat, c.lon)} · ${c.format}`, kind: 'coordinates', lat: c.lat, lon: c.lon, bbox: null, context: c.swapped ? 'Read as longitude, latitude' : '', zoom: c.zoom || ZOOM.coordinates, source: 'local' }];
    // Both orders are valid for small values: offer the swapped reading as well.
    if (!c.swapped && !c.explicit && Math.abs(c.lon) <= 90 && c.lat !== c.lon) res.push({ id: 'coords-swapped', name: coords.format(c.lon, c.lat), label: 'Same numbers read as longitude, latitude', kind: 'coordinates', lat: c.lon, lon: c.lat, bbox: null, context: '', zoom: ZOOM.coordinates, source: 'local' });
    return { results: res, provider: publicInfo(), local: true };
  }
  const prov = provider();
  if (opts.suggest && !prov.autocomplete) throw new Error('Search-as-you-type is not allowed on this search service.');
  if (!/^https?:\/\//.test(prov.base)) throw new Error('Set the address of your search server in Settings.');
  const scope = ['world', 'india', 'view'].includes(opts.scope) ? opts.scope : 'world';
  const v = opts.view && Number.isFinite(opts.view.s) ? opts.view : null;
  const limit = Math.max(1, Math.min(20, opts.limit || 10));
  const r3 = x => Math.round(x * 100) / 100;
  const key = [prov.id, prov.base, scope, v && scope === 'view' ? [v.s, v.w, v.n, v.e].map(r3).join(',') : '', limit, q.toLowerCase()].join('|');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return { results: hit.results, provider: publicInfo(), cached: true };

  let url;
  if (prov.kind === 'photon') {
    const u = new URL('/api/', prov.base);
    u.searchParams.set('q', q); u.searchParams.set('limit', String(limit)); u.searchParams.set('lang', 'en');
    const box = scope === 'india' ? INDIA_BOX : scope === 'view' ? v : null;
    if (box) u.searchParams.set('bbox', [box.w, box.s, box.e, box.n].map(x => x.toFixed(5)).join(','));
    else if (v) { u.searchParams.set('lat', ((v.s + v.n) / 2).toFixed(4)); u.searchParams.set('lon', ((v.w + v.e) / 2).toFixed(4)); }
    url = u.toString();
  } else {
    const u = new URL('/search', prov.base);
    u.searchParams.set('q', q); u.searchParams.set('format', 'jsonv2'); u.searchParams.set('limit', String(limit));
    u.searchParams.set('addressdetails', '1'); u.searchParams.set('dedupe', '1'); u.searchParams.set('accept-language', 'en');
    if (scope === 'india') u.searchParams.set('countrycodes', 'in');
    if (v) {
      u.searchParams.set('viewbox', [v.w, v.n, v.e, v.s].map(x => x.toFixed(5)).join(','));
      if (scope === 'view') u.searchParams.set('bounded', '1');
    }
    url = u.toString();
  }
  await throttle(prov.base, prov.minIntervalMs);
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 15000);
  let res;
  try {
    res = await fetch(url, { signal: ac.signal, headers: { 'User-Agent': UA, 'Accept': 'application/json', 'Accept-Language': 'en' } });
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'The search service did not answer in time. Try again.' : 'Search needs an internet connection (' + (e.cause && e.cause.code || e.message) + ').');
  } finally { clearTimeout(timer); }
  if (res.status === 429 || res.status === 509 || res.status === 403) throw new Error(`The search service is limiting requests (HTTP ${res.status}). Wait a minute, or choose another search service in Settings.`);
  if (!res.ok) throw new Error(`The search service answered HTTP ${res.status}.`);
  const data = await res.json();
  const list = prov.kind === 'photon' ? (data.features || []).map(fromPhoton) : (Array.isArray(data) ? data : []).map(fromNominatim);
  const results = list.filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lon));
  cache.set(key, { at: Date.now(), results });
  if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
  persistSoon();
  return { results, provider: publicInfo() };
}

module.exports = { configure, search, publicInfo, kindOf, fromNominatim, fromPhoton, PROVIDERS, UA };
