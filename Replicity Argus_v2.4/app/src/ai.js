'use strict';
// "Ask Argus" Claude mode. One Messages API call per question, grounded in a compact digest of the
// project: snapshot KPIs, corridor ranking (all day and by time window), junction hotspots and the
// OSM / land-cover context at the worst stretch of the top corridors. Structured output returns the
// answer plus an optional snapshot to display and road to highlight. No tools, no agent loop.

const Anthropic = require('@anthropic-ai/sdk');
const P = require('./projects');
const analysis = require('./analysis');
const C = require('./context');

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
  },
  required: ['answer', 'show_date', 'show_time', 'focus_road'],
  additionalProperties: false,
};

const SYSTEM = `You are Argus, the analysis assistant inside Replicity Argus, a congestion-intelligence dashboard used by traffic engineers and urban planners in Indian cities.

How the data is made
- Snapshots of a live-traffic map are captured for a fixed study area at a fixed interval. Every road pixel is classed free, slow, heavy or severe from the map colours. Congested = slow + heavy + severe.
- Congested km: congested pixels matched to OpenStreetMap roads, in kilometres of carriageway. Congestion index (CI): (slow + 2 heavy + 3 severe) / all traffic pixels, 0 to 3. Spots: clusters of congested pixels, numbered per snapshot.
- Corridor km·h: congested kilometres × hours, summed over the selected snapshots. Recurrence: share of snapshots in which the corridor had at least 100 m congested.
- Context: OSM road class, lanes and junctions (shape and control), OSM land use, OSM places (schools, markets, hospitals, places of worship, offices and so on) and ESA WorldCover 2021 10 m land cover, read in a 300 m buffer. "Context signals" are rule-based leads that combine the surroundings with the time of day.

How to answer
- Use only the digest below. Quote the specific numbers, times and dates you rely on. If the digest cannot answer, say what is missing and which screen of the dashboard would show it (Network, Spatial, Hotspots, Capture).
- Present possible causes as likely contributing factors or leads to verify on site, never as established causes. Map colours are not measured speeds, so do not quote speeds in km/h.
- Keep replies under about 170 words unless the user asks for detail. Write times like 1:30 PM and dates like Sat 12 Dec. Plain text only: short paragraphs, or lines that start with "- ".
- Set show_date and show_time when the answer centres on one snapshot listed in the digest; set focus_road when it centres on one corridor. Otherwise leave them as empty strings.`;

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

