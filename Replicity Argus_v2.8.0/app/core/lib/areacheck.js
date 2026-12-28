'use strict';
/* Study-area check: does the study area lie where the project's own name says it does?

   Argus 0.1 opened its New project dialog with a ready-made box over Chh. Sambhajinagar. A project could be named
   after another city and still keep that box, and every snapshot then showed the wrong city. This module finds that
   case from the project's name, its city field and its bounding box. It only reports; it never changes a project.

   Shared by the main process, the renderer (window.ArgusAreaCheck) and the tests (UMD). Pure: no I/O, no DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusAreaCheck = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // Cities Argus knows by name. names: what a project may be called. also: names that are accepted for this city but
  // are too ambiguous to raise a warning by themselves (Aurangabad is also a city in Bihar).
  const CITIES = [
    { label: 'Chh. Sambhajinagar', place: 'Chhatrapati Sambhajinagar, Maharashtra', bbox: { s: 19.835, w: 75.255, n: 19.935, e: 75.425 }, names: ['sambhajinagar', 'sambhaji nagar'], also: ['aurangabad'] },
    { label: 'Bhopal', place: 'Bhopal, Madhya Pradesh', bbox: { s: 23.180, w: 77.340, n: 23.300, e: 77.490 }, names: ['bhopal'] },
    { label: 'Indore', place: 'Indore, Madhya Pradesh', bbox: { s: 22.660, w: 75.800, n: 22.790, e: 75.950 }, names: ['indore'] },
    { label: 'Ujjain', place: 'Ujjain, Madhya Pradesh', bbox: { s: 23.140, w: 75.745, n: 23.215, e: 75.825 }, names: ['ujjain'] },
    { label: 'Jabalpur', place: 'Jabalpur, Madhya Pradesh', bbox: { s: 23.120, w: 79.880, n: 23.215, e: 80.000 }, names: ['jabalpur'] },
    { label: 'Lucknow', place: 'Lucknow, Uttar Pradesh', bbox: { s: 26.790, w: 80.880, n: 26.930, e: 81.050 }, names: ['lucknow'] },
    { label: 'Pune', place: 'Pune, Maharashtra', bbox: { s: 18.460, w: 73.780, n: 18.600, e: 73.960 }, names: ['pune'] },
    { label: 'Nagpur', place: 'Nagpur, Maharashtra', bbox: { s: 21.090, w: 79.010, n: 21.200, e: 79.140 }, names: ['nagpur'] },
    { label: 'Nashik', place: 'Nashik, Maharashtra', bbox: { s: 19.950, w: 73.720, n: 20.050, e: 73.850 }, names: ['nashik', 'nasik'] },
    { label: 'Mumbai (city)', place: 'Mumbai, Maharashtra', bbox: { s: 18.900, w: 72.800, n: 19.080, e: 72.960 }, names: ['mumbai', 'bombay'] },
    { label: 'Delhi (central)', place: 'New Delhi, Delhi', bbox: { s: 28.540, w: 77.140, n: 28.680, e: 77.300 }, names: ['delhi'] },
    { label: 'Bengaluru (core)', place: 'Bengaluru, Karnataka', bbox: { s: 12.900, w: 77.520, n: 13.040, e: 77.700 }, names: ['bengaluru', 'bangalore'] },
    { label: 'Hyderabad (core)', place: 'Hyderabad, Telangana', bbox: { s: 17.340, w: 78.400, n: 17.470, e: 78.560 }, names: ['hyderabad'] },
  ];
  const FAR_KM = 100;   // further apart than this, the area cannot be the named city or its surroundings

  const shortLabel = c => c.label.replace(/\s*\(.*\)$/, '');
  const plain = s => ' ' + String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const centre = b => ({ lat: (b.s + b.n) / 2, lon: (b.w + b.e) / 2 });
  const inside = (b, p) => p.lat >= b.s && p.lat <= b.n && p.lon >= b.w && p.lon <= b.e;
  const validBox = b => !!b && [b.s, b.w, b.n, b.e].every(v => Number.isFinite(+v));
  const sameBox = (a, b) => ['s', 'w', 'n', 'e'].every(k => Math.abs(a[k] - b[k]) < 1e-6);
  function km(a, b) {
    const R = 6371.0088, r = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  // Known cities named in a text, whole words only. withAlso: accept the ambiguous names too.
  function citiesIn(text, withAlso) {
    const t = plain(text);
    return CITIES.filter(c => c.names.concat(withAlso ? c.also || [] : []).some(n => t.includes(` ${n} `)));
  }
  // The known city an area lies in or next to (centre inside its box, or within 25 km of its centre), or null.
  function cityAt(bbox) {
    if (!validBox(bbox)) return null;
    const p = centre(bbox);
    let best = null, bd = 25;
    for (const c of CITIES) {
      const d = inside(c.bbox, p) ? 0 : km(p, centre(c.bbox));
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  // What the user's "the area is right" answer applies to: it is asked again when the name, city or area changes.
  function key(p) {
    const b = p.bbox;
    return validBox(b) ? [b.s, b.w, b.n, b.e].map(v => (+v).toFixed(5)).join(',') + '|' + plain(p.name).trim() + '|' + plain(p.city).trim() : '';
  }

  // check({ name, city, bbox, areaOk }) -> null when nothing looks wrong, else
  //   { kind: 'far',    city, place, cityBbox, areaCity, km, key, text }   the named city is far from the study area
  //   { kind: 'preset', city: null, areaCity, key, text }                  a ready-made city box nobody appears to have chosen
  function check(p) {
    if (!p || !validBox(p.bbox)) return null;
    const k = key(p);
    if (p.areaOk && p.areaOk === k) return null;
    const c0 = centre(p.bbox), here = cityAt(p.bbox);
    const areaCity = here ? shortLabel(here) : null;
    // The name counts first; the city field only when the name mentions no known city.
    let named = citiesIn(p.name);
    if (!named.length) named = citiesIn(p.city);
    if (named.length) {
      const dist = named.map(c => ({ c, d: inside(p.bbox, centre(c.bbox)) ? 0 : km(c0, centre(c.bbox)) })).sort((a, b) => a.d - b.d)[0];
      if (dist.d > FAR_KM) {
        const city = shortLabel(dist.c), d = Math.round(dist.d / 10) * 10;
        return {
          kind: 'far', city, place: dist.c.place, cityBbox: Object.assign({}, dist.c.bbox), areaCity, km: d, key: k,
          text: `The study area is not near the city in the project name: it covers ${areaCity || 'a place'}${areaCity ? ',' : ''} about ${d.toLocaleString('en-IN')} km from ${city}.`,
        };
      }
      return null;
    }
    const box = CITIES.find(c => sameBox(c.bbox, p.bbox));
    if (box && !citiesIn(`${p.name || ''} ${p.city || ''}`, true).includes(box)) {
      const a = shortLabel(box);
      return { kind: 'preset', city: null, place: null, cityBbox: null, areaCity: a, km: null, key: k, text: `The study area is the ready-made box for ${a}. Check that this is the area you want for “${p.name}”.` };
    }
    return null;
  }

  return { CITIES, FAR_KM, check, key, citiesIn, cityAt, shortLabel };
});
