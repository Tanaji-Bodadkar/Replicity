'use strict';
/* Classes and labels of OpenStreetMap roads, land use and places, as used by every module that names a road or a place, and
   the head of a stored road network. The download itself: modules/roads/lib/osm.js. */
const fs = require('fs');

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

// network.json can be several MB: its version, fetch time and extent are read from the first few KB
// (they are written before the road list).
function networkHeader(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(4096);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, n).toString('utf8');
    const v = /"version"\s*:\s*(\d+)/.exec(head), f = /"fetched"\s*:\s*"([^"]+)"/.exec(head), b = /"bbox"\s*:\s*(\{[^}]*\})/.exec(head);
    let bbox = null;
    try { bbox = b ? JSON.parse(b[1]) : null; } catch { bbox = null; }
    return { version: v ? +v[1] : 1, fetched: f ? f[1] : null, bbox };
  } catch { return null; } finally { if (fd != null) fs.closeSync(fd); }
}

// Names under which roads and junctions are counted over many snapshots.
function corridorKey(l) { return l.name || l.ref || `Unnamed ${classLabel(l.hw).toLowerCase()} (way ${l.rid})`; }
const junctionKey = j => (j.lat != null ? `${j.lat.toFixed(5)},${j.lon.toFixed(5)}` : j.id != null ? 'j' + j.id : j.label);

const levelOf = r => (r.bridge ? 'b' : r.tunnel ? 't' : '') + (r.layer || 0);
const ck = g => g[0].toFixed(6) + ',' + g[1].toFixed(6);
// Node key of every vertex: the OSM node ID (v2) or a coordinate key with the level guard (v1).
function vertexKeys(roads) {
  const coordNode = new Map();
  let withNodes = 0;
  for (const r of roads) if (Array.isArray(r.nodes) && r.nodes.length === r.geom.length) { withNodes++; r.geom.forEach((g, i) => coordNode.set(ck(g), r.nodes[i])); }
  const mode = withNodes === roads.length ? 'osm-nodes' : withNodes ? 'mixed' : 'coordinates';
  const keys = roads.map(() => null);
  // Coordinate keys: occurrences at one coordinate are joined when one of them is a way end; interior points
  // are joined only with interior points on the same level.
  const groups = new Map();
  roads.forEach((r, wi) => {
    if (Array.isArray(r.nodes) && r.nodes.length === r.geom.length) { keys[wi] = r.nodes.map(String); return; }
    keys[wi] = new Array(r.geom.length);
    r.geom.forEach((g, i) => {
      const c = ck(g);
      if (coordNode.has(c)) { keys[wi][i] = String(coordNode.get(c)); return; }
      let l = groups.get(c); if (!l) groups.set(c, l = []);
      l.push([wi, i, i === 0 || i === r.geom.length - 1]);
    });
  });
  for (const [c, l] of groups) {
    const anyEnd = l.some(o => o[2]);
    for (const [wi, i] of l) keys[wi][i] = anyEnd ? 'c' + c : 'c' + c + '@' + levelOf(roads[wi]);
  }
  return { keys, mode };
}

module.exports = { LU, POI, rankOf, classLabel, functional, luClass, poiClass, networkHeader, corridorKey, junctionKey, vertexKeys, levelOf, coordKey: ck };
