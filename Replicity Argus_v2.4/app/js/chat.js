'use strict';
/* Ask Argus: an offline question engine over the project's snapshots, corridors and context,
   with an optional Claude mode for free-form questions. */
(function () {
  const { el, $, clear, icon, fmt, hm, toast } = A;
  const S = A.S;
  let msgs, input, chipsBox, modeChip, subEl;
  const history = []; // {role, text} for Claude mode
  const profCache = new Map();

  A.initChat = function () {
    const c = $('#chat');
    modeChip = el('span.mode-chip', 'Offline');
    subEl = el('div.s', 'Ask about any time, road or place in your snapshots');
    msgs = el('div.msgs');
    chipsBox = el('div.chips');
    input = el('input', { placeholder: 'e.g. show 1:30 pm on 12 dec', autocomplete: 'off', spellcheck: false });
    c.append(
      el('div.chat-h', el('div.t', icon('spark', 's16'), 'Ask Argus', modeChip, el('button.btn.ghost.icon', { title: 'Clear conversation', style: { width: '26px', height: '26px', marginLeft: '4px' }, onclick: () => { clear(msgs); history.length = 0; welcome(); } }, icon('trash', 's14'))), subEl),
      msgs, chipsBox,
      el('form.ask', { onsubmit: e => { e.preventDefault(); const q = input.value.trim(); if (q) { input.value = ''; send(q); } } },
        input, el('button', { type: 'submit', title: 'Ask (Enter)' }, icon('send', 's16'), 'Ask')));
    A.bus.on('project', () => { clear(msgs); history.length = 0; profCache.clear(); welcome(); renderChips(); });
    // New snapshots: refresh the suggestions, and the greeting while it is still the only message (it counts snapshots).
    A.bus.on('frames', () => { renderChips(); if (welcomeEl && msgs.childElementCount === 1 && msgs.firstElementChild === welcomeEl) { clear(msgs); welcome(); } });
    A.bus.on('settings', syncMode);
    syncMode();
  };
  A.ask = q => { if (!S.chatOpen) $('#chatToggle').click(); send(q); };

  function aiOn() { return !!(S.settings && S.settings.hasKey && S.settings.hasKey.anthropic); }
  function syncMode() {
    const on = aiOn();
    modeChip.textContent = on ? 'Claude' : 'Offline';
    modeChip.className = 'mode-chip' + (on ? ' ai' : '');
    modeChip.title = on ? `Structured questions are answered on this PC; other questions go to ${S.settings.aiModel}.` : 'Answers come from your snapshots on this PC. Add an Anthropic key in Settings for free-form questions.';
  }
  let welcomeEl = null;
  function welcome() {
    if (!S.project) return;
    const n = S.frames.length;
    welcomeEl = bot([el('p', n ? `${S.project.name}: ${n} snapshot${n === 1 ? '' : 's'} over ${S.days.length} day${S.days.length === 1 ? '' : 's'}. Ask for a time, a road, a window like 9 to 10 am, or places near congestion.` : `${S.project.name} has no snapshots yet. Start a capture on the Capture screen, then ask me about any time.`)]);
  }
  function renderChips() {
    clear(chipsBox);
    if (!S.project) return;
    const list = [];
    const first = S.dayFrames[0];
    list.push(first ? `Show ${fmt.ampm(nearestRound(S.dayFrames, '0900'))}` : 'Show 9:00 am');
    list.push('Most congested time', 'Least congested time');
    if (S.days.length >= 2) list.push(`Compare ${dm(S.days[S.days.length - 2])} and ${dm(S.days[S.days.length - 1])}`);
    const df = S.dayFrames;
    let win = 'Congested roads 9 to 10 am';
    if (df.length && !df.some(f => f.hhmm >= '0900' && f.hhmm <= '1000')) {
      const h = +df[df.length - 1].hhmm.slice(0, 2);
      const from = df.filter(f => +f.hhmm.slice(0, 2) === h).length >= 2 ? h : Math.max(0, h - 1);
      const ap = x => `${((x + 11) % 12) + 1} ${x < 12 ? 'am' : 'pm'}`;
      win = `Congested roads ${ap(from)} to ${ap(from + 1)}`;
    }
    list.push(win, 'Top congested roads', 'Worst junctions', 'Spots near schools', 'List snapshots');
    for (const q of list) chipsBox.append(el('button.chip', { onclick: () => send(q) }, q));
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
    const today = new Date(); const tIso = iso(today.getFullYear(), today.getMonth() + 1, today.getDate());
    const rel = (k, off) => take(new RegExp(`\\b${k}\\b`, 'g'), () => { const d = new Date(Date.now() + off * 864e5); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); });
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
  // Returns { time: 'HHMM' | null, range: [from, to] | null }
  function parseTime(t) {
    const AP = '(am|pm|a\\.m\\.|p\\.m\\.)';
    let m = t.match(new RegExp(`\\b(?:between\\s+|from\\s+)?(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AP}?\\s*(?:-|–|to|and|till|until)\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*${AP}?(?![\\d/])`));
    if (m && (m[3] || m[6] || /between|from|to|till|until|-|–/.test(m[0]))) {
      const ap2 = m[6] || null; let ap1 = m[3] || null;
      if (!ap1 && ap2) { const h1 = +m[1], h2 = +m[4]; ap1 = (ap2.startsWith('p') && h1 > h2 && h1 < 12) ? 'am' : ap2; }
      const a = to24(m[1], m[2], ap1), b = to24(m[4], m[5], ap2);
      if (a && b && hm(b) > hm(a)) return { time: null, range: [a, b] };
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
    const t0 = q.toLowerCase().replace(/[?!]+$/g, '').trim();
    if (/^(help|commands|\?|what can you do|how do i use( this)?)/.test(t0)) { help(holder); return true; }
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
    holder.append(el('p', 'I did not catch that. Try one of these:'), examples(), el('p.faint', { style: { fontSize: '12px', marginTop: '6px' } }, 'Add an Anthropic API key in Settings to ask free-form questions.'));
  }
  function examples() {
    const ex = ['show 1:30 pm on ' + (S.day ? dm(S.day) : '12 dec'), 'congested roads 9 to 10 am', 'most congested time', 'why is ' + ((corridorNames && corridorNames[0] && corridorNames[0].name) || 'Jalgaon Road') + ' congested', 'spots near schools', 'worst junctions'];
    return el('ul', ex.map(x => el('li', link(x, () => send(x)))));
  }
  function help(holder) {
    clear(holder);
    holder.append(el('p', 'I answer from the snapshots stored for this project. Examples:'),
      el('ul',
        el('li', link('show 1:30 pm on ' + (S.day ? dm(S.day) : '12 dec'), () => send('show 1:30 pm on ' + (S.day ? dm(S.day) : '12 dec'))), ': whole network plus every congested spot'),
        el('li', link('congested roads 9 to 10 am', () => send('congested roads 9 to 10 am')), ': roads congested in a window, with road type, junction, land use and nearby places'),
        el('li', link('most congested time', () => send('most congested time')), ' / ', link('least congested time', () => send('least congested time'))),
        el('li', link('top congested roads', () => send('top congested roads')), ', ', link('worst junctions', () => send('worst junctions'))),
        el('li', 'why is <road> congested · what is near <road>'),
        el('li', link('spots near schools', () => send('spots near schools')), ' (also hospitals, markets, temples, offices, industry…)'),
        S.days.length >= 2 ? el('li', link(`compare ${dm(S.days[0])} and ${dm(S.days[S.days.length - 1])}`, () => send(`compare ${dm(S.days[0])} and ${dm(S.days[S.days.length - 1])}`))) : null,
        el('li', link('list snapshots', () => send('list snapshots')))),
      el('p.faint', { style: { fontSize: '12px' } }, aiOn() ? `Anything else goes to ${S.settings.aiModel}, grounded in the same data.` : 'Add an Anthropic API key in Settings to ask anything else in your own words.'));
  }
  function noData(holder) { clear(holder); holder.append(el('p', 'There are no snapshots yet. Start a capture on the Capture screen.')); }

  // ---------- helpers ----------
  function framesOf(dates, range) {
    return S.frames.filter(f => (!dates || dates.includes(f.date)) && (!range || (hm(f.hhmm) >= hm(range[0]) && hm(f.hhmm) <= hm(range[1]))));
  }
  const kmOf = f => f.links && f.links.congKm != null ? f.links.congKm : null;
  const useKm = list => list.some(f => kmOf(f) != null);
  const measure = (f, km) => km ? kmOf(f) || 0 : f.stats.ci;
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
      el('p', `${fr.spots.length} congested spot${fr.spots.length === 1 ? '' : 's'}${km != null ? ` · ${fmt.km(km)} km of congested road` : ''} · congestion index ${fr.stats.ci.toFixed(2)} / 3 · slow-moving share ${fmt.pct(fr.stats.slowShare)}`));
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
    const top = (fr.links || []).slice(0, 4).map(l => l.name || l.ref).filter(Boolean);
    if (top.length) holder.append(el('p', { style: { marginTop: '8px' } }, 'Most congested: ', ...top.flatMap((n, i) => [i ? ', ' : '', link(n, () => { A.goTo(date, hhmm).then(() => { A.setView('map'); A.focusRoad(n); }); })])));
    if (fr.spots.length) {
      holder.append(el('div.sect-h', { style: { margin: '10px 0 0' } }, `Congested parts at ${fmt.ampm(hhmm)} (${fr.spots.length} spots, zoomed in)`));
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
    const list = framesOf(dates, range);
    if (!list.length) { clear(holder); holder.append(el('p', `No snapshots ${whenTxt(dates, range)}.`)); return; }
    const km = useKm(list);
    const f = list.reduce((b, x) => (kind === 'max' ? measure(x, km) > measure(b, km) : measure(x, km) < measure(b, km)) ? x : b, list[0]);
    const vals = list.map(x => measure(x, km));
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    await snapshotCard(holder, f.date, f.hhmm, `${kind === 'max' ? 'Most' : 'Least'} congested ${whenTxt(dates, range)}:`);
    holder.append(el('p.faint', { style: { fontSize: '12px', marginTop: '6px' } }, `${measureTxt(f, km)} against an average of ${km ? fmt.km(mean) + ' km' : mean.toFixed(2)} over ${list.length} snapshots.`));
  }

  function listSnapshots(holder) {
    clear(holder);
    if (!S.frames.length) { noData(holder); return; }
    holder.append(el('p', `${S.frames.length} snapshots over ${S.days.length} day${S.days.length === 1 ? '' : 's'}:`));
    const tb = el('tbody');
    for (const d of S.days) {
      const df = S.frames.filter(f => f.date === d);
      const km = useKm(df);
      const pk = df.reduce((b, x) => measure(x, km) > measure(b, km) ? x : b, df[0]);
      tb.append(el('tr', el('td', link(fmt.dateLong(d), () => A.setDay(d, true))), el('td', String(df.length)), el('td', `${fmt.hhmm(df[0].hhmm)}–${fmt.hhmm(df[df.length - 1].hhmm)}`), el('td', link(fmt.hhmm(pk.hhmm), () => send(`show ${fmt.ampm(pk.hhmm)} on ${dm(d)}`)))));
    }
    holder.append(el('table', el('thead', el('tr', el('th', 'Day'), el('th', 'Snapshots'), el('th', 'Window'), el('th', 'Peak'))), tb));
  }

  async function daySummary(holder, date) {
    const df = S.frames.filter(f => f.date === date);
    if (!df.length) { clear(holder); holder.append(el('p', `No snapshots on ${fmt.dateLong(date)}.`)); return; }
    const km = useKm(df);
    const pk = df.reduce((b, x) => measure(x, km) > measure(b, km) ? x : b, df[0]);
    const lo = df.reduce((b, x) => measure(x, km) < measure(b, km) ? x : b, df[0]);
    clear(holder);
    holder.append(el('p', el('b', fmt.dateLong(date)), ` · ${df.length} snapshots, ${fmt.hhmm(df[0].hhmm)}–${fmt.hhmm(df[df.length - 1].hhmm)}`),
      el('ul', el('li', 'Peak ', link(fmt.ampm(pk.hhmm), () => send(`show ${fmt.ampm(pk.hhmm)} on ${dm(date)}`)), `: ${measureTxt(pk, km)}`), el('li', 'Calmest ', link(fmt.ampm(lo.hhmm), () => send(`show ${fmt.ampm(lo.hhmm)} on ${dm(date)}`)), `: ${measureTxt(lo, km)}`)));
    const cv = el('canvas', { style: { width: '100%', height: '110px', display: 'block', marginTop: '6px' } });
    holder.append(cv);
    requestAnimationFrame(() => A.lineChart(cv, df.map(f => ({ x: hm(f.hhmm), y: measure(f, km), f })), {
      pad: { l: 30, r: 6, t: 6, b: 18 }, color: '#257DE0', yFmt: v => km ? (v >= 10 ? Math.round(v) : +v.toFixed(1)) : v.toFixed(2),
      tipFmt: p => el('span', el('b', km ? `${fmt.km(p.y)} km` : p.y.toFixed(2)), el('span.t2', '  ' + fmt.hhmm(p.f.hhmm))), onPick: p => A.goTo(p.f.date, p.f.hhmm),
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
    const sets = ds.map(d => S.frames.filter(f => f.date === d));
    const km = sets.every(useKm);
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
      holder.append(el('p', `${r.frames.length} snapshots ${whenTxt(dates, range)}, but road matching needs the OSM network. Fetch it on Capture → Context data.`));
      const km = useKm(framesOf(dates, range));
      const f = framesOf(dates, range).reduce((b, x) => measure(x, km) > measure(b, km) ? x : b);
      holder.append(el('p', 'Worst snapshot: ', link(`${fmt.ampm(f.hhmm)} ${fmt.dShort(f.date)}`, () => send(`show ${fmt.ampm(f.hhmm)} on ${dm(f.date)}`))));
      return;
    }
    const top = r.corridors.filter(c => c.kmh > 0).slice(0, 6);
    holder.append(el('p', `${whenTxt(dates, range)[0].toUpperCase() + whenTxt(dates, range).slice(1)}: ${r.corridors.filter(c => c.recurrence > 0).length} roads had at least 100 m congested in some snapshot. The worst ${top.length}, with what surrounds their worst stretch:`));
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
    holder.append(el('p', `Most congested corridors ${winName ? winName + ', ' : ''}${whenTxt(dates, range)} (${r.frames.length} snapshots), by congestion km·h:`));
    const tb = el('tbody', r.corridors.slice(0, 8).map((c, i) => el('tr', el('td', String(i + 1)), el('td', link(c.name, () => send(`why is ${c.name} congested`))), el('td', c.kmh.toFixed(1)), el('td', fmt.pct(c.recurrence)), el('td', c.peak ? fmt.hhmm(c.peak.hhmm) : '–'))));
    holder.append(el('table', el('thead', el('tr', el('th', '#'), el('th', 'Corridor'), el('th', 'km·h'), el('th', 'Recur.'), el('th', 'Peak'))), tb));
    holder.append(btnRow([sbtn('Open Hotspots', 'flame', () => A.setView('hotspots'))]));
  }

  async function junctions(holder, dates, range) {
    const r = await argus.analysis.hotspots(S.project.id, { dates, from: range ? range[0] : null, to: range ? range[1] : null });
    clear(holder);
    if (!r.junctions.length) { holder.append(el('p', r.corridors.length ? 'No junction sat within 150 m of a congested spot in this selection.' : 'Junction hotspots need the OSM road network. Fetch it on Capture → Context data.')); return; }
    holder.append(el('p', `Junctions next to congested spots ${whenTxt(dates, range)} (${r.frames.length} snapshots):`));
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
      requestAnimationFrame(() => A.lineChart(cv, r.frames.map((f, i) => ({ x: hm(f.hhmm), y: cc.series[i] / 1000, f })), { pad: { l: 28, r: 6, t: 6, b: 18 }, color: '#257DE0', tipFmt: p => el('span', el('b', `${p.y.toFixed(2)} km`), el('span.t2', '  ' + fmt.hhmm(p.f.hhmm))), onPick: p => A.goTo(p.f.date, p.f.hhmm) }));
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
      const day = S.frames.filter(f => f.date === d);
      if (!day.length) { clear(holder); holder.append(el('p', `No snapshots on ${fmt.dateLong(d)}.`)); return; }
      const f = hhmm ? day.reduce((b, x) => Math.abs(hm(x.hhmm) - hm(hhmm)) < Math.abs(hm(b.hhmm) - hm(hhmm)) ? x : b) : day[day.length - 1];
      fr = await A.getFrame(f.date, f.hhmm);
    } else fr = S.frame;
    clear(holder);
    if (!fr) { noData(holder); return; }
    if (!fr.spots.length) { holder.append(el('p', `No congested spots at ${fmt.ampm(fr.hhmm)} on ${fmt.dShort(fr.date)}.`)); return; }
    const status = el('p.faint', `Checking ${fr.spots.length} spots at ${fmt.ampm(fr.hhmm)} for ${cat.label} within 300 m…`);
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

  // ---------- Claude mode ----------
  async function aiAnswer(q, holder) {
    clear(holder);
    holder.append(el('div.faint', `Asking ${S.settings.aiModel}…`));
    const view = S.frame ? { date: S.frame.date, hhmm: S.frame.hhmm } : null;
    try {
      const r = await argus.ai.ask({ projectId: S.project.id, question: q, history: history.slice(-6), view });
      history.push({ role: 'user', text: q }, { role: 'assistant', text: r.answer });
      clear(holder);
      holder.append(para(r.answer));
      if (r.focusRoad) holder.append(btnRow([sbtn(`Show ${r.focusRoad} on map`, 'map', () => { A.setView('map'); A.focusRoad(r.focusRoad); })]));
      if (r.show) {
        const sub = el('div', { style: { marginTop: '8px' } });
        holder.append(sub);
        await snapshotCard(sub, r.show.date, r.show.hhmm, '');
      }
      holder.append(el('div.faint', { style: { fontSize: '10.5px', marginTop: '6px' } }, `Claude · ${r.model}${r.usage ? ` · ${r.usage.input + r.usage.cacheRead} in / ${r.usage.output} out tokens` : ''}`));
    } catch (e) {
      clear(holder);
      holder.append(el('p', e.message), examples());
    }
  }

  // Exposed for the test driver.
  A._chat = { parseDates, parseTime, parseWindow, parseCat, send };
})();