function buildDigest(projectId) {
  const project = P.load(projectId);
  if (!project) throw new Error('Project not found');
  const frames = P.frames(projectId);
  const L = [];
  const b = project.bbox;
  const wKm = (b.e - b.w) * 111.32 * Math.cos((b.s + b.n) / 2 * Math.PI / 180), hKm = (b.n - b.s) * 110.57;
  const sc = project.schedule || {};
  L.push('PROJECT');
  L.push(`name: ${project.name}${project.city ? '; city: ' + project.city : ''}`);
  L.push(`study area: ${b.s.toFixed(3)} to ${b.n.toFixed(3)} N, ${b.w.toFixed(3)} to ${b.e.toFixed(3)} E (about ${wKm.toFixed(1)} x ${hKm.toFixed(1)} km)`);
  L.push(`capture: every ${sc.intervalMin || '?'} min, ${sc.start || '?'} to ${sc.end || '?'}; source: ${project.provider === 'tomtom' ? 'TomTom traffic flow' : 'Google live traffic map'} at zoom ${project.zoom}`);
  let ctx = null;
  try { ctx = C.get(project); } catch { ctx = null; }
  if (ctx && ctx.hasOsm) {
    L.push(`context data: OSM ${(ctx.net.roads || []).length} road segments, ${(ctx.junctions || []).length} junctions, ${(ctx.net.landuse || []).length} land-use areas, ${(ctx.pois || []).length} places; land cover ${ctx.lc ? 'ESA WorldCover 2021 10 m' : 'not loaded'}`);
  } else L.push('context data: OSM roads not fetched yet, so road matching, corridors and context are unavailable');

  // Days and every snapshot.
  const days = analysis.days(projectId);
  L.push('', 'DAYS (date | snapshots | first-last | peak time | peak congested km | mean congested km)');
  for (const d of days) L.push(`${d.date} ${dow(d.date)} | ${d.frames} | ${d.first}-${d.last} | ${d.peak ? d.peak.hhmm : '-'} | ${d.peak && d.peak.km != null ? f1(d.peak.km) : '-'} | ${d.meanKm != null ? f1(d.meanKm) : '-'}`);
  L.push('', 'SNAPSHOTS (HHMM congested_km heavy+severe_km spots CI slow_share), grouped by date');
  let cur = null;
  for (const f of frames) {
    if (f.date !== cur) { cur = f.date; L.push(`${cur} ${dow(cur)}`); }
    const ls = f.links;
    L.push(`${f.hhmm} ${ls ? f1(ls.congKm) : '-'} ${ls ? f1(ls.heavyKm) : '-'} ${f.spots} ${f.stats.ci.toFixed(2)} ${pct(f.stats.slowShare)}`);
  }

  if (ctx && ctx.hasOsm && frames.length) {
    const all = analysis.hotspots(projectId, {});
    L.push('', 'CORRIDORS, ALL SNAPSHOTS (rank | corridor | class | km·h | heavy km·h | recurrence | peak date time congested_m | days with congestion)');
    all.corridors.slice(0, 25).forEach((c, i) => L.push(`${i + 1} | ${c.name} | ${c.classLabel} | ${c.kmh.toFixed(2)} | ${c.heavyKmh.toFixed(2)} | ${pct(c.recurrence)} | ${c.peak ? `${c.peak.date} ${c.peak.hhmm} ${Math.round(c.peak.congM)}` : '-'} | ${c.days}`));
    for (const [label, from, to] of [['MORNING 0800-1100', '0800', '1100'], ['MIDDAY 1100-1600', '1100', '1600'], ['EVENING 1700-2100', '1700', '2100']]) {
      const w = analysis.hotspots(projectId, { from, to });
      if (!w.frames.length) continue;
      L.push('', `CORRIDORS, ${label} (${w.frames.length} snapshots; corridor | km·h | recurrence | peak)`);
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
  return { text: L.join('\n'), project, frames };
}

function currentView(project, view) {
  if (!view || !view.date || !view.hhmm) return 'No snapshot is open on screen.';
  const fr = P.frame(project.id, view.date, view.hhmm);
  if (!fr) return `On screen: ${view.date} ${view.hhmm}.`;
  const L = [`On screen: snapshot ${view.date} ${view.hhmm} (${dow(view.date)} ${t12(view.hhmm)}).`];
  if (fr.linkSummary) L.push(`Congested ${f1(fr.linkSummary.congKm)} km, heavy+severe ${f1(fr.linkSummary.heavyKm)} km, ${fr.spots.length} spots, CI ${fr.stats.ci.toFixed(2)}.`);
  const roads = (fr.links || []).slice(0, 8).map(l => `${l.name || l.ref || 'unnamed ' + l.hw} ${Math.round(l.congM)} m`);
  if (roads.length) L.push(`Most congested roads in it: ${roads.join(', ')}.`);
  const sp = (fr.spots || []).slice(0, 10).map(s => `spot ${s.id} ${s.label || ''} (${s.level})`.replace(/\s+/g, ' '));
  if (sp.length) L.push(`Spots: ${sp.join('; ')}.`);
  return L.join(' ');
}

async function ask(key, model, payload) {
  if (!key) throw new Error('Add an Anthropic API key in Settings to use Claude mode.');
  model = model || 'claude-opus-5-5';
  const { projectId, question, history, view } = payload || {};
  if (!question || !String(question).trim()) throw new Error('Empty question');
  const dg = buildDigest(projectId);
  const client = new Anthropic({ apiKey: key, timeout: 180000, maxRetries: 2 });
  const messages = [];
  for (const h of (history || []).slice(-6)) if (h && h.text && (h.role === 'user' || h.role === 'assistant')) messages.push({ role: h.role, content: String(h.text).slice(0, 4000) });
  messages.push({ role: 'user', content: `${currentView(dg.project, view)}\n\nQuestion: ${String(question).slice(0, 2000)}` });
  const req = {
    model,
    max_tokens: 16000,
    system: [
      { type: 'text', text: SYSTEM },
      { type: 'text', text: 'DIGEST\n' + dg.text, cache_control: { type: 'ephemeral' } },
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
  const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let out;
  try { out = JSON.parse(text); } catch { out = { answer: text || 'No answer was returned.', show_date: '', show_time: '', focus_road: '' }; }
  if (res.stop_reason === 'max_tokens' && !out.answer) out.answer = 'The answer was cut off. Try a narrower question.';
  const hit = out.show_date && out.show_time && dg.frames.find(f => f.date === out.show_date && f.hhmm === String(out.show_time).replace(':', '').padStart(4, '0'));
  return {
    answer: String(out.answer || '').trim(),
    show: hit ? { date: hit.date, hhmm: hit.hhmm } : null,
    focusRoad: out.focus_road || '',
    model: res.model,
    usage: res.usage ? { input: res.usage.input_tokens, output: res.usage.output_tokens, cacheRead: res.usage.cache_read_input_tokens || 0 } : null,
  };
}

module.exports = { ask, buildDigest };
