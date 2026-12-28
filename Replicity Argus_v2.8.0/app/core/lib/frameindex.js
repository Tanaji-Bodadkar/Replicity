'use strict';
// What the lists, the table of days and the rankings need from the stored snapshots.
//
// Each snapshot has one frame.json of 100 to 250 KB: every congested stretch with its geometry. The lists need a small
// part of it. That part is read once and kept while the file stays the same (time of change, size and file number), so a
// project with hundreds of snapshots is not read again for every list, ranking or answer.
//   get(file)     the part of one snapshot, or null when the file is missing or damaged
//   lite(file)    the whole snapshot without the geometry of its stretches; kept in memory only after keepLite(n)
//   warm(files)   reads new files one after the other without holding up the program
//   trim(folder)  forgets other projects when many snapshots are kept

const fs = require('fs');

const KEEP = 2000;               // snapshots kept in memory; the project in use is always kept as a whole
const NEAR = 150;                // a junction belongs to a congested spot within this distance (metres)
const kept = new Map();          // file -> { sig, part, lite }
let liteMax = 0, liteN = 0;      // how many snapshots may be, and are, kept in the lite form (about 60 KB each)
const texts = new Map();         // the same road and junction names occur in every snapshot: each is kept once
const places = new Map();

const same = t => { if (typeof t !== 'string') return t; const k = texts.get(t); if (k !== undefined) return k; if (texts.size > 50000) texts.clear(); texts.set(t, t); return t; };
const lock = o => (o && typeof o === 'object' ? Object.freeze(o) : o);
const FIELDS = ['lat', 'lon', 'id', 'label', 'shape', 'control', 'hierarchy'];
function place(j) {
  let at = places.get(j.lat);
  if (!at) { if (places.size > 20000) places.clear(); places.set(j.lat, at = []); }
  let p = at.find(x => FIELDS.every(k => x[k] === j[k]));
  if (!p) at.push(p = lock({ id: j.id, label: j.label, shape: j.shape, control: j.control, hierarchy: j.hierarchy, lat: j.lat, lon: j.lon }));
  return p;
}

function partOf(f) {
  return {
    // Fields of the snapshot list (projects.js, frames()).
    row: {
      takenAt: f.takenAt, stats: lock(f.stats), spots: (f.spots || []).length, missing: f.missingTiles || 0,
      links: lock(f.linkSummary || null), masked: !!(f.aoi && f.aoi.masked), simulated: !!f.simulated, wardsMatched: f.wards ? f.wards.v : null,
      provider: f.provider || null, zoom: f.zoom != null ? f.zoom : null, grid: lock(f.grid || null), width: f.width || null, height: f.height || null,
      captureMs: f.captureMs || null, analysedAt: f.analysedAt || null, matchedAt: f.matchedAt || null, view: !!f.view,
    },
    // Congested road sections: ab holds the start and end of each stretch in metres along the road.
    links: (f.links || []).map(l => ({ rid: l.rid, name: same(l.name), ref: same(l.ref), hw: same(l.hw), rank: l.rank, congM: l.congM, heavyM: l.heavyM, severeM: l.severeM, maxClass: l.maxClass, ab: (l.stretches || []).flatMap(s => [s.a, s.b]) })),
    // Congested spots with a junction near them.
    spots: (f.spots || []).filter(s => s.junction && !(s.junction.dist > NEAR)).map(s => ({ id: s.id, weight: s.weight, junction: place(s.junction) })),
  };
}
// The middle of the longest stretch of a road section: the point a corridor is shown at.
function midOf(l) {
  let best = null;
  for (const s of l.stretches || []) if (!best || s.b - s.a > best.b - best.a) best = s;
  const g = best && (best.geom || best.g);
  return g && g.length ? g[Math.floor(g.length / 2)] : null;
}
function liteOf(f) {
  return Object.assign({}, f, {
    links: f.links && f.links.map(l => ({ rid: l.rid, name: same(l.name), ref: same(l.ref), hw: same(l.hw), rank: l.rank, congM: l.congM, heavyM: l.heavyM, severeM: l.severeM, maxClass: l.maxClass, stretches: (l.stretches || []).map(s => ({ a: s.a, b: s.b, c: s.c })), mid: midOf(l) })),
    spots: f.spots && f.spots.map(s => Object.assign({}, s, { label: same(s.label), level: same(s.level), roadClass: same(s.roadClass), roads: s.roads && s.roads.map(same), junction: s.junction && Object.assign({}, place(s.junction), { dist: s.junction.dist }) })),
  });
}
function parse(text) { try { return JSON.parse(text.replace(/^\uFEFF/, '')) || null; } catch { return null; } }
function drop(file) { const e = kept.get(file); if (e && e.lite) liteN--; kept.delete(file); }
function put(file, sig, f) {
  drop(file);
  const e = { sig, part: f && partOf(f), lite: f && liteN < liteMax ? liteOf(f) : null };
  if (e.lite) liteN++;
  kept.set(file, e);
  return e;
}
function sigOf(file) { try { const s = fs.statSync(file); return `${s.mtimeMs}:${s.size}:${s.ino}`; } catch { return null; } }

function get(file) {
  const sig = sigOf(file), hit = kept.get(file);
  if (sig && hit && hit.sig === sig) return hit.part;
  if (!sig) { drop(file); return null; }
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  return put(file, sig, parse(text)).part;
}
function lite(file) {
  const sig = sigOf(file), hit = kept.get(file);
  if (sig && hit && hit.sig === sig && hit.lite) return hit.lite;
  let f;
  try { f = parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
  if (!f) return null;
  return (sig && liteN < liteMax && put(file, sig, f).lite) || liteOf(f);
}
function keepLite(n) { liteMax = n; }
const AHEAD = 6;                 // files read at the same time; each is worked through on its own (about 3 ms)
async function warm(files) {
  const need = files.map(file => ({ file, sig: sigOf(file) })).filter(x => x.sig && !(kept.has(x.file) && kept.get(x.file).sig === x.sig));
  const read = x => fs.promises.readFile(x.file, 'utf8').catch(() => null);
  const texts = need.slice(0, AHEAD).map(read);
  for (let i = 0; i < need.length; i++) {
    const text = await texts[i];
    texts[i] = null;
    if (i + AHEAD < need.length) texts.push(read(need[i + AHEAD]));
    if (text != null) put(need[i].file, need[i].sig, parse(text));
    await new Promise(setImmediate);
  }
}
// Before the snapshots of a folder are read (n of them): makes room for them.
function trim(folder, n) {
  if (kept.size + n <= KEEP && !(liteMax && liteN + n > liteMax)) return;
  for (const file of [...kept.keys()]) if (!file.startsWith(folder)) drop(file);
}

module.exports = { get, lite, keepLite, warm, trim, NEAR, size: () => kept.size };
