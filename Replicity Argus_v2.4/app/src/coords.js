'use strict';
/* Latitude / longitude text parser shared by the main process and the renderer (global ArgusCoords).
   Recognised forms (latitude first unless hemisphere letters say otherwise):
     19.8762, 75.3433          19.8762 75.3433          -33.8688;151.2093       (19.8762, 75.3433)
     19.8762N 75.3433E         N 19.8762, E 75.3433     19.8762° N, 75.3433° E
     19°52'34.3"N 75°20'36.0"E (Google Maps)            19 52 34.3 N 75 20 36 E
     19°52.572'N 75°20.600'E   (degrees + decimal minutes)
     Google Maps URLs (@lat,lon,zoom / ?q=lat,lon / ll=lat,lon), OpenStreetMap URLs (#map=z/lat/lon,
     mlat/mlon) and geo: URIs (geo:lat,lon).
   Returns { lat, lon, zoom?, format, swapped? } or null. Nothing here touches the network. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ArgusCoords = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const inRange = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  function result(lat, lon, format, extra) {
    if (!inRange(lat, lon)) return null;
    if (/link|URI/.test(format)) extra = Object.assign({ explicit: true }, extra || {});
    return Object.assign({ lat: Math.round(lat * 1e7) / 1e7, lon: Math.round(lon * 1e7) / 1e7, format }, extra || {});
  }

  function fromUrl(t) {
    let m = t.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(\d+(?:\.\d+)?)z)?/);
    if (m) return result(+m[1], +m[2], 'Google Maps link', m[3] ? { zoom: Math.round(+m[3]) } : null);
    m = t.match(/[#&?]map=(\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
    if (m) return result(+m[2], +m[3], 'OpenStreetMap link', { zoom: Math.round(+m[1]) });
    m = t.match(/[?&]mlat=(-?\d+(?:\.\d+)?)&mlon=(-?\d+(?:\.\d+)?)/);
    if (m) return result(+m[1], +m[2], 'OpenStreetMap link');
    m = t.match(/[?&](?:q|query|ll|center|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i);
    if (m) return result(+m[1], +m[2], 'Map link');
    m = t.match(/^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
    if (m) return result(+m[1], +m[2], 'geo: URI');
    return null;
  }

  // ---------- tokenizer for degree / minute / second notations ----------
  function normalise(t) {
    return t.replace(/[′’‘`´]/g, "'").replace(/[″”“]/g, '"').replace(/''/g, '"').replace(/[º˚]/g, '°')
      .replace(/\b(?:degrees?|deg)\b/gi, '°').replace(/\b(?:minutes?|mins?)\b/gi, "'").replace(/\b(?:seconds?|secs?)\b/gi, '"')
      .replace(/\bnorth\b/gi, 'N').replace(/\bsouth\b/gi, 'S').replace(/\beast\b/gi, 'E').replace(/\bwest\b/gi, 'W');
  }
  function tokenize(s) {
    const toks = [];
    const re = /\s*(?:([-+]?\d+(?:\.\d+)?)|([NSEWnsew])(?![A-Za-z])|([°'"])|([,;]))/y;
    let i = 0;
    while (i < s.length) {
      if (!s.slice(i).trim()) break;
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m) return null;
      if (m[1] != null) toks.push({ n: m[1] });
      else if (m[2]) toks.push({ h: m[2].toUpperCase() });
      else if (m[3]) toks.push({ u: m[3] });
      else toks.push({ sep: true });
      i = re.lastIndex;
    }
    return toks;
  }
  const newPart = () => ({ hemi: '', nums: [], units: [] });
  function splitParts(toks) {
    const parts = [];
    const withHemi = toks.some(k => k.h);
    if (withHemi) {
      const firstReal = toks.find(k => !k.sep);
      const leading = !!(firstReal && firstReal.h);
      let cur = null;
      for (const k of toks) {
        if (k.sep) continue;
        if (k.h) {
          if (leading) { cur = newPart(); cur.hemi = k.h; parts.push(cur); }
          else { if (!cur || !cur.nums.length) return null; cur.hemi = k.h; cur = null; }
        } else if (k.n != null) {
          if (!cur) { if (leading) return null; cur = newPart(); parts.push(cur); }
          cur.nums.push(k.n); cur.units.push(null);
        } else if (k.u) {
          if (!cur || !cur.nums.length || cur.units[cur.units.length - 1]) return null;
          cur.units[cur.units.length - 1] = k.u;
        }
      }
    } else {
      // No hemisphere letters: degree signs or separators start a new coordinate.
      let cur = null;
      for (let i = 0; i < toks.length; i++) {
        const k = toks[i];
        if (k.sep) { cur = null; continue; }
        if (k.n != null) {
          const unit = toks[i + 1] && toks[i + 1].u;
          if (!cur || unit === '°' || cur.units[cur.units.length - 1] === '"' || (!unit && cur.nums.length && !cur.units.some(Boolean))) { cur = newPart(); parts.push(cur); }
          cur.nums.push(k.n); cur.units.push(null);
        } else if (k.u) {
          if (!cur || !cur.nums.length || cur.units[cur.units.length - 1]) return null;
          cur.units[cur.units.length - 1] = k.u;
        }
      }
    }
    return parts;
  }
  function partValue(p) {
    if (!p.nums.length || p.nums.length > 3) return null;
    const order = ['°', "'", '"'];
    for (let i = 0; i < p.units.length; i++) if (p.units[i] && p.units[i] !== order[i]) return null;
    const deg = parseFloat(p.nums[0]);
    const min = p.nums[1] != null ? parseFloat(p.nums[1]) : 0;
    const sec = p.nums[2] != null ? parseFloat(p.nums[2]) : 0;
    if (p.nums.length > 1 && !/^[-+]?\d+$/.test(p.nums[0])) return null; // 19.5° 30' is not valid
    if (p.nums.length > 2 && !/^\d+$/.test(p.nums[1])) return null;
    if (min < 0 || min >= 60 || sec < 0 || sec >= 60) return null;
    let v = Math.abs(deg) + min / 60 + sec / 3600;
    if (/^-/.test(p.nums[0])) v = -v;
    if (p.hemi === 'S' || p.hemi === 'W') v = -Math.abs(v);
    return { v, hemi: p.hemi, dms: p.nums.length > 1 };
  }

  function parse(input) {
    if (input == null) return null;
    const t = String(input).trim();
    if (!t || t.length > 200) return null;
    const u = fromUrl(t);
    if (u) return u;
    // Plain decimal pair, the most common form. A separator or a decimal point is required: "19 75" alone is ambiguous.
    const m = t.match(/^\(?\s*([-+]?\d+(?:\.\d+)?)\s*([,;]|\s)\s*([-+]?\d+(?:\.\d+)?)\s*\)?$/);
    if (m && (m[2] !== ' ' || /\./.test(m[1] + m[3]) || /[,;]/.test(t))) {
      const a = parseFloat(m[1]), b = parseFloat(m[3]);
      if (Math.abs(a) > 90 && Math.abs(b) <= 90) return result(b, a, 'Decimal degrees (longitude first)', { swapped: true });
      return result(a, b, 'Decimal degrees');
    }
    const toks = tokenize(normalise(t));
    if (!toks || !toks.some(k => k.n != null)) return null;
    if (!toks.some(k => k.h || k.u)) return null; // bare numbers without notation: not coordinates
    const parts = splitParts(toks);
    if (!parts || parts.length !== 2) return null;
    const a = partValue(parts[0]), b = partValue(parts[1]);
    if (!a || !b) return null;
    const isLat = p => p.hemi === 'N' || p.hemi === 'S';
    const isLon = p => p.hemi === 'E' || p.hemi === 'W';
    const fmt = a.dms || b.dms ? 'Degrees, minutes, seconds' : 'Decimal degrees';
    if ((isLat(a) && isLat(b)) || (isLon(a) && isLon(b))) return null;
    const explicit = !!(a.hemi || b.hemi); // hemisphere letters fix the axis order
    if (isLon(a) || isLat(b)) return result(b.v, a.v, fmt, { swapped: true, explicit });
    if (!explicit && Math.abs(a.v) > 90 && Math.abs(b.v) <= 90) return result(b.v, a.v, fmt, { swapped: true });
    return result(a.v, b.v, fmt, explicit ? { explicit } : null);
  }

  function format(lat, lon, digits = 5) {
    return `${Math.abs(lat).toFixed(digits)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(digits)}° ${lon >= 0 ? 'E' : 'W'}`;
  }
  function formatDms(lat, lon) {
    const f = (v, pos, neg) => {
      const a = Math.abs(v);
      let d = Math.floor(a), mi = Math.floor((a - d) * 60), s = ((a - d) * 60 - mi) * 60;
      if (s >= 59.95) { s = 0; mi += 1; }
      if (mi >= 60) { mi = 0; d += 1; }
      return `${d}°${String(mi).padStart(2, '0')}′${s.toFixed(1).padStart(4, '0')}″${v >= 0 ? pos : neg}`;
    };
    return `${f(lat, 'N', 'S')} ${f(lon, 'E', 'W')}`;
  }
  return { parse, format, formatDms };
});
