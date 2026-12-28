'use strict';
// One consistent, filtered dataset for every export format (CSV, XLSX, GeoJSON, project archive).
// Timestamps, coordinates and congestion classes are computed once here, so the formats always agree.
//
// Filters: dateFrom/dateTo or dates[], timeFrom/timeTo (HH:MM), minSeverity (2 slow, 3 heavy, 4 severe),
// area (a sub-area polygon inside the study area). Without a sub-area and at the default severity, corridor
// and junction figures equal the Hotspots screen exactly (same aggregation as analysis.hotspots).
//
// Only metrics the data supports are produced: map-colour classes, congested lengths matched to OSM roads,
// recurrence and spatial context. It holds no vehicle counts, speeds, travel times or OD matrices; the travel times of Mapbox captures are exported by ttexport.js.
const path = require('path');
const P = require('../../../core/lib/projects');
const aoi = require('../../../core/lib/aoi');
const geo = require('../../../core/lib/geo');
const osm = require('../../../core/lib/roads');
const soft = require('../../../core/lib/soft');
const { BIN } = require('../../../core/lib/obs');
const { intervalMin } = require('../../../core/lib/frameset');
const { loadMask } = require('../../../core/lib/masks');
const { corridorKey, junctionKey } = osm;
// Land use and places come from the road-network module; without it their columns stay empty.
const ctxm = soft(() => require('../../roads/lib/context'), { get: () => null });
const planned = require('../../../core/lib/planned');
const { PROVIDERS } = require('../../../core/lib/providers');

const SEV = { 2: 'slow', 3: 'heavy', 4: 'severe' };
const LEVELS = ['Moderate', 'Heavy', 'Severe'];
const LEVEL_OF_SEV = { 2: 'Moderate', 3: 'Heavy', 4: 'Severe' };
// Same windows as the Hotspots screen and Ask Argus.
const PERIODS = [['AM peak', '0800', '1100'], ['Midday', '1100', '1600'], ['PM peak', '1700', '2100']];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const hm = s => +s.slice(0, 2) * 60 + +s.slice(2);
const hhmmOf = v => { if (!v) return null; const m = String(v).match(/^(\d{1,2}):?(\d{2})$/); return m ? m[1].padStart(2, '0') + m[2] : null; };
const colon = s => s ? s.slice(0, 2) + ':' + s.slice(2) : '';
const r = (v, d = 3) => v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d;
const levelOf = idx => (idx >= 2.2 ? 'Severe' : idx >= 1.5 ? 'Heavy' : 'Moderate'); // v0.1 spot thresholds
const levelRank = l => LEVELS.indexOf(l) + 2;

function normFilters(f = {}) {
  const out = {
    dateFrom: /^\d{4}-\d{2}-\d{2}$/.test(f.dateFrom || '') ? f.dateFrom : null,
    dateTo: /^\d{4}-\d{2}-\d{2}$/.test(f.dateTo || '') ? f.dateTo : null,
    dates: Array.isArray(f.dates) && f.dates.length ? f.dates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)) : null,
    timeFrom: hhmmOf(f.timeFrom), timeTo: hhmmOf(f.timeTo),
    minSeverity: [2, 3, 4].includes(+f.minSeverity) ? +f.minSeverity : 2,
    // Weekdays (0 = Sunday … 6 = Saturday); none or all seven = every day.
    dows: Array.isArray(f.dows) && f.dows.length && f.dows.length < 7 ? [...new Set(f.dows.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : null,
    // Road classes (functional labels) limit the ward and link figures only; kept here so that the description says so.
    classes: Array.isArray(f.classes) && f.classes.length ? f.classes.filter(c => typeof c === 'string' && c.length < 40).slice(0, 10) : null,
    area: null, areaLabel: '',
  };
  if (out.dows && !out.dows.length) out.dows = null;
  if (f.area && f.area.geometry) {
    const g = aoi.orient(f.area.geometry);
    const v = aoi.validate(g);
    if (!v.ok) throw new Error('Filter area: ' + v.errors[0]);
    out.area = g; out.areaLabel = f.area.label || 'Custom sub-area';
  }
  return out;
}
function describeFilters(f) {
  const parts = [];
  if (f.dates) parts.push(`dates ${f.dates.join(', ')}`);
  else if (f.dateFrom || f.dateTo) parts.push(`dates ${f.dateFrom || 'start'} to ${f.dateTo || 'end'}`);
  else parts.push('all dates');
  parts.push(f.timeFrom || f.timeTo ? `times ${colon(f.timeFrom) || '00:00'}–${colon(f.timeTo) || '23:59'}` : 'all times');
  if (f.dows) parts.push(`weekdays ${f.dows.map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ')}`);
  if (f.classes && f.classes.length) parts.push(`road classes ${f.classes.join(', ')} (ward and link figures only)`);
  parts.push(`severity ${SEV[f.minSeverity]} or worse`);
  parts.push(f.area ? `area: ${f.areaLabel}` : 'whole study area');
  return parts.join(' · ');
}
function selectFrames(id, f) {
  return P.analysisFrames(id).filter(x =>
    (!f.dates || f.dates.includes(x.date)) && (!f.dateFrom || x.date >= f.dateFrom) && (!f.dateTo || x.date <= f.dateTo) &&
    (!f.timeFrom || hm(x.hhmm) >= hm(f.timeFrom)) && (!f.timeTo || hm(x.hhmm) <= hm(f.timeTo)) &&
    (!f.dows || f.dows.includes(new Date(x.date + 'T12:00:00Z').getUTCDay())));
}
// Slot time -> UTC offset and local ISO timestamp, rounded to 15 min. Labels use the project's time zone; those of
// versions before 2.7 the clock of the capturing computer. The offset follows from the UTC time stored with each.
function timing(fr) {
  const [y, mo, d] = fr.date.split('-').map(Number);
  const local = Date.UTC(y, mo - 1, d, +fr.hhmm.slice(0, 2), +fr.hhmm.slice(2));
  const taken = Date.parse(fr.takenAt || '');
  let off = null;
  if (Number.isFinite(taken)) off = Math.round((local - taken) / 900000) * 15;
  const sign = off == null ? '' : off >= 0 ? '+' : '-';
  const oh = off == null ? '' : `${sign}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}:${String(Math.abs(off) % 60).padStart(2, '0')}`;
  return {
    offsetMin: off, offset: oh, utc: Number.isFinite(taken) ? new Date(taken).toISOString().replace(/\.\d{3}Z$/, 'Z') : null,
    local: `${fr.date}T${colon(fr.hhmm)}:00${oh}`, weekday: DOW[new Date(local).getUTCDay()],
  };
}
// Length (m) of a link congested at >= sev: from 20 m bins (whole area) or clipped stretches (sub-area).
function lengths(l, sev, areaPrep) {
  if (!areaPrep) return sev === 2 ? l.congM : sev === 3 ? l.heavyM : l.severeM;
  let m = 0;
  for (const s of l.stretches || []) {
    if (s.c < sev) continue;
    const g = (s.geom || s.g || []).map(p => [p[1], p[0]]);
    if (g.length < 2) continue;
    const { total, inside } = aoi.lengthInside(g, areaPrep, 10);
    if (total > 0) m += (s.b - s.a) * inside / total;
  }
  return m;
}

