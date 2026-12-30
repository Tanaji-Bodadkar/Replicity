'use strict';
// "Ask Argus" with a language model: Claude, or Gemini (gemini.js). One call per question, grounded in a compact digest of the
// project: snapshot KPIs, corridor ranking (all day and by time window), junction hotspots, the
// OSM / land-cover context at the worst stretch of the top corridors, and the travel times of the
// subpaths. Structured output returns the answer plus an optional snapshot to display, road to
// highlight and subpath to open. No tools, no agent loop.

const Anthropic = require('@anthropic-ai/sdk');
const gemini = require('./gemini');
const M = require('./models');
const P = require('../../../core/lib/projects');
const frameset = require('../../../core/lib/frameset');
const soft = require('../../../core/lib/soft');
// Parts of the digest that come from other modules are left out while these do not work.
const analysis = soft(() => require('../../hotspots/lib/analysis'), null);
const C = soft(() => require('../../roads/lib/context'), null);
const X = soft(() => require('../../traveltimes/lib/ttexplain'), null);
const SCH = require('../../../core/lib/schedule');

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
// Server-side refusal fallback is offered for these models; Haiku has none.
const FALLBACK_OK = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

const SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string', description: 'The reply shown to the user. Plain text; short paragraphs or lines starting with "- ".' },
    show_date: { type: 'string', description: 'YYYY-MM-DD of one snapshot from the digest that the dashboard should display with this answer, or "".' },
    show_time: { type: 'string', description: 'HHMM of that snapshot (as listed in the digest), or "".' },
    focus_road: { type: 'string', description: 'Exact corridor name from the digest to highlight on the map, or "".' },
    show_subpath: { type: 'string', description: 'Exact subpath ID from the TRAVEL TIMES part of the digest to open on the Travel times screen, or "".' },
  },
  required: ['answer', 'show_date', 'show_time', 'focus_road', 'show_subpath'],
  additionalProperties: false,
};

const SYSTEM = `You are Argus, the analysis assistant inside Replicity Argus, a congestion-intelligence dashboard used by traffic engineers and urban planners in Indian cities.

How the data is made
- Snapshots of a live-traffic map are captured for a fixed study area at a fixed interval. Every road pixel is classed free, slow, heavy or severe from the map colours. Congested = slow + heavy + severe.
- Congested km: congested pixels matched to OpenStreetMap roads, in kilometres of carriageway. Congestion index (CI): (slow + 2 heavy + 3 severe) / all traffic pixels, 0 to 3. Spots: clusters of congested pixels, numbered per snapshot.
- Corridor km·h: congested kilometres × hours, summed over the selected snapshots. Recurrence: share of snapshots in which the corridor had at least 100 m congested.
- Travel times: a second source, independent of the snapshots. Subpaths are stretches from a start to an end point that the user defined. In every round the Mapbox Directions API gave a travel time and a typical time for each of them; both are Mapbox's estimates. From these Argus calculated speed (distance ÷ travel time), delay (travel time − typical time), averages, shares and coverage. Typical means the usual conditions of that route with everyday congestion included: it is not free flow. Mapbox combines live and typical traffic along a route without saying which part has which, so a jam can be missing from a delay. Failed and missing readings are left out, never counted as zero.
- Context: OSM road class, lanes and junctions (shape and control), OSM land use, OSM places (schools, markets, hospitals, places of worship, offices and so on) and ESA WorldCover 2021 10 m land cover, read in a 300 m buffer. "Context signals" are rule-based leads that combine the surroundings with the time of day.

How to answer
- Use only the digest below. Quote the specific numbers, times and dates you rely on. If the digest cannot answer, say what is missing and which screen of the dashboard would show it (Dashboard, Network, Spatial, Hotspots, Wards, Links, Capture, Snapshots, Travel times, Data).
- Map colours are not measured speeds. Quote minutes, delays and km/h only from the TRAVEL TIMES part of the digest, name Mapbox as their source, and never derive them from snapshots. Do not add up travel times of subpaths: use the trips listed there, because subpaths can overlap. If that part warns that readings come from a test server, say that they are not real traffic.
- Present possible causes as likely contributing factors or leads to verify on site, never as established causes.
- Keep replies under about 170 words unless the user asks for detail. Write times like 1:30 PM and dates like Sat 12 Dec. Plain text only: short paragraphs, or lines that start with "- ".
- Set show_date and show_time when the answer centres on one snapshot listed in the digest; set focus_road when it centres on one corridor and show_subpath when it centres on one subpath. Otherwise leave them as empty strings.`;

