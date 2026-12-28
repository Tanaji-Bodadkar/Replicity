'use strict';
/* Ask Argus: an offline question engine over the project's snapshots, corridors, context and travel times,
   with an optional language model (Claude or Gemini) for free-form questions. */
(function () {
  const { el, $, clear, icon, fmt, hm, toast } = A;
  const S = A.S;
  let msgs, input, chipsBox, modeChip, subEl;
  const M = window.ArgusModels;
  const history = []; // {role, text} for the language model
  const profCache = new Map();

  A.initChat = function () {
    const c = $('#chat');
    modeChip = el('button.mode-chip', { type: 'button', onclick: () => modelMenu() }, 'Offline');
    subEl = el('div.s', 'Ask about any time, road, place or travel time in this project');
    msgs = el('div.msgs');
    chipsBox = el('div.chips');
    input = el('input', { placeholder: 'e.g. show 1:30 pm on 12 dec', autocomplete: 'off', spellcheck: false });
    c.append(
      el('div.chat-h', el('div.t', icon('spark', 's16'), 'Ask Argus', modeChip, el('button.btn.ghost.icon', { title: 'Clear conversation', style: { width: '26px', height: '26px', marginLeft: '4px' }, onclick: () => { clear(msgs); history.length = 0; welcome(); } }, icon('trash', 's14'))), subEl),
      msgs, chipsBox,
      el('form.ask', { onsubmit: e => { e.preventDefault(); const q = input.value.trim(); if (q) { input.value = ''; send(q); } } },
        input, el('button', { type: 'submit', title: 'Ask (Enter)' }, icon('send', 's16'), 'Ask')));
    A.bus.on('project', () => { clear(msgs); history.length = 0; profCache.clear(); readings = 0; welcome(); renderChips(); countReadings(); });
    // New snapshots: refresh the suggestions, and the greeting while it is still the only message (it counts snapshots).
    A.bus.on('frames', () => { renderChips(); if (welcomeEl && msgs.childElementCount === 1 && msgs.firstElementChild === welcomeEl) { clear(msgs); welcome(); } });
    argus.on.travelTimes(e => { if (S.project && e.projectId === S.project.id) countReadings(); });
    A.bus.on('settings', syncMode);
    syncMode();
  };
  A.ask = q => { if (!S.chatOpen) $('#chatToggle').click(); send(q); };

  // The model that is asked: the chosen one, or another when only that one has a key; null without any key.
  const aiModel = () => (S.settings ? M.pick(S.settings.aiModel, S.settings.hasKey) : null);
  function aiOn() { return !!aiModel(); }
  const ADD_KEY = 'Add a Gemini or an Anthropic API key in Settings';
  function modelMenu() {
    const now = aiModel(), has = (S.settings && S.settings.hasKey) || {}, items = [];
    for (const p of M.PROVIDERS) {
      if (items.length) items.push('-');
      if (!has[p.id]) { items.push({ label: `${p.name}: add a key…`, sub: `Needs an API key from ${p.company}`, icon: 'gear', onClick: () => A.openSettings() }); continue; }
      for (const m of M.of(p.id)) items.push({ label: m.name, sub: m.about, checked: m.id === now, onClick: () => useModel(m.id) });
    }
    A.menu(modeChip, items);
  }
  async function useModel(id) {
    try {
      S.settings = await argus.setSettings({ aiModel: id });
      if (S.info) S.info.settings = S.settings;
      A.bus.emit('settings');
    } catch (e) { toast(e.message, 'err'); }
  }
  function syncMode() {
    const on = aiOn();
    clear(modeChip).append(on ? M.name(aiModel()) : 'Offline', icon('down', 's14'));
    modeChip.className = 'mode-chip' + (on ? ' ai' : '');
    modeChip.title = on ? `Structured questions are answered on this PC; other questions go to ${M.name(aiModel())}. Click to choose the model.` : `Answers come from the data of this project, on this PC. ${ADD_KEY} for free-form questions.`;
  }
  let welcomeEl = null, readings = 0; // stored travel-time readings of the open project
  const greeting = () => welcomeEl && msgs.childElementCount === 1 && msgs.firstElementChild === welcomeEl;
  async function countReadings() {
    const id = S.project && S.project.id;
    if (!id) return;
    let n = 0;
    try { n = (await argus.travelTimes.stats(id)).readings; } catch (e) { console.warn('Travel times for Ask Argus: ' + e.message); }
    if (!S.project || S.project.id !== id || n === readings) return;
    const first = !readings !== !n;
    readings = n;
    if (first) renderChips();
    if (greeting()) { clear(msgs); welcome(); }
  }
  // A project can have travel times without a single snapshot of the traffic map: then only questions about these work.
  function noSnapshots(holder) {
    if (!readings) { holder.append(el('p', `${S.project.name} has no snapshots yet. Start a capture on the Capture screen, then ask me about any time.`)); return; }
    holder.append(el('p', `${S.project.name} has no snapshots of the traffic map yet, but ${fmt.n(readings)} travel-time reading${readings === 1 ? '' : 's'}. Ask me about the travel times of a day, a time or a subpath.`),
      el('button.btn.sm', { type: 'button', 'data-act': 'traveltimes', onclick: () => A.setView('traveltimes') }, 'Open Travel times'));
  }
  function welcome() {
    if (!S.project) return;
    const n = S.frames.length;
    if (!n) { const box = el('div'); welcomeEl = bot([box]); noSnapshots(box); return; }
    welcomeEl = bot([el('p', `${S.project.name}: ${n} snapshot${n === 1 ? '' : 's'} over ${S.days.length} day${S.days.length === 1 ? '' : 's'}. Ask for a time, a road, a window like 9 to 10 am, or places near congestion.${readings ? ` There are also ${fmt.n(readings)} travel-time readings: ask for the travel times of a day, a time or a subpath.` : ''}`)]);
  }
  function renderChips() {
    clear(chipsBox);
    input.placeholder = !S.frames.length && readings ? 'e.g. travel times 5 to 8 pm' : 'e.g. show 1:30 pm on 12 dec';
    const list = [], tt = readings ? ['Travel times', 'Largest delay by subpath', 'When is the delay largest'] : [], show = l => { for (const q of l) chipsBox.append(el('button.chip', { onclick: () => send(q) }, q)); };
    if (!S.project || !S.frames.length) { if (S.project) show(tt); return; }   // the other suggestions need snapshots
    const first = S.dayFrames[0];
    list.push(first ? `Show ${fmt.ampm(nearestRound(S.dayFrames, '0900'))}` : 'Show 9:00 am');
    list.push('Most congested time', 'Least congested time');
    if (S.days.length >= 2) list.push(`Compare ${dm(S.days[S.days.length - 2])} and ${dm(S.days[S.days.length - 1])}`);
    const df = S.dayFrames;
    let win = 'Congested roads 9 to 10 am';
    if (df.length && !df.some(f => f.hhmm >= '0900' && f.hhmm <= '1000')) {
      const h = +df[df.length - 1].hhmm.slice(0, 2);
      const from = df.filter(f => +f.hhmm.slice(0, 2) === h).length >= 2 ? h : Math.max(0, h - 1);
      const ap = x => `${((x + 11) % 12) + 1} ${x % 24 < 12 ? 'am' : 'pm'}`;
      win = `Congested roads ${ap(from)} to ${ap(from + 1)}`;
    }
    list.push(win, 'Top congested roads', 'Worst junctions', 'Spots near schools', 'List snapshots');
    show(list.concat(tt));
  }
  function nearestRound(frames, hhmm) {
    if (!frames.length) return hhmm;
    let b = frames[0].hhmm, bd = 1e9;
    for (const f of frames) { const d = Math.abs(hm(f.hhmm) - hm(hhmm)); if (d < bd) { bd = d; b = f.hhmm; } }
    return b;
  }
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const dm = d => `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`;

  // ---------- messages ----------
  function me(text) { msgs.append(el('div.msg.me', text)); scroll(); }
  function bot(children) { const m = el('div.msg.bot', children); msgs.append(m); scroll(); return m; }
  function scroll() { requestAnimationFrame(() => { msgs.scrollTop = msgs.scrollHeight; }); }
  function para(text) {
    const box = el('div');
    const lines = String(text).split(/\n/);
    let ul = null;
    for (const raw of lines) {
      const ln = raw.trim();
      if (!ln) { ul = null; continue; }
      if (/^[-•*]\s+/.test(ln)) { if (!ul) { ul = el('ul'); box.append(ul); } ul.append(el('li', ln.replace(/^[-•*]\s+/, ''))); }
      else { ul = null; box.append(el('p', ln)); }
    }
    return box;
  }
  function link(text, fn) { return el('span.lnk', { onclick: fn }, text); }
  function btnRow(btns) { return el('div.row', { style: { gap: '6px', marginTop: '8px', flexWrap: 'wrap' } }, btns.filter(Boolean)); }
  function sbtn(label, ic, fn) { return el('button.btn.sm', { onclick: fn }, ic ? icon(ic, 's14') : null, label); }

  async function send(q) {
    if (!S.project) { toast('Open or create a project first', 'err'); return; }
    me(q);
    const holder = bot([el('div.faint', 'Working…')]);
    try {
      const handled = await route(q, holder);
      if (!handled) await fallback(q, holder);
    } catch (e) {
      console.error(e);
      clear(holder); holder.append(el('p', `Something went wrong: ${e.message}`));
    }
    scroll();
  }

  // ---------- parsing ----------
  const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
  const MRE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const DOWS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  function yearFor(m, d) {
    const hit = S.days.find(x => +x.slice(5, 7) === m && +x.slice(8) === d);
    return hit ? +hit.slice(0, 4) : (S.days.length ? +S.days[S.days.length - 1].slice(0, 4) : new Date().getFullYear());
  }
  // Returns { dates: [...iso], rest: text with dates removed }
  function parseDates(t) {
    const found = [];
    const take = (re, fn) => { t = t.replace(re, (...a) => { const r = fn(a); if (r) { found.push({ at: a[a.length - 2], d: r }); return ' '; } return a[0]; }); };
    take(/\b(\d{4})-(\d{2})-(\d{2})\b/g, a => iso(+a[1], +a[2], +a[3]));
    // "9 and 10 dec", "9 & 10 december": two days of one month.
    t = t.replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:and|&|vs\\.?|,)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MRE}\\b`, 'g'), (all, d1, d2, mo, at) => {
      const m = MONTHS[mo];
      if (!m || +d1 < 1 || +d1 > 31 || +d2 < 1 || +d2 > 31) return all;
      found.push({ at, d: iso(yearFor(m, +d1), m, +d1) }, { at: at + 1, d: iso(yearFor(m, +d2), m, +d2) });
      return ' ';
    });
    take(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MRE}\\.?(?:\\s*,?\\s*(\\d{4}))?\\b`, 'g'), a => { const d = +a[1], m = MONTHS[a[2]]; return m && d >= 1 && d <= 31 ? iso(a[3] ? +a[3] : yearFor(m, d), m, d) : null; });
    take(new RegExp(`\\b${MRE}\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,?\\s*(\\d{4}))?\\b`, 'g'), a => { const m = MONTHS[a[1]], d = +a[2]; return m && d >= 1 && d <= 31 ? iso(a[3] ? +a[3] : yearFor(m, d), m, d) : null; });
    take(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g, a => { const d = +a[1], m = +a[2]; if (m < 1 || m > 12 || d < 1 || d > 31) return null; let y = a[3] ? +a[3] : yearFor(m, d); if (y < 100) y += 2000; return iso(y, m, d); });
    const SCH = window.ArgusSchedule, tIso = (A.fmt.inZone(Date.now()) || {}).date; // today in the time zone of the project
    const rel = (k, off) => take(new RegExp(`\\b${k}\\b`, 'g'), () => SCH.addDays(tIso, off));
    rel('today', 0); rel('yesterday', -1); rel('tomorrow', 1);
    take(new RegExp(`\\b(?:on\\s+|last\\s+)?(${DOWS.join('|')})\\b`, 'g'), a => { const w = DOWS.indexOf(a[1]); const hit = [...S.days].reverse().find(d => new Date(d + 'T12:00:00').getDay() === w); return hit || null; });
    found.sort((a, b) => a.at - b.at);
    return { dates: [...new Set(found.map(f => f.d))], rest: t, todayIso: tIso };
  }
  function to24(h, m, ap) {
    h = +h; m = +(m || 0);
    if (ap) { ap = ap.replace(/\./g, ''); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; }
    else if (h >= 1 && h <= 7) h += 12; // a bare 1-7 means afternoon/evening in a daytime capture
    if (h > 23 || m > 59) return null;
    return String(h).padStart(2, '0') + String(m).padStart(2, '0');
  }
  // Returns { time: 'HHMM' | null, range: [from, to] | null, over: [from, to] for a window that passes midnight }
  function parseTime(t) {
    t = t.replace(/\bmidnight\b/g, '12 am');
    const AP = '(am|pm|a\\.m\\.|p\\.m\\.)';
    let m = t.match(new RegExp(`\\b(?:between\\s+|from\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AP}?\\s*(?:-|–|to|and|till|until)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AP}?(?![\\d/])`));
    if (m && (m[3] || m[6] || /between|from|to|till|until|-|–/.test(m[0]))) {
      const ap2 = m[6] || null; let ap1 = m[3] || null;
      if (!ap1 && ap2) { const h1 = +m[1], h2 = +m[4]; ap1 = (ap2.startsWith('p') && h1 > h2 && h1 < 12) ? 'am' : ap2.startsWith('a') && h2 === 12 && h1 < 12 ? 'pm' : ap2; }
      const a = to24(m[1], m[2], ap1), end = to24(m[4], m[5], ap2), b = end === '0000' && ap2 ? '2359' : end;   // a window to midnight ends with its day
      if (a && b && hm(b) > hm(a)) return { time: null, range: [a, b] };
      if (a && b && m[3] && ap2) return { time: null, range: null, over: [a, b] };
    }
    if (/\bnoon\b/.test(t)) return { time: '1200', range: null };
    m = t.match(new RegExp(`\\b(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AP}`));
    if (m) return { time: to24(m[1], m[2], m[3]), range: null };
    m = t.match(/\b(\d{1,2})[:.](\d{2})\b/) || t.match(/\b(\d{2})(\d{2})\s*(?:hrs?|h)\b/);
    if (m) return { time: to24(m[1], m[2], null), range: null };
    m = t.match(/\b(?:show|at|around|@)\s+(\d{1,2})\b(?!\s*(?:km|m\b|spots|days))/);
    if (m) return { time: to24(m[1], 0, null), range: null };
    return { time: null, range: null };
  }
  const WINDOWS = { morning: ['0800', '1100'], 'morning peak': ['0800', '1100'], midday: ['1100', '1600'], afternoon: ['1200', '1700'], evening: ['1700', '2100'], 'evening peak': ['1700', '2100'], night: ['2000', '2359'] };
  function parseWindow(t) {
    for (const k of ['morning peak', 'evening peak', 'morning', 'midday', 'afternoon', 'evening', 'night']) if (new RegExp(`\\b${k}\\b`).test(t)) return { name: k, range: WINDOWS[k] };
    return null;
  }
  const CATS = [
    ['education', /\b(schools?|colleges?|universit\w*|education|coaching)\b/, 'schools and colleges'],
    ['health', /\b(hospitals?|clinics?|health|medical)\b/, 'hospitals and clinics'],
    ['market', /\b(markets?|shops?|shopping|malls?|commercial|bazaars?)\b/, 'markets and shops'],
    ['religious', /\b(temples?|mosques?|masjid|church(es)?|gurudwaras?|religious|worship|dargah)\b/, 'places of worship'],
    ['tourism', /\b(touris\w*|heritage|attractions?|monuments?)\b/, 'tourist attractions'],
    ['industry', /\b(industr\w*|factor(y|ies)|midc)\b/, 'industrial premises'],
    ['office', /\b(offices?|it parks?|corporate)\b/, 'offices'],
    ['transit', /\b(stations?|railway|transit|bus stand|bus depot)\b/, 'transit hubs'],
    ['busstop', /\b(bus stops?)\b/, 'bus stops'],
    ['leisure', /\b(parks?|gardens?|stadiums?|leisure|playgrounds?)\b/, 'parks and leisure'],
    ['food', /\b(restaurants?|hotels?|food|eateries|cafes?)\b/, 'eateries and hotels'],
    ['events', /\b(lawns?|marriage halls?|event venues?|cinemas?|halls?)\b/, 'event venues'],
    ['parking', /\b(parking|fuel|petrol pumps?)\b/, 'parking and fuel'],
    ['finance', /\b(banks?|atms?)\b/, 'banks'],
  ];
  function parseCat(t) { for (const [k, re, label] of CATS) if (re.test(t)) return { cat: k, label }; return null; }

  let hsAll = null, corridorNames = null;
  async function allHs() {
    if (hsAll) return hsAll;
    hsAll = await argus.analysis.hotspots(S.project.id, {});
    corridorNames = hsAll.corridors;
    return hsAll;
  }
  async function corridors() { return (await allHs()).corridors; }
  A.bus.on('frames', () => { hsAll = null; });
  A.bus.on('project', () => { hsAll = null; corridorNames = null; });
  const norm = s => ' ' + String(s).toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').replace(/\broad\b/g, 'rd').replace(/\s+/g, ' ').trim() + ' ';
  async function findJunction(t) {
    const nt = norm(t);
    let best = null;
    for (const j of (await allHs()).junctions) {
      const n = norm(j.label.replace(/\bjunction\b/i, ''));
      if (n.trim().length < 4) continue;
      if (nt.includes(n) && (!best || n.length > best.n.length)) best = { j, n };
    }
    return best ? best.j : null;
  }
  async function findCorridor(t) {
    const list = await corridors();
    const nt = norm(t);
    let best = null;
    for (const c of list) {
      const n = norm(c.name);
      if (n.trim().length < 3) continue;
      if (nt.includes(n) && (!best || n.length > best.n.length)) best = { c, n };
    }
    if (best) return best.c;
    // Loose match: all words of the corridor name (minus "rd") appear in the question.
    for (const c of list) {
      const words = norm(c.name).trim().split(' ').filter(w => w.length > 2 && w !== 'rd');
      if (words.length && words.every(w => nt.includes(' ' + w + ' '))) return c;
    }
    return null;
  }

  // ---------- router ----------
  async function route(q, holder) {
    const t0 = q.toLowerCase().replace(/[?!]+$/g, '').trim(), over = parseTime(t0).over;
    if (over) { clear(holder); holder.append(el('p', `A time window has to end on the day it starts. Ask for ${fmt.hhmm(over[0])} to midnight and for midnight to ${fmt.hhmm(over[1])}, one after the other.`)); return true; }
    if (TT_ANY.test(t0)) { const r = await travelCard(holder, t0); if (r != null) { if (r) return true; } else return false; }
    if (/^(help|commands|\?|what can you do|how do i use( this)?)/.test(t0)) { help(holder); return true; }
    // Every rule below reads snapshots. Without any, only a question that is not about the traffic map is worth sending on.
    if (!S.frames.length) { if (aiOn() && readings && !/\b(congest\w*|traffic|snapshots?|(?:hot)?spots?|corridors?|junctions?|chowks?)\b/.test(t0)) return false; noData(holder); return true; }
    const { dates, rest } = parseDates(t0);
    const t = rest.replace(/\s+/g, ' ').trim();
    const tm = parseTime(t);
    const win = parseWindow(t);
    const allDays = /\b(all|every|across)\s+(the\s+)?days?\b|\boverall\b|\bin total\b/.test(t);
    const scopeDates = allDays ? null : dates.length ? dates : [S.day];

    const range = tm.range || (win && win.range);
    const optDates = allDays ? null : dates.length ? dates : null;
    const QW = /\b(why|what|whats|near|around|context|about|tell|land ?use|land ?cover|cause[sd]?|reasons?|explain|surround\w*|profile|when|where|details?)\b/;
    const JW = /\b(junctions?|chowks?|circles?|intersections?|squares?|nakas?|phatas?|crossings?)\b/;
    const PLACEW = /\b(road|rd|marg|highway|nh|sh|chowk|nagar|path|bypass|flyover|bridge)\b/;
    const cat = parseCat(t);

    if (/\b(list|show)\b.*\bsnapshots?\b|^(list\s+)?(snapshots?|days|dates)$|\bwhich (days|dates)\b|\bhow many snapshots\b/.test(t)) { listSnapshots(holder); return true; }
    if (/\bcompare\b|\bvs\.?\b|\bversus\b/.test(t)) { await compare(holder, dates); return true; }
    if (/\b(least|lowest|minimum|best|calmest|quietest|smoothest)\b/.test(t) && /\b(congest\w*|traffic|time|hour|snapshot)\b/.test(t)) { await extreme(holder, 'min', scopeDates, range); return true; }
    if ((/\b(most|worst|peak|highest|maximum|max|busiest)\b/.test(t) && /\b(congest\w*|traffic|time|hour|snapshot|moment)\b/.test(t) && !/\b(roads?|corridors?|links?|junctions?|chowks?|spots?|stretch\w*)\b/.test(t)) || /\bpeak (hour|time)\b/.test(t) || /^when\b.*\b(worst|most|peak)\b/.test(t)) { await extreme(holder, 'max', scopeDates, range); return true; }
    // Fast paths that need no corridor lookup.
    if (tm.time && !tm.range && !QW.test(t) && !JW.test(t) && !cat && !PLACEW.test(t)) { await showTime(holder, dates[0] || S.day, tm.time); return true; }
    if (range && !JW.test(t) && !cat && !QW.test(t)) { await windowCard(holder, allDays ? null : dates.length ? dates : [S.day], range); return true; }
    // Named junction or corridor.
    if (JW.test(t) || QW.test(t) || PLACEW.test(t) || !/\b(top|ranking|rank|hotspots?|spots?)\b/.test(t)) {
      if (JW.test(t)) { const j = await findJunction(t); if (j) { await junctionCard(holder, j); return true; } }
      const c = await findCorridor(t);
      if (c) { await corridorCard(holder, c, scopeDates); return true; }
    }
    if (JW.test(t)) { await junctions(holder, optDates, range); return true; }
    if (cat) { await spotsNear(holder, cat, dates[0] || null, tm.time); return true; }
    if (/\b(top|worst|most congested|busiest|hotspots?|ranking|rank|which roads|congested roads|problem roads|corridors?|bottlenecks?)\b/.test(t)) {
      if (range) await windowCard(holder, allDays ? null : dates.length ? dates : [S.day], range);
      else await topRoads(holder, optDates, null, null);
      return true;
    }
    if (range) { await windowCard(holder, allDays ? null : dates.length ? dates : [S.day], range); return true; }
    if (tm.time) { await showTime(holder, dates[0] || S.day, tm.time); return true; }
    if (/\b(now|current|latest|right now|this snapshot|on screen)\b/.test(t)) { const f = S.frame || (S.frames.length ? S.frames[S.frames.length - 1] : null); if (!f) { noData(holder); return true; } await showTime(holder, f.date, f.hhmm); return true; }
    if (dates.length === 1) { await daySummary(holder, dates[0]); return true; }
    return false;
  }

  // ---------- travel times of the subpaths (Mapbox) ----------
  // Worked out by the analysis of the Travel times screen, in its words and number formats.
  const TT_SURE = /\b(travell?(?:ing)? ?times?|journey ?times?|trip ?times?|sub-? ?paths?|mapbox (?:times?|readings?|results?|data))\b/; // can mean nothing else
  const TT_ANY = new RegExp(`${TT_SURE.source}|\\b(delays?|delayed|speeds?|how long (?:does|do|did|will|is it|to)|how many minutes)\\b`);
  const TT_FREE = /\b(why|how come|explain|reasons?|caus\w+|should|recommend\w*|suggest\w*|improv\w*|summar\w+|write|report|because|means?|meaning|predict\w*|forecast\w*)\b/; // for the language model, when there is a key
  const esc = s => String(s).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The subpaths named in a question, by ID, by name or by their two ends in this order, and the question without these names:
  // the digits of an ID are no time of day.
  function namedSubpaths(t, items) {
    const cut = (s, l) => l.filter(Boolean).sort((a, b) => b.length - a.length).reduce((x, n) => x.replace(new RegExp(`(^|[^a-z0-9])${esc(n)}(?![a-z0-9])`, 'g'), '$1 '), s), nt = norm(t);
    const plain = /^\d+$/, said = i => (plain.test(i.ref) ? new RegExp(`\\bsub-? ?paths?\\s*(?:no\\.?|nr\\.?|#)?\\s*${i.ref}\\b`).test(t) : norm(i.ref).trim() && nt.includes(norm(i.ref)));
    const ref = items.filter(i => i.ref && said(i));
    if (ref.length) return { list: ref, rest: cut(ref.reduce((s, i) => (plain.test(i.ref) ? s.replace(new RegExp(`(sub-? ?paths?\\s*(?:no\\.?|nr\\.?|#)?\\s*)${i.ref}\\b`), '$1 ') : s), t), ref.filter(i => !plain.test(i.ref)).map(i => i.ref)) };
    const name = items.filter(i => norm(i.name || '').trim().length > 3 && nt.includes(norm(i.name)));
    if (name.length) return { list: name, rest: cut(t, name.map(i => i.name)) };
    const ends = items.filter(i => i.from && i.to && nt.includes(norm(i.from)) && nt.lastIndexOf(norm(i.to)) > nt.indexOf(norm(i.from)));
    if (ends.length) return { list: ends, rest: cut(t, ends.flatMap(i => [i.from, i.to])) };
    const routes = [...new Set(items.map(i => i.route).filter(r => r && norm(r).trim().length > 2 && nt.includes(norm(r))))];
    return routes.length ? { list: items.filter(i => routes.includes(i.route)), routes, rest: cut(t, routes) } : { list: [], rest: t };
  }
  // true: answered; false: not a question about travel times after all; null: a question for the language model.
  async function travelCard(holder, t0) {
    const X = window.ArgusTravel, F = X.F, pid = S.project.id, tt = argus.travelTimes, st = await tt.stats(pid);
    if (!st.readings) {
      if (!TT_SURE.test(t0)) return false;
      clear(holder);
      holder.append(el('p', `${S.project.name} has no travel times yet. They come from Mapbox, for the subpaths you define: start a capture with the source Mapbox.`), btnRow([sbtn('Start Capture…', 'play', () => A.startCapture())]));
      return true;
    }
    if (aiOn() && TT_FREE.test(t0)) return null;
    // What is asked: subpaths, weekdays, days, time of day. Dates without a year belong to the readings, not to the snapshots.
    const named = namedSubpaths(t0, (await argus.subpaths.list(pid)).items), wk = named.rest;
    const dows = /\bweek-? ?ends?\b/.test(wk) ? [0, 6] : /\b(week-? ?days?|working days?)\b/.test(wk) ? [1, 2, 3, 4, 5] : DOWS.map((d, i) => (new RegExp(`\\b${d}s?\\b`).test(wk) ? i : -1)).filter(i => i >= 0);
    const p = parseDates(DOWS.reduce((s, d) => s.replace(new RegExp(`\\b(?:on )?${d}s?\\b`, 'g'), ' '), wk)), t = p.rest.replace(/\s+/g, ' ').trim();
    let dates = /\b(19|20)\d\d\b/.test(wk) ? p.dates : p.dates.map(d => [st.dateFrom, st.dateTo].map(x => x.slice(0, 4) + d.slice(4)).find(x => x >= st.dateFrom && x <= st.dateTo) || d);
    const tm = parseTime(t), win = parseWindow(t), range = tm.range || (win && win.range), colon = h => `${h.slice(0, 2)}:${h.slice(2)}`;
    const q = { dates: null, dateFrom: null, dateTo: null, from: range ? colon(range[0]) : null, to: range ? colon(range[1]) : null, dows, routes: [], ids: named.list.map(i => i.id) };
    const comparing = /\b(compare[ds]?|comparison|versus|vs\.?|difference)\b/.test(t) && !(named.list.length > 1 && dates.length < 2); // days; two subpaths are compared in the table below
    if (comparing) {
      const all = (await tt.analyse(pid, q)).days.map(d => d.date).filter(d => !dates.includes(d));
      while (dates.length < 2 && all.length) dates.push(all.pop());
      dates = dates.slice(0, 2).sort();
      clear(holder);
      if (dates.length < 2) { holder.append(el('p', 'Comparing needs travel times on at least two days.')); return true; }
    }
    if (comparing) q.dateFrom = q.dateTo = dates[1]; else if (dates.length === 1) q.dateFrom = q.dateTo = dates[0]; else if (dates.length) q.dates = dates;
    const r = await tt.analyse(pid, q, comparing ? { dateFrom: dates[0], dateTo: dates[0] } : null), who = named.routes ? named.routes.join(', ') : named.list.length ? named.list.map(X.label).join(', ') : `all ${r.totals.subpaths} subpaths`;
    const open = () => A.openTravelTimes({ q: { dateFrom: q.dates ? dates[0] : q.dateFrom, dateTo: q.dates ? dates[dates.length - 1] : q.dateTo, win: range ? 'custom' : 0, from: q.from, to: q.to, dows, routes: [], ids: q.ids } });
    clear(holder);
    if (!r.totals.n) {
      holder.append(el('p', `There are no valid travel times ${X.period(r)}${named.list.length ? ` for ${who}` : ''}. This project has readings ${st.dateFrom === st.dateTo ? 'on' : 'from'} ${X.dates(st)}.`), btnRow([sbtn('Open Travel times', 'clock', () => A.openTravelTimes({ q: {} }))]));
      return true;
    }
    const head = (x, n) => holder.append(el('p', el('b', `${who[0].toUpperCase()}${who.slice(1)}`), ` · ${x}${n == null ? '' : ` · ${F.int(n)} valid reading${n === 1 ? '' : 's'}`}`));
    const table = (cols, rows) => holder.append(el('table', el('thead', el('tr', cols.map(c => el('th', c)))), el('tbody', rows.map(l => el('tr', l.map(c => el('td', c)))))));
    const one = i => link(X.label(i), () => A.openTravelTimes({ q: { dateFrom: q.dateFrom, dateTo: q.dateTo, win: range ? 'custom' : 0, from: q.from, to: q.to, dows, routes: [], ids: [i.id] } }));
    const figs = m => [F.min(m.travel), F.min(m.typical), F.dpct(m.delayPct)], COLS = ['Travel time', 'Typical', 'Delay'];
    if (comparing) {
      const c = r.compare;
      head(`${X.dates({ dateFrom: dates[0], dateTo: dates[0] })} and ${X.dates({ dateFrom: dates[1], dateTo: dates[1] })}${range ? `, ${q.from}–${q.to}` : ''}`);
      if (!c || !c.pairs) holder.append(el('p', 'These two days have no reading of the same subpath at the same time of day, so they cannot be compared.'));
      else {
        table(['Day', ...COLS], [[fmt.dShort(dates[0]), ...figs(c.b)], [fmt.dShort(dates[1]), ...figs(c.a)]]);
        const d = c.diff, [d1, d2] = dates.map(x => X.dates({ dateFrom: x, dateTo: x }));
        holder.append(el('p', { style: { marginTop: '6px' } }, X.noDiff(d.travel, d.travelPct) ? `Travel times were the same on ${d2} as on ${d1}.` : `Travel times on ${d2} were ${F.min(Math.abs(d.travel))} (${F.pct(Math.abs(d.travelPct))}) ${d.travel > 0 ? 'longer' : 'shorter'} than on ${d1}.`), el('p.faint', { style: { fontSize: '11.5px' } }, `Only times of day with readings on both days count: ${F.int(c.pairs)} matched pair${c.pairs === 1 ? '' : 's'} of subpath and time.`));
      }
    } else if (tm.time) {
      // One time of day: the group of readings nearest to it.
      const want = hm(tm.time), dist = h => (r.meta.exact ? Math.abs(h.tod - want) : want >= h.tod && want < h.tod + 60 ? 0 : Math.min(Math.abs(h.tod - want), Math.abs(h.tod + 59 - want))), h = r.hours.filter(x => x.n).reduce((a, b) => (dist(b) < dist(a) ? b : a)), k = r.hours.indexOf(h);
      head(`${X.period(r)}, at ${h.label}`, h.n);
      if (dist(h) > 0) holder.append(el('p', `There are no readings at ${colon(tm.time)}. The nearest time of day with readings is ${h.label}:`));
      holder.append(el('p', `A trip took ${F.min(h.travel)} on average${h.typical == null ? '.' : `, against ${F.min(h.typical)} typical: a delay of ${F.dmin(h.delay)} (${F.dpct(h.delayPct)}).`}`));
      if (r.items.length > 1) table(['Subpath', ...COLS], r.items.map(i => [i, r.heat.rows.find(x => x.id === i.id).cells[k]]).filter(x => x[1]).sort((a, b) => (b[1].delayPct || 0) - (a[1].delayPct || 0)).slice(0, 8).map(([i, c]) => [one(i), ...figs(c)]));
    } else if (/\b(when|what time|time of (?:the )?day|which (?:hours?|times?)|hours?|peak (?:hour|time)|by time)\b/.test(t)) {
      head(X.period(r), r.totals.n);
      const f = X.summary(r).find(s => s.kind === 'when'), l = r.hours.filter(h => h.nTyp).sort((a, b) => b.delayPct - a.delayPct);
      holder.append(el('p', f ? f.text : 'There are too few readings at different times of day to compare them.'));
      if (l.length > 1) table(['Time', ...COLS], l.slice(0, 6).map(h => [h.label, ...figs(h)]));
    } else if (!named.list.length && r.items.length > 1 && (/\b(sub-? ?paths?|routes?|where|stretch\w*|roads?)\b/.test(t) || /\b(slow\w*|worst|longest|largest|biggest|highest|most|top|rank\w*|fast\w*|least|smallest|lowest|best)\b/.test(t))) {
      const by = /\bspeeds?\b|\bkm\/?h\b/.test(t) ? { k: 'speed', what: 'average speed', ends: ['slowest', 'fastest'], up: !/\b(fast\w*|highest|largest|best|top)\b/.test(t) }
        : /\b(longest|shortest)\b/.test(t) ? { k: 'travel', what: 'average travel time', ends: ['shortest', 'longest'], up: /\bshortest\b/.test(t) }
          : { k: 'delayPct', what: 'delay in percent of the typical time', ends: ['smallest', 'largest'], up: /\b(fast\w*|least|smallest|lowest|best)\b/.test(t) };
      const l = r.items.slice().sort((a, b) => (a[by.k] == null) - (b[by.k] == null) || (by.up ? a[by.k] - b[by.k] : b[by.k] - a[by.k]));
      head(X.period(r), r.totals.n);
      holder.append(el('p', `${l.length > 8 ? `The first 8 of ${l.length} subpaths` : 'Subpaths'} by ${by.what}, ${by.ends[by.up ? 0 : 1]} first:`));
      table(['Subpath', ...COLS, 'Speed'], l.slice(0, 8).map(i => [one(i), ...figs(i), F.kmh(i.speed)]));
    } else {
      head(X.period(r), r.totals.n);
      if (named.list.length === 1 && r.items.length === 1) {
        const i = r.items[0], c = { r, item: i };
        holder.append(el('ul', ['tt.travelTime', 'tt.typical', 'tt.delay', 'tt.speed', 'tt.slowShare'].map(m => X.valueSentence(m, c)).filter(Boolean).map(s => el('li', s))));
        const f = X.summary(r).find(s => s.kind === 'when'); if (f) holder.append(el('p', f.text));
      } else {
        const f = X.summary(r);
        holder.append(el('ul', ['level', 'change', 'when', 'where'].flatMap(k => f.filter(s => s.kind === k)).slice(0, 5).map(s => el('li', s.text))));
        if (named.list.length) table(['Subpath', ...COLS, 'Speed'], r.items.slice(0, 12).map(i => [one(i), ...figs(i), F.kmh(i.speed)]));
      }
    }
    if (r.meta.sources.simulated) holder.append(el('p', { style: { marginTop: '6px' } }, el('b', 'Not real traffic: '), `${F.int(r.meta.sources.simulated)} of these readings come from a test server.`));
    holder.append(el('p.faint', { style: { fontSize: '11.5px', marginTop: '6px' } }, 'Travel and typical times come from Mapbox; delays, speeds and averages are calculated by Argus. Typical includes everyday congestion: it is not free flow.'), btnRow([sbtn('Open Travel times', 'clock', open)]));
    return true;
  }

  async function junctionCard(holder, j) {
    clear(holder);
    holder.append(el('p', el('b', j.label), el('span.faint', `  ${j.shape} · ${j.control}`)),
      el('p', `Next to a congested spot in ${j.frames} snapshot${j.frames === 1 ? '' : 's'} (${fmt.pct(j.recurrence)} of all). Worst at ${j.peak ? fmt.ampm(j.peak.hhmm) + ' on ' + fmt.dShort(j.peak.date) : '–'}.`));
    holder.append(btnRow([sbtn('Show on map', 'map', () => { A.setView('map'); A.focusPoint(j.lat, j.lon, 300); }), j.peak ? sbtn('Worst moment', 'target', () => A.openSpot({ date: j.peak.date, hhmm: j.peak.hhmm, spotId: j.peak.spot })) : null]));
    const box = el('div', { style: { marginTop: '6px' } }, el('div.faint', 'Reading the junction surroundings…'));
    holder.append(box);
    scroll();
    const p = await profileAt(j.lat, j.lon, 300, j.peak ? { hhmm: j.peak.hhmm, date: j.peak.date } : {});
    clear(box);
    const ctxEl = A.renderContext(p);
    ctxEl.classList.add('chat-ctx');
    box.append(ctxEl);
    scroll();
  }

  async function fallback(q, holder) {
    if (aiOn()) return aiAnswer(q, holder);
    clear(holder);
    holder.append(el('p', 'I did not catch that. Try one of these:'), examples(), el('p.faint', { style: { fontSize: '12px', marginTop: '6px' } }, `${ADD_KEY} to ask free-form questions.`));
  }
  function examples() {
    const ex = [...(readings ? ['travel times', 'when is the delay largest'] : []), 'show 1:30 pm on ' + (S.day ? dm(S.day) : '12 dec'), 'congested roads 9 to 10 am', 'most congested time', 'why is ' + ((corridorNames && corridorNames[0] && corridorNames[0].name) || 'Jalgaon Road') + ' congested', 'spots near schools', 'worst junctions'];
    return el('ul', ex.map(x => el('li', link(x, () => send(x)))));
  }
  function help(holder) {
    clear(holder);
    holder.append(el('p', 'I answer from the data stored for this project. Examples:'),
      el('ul',
        readings ? el('li', link('travel times', () => send('travel times')), ', ', link('largest delay by subpath', () => send('largest delay by subpath')), ', ', link('travel times 5 to 8 pm', () => send('travel times 5 to 8 pm')), ': the readings from Mapbox, also for one subpath, a day, a weekday or two days compared') : null,
        el('li', link('show 1:30 pm on ' + (S.day ? dm(S.day) : '12 dec'), () => send('show 1:30 pm on ' + (S.day ? dm(S.day) : '12 dec'))), ': whole network plus every congested spot'),
        el('li', link('congested roads 9 to 10 am', () => send('congested roads 9 to 10 am')), ': roads congested in a window, with road type, junction, land use and nearby places'),
        el('li', link('most congested time', () => send('most congested time')), ' / ', link('least congested time', () => send('least congested time'))),
        el('li', link('top congested roads', () => send('top congested roads')), ', ', link('worst junctions', () => send('worst junctions'))),
        el('li', 'why is <road> congested · what is near <road>'),
        el('li', link('spots near schools', () => send('spots near schools')), ' (also hospitals, markets, temples, offices, industry…)'),
        S.days.length >= 2 ? el('li', link(`compare ${dm(S.days[0])} and ${dm(S.days[S.days.length - 1])}`, () => send(`compare ${dm(S.days[0])} and ${dm(S.days[S.days.length - 1])}`))) : null,
        el('li', link('list snapshots', () => send('list snapshots')))),
      el('p.faint', { style: { fontSize: '12px' } }, aiOn() ? `Anything else goes to ${M.name(aiModel())}, grounded in the same data.` : `${ADD_KEY} to ask anything else in your own words.`));
  }
  function noData(holder) { clear(holder); noSnapshots(holder); }

  // ---------- helpers ----------
  function framesOf(dates, range) {
    return S.frames.filter(f => !f.excluded && (!dates || dates.includes(f.date)) && (!range || (hm(f.hhmm) >= hm(range[0]) && hm(f.hhmm) <= hm(range[1]))));
  }
  const kmOf = f => f.links && f.links.congKm != null ? f.links.congKm : null;
  // Snapshots marked invalid on the Snapshots screen can be opened, but take part in no answer.
  const isInvalid = (date, hhmm) => S.frames.some(f => f.excluded && f.date === date && f.hhmm === hhmm);
  const noneOn = date => (S.frames.some(f => f.date === date) ? `Every snapshot of ${fmt.dateLong(date)} is marked invalid.` : `No snapshots on ${fmt.dateLong(date)}.`);
  const useKm = list => list.some(f => kmOf(f) != null);
  const measure = (f, km) => km ? kmOf(f) || 0 : f.stats.ci;
  // Snapshots that can be ranked or averaged: a blank one has no traffic data, so it is not the calmest of the day.
  const rankable = (list, km) => list.filter(f => A.frameValue(f, km) != null);
  const NO_VALUES = 'have no traffic data to compare.';
  const measureTxt = (f, km) => km ? `${fmt.km(kmOf(f) || 0)} km congested` : `congestion index ${f.stats.ci.toFixed(2)}`;
  function whenTxt(dates, range) {
    const d = !dates ? 'across all days' : dates.length === 1 ? `on ${fmt.dateLong(dates[0])}` : `on ${dates.map(fmt.dShort).join(', ')}`;
    return range ? `${fmt.hhmm(range[0])}–${fmt.hhmm(range[1])} ${d}` : d;
  }
  A.corridorPoint = async function (c) {
    if (!c.peak) return null;
    const fr = await A.getFrame(c.peak.date, c.peak.hhmm);
    const l = (fr.links || []).filter(x => (x.name || x.ref || '') === c.name || (c.rids || []).includes(x.rid)).sort((a, b) => b.congM - a.congM)[0];
    if (!l || !(l.stretches || []).length) return null;
    const s = l.stretches.slice().sort((a, b) => (b.b - b.a) - (a.b - a.a))[0];
    const g = s.geom || s.g;
    if (!g || !g.length) return null;
    const mid = g[Math.floor(g.length / 2)];
    return { lat: mid[0], lon: mid[1], rid: l.rid };
  };
  async function profileAt(lat, lon, radius, opts) {
    const k = [lat.toFixed(5), lon.toFixed(5), radius, opts.rid || '', opts.hhmm || '', opts.date || ''].join('|');
    if (profCache.has(k)) return profCache.get(k);
    const p = await argus.context.profile(S.project.id, lat, lon, radius, opts);
    profCache.set(k, p);
    if (profCache.size > 300) profCache.delete(profCache.keys().next().value);
    return p;
  }
  // Singular / plural nouns for place counts in one-line briefs.
  const POI_NOUN = {
    education: ['school or college', 'schools and colleges'], health: ['hospital or clinic', 'hospitals and clinics'], religious: ['place of worship', 'places of worship'],
    market: ['shop or market', 'shops and markets'], food: ['eatery or hotel', 'eateries and hotels'], leisure: ['leisure place', 'leisure places'],
    tourism: ['attraction', 'attractions'], transit: ['transit hub', 'transit hubs'], busstop: ['bus stop', 'bus stops'], parking: ['parking or fuel station', 'parking and fuel stations'],
    civic: ['civic office', 'civic offices'], finance: ['bank', 'banks'], office: ['office', 'offices'], events: ['event venue', 'event venues'], industry: ['industrial premises', 'industrial premises'],
  };
  const poiCount = (k, v) => `${v} ${(POI_NOUN[k] || [k, k])[v === 1 ? 0 : 1]}`;
  const CONTROL_SHORT = c => /Signal/.test(c) ? 'signalised' : /Roundabout/.test(c) ? 'roundabout' : /Stop/.test(c) ? 'stop / give-way' : 'uncontrolled';
  function contextBrief(p) {
    const bits = [];
    if (p.road) bits.push([p.road.classLabel, p.road.lanes ? `${p.road.lanes} lanes` : null, p.road.divided ? 'divided' : p.road.oneway ? 'one-way' : 'undivided'].filter(Boolean).join(', '));
    const j = (p.junctions || [])[0];
    if (j) bits.push(`${j.shape} ${fmt.dist(j.dist)} away (${CONTROL_SHORT(j.control)})`);
    const lu = (p.landuse || []).find(x => x.cls !== 'unmapped' && x.pct >= 8);
    if (lu) bits.push(`${lu.label} land use ${Math.round(lu.pct)}%`);
    else { const lc = (p.landcover || [])[0]; if (lc) bits.push(`${lc.label} cover ${Math.round(lc.pct)}%`); }
    const counts = Object.entries((p.pois || {}).counts || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (counts.length) bits.push(counts.map(([k, v]) => poiCount(k, v)).join(', '));
    return bits.join(' · ');
  }
  const leadText = sg => sg.map(s => s.short || s.title.toLowerCase()).join('; ');

  // ---------- snapshot card ----------
  async function snapshotCard(holder, date, hhmm, lead) {
    const fr = await A.getFrame(date, hhmm);
    clear(holder);
    const km = fr.linkSummary ? fr.linkSummary.congKm : null;
    holder.append(el('p', lead ? lead + ' ' : '', el('b', `${fmt.ampm(hhmm)} · ${fmt.dateLong(date)}`)),
      el('p', A.blankFrame(fr) ? 'No traffic data in this snapshot: the map showed no traffic colour. That is missing data, not free flow.' : `${fr.spots.length} congested spot${fr.spots.length === 1 ? '' : 's'}${km != null ? ` · ${fmt.km(km)} km of congested road` : ''} · congestion index ${fr.stats.ci.toFixed(2)} / 3 · slow-moving share ${fmt.pct(fr.stats.slowShare)}`));
    if (isInvalid(date, hhmm)) holder.append(el('p.faint', 'This snapshot is marked invalid: it is left out of every analysis.'));
    const cv = el('canvas');
    const snap = el('div.snap', { title: 'Open in the network viewer', onclick: () => { A.goTo(date, hhmm); A.setView('network'); } }, cv);
    holder.append(snap);
    try {
      const im = await A.imageFor(date, hhmm, 'traffic');
      requestAnimationFrame(() => {
        const w = snap.clientWidth || 320, dpr = devicePixelRatio || 1;
        const h = Math.round(w * fr.height / fr.width);
        cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.height = h + 'px';
        const ctx = cv.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(im, 0, 0, w, h);
        A.drawRings(ctx, fr.spots, w / fr.width, 0, 0, null, false);
      });
    } catch { /* image missing */ }
    const top = ArgusFigures.roadRanking(fr.links).map(r => r.name).filter(Boolean).slice(0, 4);
    if (top.length) holder.append(el('p', { style: { marginTop: '8px' } }, 'Most congested: ', ...top.flatMap((n, i) => [i ? ', ' : '', link(n, () => { A.goTo(date, hhmm).then(() => { A.setView('map'); A.focusRoad(n); }); })])));
    if (fr.spots.length) {
      holder.append(el('div.sect-h', { style: { margin: '10px 0 0' } }, `Congested parts at ${fmt.ampm(hhmm)} (${fmt.count(fr.spots.length, 'spot')}, zoomed in)`));
      const grid = el('div.thumbs');
      holder.append(grid);
      const showN = Math.min(fr.spots.length, 12);
      const more = fr.spots.length > showN ? link(`Show all ${fr.spots.length} spots`, () => { more.remove(); addThumbs(grid, fr, fr.spots.slice(showN)); }) : null;
      addThumbs(grid, fr, fr.spots.slice(0, showN));
      if (more) holder.append(el('div', { style: { marginTop: '6px', fontSize: '12px' } }, more));
    }
    holder.append(btnRow([sbtn('Open in viewer', 'network', () => { A.goTo(date, hhmm); A.setView('network'); }), sbtn('Spatial view', 'map', () => { A.goTo(date, hhmm).then(() => A.setView('map')); })]));
    scroll();
  }
  async function addThumbs(grid, fr, spots, labelFn) {
    const cells = spots.map(sp => {
      const th = el('div.th', { title: labelFn ? labelFn(sp) : `Spot ${sp.id}${sp.label ? ' · ' + sp.label : ''} · ${sp.level}`, onclick: () => A.openSpot({ date: fr.date, hhmm: fr.hhmm, spotId: sp.id }) }, el('b', String(sp.id)));
      grid.append(th);
      return { th, sp };
    });
    for (const { th, sp } of cells) {
      const box = A.spotBox(sp, fr, 1.5);
      try {
        const buf = await argus.frames.crop(S.project.id, { date: fr.date, hhmm: fr.hhmm, mode: 'traffic', x: box.x, y: box.y, w: box.w, h: box.h, outW: 240, quality: 82 });
        th.style.backgroundImage = `url(${A.bufToUrl(buf)})`;
      } catch { /* ignore */ }
    }
  }

  async function showTime(holder, date, hhmm) {
    const day = S.frames.filter(f => f.date === date);
    if (!day.length) {
      clear(holder);
      holder.append(...[el('p', `No snapshots on ${fmt.dateLong(date)}.`), S.days.length ? el('p', 'Days with snapshots: ', ...S.days.flatMap((d, i) => [i ? ', ' : '', link(fmt.dShort(d), () => send(`show ${fmt.ampm(hhmm)} on ${dm(d)}`))])) : null].filter(Boolean));
      return;
    }
    const f = day.reduce((b, x) => Math.abs(hm(x.hhmm) - hm(hhmm)) < Math.abs(hm(b.hhmm) - hm(hhmm)) ? x : b, day[0]);
    const gap = Math.abs(hm(f.hhmm) - hm(hhmm));
    await snapshotCard(holder, f.date, f.hhmm, gap > 0 ? `Nearest snapshot to ${fmt.ampm(hhmm)}:` : '');
    if (gap > 60) holder.insertBefore(el('p.faint', { style: { fontSize: '12px' } }, `Snapshots on this day run ${fmt.hhmm(day[0].hhmm)}–${fmt.hhmm(day[day.length - 1].hhmm)}.`), holder.firstChild);
  }

  async function extreme(holder, kind, dates, range) {
    const all = framesOf(dates, range);
    if (!all.length) { clear(holder); holder.append(el('p', `No snapshots ${whenTxt(dates, range)}.`)); return; }
    const km = useKm(all), list = rankable(all, km);
    if (!list.length) { clear(holder); holder.append(el('p', `The snapshots ${whenTxt(dates, range)} ${NO_VALUES}`)); return; }
    const left = all.length - list.length;
    const f = list.reduce((b, x) => (kind === 'max' ? measure(x, km) > measure(b, km) : measure(x, km) < measure(b, km)) ? x : b, list[0]);
    const vals = list.map(x => measure(x, km));
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    await snapshotCard(holder, f.date, f.hhmm, `${kind === 'max' ? 'Most' : 'Least'} congested ${whenTxt(dates, range)}:`);
    holder.append(el('p.faint', { style: { fontSize: '12px', marginTop: '6px' } }, `${measureTxt(f, km)} against an average of ${km ? fmt.km(mean) + ' km' : mean.toFixed(2)} over ${list.length} snapshot${list.length === 1 ? '' : 's'}.${left ? ` ${left} without traffic data left out.` : ''}`));
  }

  function listSnapshots(holder) {
    clear(holder);
    if (!S.frames.length) { noData(holder); return; }
    holder.append(el('p', `${fmt.count(S.frames.length, 'snapshot')} over ${fmt.count(S.days.length, 'day')}:`));
    const tb = el('tbody');
    for (const d of S.days) {
      const df = S.frames.filter(f => f.date === d);
      const km = useKm(df), rk = rankable(df, km);
      const pk = rk.length ? rk.reduce((b, x) => measure(x, km) > measure(b, km) ? x : b, rk[0]) : null;
      tb.append(el('tr', el('td', link(fmt.dateLong(d), () => A.setDay(d, true))), el('td', String(df.length)), el('td', `${fmt.hhmm(df[0].hhmm)}–${fmt.hhmm(df[df.length - 1].hhmm)}`), el('td', pk ? link(fmt.hhmm(pk.hhmm), () => send(`show ${fmt.ampm(pk.hhmm)} on ${dm(d)}`)) : '–')));
    }
    holder.append(el('table', el('thead', el('tr', el('th', 'Day'), el('th', 'Snapshots'), el('th', 'Window'), el('th', 'Peak'))), tb));
    const bad = S.frames.filter(f => f.excluded).length;
    if (bad) holder.append(el('p.faint', { style: { fontSize: '12px', marginTop: '6px' } }, `${bad} of them ${bad === 1 ? 'is' : 'are'} marked invalid and left out of every analysis.`));
  }

  async function daySummary(holder, date) {
    const df = framesOf([date], null);
    if (!df.length) { clear(holder); holder.append(el('p', noneOn(date))); return; }
    const km = useKm(df), rk = rankable(df, km);
    clear(holder);
    if (!rk.length) { holder.append(el('p', el('b', fmt.dateLong(date)), ` · ${df.length} snapshot${df.length === 1 ? '' : 's'}. They ${NO_VALUES}`)); return; }
    const pk = rk.reduce((b, x) => measure(x, km) > measure(b, km) ? x : b, rk[0]);
    const lo = rk.reduce((b, x) => measure(x, km) < measure(b, km) ? x : b, rk[0]);
    holder.append(el('p', el('b', fmt.dateLong(date)), ` · ${fmt.count(df.length, 'snapshot')}, ${df.length === 1 ? fmt.hhmm(df[0].hhmm) : `${fmt.hhmm(df[0].hhmm)}–${fmt.hhmm(df[df.length - 1].hhmm)}`}`),
      el('ul', el('li', 'Peak ', link(fmt.ampm(pk.hhmm), () => send(`show ${fmt.ampm(pk.hhmm)} on ${dm(date)}`)), `: ${measureTxt(pk, km)}`), el('li', 'Calmest ', link(fmt.ampm(lo.hhmm), () => send(`show ${fmt.ampm(lo.hhmm)} on ${dm(date)}`)), `: ${measureTxt(lo, km)}`)));
    const cv = el('canvas', { style: { width: '100%', height: '110px', display: 'block', marginTop: '6px' } });
    holder.append(cv);
    requestAnimationFrame(() => A.lineChart(cv, df.map(f => ({ x: hm(f.hhmm), y: A.frameValue(f, km), f })), {
      pad: { l: 30, r: 6, t: 6, b: 18 }, color: '#257DE0', yFmt: v => km ? (v >= 10 ? Math.round(v) : +v.toFixed(1)) : v.toFixed(2),
      tipFmt: p => el('span', el('b', p.y == null ? 'No traffic data' : km ? `${fmt.km(p.y)} km` : p.y.toFixed(2)), el('span.t2', '  ' + fmt.hhmm(p.f.hhmm))), onPick: p => A.goTo(p.f.date, p.f.hhmm),
    }));
    if (km) {
      const r = await argus.analysis.hotspots(S.project.id, { dates: [date] });
      if (r.corridors.length) holder.append(el('p', { style: { marginTop: '8px' } }, 'Worst corridors: ', ...r.corridors.slice(0, 4).flatMap((c, i) => [i ? ', ' : '', link(c.name, () => send(`why is ${c.name} congested`)), ` (${c.kmh.toFixed(1)} km·h)`])));
    }
  }

  // ---------- compare ----------
  async function compare(holder, dates) {
    let ds = dates.filter(d => S.days.includes(d));
    if (ds.length < 2) {
      const others = S.days.filter(d => !ds.includes(d));
      while (ds.length < 2 && others.length) ds.push(others.pop());
    }
    clear(holder);
    if (ds.length < 2) { holder.append(el('p', 'Comparing needs snapshots on at least two days.')); return; }
    ds = ds.slice(0, 2).sort();
    const found = ds.map(d => framesOf([d], null));
    const km = found.every(useKm);
    const sets = found.map(s => rankable(s, km));
    const none = sets.findIndex(s => !s.length);
    if (none >= 0 && !found[none].length) { holder.append(el('p', noneOn(ds[none]))); return; }
    if (none >= 0) { holder.append(el('p', `The snapshots of ${fmt.dateLong(ds[none])} ${NO_VALUES}`)); return; }
    const COLS = ['#257DE0', '#F47230'];
    holder.append(el('p', `${fmt.dateLong(ds[0])} and ${fmt.dateLong(ds[1])}, by time of day (${km ? 'congested km' : 'congestion index'}):`));
    const legend = el('div.row', { style: { gap: '14px', fontSize: '12px', margin: '4px 0 2px' } }, ds.map((d, i) => el('span.row', { style: { gap: '6px' } }, el('i', { style: { display: 'inline-block', width: '14px', height: '3px', borderRadius: '2px', background: COLS[i] } }), fmt.dShort(d))));
    const cv = el('canvas', { style: { width: '100%', height: '150px', display: 'block' } });
    holder.append(legend, cv);
    requestAnimationFrame(() => compareChart(cv, sets.map((s, i) => ({ color: COLS[i], label: fmt.dShort(ds[i]), pts: s.map(f => ({ x: hm(f.hhmm), y: measure(f, km), f })) })), km));
    const tb = el('tbody');
    sets.forEach((s, i) => {
      const vals = s.map(f => measure(f, km));
      const pk = s[vals.indexOf(Math.max(...vals))];
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      tb.append(el('tr', el('td', el('i', { style: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '2px', background: COLS[i], marginRight: '6px' } }), fmt.dShort(ds[i])), el('td', String(s.length)),
        el('td', link(fmt.hhmm(pk.hhmm), () => send(`show ${fmt.ampm(pk.hhmm)} on ${dm(ds[i])}`))), el('td', km ? fmt.km(Math.max(...vals)) : Math.max(...vals).toFixed(2)), el('td', km ? fmt.km(mean) : mean.toFixed(2))));
    });
    holder.append(el('table', el('thead', el('tr', el('th', 'Day'), el('th', 'Snapshots'), el('th', 'Peak at'), el('th', km ? 'Peak km' : 'Peak CI'), el('th', km ? 'Mean km' : 'Mean CI'))), tb));
    if (km) {
      const [a, b] = await Promise.all(ds.map(d => argus.analysis.hotspots(S.project.id, { dates: [d] })));
      const names = new Set([...a.corridors.slice(0, 6), ...b.corridors.slice(0, 6)].map(c => c.name));
      const rows = [...names].map(n => ({ n, a: (a.corridors.find(c => c.name === n) || {}).kmh || 0, b: (b.corridors.find(c => c.name === n) || {}).kmh || 0 })).sort((x, y) => (y.a + y.b) - (x.a + x.b)).slice(0, 6);
      const t2 = el('tbody', rows.map(r => el('tr', el('td', link(r.n, () => send(`why is ${r.n} congested`))), el('td', r.a.toFixed(1)), el('td', r.b.toFixed(1)))));
      holder.append(el('div.sect-h', { style: { margin: '10px 0 0' } }, 'Corridors, congestion km·h'), el('table', el('thead', el('tr', el('th', 'Corridor'), el('th', fmt.dShort(ds[0])), el('th', fmt.dShort(ds[1])))), t2));
    }
  }
  function compareChart(canvas, series, km) {
    const ctx = canvas.getContext('2d');
    const pad = { l: 30, r: 8, t: 8, b: 18 };
    const all = series.flatMap(s => s.pts);
    const x0 = Math.floor(Math.min(...all.map(p => p.x)) / 60) * 60, x1 = Math.ceil(Math.max(...all.map(p => p.x)) / 60) * 60;
    const ymaxRaw = Math.max(...all.map(p => p.y)) || 1;
    const e = Math.pow(10, Math.floor(Math.log10(ymaxRaw)));
    const ymax = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(m => m * e).find(v => v >= ymaxRaw);
    let hoverX = null;
    function draw() {
      const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const X = x => pad.l + (x - x0) / Math.max(1, x1 - x0) * (w - pad.l - pad.r), Y = y => h - pad.b - y / ymax * (h - pad.t - pad.b);
      ctx.clearRect(0, 0, w, h);
      ctx.font = '10.5px Inter, sans-serif'; ctx.fillStyle = '#8595A6'; ctx.strokeStyle = '#E7E7E7'; ctx.lineWidth = 1;
      for (const v of [0, ymax / 2, ymax]) { const y = Math.round(Y(v)) + 0.5; ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke(); ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(km ? (v >= 10 ? Math.round(v) : +v.toFixed(1)) : v.toFixed(2), pad.l - 5, y); }
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const stepH = (x1 - x0) > 8 * 60 ? 120 : 60;
      for (let m = Math.ceil(x0 / stepH) * stepH; m <= x1; m += stepH) ctx.fillText(String(Math.floor(m / 60)).padStart(2, '0') + ':00', X(m), h - pad.b + 5);
      for (const s of series) {
        ctx.beginPath(); s.pts.forEach((p, i) => { if (i) ctx.lineTo(X(p.x), Y(p.y)); else ctx.moveTo(X(p.x), Y(p.y)); });
        ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      }
      if (hoverX != null) {
        const x = Math.round(X(hoverX)) + 0.5;
        ctx.strokeStyle = 'rgba(18,38,58,.45)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
        for (const s of series) { const p = nearest(s.pts, hoverX); if (!p || Math.abs(p.x - hoverX) > 30) continue; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 5, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 4, 0, 7); ctx.fillStyle = s.color; ctx.fill(); }
      }
      canvas._X = X; canvas._w = w;
    }
    const nearest = (pts, x) => pts.reduce((b, p) => !b || Math.abs(p.x - x) < Math.abs(b.x - x) ? p : b, null);
    canvas.onmousemove = ev => {
      const r = canvas.getBoundingClientRect();
      const x = x0 + (ev.clientX - r.left - pad.l) / (r.width - pad.l - pad.r) * (x1 - x0);
      hoverX = Math.max(x0, Math.min(x1, x));
      draw();
      const rows = series.map(s => { const p = nearest(s.pts, hoverX); return p && Math.abs(p.x - hoverX) <= 30 ? el('div', el('b', km ? `${fmt.km(p.y)} km` : p.y.toFixed(2)), el('span.t2', `  ${s.label} ${fmt.hhmm(p.f.hhmm)}`)) : null; }).filter(Boolean);
      A.tip(ev.clientX, ev.clientY, rows.length ? el('div', rows) : null);
    };
    canvas.onmouseleave = () => { hoverX = null; draw(); A.tip(0, 0, null); };
    canvas.onclick = () => { if (hoverX == null) return; const s = series[0]; const p = nearest(s.pts, hoverX); if (p) A.goTo(p.f.date, p.f.hhmm); };
    draw();
  }

  // ---------- corridors in a window (the context USP) ----------
  async function windowCard(holder, dates, range) {
    const r = await argus.analysis.hotspots(S.project.id, { dates, from: range[0], to: range[1] });
    clear(holder);
    if (!r.frames.length) { holder.append(el('p', `No snapshots ${whenTxt(dates, range)}.`)); return; }
    if (!r.corridors.length) {
      holder.append(el('p', `${fmt.count(r.frames.length, 'snapshot')} ${whenTxt(dates, range)}, but road matching needs the OSM network. Fetch it on Capture → Context data.`));
      const km = useKm(framesOf(dates, range)), rk = rankable(framesOf(dates, range), km);
      if (!rk.length) return;
      const f = rk.reduce((b, x) => measure(x, km) > measure(b, km) ? x : b);
      holder.append(el('p', 'Worst snapshot: ', link(`${fmt.ampm(f.hhmm)} ${fmt.dShort(f.date)}`, () => send(`show ${fmt.ampm(f.hhmm)} on ${dm(f.date)}`))));
      return;
    }
    const top = r.corridors.filter(c => c.kmh > 0).slice(0, 6);
    holder.append(el('p', `${whenTxt(dates, range)[0].toUpperCase() + whenTxt(dates, range).slice(1)}: ${fmt.count(r.corridors.filter(c => c.recurrence > 0).length, 'road')} had at least 100 m congested in some snapshot. The worst ${top.length}, with what surrounds their worst stretch:`));
    const list = el('div');
    holder.append(list);
    for (const c of top) {
      const row = el('div', { style: { padding: '8px 0', borderTop: '1px solid var(--line)' } },
        el('div', link(c.name, () => send(`why is ${c.name} congested`)), el('span.faint', { style: { fontSize: '12px' } }, `  ${c.classLabel}`)),
        el('div', { style: { fontSize: '12px', color: 'var(--ink-2)' } }, `${c.kmh.toFixed(2)} km·h · in ${fmt.pct(c.recurrence)} of snapshots · worst ${c.peak ? fmt.hhmm(c.peak.hhmm) + (dates && dates.length === 1 ? '' : ' ' + fmt.dShort(c.peak.date)) : '–'}`));
      const ctxLine = el('div', { style: { fontSize: '12px', marginTop: '2px' } }, el('span.faint', 'Reading context…'));
      row.append(ctxLine);
      list.append(row);
      scroll();
      try {
        const pt = await A.corridorPoint(c);
        if (!pt) { clear(ctxLine); continue; }
        const p = await profileAt(pt.lat, pt.lon, 300, { rid: pt.rid, hhmm: c.peak.hhmm, date: c.peak.date });
        clear(ctxLine);
        ctxLine.append(el('div', contextBrief(p)));
        const sg = (p.signals || []).slice(0, 2);
        if (sg.length) ctxLine.append(el('div', { style: { color: 'var(--ink-2)' } }, 'Leads: ' + leadText(sg)));
        ctxLine.append(el('div', { style: { marginTop: '3px' } }, link('Show on map', () => { A.goTo(c.peak.date, c.peak.hhmm).then(() => { A.setView('map'); A.focusPoint(pt.lat, pt.lon, 300); }); }), el('span.faint', ' · '), link('Worst snapshot', () => send(`show ${fmt.ampm(c.peak.hhmm)} on ${dm(c.peak.date)}`))));
      } catch { clear(ctxLine); }
    }
    holder.append(el('p.faint', { style: { fontSize: '11.5px', marginTop: '8px' } }, 'Context is read within 300 m of the longest congested stretch at the corridor\'s worst time. Leads are prompts for site checks, not established causes.'));
  }

  async function topRoads(holder, dates, range, winName) {
    const r = await argus.analysis.hotspots(S.project.id, { dates, from: range ? range[0] : null, to: range ? range[1] : null });
    clear(holder);
    if (!r.frames.length) { holder.append(el('p', `No snapshots ${whenTxt(dates, range)}.`)); return; }
    if (!r.corridors.length) { holder.append(el('p', 'Corridor ranking needs the OSM road network. Fetch it on Capture → Context data.')); return; }
    holder.append(el('p', `Most congested corridors ${winName ? winName + ', ' : ''}${whenTxt(dates, range)} (${r.used} snapshot${r.used === 1 ? '' : 's'} with traffic data), by congestion km·h:`));
    const tb = el('tbody', r.corridors.slice(0, 8).map((c, i) => el('tr', el('td', String(i + 1)), el('td', link(c.name, () => send(`why is ${c.name} congested`))), el('td', c.kmh.toFixed(1)), el('td', fmt.pct(c.recurrence)), el('td', c.peak ? fmt.hhmm(c.peak.hhmm) : '–'))));
    holder.append(el('table', el('thead', el('tr', el('th', '#'), el('th', 'Corridor'), el('th', 'km·h'), el('th', 'Recur.'), el('th', 'Peak'))), tb));
    holder.append(btnRow([sbtn('Open Hotspots', 'flame', () => A.setView('hotspots'))]));
  }

  async function junctions(holder, dates, range) {
    const r = await argus.analysis.hotspots(S.project.id, { dates, from: range ? range[0] : null, to: range ? range[1] : null });
    clear(holder);
    if (!r.junctions.length) { holder.append(el('p', r.corridors.length ? 'No junction sat within 150 m of a congested spot in this selection.' : 'Junction hotspots need the OSM road network. Fetch it on Capture → Context data.')); return; }
    holder.append(el('p', `Junctions next to congested spots ${whenTxt(dates, range)} (${r.used} snapshot${r.used === 1 ? '' : 's'} with traffic data):`));
    const tb = el('tbody', r.junctions.slice(0, 8).map(j => el('tr', el('td', link(j.label, () => { A.setView('map'); A.focusPoint(j.lat, j.lon, 300); })), el('td', j.shape), el('td', j.control), el('td', `${j.frames} (${fmt.pct(j.recurrence)})`))));
    holder.append(el('table', el('thead', el('tr', el('th', 'Junction'), el('th', 'Type'), el('th', 'Control'), el('th', 'Snapshots'))), tb));
  }

  async function corridorCard(holder, c, dates) {
    const r = await argus.analysis.hotspots(S.project.id, { dates });
    const cc = r.corridors.find(x => x.name === c.name) || c;
    clear(holder);
    holder.append(el('p', el('b', cc.name), el('span.faint', `  ${cc.classLabel}`)),
      el('p', cc.peak ? `${cc.kmh.toFixed(2)} km·h of congestion ${whenTxt(dates, null)}, congested in ${fmt.pct(cc.recurrence)} of snapshots. Worst at ${fmt.ampm(cc.peak.hhmm)} on ${fmt.dShort(cc.peak.date)} with ${fmt.m(cc.peak.congM)} congested.` : `No congestion on ${cc.name} ${whenTxt(dates, null)}.`));
    if (cc.series && r.frames.length > 2 && new Set(r.frames.map(f => f.date)).size === 1) {
      const cv = el('canvas', { style: { width: '100%', height: '96px', display: 'block' } });
      holder.append(cv);
      requestAnimationFrame(() => A.lineChart(cv, r.frames.map((f, i) => ({ x: hm(f.hhmm), y: cc.series[i] == null ? null : cc.series[i] / 1000, f })), { pad: { l: 28, r: 6, t: 6, b: 18 }, color: '#257DE0', tipFmt: p => el('span', el('b', p.y == null ? 'No traffic data' : `${p.y.toFixed(2)} km`), el('span.t2', '  ' + fmt.hhmm(p.f.hhmm))), onPick: p => A.goTo(p.f.date, p.f.hhmm) }));
    }
    if (!cc.peak) return;
    holder.append(btnRow([sbtn('Show on map', 'map', () => A.goTo(cc.peak.date, cc.peak.hhmm).then(() => { A.setView('map'); A.focusRoad(cc.name); })), sbtn('Worst snapshot', 'network', () => send(`show ${fmt.ampm(cc.peak.hhmm)} on ${dm(cc.peak.date)}`))]));
    const ctxBox = el('div', { style: { marginTop: '6px' } }, el('div.faint', 'Reading the surroundings of the worst stretch…'));
    holder.append(ctxBox);
    scroll();
    const pt = await A.corridorPoint(cc);
    if (!pt) { clear(ctxBox); return; }
    const p = await profileAt(pt.lat, pt.lon, 300, { rid: pt.rid, hhmm: cc.peak.hhmm, date: cc.peak.date });
    clear(ctxBox);
    const ctxEl = A.renderContext(p);
    ctxEl.classList.add('chat-ctx');
    ctxBox.append(ctxEl);
    scroll();
  }

  async function spotsNear(holder, cat, date, hhmm) {
    let fr;
    if (date || hhmm) {
      const d = date || S.day;
      const day = framesOf([d], null);
      if (!day.length) { clear(holder); holder.append(el('p', noneOn(d))); return; }
      const f = hhmm ? day.reduce((b, x) => Math.abs(hm(x.hhmm) - hm(hhmm)) < Math.abs(hm(b.hhmm) - hm(hhmm)) ? x : b) : day[day.length - 1];
      fr = await A.getFrame(f.date, f.hhmm);
    } else fr = S.frame;
    clear(holder);
    if (!fr) { noData(holder); return; }
    if (!fr.spots.length) { holder.append(el('p', `No congested spots at ${fmt.ampm(fr.hhmm)} on ${fmt.dShort(fr.date)}.`)); return; }
    const status = el('p.faint', `Checking ${fmt.count(fr.spots.length, 'spot')} at ${fmt.ampm(fr.hhmm)} for ${cat.label} within 300 m…`);
    holder.append(status);
    const hits = [];
    for (const sp of fr.spots.slice(0, 60)) {
      try {
        const a = sp.anchor || sp;
        const p = await profileAt(a.lat, a.lon, 300, { hhmm: fr.hhmm, date: fr.date, rid: sp.anchor ? sp.anchor.rid : undefined });
        const n = (p.pois.counts || {})[cat.cat] || 0;
        if (n) { const list = (p.pois.list || []).filter(x => x.cat === cat.cat); hits.push({ sp, n, near: list.find(x => x.name) || list[0] }); }
      } catch { /* skip */ }
    }
    clear(holder);
    if (!hits.length) { holder.append(el('p', `None of the ${fr.spots.length} congested spots at ${fmt.ampm(fr.hhmm)} on ${fmt.dShort(fr.date)} has ${cat.label} mapped within 300 m.`)); return; }
    hits.sort((a, b) => b.n - a.n);
    holder.append(el('p', `${hits.length} of ${fr.spots.length} congested spots at ${fmt.ampm(fr.hhmm)} on ${fmt.dShort(fr.date)} have ${cat.label} within 300 m:`));
    const rows = el('div.near-list');
    for (const h of hits.slice(0, 10)) {
      const nm = h.near ? `${h.near.name || 'Unnamed ' + String(h.near.sub || '').replace(/_/g, ' ')} · ${fmt.dist(h.near.dist)}` : '';
      rows.append(el('button.near-row', { onclick: () => A.openSpot({ date: fr.date, hhmm: fr.hhmm, spotId: h.sp.id }), title: 'Open spot ' + h.sp.id },
        el('span.spot-pin', String(h.sp.id)),
        el('span.nr-main', el('span.nr-name', h.sp.label || h.sp.level), el('span.nr-sub', `${poiCount(cat.cat, h.n)}${nm ? ' · nearest ' + nm : ''}`))));
    }
    holder.append(rows);
    const grid = el('div.thumbs');
    holder.append(grid);
    addThumbs(grid, fr, hits.slice(0, 9).map(h => h.sp), sp => { const h = hits.find(x => x.sp.id === sp.id); return `Spot ${sp.id} · ${h.n} ${cat.label}${h.near ? ' · nearest ' + h.near.name : ''}`; });
    holder.append(el('p.faint', { style: { fontSize: '11.5px', marginTop: '6px' } }, 'Counts come from OpenStreetMap places; unmapped places are missed.'));
  }

  // ---------- a question for the language model ----------
  async function aiAnswer(q, holder) {
    clear(holder);
    const name = M.name(aiModel()), wait = el('div.faint', `Asking ${name}…`), t0 = Date.now();
    holder.append(wait);
    // A busy model can take a minute or two: the seconds show that Argus is still waiting.
    const clock = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); if (s >= 5) wait.textContent = `Asking ${name}… ${s} s${s >= 20 ? ' (the model is slow to answer at the moment)' : ''}`; }, 1000);
    const view = Object.assign(S.frame ? { date: S.frame.date, hhmm: S.frame.hhmm } : {}, S.view === 'traveltimes' && A.tt.r ? { travel: A.tt.describe() } : {});
    try {
      const r = await argus.ai.ask({ projectId: S.project.id, question: q, history: history.slice(-6), view });
      history.push({ role: 'user', text: q }, { role: 'assistant', text: r.answer });
      clear(holder);
      holder.append(para(r.answer));
      if (r.showSubpath) holder.append(btnRow([sbtn(`Open ${r.showSubpath.label} on Travel times`, 'clock', () => A.openTravelTimes({ q: { ids: [r.showSubpath.id] } }))]));
      if (r.focusRoad) holder.append(btnRow([sbtn(`Show ${r.focusRoad} on map`, 'map', () => { A.setView('map'); A.focusRoad(r.focusRoad); })]));
      if (r.show) {
        const sub = el('div', { style: { marginTop: '8px' } });
        holder.append(sub);
        await snapshotCard(sub, r.show.date, r.show.hhmm, '');
      }
      holder.append(el('div.faint', { style: { fontSize: '10.5px', marginTop: '6px' } }, `${M.name(r.model)}${r.usage ? ` · ${r.usage.input + r.usage.cacheRead} in / ${r.usage.output} out tokens` : ''}`));
    } catch (e) {
      clear(holder);
      holder.append(el('p', e.message), examples());
    } finally { clearInterval(clock); }
  }

  // Exposed for the test driver.
  A._chat = { parseDates, parseTime, parseWindow, parseCat, namedSubpaths, send };
})();