function build(projectId, filters = {}, opts = {}) {
  const prog = opts.onProgress || (() => {});
  const project = P.need(projectId);
  const f = normFilters(filters);
  const sa = aoi.studyAreaOf(project);
  const areaGeom = f.area || sa.geometry;
  const areaPrep = f.area ? aoi.prepare(f.area) : null;
  const studyPrep = aoi.prepare(sa.geometry);
  const inArea = (lat, lon) => (areaPrep ? areaPrep.contains(lon, lat) : (!sa.mask || studyPrep.contains(lon, lat)));
  const list = selectFrames(projectId, f);
  const I = intervalMin(list) / 60;
  const ctx = (() => { try { return ctxm.get(project); } catch { return null; } })();
  const hasOsm = !!(ctx && ctx.hasOsm);
  const sev = f.minSeverity;
  const minLevel = levelRank(LEVEL_OF_SEV[sev]);
  const anySimulated = list.some(x => x.simulated);

  const frames = [], corridors = new Map(), ways = new Map(), junc = new Map(), stretches = [];
  const clusters = [];
  const CL_GRID = new Map(), CL_R = 150; // spot clusters within 150 m
  const L = geo.makeLocal((project.bbox.s + project.bbox.n) / 2, (project.bbox.w + project.bbox.e) / 2);
  const recBins = new Map(); // rid -> Map(bin -> count)
  const usable = new Array(list.length).fill(false); // snapshots with traffic colours that are matched to roads
  let matched = false;

  list.forEach((x, fi) => {
    if (fi % 10 === 0) prog(`Reading snapshots… ${fi + 1} / ${list.length}`, fi, list.length);
    // The geometry of the stretches is needed only to clip them to a sub-area and to list each stretch.
    const fr = areaPrep || opts.temporal ? P.frame(projectId, x.date, x.hhmm) : P.frameLite(projectId, x.date, x.hhmm);
    if (!fr) return;
    const tm = timing(fr);
    const ls = fr.linkSummary || null;
    // Pixel figures (map colours): whole study area from frame.json; sub-area from the stored class mask.
    let st = fr.stats, pxNote = null;
    if (areaPrep && fr.grid && fr.mask) {
      const m = loadMask(projectId, x.date, x.hhmm);
      if (m) {
        const fac = fr.mask.factor || 2;
        const ras = aoi.rasterSpans(f.area, m.w, m.h, (lon, lat) => { const p = geo.latLonToPx(fr.grid, lat, lon); return [p.x / fac, p.y / fac]; });
        const c = [0, 0, 0, 0, 0];
        for (let yy = 0; yy < m.h; yy++) for (let k = ras.rowStart[yy]; k < ras.rowStart[yy + 1]; k += 2) for (let xx = ras.spans[k]; xx < ras.spans[k + 1]; xx++) c[m.mask[yy * m.w + xx]]++;
        const traffic = c[1] + c[2] + c[3] + c[4];
        st = { trafficPx: traffic, freePx: c[1], slowPx: c[2], heavyPx: c[3], severePx: c[4], ci: traffic ? +((c[2] + 2 * c[3] + 3 * c[4]) / traffic).toFixed(3) : 0, slowShare: traffic ? +((c[2] + c[3] + c[4]) / traffic).toFixed(4) : 0 };
        pxNote = 'mask';
      }
    }
    // Congested length at the chosen severity.
    let congKm = null;
    if (fr.links) {
      if (!areaPrep && ls) congKm = sev === 2 ? ls.congKm : sev === 3 ? ls.heavyKm : (fr.links || []).reduce((s2, l) => s2 + l.severeM, 0) / 1000;
      else congKm = (fr.links || []).reduce((s2, l) => s2 + lengths(l, sev, areaPrep), 0) / 1000;
    }
    const heavyKm = fr.links ? (areaPrep ? (fr.links || []).reduce((s2, l) => s2 + lengths(l, 3, areaPrep), 0) / 1000 : ls && ls.heavyKm) : null;
    // Not one traffic-coloured pixel: the map gave no data for this snapshot. It is listed, but it has no congestion
    // figures and takes part in no mean, share or peak (missing data is not free flow).
    const noData = st.trafficPx === 0;
    usable[fi] = !noData && !!fr.links;
    if (fr.links) matched = true;
    const spotsIn = (fr.spots || []).filter(sp => levelRank(sp.level) >= minLevel && (!areaPrep || inArea(sp.anchor ? sp.anchor.lat : sp.lat, sp.anchor ? sp.anchor.lon : sp.lon)));
    frames.push({
      date: x.date, time: colon(x.hhmm), hhmm: x.hhmm, weekday: tm.weekday, timestampLocal: tm.local, timestampUtc: tm.utc, utcOffset: tm.offset,
      provider: fr.provider, zoom: fr.zoom, missingTiles: fr.missingTiles || 0, captureSeconds: fr.captureMs != null ? r(fr.captureMs / 1000, 1) : null,
      trafficPx: st.trafficPx, freePx: st.freePx, slowPx: st.slowPx, heavyPx: st.heavyPx, severePx: st.severePx, ci: noData ? null : st.ci, slowShare: noData ? null : st.slowShare,
      congKm: noData ? null : r(congKm, 3), heavyKm: noData ? null : r(heavyKm, 3), coveredKm: !areaPrep && ls ? ls.coveredKm : null, spots: noData ? null : spotsIn.length, noData: noData || undefined,
      sensitivity: fr.sensitivity || 'normal', masked: !!(fr.aoi && fr.aoi.masked), simulated: !!fr.simulated, retry: fr.retry || 0,
      analysedAt: fr.analysedAt || null, matchedAt: fr.matchedAt || null, pixelSource: pxNote ? 'class mask within sub-area' : 'snapshot',
    });
    // Corridors (grouped by road name) and individual OSM ways.
    const seen = new Map();
    for (const l of fr.links || []) {
      const lenS = lengths(l, sev, areaPrep), len3 = lengths(l, 3, areaPrep), len4 = lengths(l, 4, areaPrep);
      if (areaPrep && lenS <= 0 && len3 <= 0) continue;
      const k = corridorKey(l);
      const s = seen.get(k) || { cong: 0, heavy: 0, severe: 0, maxClass: 0, hw: l.hw, ref: l.ref, rank: l.rank, rids: new Set() };
      s.cong += lenS; s.heavy += len3; s.severe += len4; s.maxClass = Math.max(s.maxClass, l.maxClass);
      if (l.rank > s.rank) { s.rank = l.rank; s.hw = l.hw; }
      s.rids.add(l.rid);
      seen.set(k, s);
      let w = ways.get(l.rid);
      if (!w) ways.set(l.rid, w = { rid: l.rid, name: l.name, ref: l.ref, hw: l.hw, rank: l.rank, frames: 0, kmh: 0, heavyKmh: 0, maxClass: 0, peak: null, days: new Set() });
      if (lenS >= 40) { w.frames++; w.days.add(x.date); }
      w.kmh += lenS / 1000 * I; w.heavyKmh += len3 / 1000 * I; w.maxClass = Math.max(w.maxClass, l.maxClass);
      if (!w.peak || lenS > w.peak.m) w.peak = { date: x.date, hhmm: x.hhmm, m: lenS };
      for (const s2 of l.stretches || []) {
        if (s2.c < sev) continue;
        const g = s2.geom || s2.g || [];
        const lonlat = g.map(p => [p[1], p[0]]);
        const parts = areaPrep ? aoi.clipLine(lonlat, areaPrep, 10) : [lonlat];
        if (!parts.length) continue;
        if (hasOsm && ctx.roadById.has(l.rid)) {
          let b = recBins.get(l.rid);
          if (!b) recBins.set(l.rid, b = new Map());
          for (let kk = Math.floor(s2.a / BIN); kk < Math.ceil(s2.b / BIN); kk++) b.set(kk, (b.get(kk) || 0) + 1);
        }
        if (opts.temporal) for (const part of parts) stretches.push({ date: x.date, time: colon(x.hhmm), timestampLocal: tm.local, timestampUtc: tm.utc, rid: l.rid, road: l.name || l.ref || '', hw: l.hw, severity: SEV[s2.c] || 'slow', fromM: s2.a, toM: s2.b, lengthM: Math.round(aoi.lineLength(part)), geometry: part });
      }
    }
    for (const [k, s] of seen) {
      let c = corridors.get(k);
      if (!c) corridors.set(k, c = { name: k, hw: s.hw, ref: s.ref, rank: s.rank, kmh: 0, heavyKmh: 0, severeKmh: 0, framesCong: 0, peak: null, maxClass: 0, rids: new Set(), days: new Set(), series: new Array(list.length).fill(0) });
      c.kmh += s.cong / 1000 * I; c.heavyKmh += s.heavy / 1000 * I; c.severeKmh += s.severe / 1000 * I;
      if (s.cong >= 100) { c.framesCong++; c.days.add(x.date); }
      if (!c.peak || s.cong > c.peak.congM) c.peak = { date: x.date, hhmm: x.hhmm, congM: s.cong };
      c.maxClass = Math.max(c.maxClass, s.maxClass);
      c.series[fi] = s.cong;
      if (s.rank > c.rank) { c.rank = s.rank; c.hw = s.hw; }
      s.rids.forEach(id => c.rids.add(id));
    }
    // Junction hotspots: junctions within 150 m of a congested spot (as the Hotspots screen).
    for (const sp of spotsIn) {
      if (sp.junction && sp.junction.dist <= 150 && inArea(sp.junction.lat, sp.junction.lon)) {
        const k = junctionKey(sp.junction);
        let j = junc.get(k);
        if (!j) junc.set(k, j = { id: sp.junction.id, label: sp.junction.label, shape: sp.junction.shape, control: sp.junction.control, hierarchy: sp.junction.hierarchy, frames: 0, weight: 0, peak: null, lat: sp.junction.lat != null ? sp.junction.lat : sp.lat, lon: sp.junction.lon != null ? sp.junction.lon : sp.lon, seen: new Set() });
        if (!j.seen.has(x.date + x.hhmm)) { j.frames++; j.seen.add(x.date + x.hhmm); }
        j.weight += sp.weight;
        if (!j.peak || sp.weight > j.peak.weight) j.peak = { date: x.date, hhmm: x.hhmm, weight: sp.weight };
      }
      // Recurring congestion points: spots clustered across snapshots.
      const lat = sp.anchor ? sp.anchor.lat : sp.lat, lon = sp.anchor ? sp.anchor.lon : sp.lon;
      if (lat == null) continue;
      const [px, py] = L.fwd(lat, lon);
      const gx = Math.floor(px / CL_R), gy = Math.floor(py / CL_R);
      let best = null, bd = CL_R;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const c of CL_GRID.get((gx + dx) + ',' + (gy + dy)) || []) {
        const d = Math.hypot(c.x - px, c.y - py);
        if (d < bd) { bd = d; best = c; }
      }
      const mPerPx = geo.metresPerPx(lat, fr.zoom || 15);
      const estM = (sp.slowPx + sp.heavyPx + sp.severePx) / 5 * mPerPx;
      if (!best) {
        best = { x: px, y: py, sw: 0, frames: new Set(), n: 0, sumIdx: 0, maxIdx: 0, levels: { Moderate: 0, Heavy: 0, Severe: 0 }, hours: new Array(24).fill(0), roads: new Map(), junctions: new Map(), first: null, last: null, peak: null, estM: 0 };
        clusters.push(best);
        const key = gx + ',' + gy;
        if (!CL_GRID.has(key)) CL_GRID.set(key, []);
        CL_GRID.get(key).push(best);
      }
      const w = sp.weight || 1;
      best.x = (best.x * best.sw + px * w) / (best.sw + w); best.y = (best.y * best.sw + py * w) / (best.sw + w); best.sw += w;
      best.frames.add(x.date + x.hhmm); best.n++; best.sumIdx += sp.index; best.maxIdx = Math.max(best.maxIdx, sp.index);
      best.levels[sp.level] = (best.levels[sp.level] || 0) + 1; best.hours[+x.hhmm.slice(0, 2)]++; best.estM += estM;
      for (const nm of sp.roads || []) best.roads.set(nm, (best.roads.get(nm) || 0) + 1);
      if (sp.junction && sp.junction.dist <= 150) best.junctions.set(sp.junction.label, (best.junctions.get(sp.junction.label) || 0) + 1);
      const ts = tm.local;
      if (!best.first || ts < best.first) best.first = ts;
      if (!best.last || ts > best.last) best.last = ts;
      if (!best.peak || w > best.peak.w) best.peak = { w, date: x.date, hhmm: x.hhmm, label: sp.label || '' };
    }
  });
  prog('Aggregating…', list.length, list.length);
  // Shares of snapshots count only snapshots that hold the data: NS for spots (pixels), N for roads and junctions
  // (pixels matched to roads).
  const seen = frames.filter(x => !x.noData), NS = seen.length;
  const N = usable.filter(Boolean).length;
  for (const c of corridors.values()) c.series = c.series.map((v, i) => (usable[i] ? v : null));

  // ---------- corridors ----------
  const corridorList = [...corridors.values()].map(c => ({
    name: c.name, hw: c.hw, ref: c.ref || '', classLabel: osm.classLabel(c.hw), functional: osm.functional(c.hw), ways: c.rids.size,
    kmh: r(c.kmh, 2), heavyKmh: r(c.heavyKmh, 2), severeKmh: r(c.severeKmh, 2), recurrence: N ? r(c.framesCong / N, 3) : 0, framesCongested: c.framesCong, days: c.days.size,
    peakDate: c.peak ? c.peak.date : null, peakTime: c.peak ? colon(c.peak.hhmm) : null, peakCongM: c.peak ? Math.round(c.peak.congM) : null,
    maxSeverity: SEV[c.maxClass] || null, rids: [...c.rids], series: c.series,
  })).filter(c => c.kmh > 0 || c.framesCongested > 0).sort((a, b) => b.kmh - a.kmh);
  corridorList.forEach((c, i) => { c.rank = i + 1; });
  // Geometry and worst point for each corridor (from the OSM network).
  // All dataset geometries use GeoJSON order: lines are arrays of [lon, lat].
  if (hasOsm) for (const c of corridorList) {
    c.lines = c.rids.map(id => ctx.roadById.has(id) ? ctx.net.roads[ctx.roadById.get(id)].geom.map(p => [p[1], p[0]]) : null).filter(Boolean);
    if (areaPrep) c.lines = c.lines.flatMap(g => aoi.clipLine(g, areaPrep, 10));
    if (c.peakDate) {
      const fr = P.frameLite(projectId, c.peakDate, c.peakTime.replace(':', ''));
      const l = fr && (fr.links || []).filter(x => (x.name || x.ref || '') === c.name || c.rids.includes(x.rid)).sort((a, b) => b.congM - a.congM)[0];
      if (l && l.mid) { c.worstLat = l.mid[0]; c.worstLon = l.mid[1]; c.worstRid = l.rid; }
    }
  }

  // ---------- OSM road segments (ways) in the area, with congestion statistics ----------
  // opts.lite (Dashboard): per-snapshot, hourly, daily and corridor figures only; road segments, junctions,
  // recurring stretches and spatial context are skipped.
  const roadSegments = [];
  if (hasOsm && !opts.lite) {
    const prep = areaPrep || studyPrep;
    for (const rd of ctx.net.roads) {
      const w = ways.get(rd.id);
      if (rd.rank < 3 && !w) continue; // minor streets only when they carried congestion
      const g = rd.geom.map(p => [p[1], p[0]]);
      const lin = aoi.lengthInside(g, prep, 20);
      if (lin.inside <= 0) continue;
      const lines = areaPrep ? aoi.clipLine(g, areaPrep, 10) : [g];
      if (!lines.length) continue;
      roadSegments.push({
        osmWayId: rd.id, name: rd.name || '', ref: rd.ref || '', hw: rd.hw, classLabel: osm.classLabel(rd.hw), functional: osm.functional(rd.hw),
        lanes: rd.lanes != null ? String(rd.lanes) : '', oneway: !!rd.oneway, divided: !!rd.divided, maxspeed: rd.maxspeed || '', surface: rd.surface || '', bridge: !!rd.bridge,
        lengthM: Math.round(rd.length || aoi.lineLength(rd.geom.map(p => [p[1], p[0]]))), insideM: Math.round(lin.inside),
        framesCongested: w ? w.frames : 0, frequency: N && w ? r(w.frames / N, 3) : 0, kmh: w ? r(w.kmh, 3) : 0, heavyKmh: w ? r(w.heavyKmh, 3) : 0,
        maxSeverity: w ? SEV[w.maxClass] || null : null, peakDate: w && w.peak && w.peak.m > 0 ? w.peak.date : null, peakTime: w && w.peak && w.peak.m > 0 ? colon(w.peak.hhmm) : null,
        lines,
      });
    }
    roadSegments.sort((a, b) => b.kmh - a.kmh || (b.framesCongested - a.framesCongested));
  }

  // ---------- junctions: every junction in the area, with hotspot figures where congested ----------
  const junctionList = [];
  const fromSpots = j => ({ id: j.id, label: j.label, shape: j.shape, control: j.control, legs: null, signal: /Signal/.test(j.control || ''), roundabout: /Roundabout/.test(j.control || ''), flyover: false, hierarchy: j.hierarchy || '', maxRoadClass: '', lat: j.lat, lon: j.lon, framesCongested: j.frames, recurrence: N ? r(j.frames / N, 3) : 0, spotWeight: j.weight, peakDate: j.peak && j.peak.date, peakTime: j.peak && colon(j.peak.hhmm) });
  if (opts.lite) { /* not needed */ } else if (hasOsm) {
    const prep = areaPrep || studyPrep;
    const rest = new Map(junc);
    for (const j of ctx.net.junctions) {
      const h = junc.get(junctionKey(j));
      rest.delete(junctionKey(j));
      if (!prep.contains(j.lon, j.lat)) continue;
      junctionList.push({
        id: j.id, label: j.label, shape: j.shape, control: j.control, legs: j.legs, signal: !!j.signal, roundabout: !!j.roundabout, flyover: !!j.flyover,
        hierarchy: j.hierarchy || '', maxRoadClass: rankLabel(j.maxRank), lat: j.lat, lon: j.lon,
        framesCongested: h ? h.frames : 0, recurrence: N && h ? r(h.frames / N, 3) : 0, spotWeight: h ? h.weight : 0,
        peakDate: h && h.peak ? h.peak.date : null, peakTime: h && h.peak ? colon(h.peak.hhmm) : null,
      });
    }
    // Junctions of snapshots that are still matched to an earlier download of the roads.
    for (const j of rest.values()) junctionList.push(fromSpots(j));
    junctionList.sort((a, b) => b.framesCongested - a.framesCongested || b.spotWeight - a.spotWeight);
  } else {
    for (const j of junc.values()) junctionList.push(fromSpots(j));
  }

  // ---------- recurring congestion points (spot clusters) ----------
  const hourFrames = new Array(24).fill(0);
  for (const x of seen) hourFrames[+x.hhmm.slice(0, 2)]++;
  const hotspots = clusters.map(c => {
    const ll = L.inv(c.x, c.y);
    const meanIdx = c.sumIdx / c.n;
    const typical = [];
    for (let h = 0; h < 24; h++) if (hourFrames[h] && c.hours[h] / hourFrames[h] >= 0.5) typical.push(h);
    const ranges = [];
    for (const h of typical) { const last = ranges[ranges.length - 1]; if (last && last[1] === h - 1) last[1] = h; else ranges.push([h, h]); }
    const top = m => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0]);
    return {
      lat: r(ll.lat, 6), lon: r(ll.lon, 6), occurrences: c.frames.size, frequency: NS ? r(c.frames.size / NS, 3) : 0,
      meanIndex: r(meanIdx, 2), maxIndex: r(c.maxIdx, 2), severity: levelOf(meanIdx), worstSeverity: levelOf(c.maxIdx),
      severeShare: r(c.levels.Severe / c.n, 3), roads: top(c.roads).join('; '), junction: top(c.junctions)[0] || '',
      firstSeen: c.first, lastSeen: c.last, peakDate: c.peak.date, peakTime: colon(c.peak.hhmm), label: c.peak.label,
      typicalHours: ranges.map(([a, b]) => `${String(a).padStart(2, '0')}:00–${String(b + 1).padStart(2, '0')}:00`).join(', '), estLengthM: Math.round(c.estM / c.n),
    };
  }).sort((a, b) => b.frequency - a.frequency || b.meanIndex - a.meanIndex);
  hotspots.forEach((h, i) => { h.id = i + 1; if (!h.label) h.label = h.roads || `Hotspot ${i + 1}`; });

  // ---------- recurring stretches (share of snapshots each 20 m bin was congested) ----------
  const recurring = [];
  if (hasOsm && N && !opts.lite) {
    for (const [rid, bins] of recBins) {
      const ri = ctx.roadById.get(rid);
      const rd = ctx.net.roads[ri];
      const keys = [...bins.keys()].sort((a, b) => a - b);
      let i = 0;
      while (i < keys.length) {
        let j = i, sum = bins.get(keys[i]);
        while (j + 1 < keys.length && keys[j + 1] === keys[j] + 1 && Math.abs(bins.get(keys[j + 1]) - bins.get(keys[i])) <= Math.max(1, N * 0.1)) { j++; sum += bins.get(keys[j]); }
        const share = sum / (j - i + 1) / N;
        if (share >= (opts.minShare || 0.05)) {
          const a = keys[i] * BIN, b = Math.min(rd.length, (keys[j] + 1) * BIN);
          recurring.push({ rid, road: rd.name || rd.ref || '', hw: rd.hw, classLabel: osm.classLabel(rd.hw), share: r(share, 3), fromM: Math.round(a), toM: Math.round(b), lengthM: Math.round(b - a), geometry: ctx.stretchGeom(ri, a, b).map(p => [p[1], p[0]]) });
        }
        i = j + 1;
      }
    }
    recurring.sort((a, b) => b.share - a.share);
  }

  // ---------- temporal distributions ----------
  const val = x => (x.congKm != null ? x.congKm : null);
  const useKm = matched;
  const stat = arr => {
    const v = arr.filter(x => x != null && Number.isFinite(x));
    if (!v.length) return { mean: null, max: null, min: null, median: null };
    const s = [...v].sort((a, b) => a - b);
    return { mean: v.reduce((a, b) => a + b, 0) / v.length, max: s[s.length - 1], min: s[0], median: s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2 };
  };
  const hourly = [];
  for (let h = 0; h < 24; h++) {
    const all = frames.filter(x => +x.hhmm.slice(0, 2) === h), fs_ = all.filter(x => !x.noData);
    if (!all.length) continue;
    const k = stat(fs_.map(val)), c = stat(fs_.map(x => x.ci)), s = stat(fs_.map(x => x.spots)), hv = stat(fs_.map(x => x.heavyKm)), sh = stat(fs_.map(x => x.slowShare));
    hourly.push({ hour: h, label: `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59`, frames: fs_.length, noData: all.length - fs_.length, days: new Set(fs_.map(x => x.date)).size, meanCongKm: r(k.mean, 3), maxCongKm: r(k.max, 3), meanHeavyKm: r(hv.mean, 3), meanCi: r(c.mean, 3), meanSlowShare: r(sh.mean, 4), meanSpots: r(s.mean, 2), congKmh: useKm && k.mean != null ? r(fs_.reduce((a, x) => a + (x.congKm || 0), 0) * I, 3) : null });
  }
  const plan = planned.plan(project, P.dir(projectId));
  const days = [...new Set(frames.map(x => x.date))];
  const daily = days.map(d => {
    const all = frames.filter(x => x.date === d), fs_ = all.filter(x => !x.noData);
    const k = stat(fs_.map(val)), c = stat(fs_.map(x => x.ci)), s = stat(fs_.map(x => x.spots));
    const rated = fs_.filter(x => (useKm ? x.congKm : x.ci) != null), pk = rated.length ? rated.reduce((b, x) => ((useKm ? x.congKm > b.congKm : x.ci > b.ci) ? x : b)) : null;
    const done = planned.completeness(plan.day(d), all.map(x => x.hhmm), f.timeFrom, f.timeTo);
    return {
      date: d, weekday: all[0].weekday, frames: fs_.length, noData: all.length - fs_.length, first: all[0].time, last: all[all.length - 1].time,
      planned: done ? done.planned : null, onPlan: done ? done.taken : null, completeness: done ? r(done.share, 3) : null,
      meanCongKm: r(k.mean, 3), maxCongKm: r(k.max, 3), peakTime: pk ? pk.time : null, peakCongKm: pk ? pk.congKm : null, meanCi: r(c.mean, 3), maxCi: r(c.max, 3), meanSpots: r(s.mean, 2),
      congKmh: useKm && k.mean != null ? r(fs_.reduce((a, x) => a + (x.congKm || 0), 0) * I, 3) : null,
    };
  });
  // Peak periods: the standard windows plus the observed peak hour (60-minute window with the highest mean).
  // corridor.series[i] is aligned with `list` (all selected snapshots), as is `frames` unless a frame file was unreadable.
  const seriesIndex = new Map(list.map((x, i) => [x.date + x.hhmm, i]));
  const topCorridors = fs_ => {
    const ix = fs_.map(x => seriesIndex.get(x.date + x.hhmm));
    return corridorList.map(c => ({ n: c.name, v: ix.reduce((a, i) => a + (c.series[i] || 0), 0) })).filter(x => x.v > 0)
      .sort((a, b) => b.v - a.v).slice(0, 3).map(x => x.n).join('; ');
  };
  const periodRow = (name, from, to, kind) => {
    const fs_ = seen.filter(x => hm(x.hhmm) >= hm(from) && hm(x.hhmm) <= hm(to));
    const k = stat(fs_.map(val)), c = stat(fs_.map(x => x.ci)), s = stat(fs_.map(x => x.spots));
    return { period: name, kind, from: colon(from), to: colon(to), frames: fs_.length, days: new Set(fs_.map(x => x.date)).size, meanCongKm: r(k.mean, 3), maxCongKm: r(k.max, 3), meanCi: r(c.mean, 3), meanSpots: r(s.mean, 2), congKmh: useKm && k.mean != null ? r(fs_.reduce((a, x) => a + (x.congKm || 0), 0) * I, 3) : null, topCorridors: topCorridors(fs_) };
  };
  const peaks = PERIODS.map(([n, a, b]) => periodRow(n, a, b, 'Standard window'));
  const rated = seen.filter(x => (useKm ? x.congKm : x.ci) != null);
  if (rated.length >= 2) {
    // Observed peak hour by time of day (all selected days pooled).
    const byMin = new Map();
    for (const x of rated) { const m = hm(x.hhmm); const e = byMin.get(m) || []; e.push(useKm ? x.congKm : x.ci); byMin.set(m, e); }
    const mins = [...byMin.keys()].sort((a, b) => a - b);
    let best = null;
    for (const m0 of mins) {
      const vals = mins.filter(m => m >= m0 && m < m0 + 60).flatMap(m => byMin.get(m));
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      if (!best || mean > best.mean) best = { m0, mean };
    }
    if (best) {
      const to = Math.min(best.m0 + 59, 23 * 60 + 59);
      const pad = m => String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
      peaks.push(periodRow('Observed peak hour', pad(best.m0), pad(to), 'Derived from the data'));
    }
  }

  // ---------- spatial context ----------
  let composition = null;
  try { if (!opts.lite && ctx && (ctx.hasOsm || ctx.hasLandcover)) composition = ctx.composition(areaGeom); } catch { composition = null; }
  const corridorContext = [];
  if (hasOsm && !opts.lite) for (const c of corridorList.slice(0, opts.contextTop || 10)) {
    if (c.worstLat == null) continue;
    try {
      const p = ctx.profile(c.worstLat, c.worstLon, 300, { rid: c.worstRid, hhmm: c.peakTime && c.peakTime.replace(':', ''), date: c.peakDate });
      corridorContext.push({
        corridor: c.name, lat: r(c.worstLat, 6), lon: r(c.worstLon, 6), peak: `${c.peakDate} ${c.peakTime}`,
        road: p.road ? [p.road.classLabel, p.road.lanes ? `${p.road.lanes} lanes` : 'lanes not mapped', p.road.divided ? 'divided' : p.road.oneway ? 'one-way' : 'undivided'].join(', ') : '',
        junction: (p.junctions || [])[0] ? `${p.junctions[0].label} (${p.junctions[0].shape}, ${p.junctions[0].control}, ${p.junctions[0].dist} m)` : '',
        landuse: (p.landuse || []).filter(x => x.pct >= 5).slice(0, 4).map(x => `${x.label} ${Math.round(x.pct)}%`).join(', '),
        landcover: (p.landcover || []).slice(0, 3).map(x => `${x.label} ${Math.round(x.pct)}%`).join(', '),
        places: Object.entries((p.pois || {}).counts || {}).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${(osm.POI[k] || {}).label || k} ${v}`).join(', '),
        signals: (p.signals || []).slice(0, 4).map(s => `${s.title} [${s.strength}]`).join('; '),
      });
    } catch { /* context is optional */ }
  }

  // ---------- study area and capture extent ----------
  const desc = aoi.describe(sa.geometry);
  const grid = geo.gridFor(project.bbox, project.zoom);
  const ext = geo.gridBounds(grid);
  const vertices = [];
  aoi.polygonsOf(sa.geometry).forEach((poly, pi) => poly.forEach((ring, ri) => aoi.openRing(ring).forEach((p, vi) => vertices.push({ polygon: pi + 1, ring: ri === 0 ? 'exterior' : `hole ${ri}`, vertex: vi + 1, lat: r(p[1], 6), lon: r(p[0], 6) }))));

  const net = ctx && ctx.net;
  const meta = {
    app: 'Replicity Argus', version: P.APP_VERSION, generatedAt: new Date().toISOString(), generatedLocal: localIso(new Date()),
    project: { id: project.id, name: project.name, city: project.city || '', created: project.created, provider: project.provider, providerLabel: (PROVIDERS[project.provider] || {}).label || project.provider, zoom: project.zoom, schedule: project.schedule, sensitivity: (project.detection || {}).sensitivity || 'normal' },
    filters: Object.assign({}, f, { area: f.area ? { label: f.areaLabel, areaKm2: r(aoi.area(f.area) / 1e6, 3) } : null }), filterText: describeFilters(f),
    studyArea: { kind: sa.kind, legacy: sa.legacy, masked: sa.mask, source: sa.source, name: sa.name, areaKm2: r(desc.areaM2 / 1e6, 4), perimeterKm: r(desc.perimeterM / 1000, 3), bbox: desc.bbox, centroid: desc.centroid, vertices: desc.vertices, polygons: desc.polygons, holes: desc.holes, hash: aoi.hash(sa.geometry) },
    captureExtent: { zoom: grid.z, tiles: grid.nx * grid.ny, nx: grid.nx, ny: grid.ny, widthPx: grid.nx * 256, heightPx: grid.ny * 256, bounds: ext, metresPerPx: r(geo.metresPerPx((project.bbox.s + project.bbox.n) / 2, grid.z), 3) },
    intervalMin: Math.round(I * 60), frames: frames.length, noData: frames.length - NS, days: days.length, firstFrame: frames[0] ? frames[0].timestampLocal : null, lastFrame: frames.length ? frames[frames.length - 1].timestampLocal : null,
    captures: planned.describe(project, P.dir(projectId)),
    hasOsm, osmFetched: net ? net.fetched : null, landcoverFetched: ctx && ctx.lcMeta ? ctx.lcMeta.fetched : null,
    simulated: anySimulated, usesCongKm: useKm, severityLabel: SEV[sev],
    units: { length: 'km (congested road length, map-matched to OpenStreetMap)', congestionHours: 'km·h (congested km × hours, summed over snapshots)', share: 'fraction 0–1', ci: 'congestion index 0–3 = (slow + 2 heavy + 3 severe) / all traffic pixels', coordinates: 'WGS84 (EPSG:4326) decimal degrees', time: 'local time of the project; UTC timestamps and offsets given separately' },
    sources: [
      `${(PROVIDERS[project.provider] || {}).label || project.provider}: traffic map colours (observed).${project.provider === 'google' ? ' Google traffic tiles: research and internal use only.' : ''}${anySimulated ? ' THIS PROJECT CONTAINS SIMULATED TEST SNAPSHOTS.' : ''}`,
      net ? `OpenStreetMap contributors (ODbL), via Overpass API, fetched ${String(net.fetched).slice(0, 10)}.` : 'OpenStreetMap context not fetched.',
      ctx && ctx.lcMeta ? `ESA WorldCover 2021 v200 (10 m), CC BY 4.0, fetched ${String(ctx.lcMeta.fetched).slice(0, 10)}.` : 'Land cover not fetched.',
    ],
    dataTypes: dataTypes(anySimulated),
    notes: [
      COLOUR_NOTE,
      'Context signals are rule-based leads for site checks, not established causes.',
      sa.legacy ? 'Study area: v0.1 bounding box; analysis covers the whole captured tile extent (not masked).' : sa.mask ? 'Study area: pixels outside the boundary are excluded from analysis; the captured extent is the enclosing set of map tiles.' : '',
    ].filter(Boolean),
  };
  return { meta, project, frames, corridors: corridorList, roadSegments, junctions: junctionList, hotspots, recurring, stretches, hourly, daily, peaks, composition, corridorContext, studyArea: { geometry: sa.geometry, vertices }, filterArea: f.area, captureExtentGeometry: aoi.fromBbox(ext), landuse: opts.layers && opts.layers.landuse && net ? landuseFeatures(net, areaPrep || studyPrep) : [], places: opts.layers && opts.layers.places && ctx && ctx.hasOsm ? ctx.pois.filter(p => (areaPrep || studyPrep).contains(p.lon, p.lat)) : [] };
}
const RANK_HW = { 7: 'motorway', 6: 'trunk', 5: 'primary', 4: 'secondary', 3: 'tertiary', 2: 'unclassified', 1: 'residential' };
function rankLabel(rank) {
  if (rank == null || !Number.isFinite(rank)) return '';
  const hw = RANK_HW[Math.ceil(rank)];
  if (!hw) return '';
  return osm.classLabel(Number.isInteger(rank) ? hw : hw + '_link');
}
function landuseFeatures(net, prep) {
  return net.landuse.filter(l => {
    const [s, w, n, e] = l.bbox || [];
    if (s == null) return true;
    if (e < prep.bbox.w || w > prep.bbox.e || n < prep.bbox.s || s > prep.bbox.n) return false;
    return l.rings.some(ring => ring.some(p => prep.contains(p[1], p[0]))) || prep.contains((w + e) / 2, (s + n) / 2);
  });
}
function localIso(d) {
  const off = -d.getTimezoneOffset(), sign = off >= 0 ? '+' : '-', pad = n => String(Math.floor(Math.abs(n))).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(off / 60)}:${pad(off % 60)}`;
}
function dataTypes(simulated) {
  return [
    { type: 'Observed', meaning: simulated ? 'Not present: the traffic snapshots in this export are simulated test data.' : 'Recorded directly: snapshot times, traffic-map colour classes per pixel as published by the provider, OSM tags as mapped, WorldCover classes.' },
    { type: 'Derived', meaning: 'Computed from observed data by documented rules: congested km (map matching to OSM within 22 m), congestion index, spots, corridor km·h, recurrence, hotspot clusters, junction type and control, land-use shares.' },
    { type: 'Estimated', meaning: 'Approximations with known uncertainty: congested length of a spot from pixel counts, observed peak hour from snapshot sampling, completeness of days captured with Argus 2.6 or earlier (from their daily schedule).' },
    { type: 'Simulated', meaning: simulated ? 'PRESENT: snapshots captured from the synthetic test tile server (development and samples only). Do not use for planning.' : 'None. Argus does not simulate traffic; Aimsun or other model outputs are external to this export.' },
  ];
}

const COLOUR_NOTE = 'Congestion classes are categories of the provider\'s traffic-map colours. They are not measured speeds, volumes or travel times, and Argus derives no vehicle counts, speeds, travel times or origin–destination matrices from them.';
// Export header without building the dataset (Wards / Links screen exports): project, selection, study area,
// sources, data types and notes, with the same fields as build().meta.
function metaOnly(projectId, filters = {}) {
  const project = P.need(projectId);
  const f = normFilters(filters);
  const sa = aoi.studyAreaOf(project);
  const desc = aoi.describe(sa.geometry);
  const list = selectFrames(projectId, f);
  const anySimulated = list.some(x => x.simulated);
  let net = null;
  try { net = require('../../../core/lib/roads').networkHeader(path.join(P.dir(projectId), 'context', 'network.json')); } catch { net = null; }
  const stampOf = x => (x ? `${x.date}T${x.hhmm.slice(0, 2)}:${x.hhmm.slice(2)}` : null);
  return {
    app: 'Replicity Argus', version: P.APP_VERSION, appVersion: P.APP_VERSION, generatedAt: new Date().toISOString(), generatedLocal: localIso(new Date()),
    project: { id: project.id, name: project.name, city: project.city || '', created: project.created, provider: project.provider, providerLabel: (PROVIDERS[project.provider] || {}).label || project.provider, zoom: project.zoom },
    filters: Object.assign({}, f, { area: null }), filterText: describeFilters(Object.assign({}, f, { area: null })),
    studyArea: { kind: sa.kind, legacy: sa.legacy, masked: sa.mask, source: sa.source, areaKm2: r(desc.areaM2 / 1e6, 4), perimeterKm: r(desc.perimeterM / 1000, 3), hash: aoi.hash(sa.geometry) },
    frames: list.length, days: new Set(list.map(x => x.date)).size, firstFrame: stampOf(list[0]), lastFrame: stampOf(list[list.length - 1]),
    hasOsm: !!net, osmFetched: net ? net.fetched : null, simulated: anySimulated,
    units: { length: 'km or m along OpenStreetMap roads', share: 'fraction 0–1', index: 'ward / link congestion index 0–100', coordinates: 'WGS84 (EPSG:4326) decimal degrees', time: 'local time of the project; dates YYYY-MM-DD' },
    sources: [
      `${(PROVIDERS[project.provider] || {}).label || project.provider}: traffic map colours (observed).${anySimulated ? ' THIS PROJECT CONTAINS SIMULATED TEST SNAPSHOTS.' : ''}`,
      net ? `OpenStreetMap contributors (ODbL), via Overpass API, fetched ${String(net.fetched).slice(0, 10)}.` : 'OpenStreetMap context not fetched.',
    ],
    dataTypes: dataTypes(anySimulated),
    notes: [COLOUR_NOTE],
  };
}

module.exports = { build, metaOnly, normFilters, describeFilters, selectFrames, timing, SEV, PERIODS, levelOf };