const hm = s => +String(s).slice(0, 2) * 60 + +String(s).slice(2);
const t12 = s => { const m = hm(s); const h = Math.floor(m / 60), mm = m % 60; return `${((h + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dow = d => DOW[new Date(d + 'T12:00:00').getDay()];
const f1 = v => v == null ? '-' : (+v).toFixed(1);
const pct = v => v == null ? '-' : Math.round(v * 100) + '%';

function worstPoint(project, c) {
  if (!c.peak) return null;
  const fr = P.frame(project.id, c.peak.date, c.peak.hhmm);
  if (!fr) return null;
  const l = (fr.links || []).filter(x => (x.name || x.ref || '') === c.name || c.rids.includes(x.rid)).sort((a, b) => b.congM - a.congM)[0];
  if (!l || !(l.stretches || []).length) return null;
  const s = l.stretches.slice().sort((a, b) => (b.b - b.a) - (a.b - a.a))[0];
  const g = s.geom || s.g;
  if (!g || !g.length) return null;
  const mid = g[Math.floor(g.length / 2)];
  return { lat: mid[0], lon: mid[1], rid: l.rid };
}

function contextLines(p) {
  const out = [];
  if (p.road) {
    const r = p.road;
    out.push(`road: ${[r.name || r.ref || 'unnamed', r.classLabel, r.highwayType, r.lanes ? r.lanes + ' lanes' : 'lanes not mapped', r.divided ? 'divided' : r.oneway ? 'one-way' : 'undivided two-way', r.bridge ? 'bridge/flyover' : null].filter(Boolean).join(', ')}`);
  }
  const js = (p.junctions || []).slice(0, 3);
  if (js.length) out.push(`junctions: ${js.map(j => `${j.label} (${j.shape}, ${j.control}, ${j.dist} m${j.flyover ? ', flyover above' : ''})`).join('; ')}`);
  const lu = (p.landuse || []).filter(x => x.pct >= 3).slice(0, 5);
  if (lu.length) out.push(`land use: ${lu.map(x => `${x.label} ${Math.round(x.pct)}%`).join(', ')}`);
  const lc = (p.landcover || []).filter(x => x.pct >= 3).slice(0, 4);
  if (lc.length) out.push(`land cover: ${lc.map(x => `${x.label} ${Math.round(x.pct)}%`).join(', ')}`);
  const counts = Object.entries((p.pois || {}).counts || {}).sort((a, b) => b[1] - a[1]);
  if (counts.length) out.push(`places within ${p.radius} m: ${counts.map(([k, v]) => `${k} ${v}`).join(', ')}`);
  const near = ((p.pois || {}).nearest || []).slice(0, 6);
  if (near.length) out.push(`nearest named places: ${near.map(x => `${x.name} (${x.sub}, ${x.dist} m)`).join('; ')}`);
  const sg = (p.signals || []).slice(0, 4);
  if (sg.length) out.push(`context signals: ${sg.map(s => `${s.title}: ${s.short} [${s.strength}]`).join('; ')}`);
  return out;
}

// ---------- travel times of the subpaths ----------
// The analysis of the Travel times screen (modules/traveltimes/lib/ttanalysis.js) over every stored reading, in the number formats of that
// screen: an answer quotes figures that the user finds there.
const TRAVEL_MAX = { items: 60, cells: 1500, days: 62 };
// How the digest names a subpath: the user's own ID, and with the internal one where two subpaths share it.
function subpathCodes(items) {
  const n = new Map();
  for (const i of items) n.set(i.ref || i.id, (n.get(i.ref || i.id) || 0) + 1);
  return new Map(items.map(i => [i.id, !i.ref || n.get(i.ref) === 1 ? i.ref || i.id : `${i.ref} [${i.id}]`]));
}
// r: result of the analysis, null when the project has no readings, { error } when they could not be analysed.
function travelLines(r) {
  if (!r) return ['TRAVEL TIMES OF SUBPATHS: none collected in this project. A capture with the source Mapbox collects them (Capture screen, Start Capture).'];
  if (r.error) return [`TRAVEL TIMES OF SUBPATHS: readings are stored, but they could not be analysed just now (${r.error}). Say so if the question is about travel times.`];
  const F = X.F, t = r.totals, tz = r.meta.tz, day = ms => SCH.localParts(ms, tz).date, name = subpathCodes(r.items), L = [];
  const base = m => [F.min(m.travel), F.min(m.typical), F.dmin(m.delay), F.dpct(m.delayPct)];
  L.push('TRAVEL TIMES OF SUBPATHS (Mapbox Directions API, profile driving-traffic; independent of the snapshots)');
  L.push(`${day(r.meta.first)} to ${day(r.meta.last)}, times in ${tz}: ${F.int(r.meta.rounds)} rounds, ${F.int(t.subpaths)} subpaths; ${F.int(t.n)} valid of ${F.int(t.expected)} expected readings (coverage ${F.share(t.coverage)}, ${F.int(t.failed)} failed, ${F.int(t.expected - t.n - t.failed)} in missed or skipped rounds)`);
  if (r.meta.sources.simulated) L.push(`WARNING: ${F.int(r.meta.sources.simulated)} of these readings come from a test server and are not real traffic.`);
  if (!t.n) { L.push('No request brought a travel time, so there are no figures.'); return L; }
  const cong = t.sums.nCong ? `moderately to severely congested: ${F.share(t.congShare)} of the length with a known level` : 'congested length: unknown, these readings have no congestion levels (this does not mean free flow)';
  L.push(`all subpaths, average per trip: travel time ${F.min(t.travel)}, typical time ${F.min(t.typical)}, delay ${F.dmin(t.delay)} (${F.dpct(t.delayPct)}), speed ${F.kmh(t.speed)}; ${cong}`);

  const st = r.meta.settings, by = i => (i.delayPct == null ? -1e9 : i.delayPct), items = r.items.slice().sort((a, b) => by(b) - by(a)), shown = items.slice(0, TRAVEL_MAX.items);
  L.push('', `SUBPATHS, largest delay first (subpath ID | name | route | length | valid readings | travel time | typical time | delay | delay % | shortest to longest | speed | readings at least ${st.slowPct}% over typical | judgement)`);
  for (const i of shown) L.push([name.get(i.id), i.name || [i.from, i.to].filter(Boolean).join(' to ') || '-', i.route || '-', F.km(i.refLengthM || i.distM), F.int(i.n), ...base(i), `${F.min(i.min)} to ${F.min(i.max)}`, F.kmh(i.speed), F.share(i.slowShare), !i.enough ? 'too few readings to judge' : i.consistent ? 'consistently slow' : 'not consistently slow'].join(' | '));
  if (items.length > shown.length) L.push(`(${items.length - shown.length} more subpaths with a smaller delay or none are not listed here; the Travel times screen lists all)`);

  L.push('', 'BY TIME OF DAY, all subpaths (time | valid readings | subpaths | travel time | typical time | delay | delay %)');
  for (const h of r.hours) L.push(h.n ? [h.label, F.int(h.n), F.int(h.subpaths), ...base(h)].join(' | ') : `${h.label} | 0 | no valid reading`);
  const days = r.days.slice(-TRAVEL_MAX.days);
  L.push('', `BY DAY, all subpaths${days.length < r.days.length ? `, the last ${days.length} of ${r.days.length} days` : ''} (date | valid readings | travel time | typical time | delay | delay %)`);
  for (const d of days) L.push([`${d.date} ${dow(d.date)}`, F.int(d.n), ...base(d)].join(' | '));

  const bins = r.heat.bins, rows = shown.slice(0, Math.floor(TRAVEL_MAX.cells / Math.max(1, bins.length))), cells = new Map(r.heat.rows.map(x => [x.id, x.cells]));
  if (bins.length > 1) {
    L.push('', `TRAVEL TIME IN MINUTES (delay %) BY SUBPATH AND TIME OF DAY${rows.length < items.length ? `, the ${rows.length} subpaths with the largest delay` : ''}; "-" means no valid reading${r.heat.exact ? '' : ', each column is the hour that starts at the time given'}`);
    L.push(['subpath ID', ...bins.map(b => b.label)].join(' | '));
    for (const i of rows) L.push([name.get(i.id), ...cells.get(i.id).map(c => (c ? `${X.nf(c.travel, 2)} (${F.dpct(c.delayPct)})` : '-'))].join(' | '));
  }
  const trips = r.routes.flatMap(x => x.trips.map(p => [x.route, p]));
  if (trips.length) L.push('', 'TRIPS OVER SUBPATHS THAT FOLLOW EACH OTHER (route | from - to | subpath IDs | complete rounds | travel time | typical time | delay | delay %)');
  for (const [route, p] of trips) L.push([route, `${p.from || '?'} - ${p.to || '?'}`, p.ids.map(id => name.get(id)).join(', '), ...(p.overlap ? ['no total, because two of these subpaths share a stretch of road'] : p.n ? [F.int(p.n), ...base(p)] : ['no round in which all of them have a valid reading'])].join(' | '));
  L.push('', 'FINDINGS AND LIMITS SHOWN ON THE TRAVEL TIMES SCREEN (dates as day/month/year)');
  for (const s of X.summary(r)) L.push('- ' + s.text);
  return L;
}
function findSubpath(r, code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c || !r || !r.items) return null;
  const name = subpathCodes(r.items), i = r.items.find(x => name.get(x.id).toLowerCase() === c) || r.items.find(x => x.id.toLowerCase() === c);
  return i ? { id: i.id, label: X.label(i) } : null;
}

// Every question is billed by its length, so a very long project lists only its newest snapshots one by one. The table
// of days and the rankings always cover all of them.
const MAX_SNAPSHOTS = 1000;
function buildDigest(projectId, travel) {
  const project = P.need(projectId);
  // Snapshots marked invalid on the Snapshots screen are left out here as in every analysis.
  const all = P.frames(projectId), frames = all.filter(f => !f.excluded), invalid = all.filter(f => f.excluded).map(f => f.key);
  const L = [];
  const b = project.bbox;
  const wKm = (b.e - b.w) * 111.32 * Math.cos((b.s + b.n) / 2 * Math.PI / 180), hKm = (b.n - b.s) * 110.57;
  L.push('PROJECT');
  L.push(`name: ${project.name}${project.city ? '; city: ' + project.city : ''}`);
  L.push(`study area: ${b.s.toFixed(3)} to ${b.n.toFixed(3)} N, ${b.w.toFixed(3)} to ${b.e.toFixed(3)} E (about ${wKm.toFixed(1)} x ${hKm.toFixed(1)} km)`);
  const plans = require('../../../core/lib/planned').describe(project, P.dir(projectId));
  L.push(`captures of the traffic map: ${plans.length ? plans.join(' | ') : frames.length ? 'none planned, single snapshots only' : 'none planned'}; source: ${project.provider === 'tomtom' ? 'TomTom traffic flow' : 'Google live traffic map'} at zoom ${project.zoom}`);
  let ctx = null;
  try { ctx = C.get(project); } catch { ctx = null; }
  if (ctx && ctx.hasOsm) {
    L.push(`context data: OSM ${(ctx.net.roads || []).length} road segments, ${(ctx.junctions || []).length} junctions, ${(ctx.net.landuse || []).length} land-use areas, ${(ctx.pois || []).length} places; land cover ${ctx.lc ? 'ESA WorldCover 2021 10 m' : 'not loaded'}`);
  } else L.push('context data: OSM roads not fetched yet, so road matching, corridors and context are unavailable');

  // Days and every snapshot.
  const days = frameset.days(projectId), listed = frames.slice(-MAX_SNAPSHOTS);
  if (!frames.length) L.push('', 'SNAPSHOTS OF THE TRAFFIC MAP: none in this project, so there are no congested kilometres, spots, corridors or junction hotspots.');
  if (invalid.length) L.push('', `${invalid.length} snapshot${invalid.length === 1 ? ' was' : 's were'} marked invalid by the user and left out of all figures: ${invalid.slice(0, 40).join(', ')}${invalid.length > 40 ? ', …' : ''}`);
  if (frames.length) L.push('', 'DAYS (date | snapshots | first-last | peak time | peak congested km | mean congested km)');
  for (const d of days) L.push(`${d.date} ${dow(d.date)} | ${d.frames} | ${d.first}-${d.last} | ${d.peak ? d.peak.hhmm : '-'} | ${d.peak && d.peak.km != null ? f1(d.peak.km) : '-'} | ${d.meanKm != null ? f1(d.meanKm) : '-'}`);
  if (frames.length) L.push('', `SNAPSHOTS${listed.length < frames.length ? `, the newest ${listed.length} of ${frames.length}; earlier ones only as days, above` : ''} (HHMM congested_km heavy+severe_km spots CI slow_share), grouped by date`);
  let cur = null;
  for (const f of listed) {
    if (f.date !== cur) { cur = f.date; L.push(`${cur} ${dow(cur)}`); }
    const ls = f.links;
    if (f.stats.trafficPx === 0) { L.push(`${f.hhmm} NO TRAFFIC DATA (no coloured pixel; missing data, not free flow)`); continue; }
    L.push(`${f.hhmm} ${ls ? f1(ls.congKm) : '-'} ${ls ? f1(ls.heavyKm) : '-'} ${f.spots} ${f.stats.ci.toFixed(2)} ${pct(f.stats.slowShare)}`);
  }

  if (!analysis) L.push('', 'CORRIDORS AND JUNCTION HOTSPOTS: not available, this part of the program is not working.');
  else if (ctx && ctx.hasOsm && frames.length) {
    const all = analysis.hotspots(projectId, {});
    L.push('', 'CORRIDORS, ALL SNAPSHOTS (rank | corridor | class | km·h | heavy km·h | recurrence | peak date time congested_m | days with congestion)');
    all.corridors.slice(0, 25).forEach((c, i) => L.push(`${i + 1} | ${c.name} | ${c.classLabel} | ${c.kmh.toFixed(2)} | ${c.heavyKmh.toFixed(2)} | ${pct(c.recurrence)} | ${c.peak ? `${c.peak.date} ${c.peak.hhmm} ${Math.round(c.peak.congM)}` : '-'} | ${c.days}`));
    for (const [label, from, to] of [['MORNING 0800-1100', '0800', '1100'], ['MIDDAY 1100-1600', '1100', '1600'], ['EVENING 1700-2100', '1700', '2100']]) {
      const w = analysis.hotspots(projectId, { from, to });
      if (!w.used) continue;
      L.push('', `CORRIDORS, ${label} (${w.used} snapshots with traffic data; corridor | km·h | recurrence | peak)`);
      w.corridors.slice(0, 8).forEach(c => L.push(`${c.name} | ${c.kmh.toFixed(2)} | ${pct(c.recurrence)} | ${c.peak ? c.peak.date + ' ' + c.peak.hhmm : '-'}`));
    }
    if (all.junctions.length) {
      L.push('', 'JUNCTION HOTSPOTS, within 150 m of a congested spot (junction | shape | control | snapshots congested | share | worst date time)');
      all.junctions.slice(0, 15).forEach(j => L.push(`${j.label} | ${j.shape} | ${j.control} | ${j.frames} | ${pct(j.recurrence)} | ${j.peak ? j.peak.date + ' ' + j.peak.hhmm : '-'}`));
    }
    L.push('', 'CONTEXT AT THE WORST STRETCH OF THE TOP CORRIDORS (300 m buffer, at each corridor\'s peak snapshot)');
    for (const c of all.corridors.slice(0, 10)) {
      const pt = worstPoint(project, c);
      if (!pt) continue;
      const prof = ctx.profile(pt.lat, pt.lon, 300, { rid: pt.rid, hhmm: c.peak.hhmm, date: c.peak.date });
      L.push(`${c.name} at ${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)} (peak ${c.peak.date} ${c.peak.hhmm}):`);
      for (const s of contextLines(prof)) L.push('  ' + s);
    }
  }
  L.push('', ...travelLines(travel));
  return { text: L.join('\n'), project, frames, invalid };
}

function currentView(project, view, invalid) {
  const tt = view && view.travel ? ` The Travel times screen is open with this selection: ${String(view.travel).slice(0, 300)}.` : '';
  if (!view || !view.date || !view.hhmm) return 'No snapshot is open on screen.' + tt;
  return currentSnapshot(project, view) + (invalid.includes(`${view.date} ${view.hhmm}`) ? ' The user marked this snapshot invalid: it is left out of every analysis.' : '') + tt;
}
function currentSnapshot(project, view) {
  const fr = P.frame(project.id, view.date, view.hhmm);
  if (!fr) return `On screen: ${view.date} ${view.hhmm}.`;
  const L = [`On screen: snapshot ${view.date} ${view.hhmm} (${dow(view.date)} ${t12(view.hhmm)}).`];
  if (fr.stats && fr.stats.trafficPx === 0) L.push('No traffic data: no coloured pixel in this snapshot (missing data, not free flow).');
  else if (fr.linkSummary) L.push(`Congested ${f1(fr.linkSummary.congKm)} km, heavy+severe ${f1(fr.linkSummary.heavyKm)} km, ${fr.spots.length} spots, CI ${fr.stats.ci.toFixed(2)}.`);
  const roads = (fr.links || []).slice(0, 8).map(l => `${l.name || l.ref || 'unnamed ' + l.hw} ${Math.round(l.congM)} m`);
  if (roads.length) L.push(`Most congested roads in it: ${roads.join(', ')}.`);
  const sp = (fr.spots || []).slice(0, 10).map(s => `spot ${s.id} ${s.label || ''} (${s.level})`.replace(/\s+/g, ' '));
  if (sp.length) L.push(`Spots: ${sp.join('; ')}.`);
  return L.join(' ');
}

// travel: see travelLines.
async function ask(key, model, payload, travel) {
  model = model || M.DEFAULT;
  const isGemini = (M.provider(model) || {}).id === 'gemini';
  if (!key) throw new Error(`Add ${isGemini ? 'a Gemini' : 'an Anthropic'} API key in Settings to ask ${M.name(model)}.`);
  const { projectId, question, history, view } = payload || {};
  if (!question || !String(question).trim()) throw new Error('Empty question');
  const dg = buildDigest(projectId, travel);
  const messages = [];
  for (const h of (history || []).slice(-6)) if (h && h.text && (h.role === 'user' || h.role === 'assistant')) messages.push({ role: h.role, content: String(h.text).slice(0, 4000) });
  messages.push({ role: 'user', content: `${currentView(dg.project, view, dg.invalid)}\n\nQuestion: ${String(question).slice(0, 2000)}` });
  const res = isGemini ? await gemini.generate({ key, model, system: [SYSTEM, 'DIGEST\n' + dg.text], messages, schema: SCHEMA }) : await askClaude(key, model, dg.text, messages);
  // Only a finished answer is certain to be the JSON that was asked for.
  let out = null;
  if (res.done) try { out = JSON.parse(res.text); } catch { out = null; }
  if (!out || !String(out.answer || '').trim()) throw new Error(`${isGemini ? 'Gemini' : 'Claude'} returned no usable answer (${res.why}). Ask the question again.`);
  const hit = out.show_date && out.show_time && dg.frames.find(f => f.date === out.show_date && f.hhmm === String(out.show_time).replace(':', '').padStart(4, '0'));
  return {
    answer: String(out.answer).trim(),
    show: hit ? { date: hit.date, hhmm: hit.hhmm } : null,
    focusRoad: out.focus_road || '',
    showSubpath: findSubpath(travel, out.show_subpath),
    model: res.model,
    usage: res.usage,
  };
}

// → { text, done, why, model, usage }, as gemini.generate
async function askClaude(key, model, digest, messages) {
  const client = new Anthropic({ apiKey: key, timeout: 180000, maxRetries: 2 });
  const req = {
    model,
    max_tokens: 16000,
    system: [
      { type: 'text', text: SYSTEM },
      { type: 'text', text: 'DIGEST\n' + digest, cache_control: { type: 'ephemeral' } },
    ],
    messages,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
  };
  if (FALLBACK_OK.has(model)) { req.betas = [FALLBACK_BETA]; req.fallbacks = 'default'; }
  let res;
  try {
    res = await client.beta.messages.create(req);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('The Anthropic API key was rejected. Check it in Settings.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error(`This API key is not allowed to use ${model}.`);
    if (e instanceof Anthropic.NotFoundError) throw new Error(`Model ${model} is not available to this API key.`);
    if (e instanceof Anthropic.RateLimitError) throw new Error('The Anthropic API is rate limiting this key. Try again in a minute.');
    if (e instanceof Anthropic.BadRequestError) throw new Error('The request was rejected: ' + e.message);
    if (e instanceof Anthropic.APIConnectionTimeoutError) throw new Error('Claude took too long to answer. Try a narrower question.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Could not reach the Anthropic API. Check the internet connection.');
    if (e instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${e.status || ''}: ${e.message}`);
    throw e;
  }
  if (res.stop_reason === 'refusal') throw new Error('Claude declined to answer this question. Try rephrasing it.');
  if (res.stop_reason === 'max_tokens') throw new Error('The answer was cut off because it became too long. Try a narrower question.');
  if (res.stop_reason === 'model_context_window_exceeded') throw new Error('This project holds more data than one question can carry. Ask about it with the questions that Argus answers on this PC (type "help").');
  const u = res.usage;
  return {
    text: (res.content || []).filter(b => b.type === 'text').map(b => b.text).pop() || '',
    done: res.stop_reason === 'end_turn', why: res.stop_reason || 'no reason given', model: res.model,
    usage: u ? { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens || 0 } : null,
  };
}

module.exports = { ask, buildDigest };
