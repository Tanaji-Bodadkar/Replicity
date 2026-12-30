'use strict';
/* Travel times screen: what the Mapbox captures collected, per subpath, route and time of day. One filter bar, key
   figures, a map, charts, the table of subpaths and the single readings behind them.
   Figures: argus.travelTimes.analyse (modules/traveltimes/lib/ttanalysis.js, worked out in its own worker). Texts, formulas and breakdowns:
   modules/traveltimes/lib/ttexplain.js. Nothing is calculated here apart from sorting and colour classes. */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S, X = window.ArgusTravel, F = X.F, TT = window.ArgusTT, CH = window.ArgusCharts, SCH = window.ArgusSchedule, M = window.ArgusMetrics;
  const WINDOWS = [['All day'], ['Morning peak', '08:00', '11:00'], ['Midday', '11:00', '16:00'], ['Evening peak', '17:00', '21:00']];
  const DOWS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']], DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const SERIES = ['#257DE0', '#E8952B', '#7B5EA7', '#00866B'], REF = '#566779', NONE = '#DDE3EA', NAVY = '#12263A';   // the four line colours stay apart for colour-blind readers
  const PAGE = 100, ROWS = 25;
  // Delay against the typical time: blue is faster, grey about as usual, yellow to red slower. The same on map, table and heatmap.
  const DELAY = [[-10, '#4E95D9', 'more than 10% faster'], [10, '#C3CCD6', 'within 10% of typical'], [25, '#F6C26B', '10 to 25% slower'], [50, '#E8752B', '25 to 50% slower'], [Infinity, '#A61E1E', '50% slower or more']];
  const delayColor = v => (v == null ? NONE : DELAY.find(c => v < c[0])[1]);
  const MEASURES = {
    delayPct: { label: 'Delay in percent', id: 'tt.delayPct', get: i => i.delayPct, f: F.dpct }, travel: { label: 'Travel time', id: 'tt.travelTime', get: i => i.travel, f: F.min }, speed: { label: 'Speed', id: 'tt.speed', get: i => i.speed, f: F.kmh, low: true },
    congShare: { label: 'Congested length', id: 'tt.congShare', get: i => i.congShare, f: F.share }, slowShare: { label: 'Slow readings', id: 'tt.slowShare', get: i => i.slowShare, f: F.share },
  };
  const D = { r: null, stats: null, key: null, seq: 0, ver: 0, at: null, q: null, cmpQ: null, options: [], on: [], color: new Map(), measure: 'delayPct', cmpBy: 'delayPct', sort: [7, -1], tables: new Set(), more: new Set(), lines: {}, series: new Map(), links: new Map(), rec: { show: 'all', offset: 0, id: null, at: null }, map: null, fitFor: null, lastW: 0 };
  A.tt = D;
  const pid = () => (S.project ? S.project.id : null), tz = () => D.r.meta.tz, n0 = v => F.int(v), plural = (n, one, many) => `${F.int(n)} ${n === 1 ? one : many || one + 's'}`;
  const hideTip = () => { const t = document.querySelector('.ac-tip'); if (t) t.style.display = 'none'; };
  const at = t => { const p = SCH.localParts(t, tz()); return `${SCH.toDMY(p.date)} ${SCH.fmtHM(p.min)}`; };
  const all = () => ({ r: D.r }), info = (id, c) => A.explain.icon(id, c || all), badge = id => A.explain.levelBadge(M.get(id));
  const itemOf = id => D.r && D.r.items.find(i => i.id === id), chosen = () => D.on.map(itemOf).filter(Boolean);

  // ================================================================= selection
  const blankQ = () => ({ dateFrom: null, dateTo: null, win: 0, from: null, to: null, dows: [], routes: [], ids: [] });
  function q() {
    if (!S.project) return blankQ();
    if (!D.q || D.q._pid !== pid()) { let s = null; try { s = JSON.parse(localStorage.getItem('argus.ttq.' + pid()) || 'null'); } catch { s = null; } D.q = Object.assign(blankQ(), s || {}, { _pid: pid() }); }
    return D.q;
  }
  function changed() { const x = Object.assign({}, D.q); delete x._pid; try { localStorage.setItem('argus.ttq.' + pid(), JSON.stringify(x)); } catch { /* full or blocked: the filter still works */ } D.rec.offset = 0; D.rec.at = null; D.load(); }
  function apiQ() { const x = q(), w = x.win === 'custom' ? [null, x.from, x.to] : WINDOWS[x.win] || WINDOWS[0]; return { dateFrom: x.dateFrom || null, dateTo: x.dateTo || null, from: w[1] || null, to: w[2] || null, dows: x.dows, routes: x.routes, ids: x.ids }; }
  function describeQ() {
    const x = apiQ(), a = [x.dateFrom || x.dateTo ? X.dates({ dateFrom: x.dateFrom || (D.stats && D.stats.dateFrom), dateTo: x.dateTo || (D.stats && D.stats.dateTo) }) : 'all days', x.from ? `${x.from}–${x.to}` : 'all day'];
    if (x.dows.length) a.push(DOWS.filter(d => x.dows.includes(d[0])).map(d => d[1]).join(' '));
    if (x.routes.length) a.push(plural(x.routes.length, 'route')); if (x.ids.length) a.push(plural(x.ids.length, 'subpath'));
    return a.join(' · ');
  }
  function filters() {
    const x = q(), st = D.stats, box = clear($('#ttFilters')), bar = el('div.filters.lv-filters'), avail = st && st.dateFrom ? ` (readings: ${X.dates(st)})` : '';
    const dIn = (k, l) => el('input.input.lv-date', { type: 'date', value: x[k] || '', title: l + avail, 'aria-label': l, onchange: e => { x[k] = e.target.value || null; if (x.dateFrom && x.dateTo && x.dateFrom > x.dateTo) x[k === 'dateFrom' ? 'dateTo' : 'dateFrom'] = x[k]; changed(); } });
    const tIn = (k, l) => el('input.input.lv-time', { type: 'time', value: x[k], 'aria-label': l, onchange: e => { if (e.target.value) { x[k] = e.target.value; changed(); } } });
    const pick = (what, k, opts) => { const n = x[k].length; return el('button.btn.sm' + (n ? '.on' : ''), { type: 'button', 'data-pick': k, 'aria-haspopup': 'dialog', disabled: !opts.length, onclick: e => picker(e.currentTarget, what, k, opts) }, n ? `${n} of ${opts.length}` : 'All', icon('down', 's14')); };
    const routes = [...new Set(D.options.map(o => o.route).filter(Boolean))].sort().map(r => ({ id: r, label: r }));
    bar.append(el('span.fgrp', el('span.lab', 'Days'), dIn('dateFrom', 'First day'), el('span.faint', '–'), dIn('dateTo', 'Last day'), x.dateFrom || x.dateTo ? el('button.btn.ghost.sm', { type: 'button', onclick: () => { x.dateFrom = x.dateTo = null; changed(); } }, 'All days') : null),
      el('span.fgrp', el('span.lab', 'Time'), el('div.seg', WINDOWS.map(([l, a, b], i) => el('button' + (x.win === i ? '.on' : ''), { type: 'button', title: a ? `${a}–${b}` : 'Every reading', onclick: () => { x.win = i; changed(); } }, l)),
        el('button' + (x.win === 'custom' ? '.on' : ''), { type: 'button', title: 'Your own time window', onclick: () => { x.win = 'custom'; x.from = x.from || '07:00'; x.to = x.to || '10:00'; changed(); } }, 'Custom')), x.win === 'custom' ? [tIn('from', 'From'), el('span.faint', '–'), tIn('to', 'To')] : null),
      el('span.fgrp', el('span.lab', 'Weekdays'), el('div.chips', DOWS.map(([d, l]) => el('button.chip' + (x.dows.includes(d) ? '.on' : ''), { type: 'button', 'aria-pressed': String(x.dows.includes(d)), onclick: () => { x.dows = x.dows.includes(d) ? x.dows.filter(y => y !== d) : x.dows.concat(d); changed(); } }, l)))),
      routes.length ? el('span.fgrp', el('span.lab', 'Routes'), pick('Routes', 'routes', routes)) : '', el('span.fgrp', el('span.lab', 'Subpaths'), pick('Subpaths', 'ids', D.options.map(o => ({ id: o.id, label: X.label(o), sub: o.route })))));
    box.append(bar);
  }
  // A list with check boxes. The figures follow when the list is closed, so ten ticks are one calculation.
  function picker(anchor, what, k, opts) {
    const x = q(), cur = new Set(x[k]), before = [...cur].sort().join('|'), list = el('div.tt-pl'), find = el('input.input', { type: 'search', placeholder: `Find in ${what.toLowerCase()}`, 'aria-label': `Find in ${what.toLowerCase()}`, oninput: () => draw() });
    const draw = () => { const f = find.value.trim().toLowerCase(), l = opts.filter(o => !f || `${o.label} ${o.sub || ''}`.toLowerCase().includes(f)); clear(list).append(...(l.length ? l.map(o => el('label.chk', el('input', { type: 'checkbox', checked: cur.has(o.id), 'data-v': o.id, onchange: e => { if (e.target.checked) cur.add(o.id); else cur.delete(o.id); } }), el('span', o.label, o.sub ? el('span.faint', ` · ${o.sub}`) : null))) : [el('div.faint', 'Nothing found.')])); };
    const close = () => { pop.remove(); document.removeEventListener('mousedown', out, true); document.removeEventListener('keydown', key, true); const v = cur.size === opts.length ? [] : [...cur]; if (v.slice().sort().join('|') !== before) { x[k] = v; changed(); } else anchor.focus(); };
    const out = e => { if (!pop.contains(e.target)) close(); }, key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    const pop = el('div.tt-pick', { role: 'dialog', 'aria-label': what }, opts.length > 8 ? find : null, el('div.tt-pb', el('button.btn.sm.ghost', { type: 'button', onclick: () => { cur.clear(); draw(); } }, 'All (no filter)')), list, el('div.tt-pf', el('button.btn.sm.primary', { type: 'button', onclick: close }, 'Show')));
    document.body.append(pop); draw();
    const r = anchor.getBoundingClientRect(); pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px'; pop.style.top = r.bottom + 6 + 'px';
    document.addEventListener('mousedown', out, true); document.addEventListener('keydown', key, true); (opts.length > 8 ? find : list.querySelector('input')).focus();
  }

  // ================================================================= screen and data
  A.initTravelTimes = function () {
    const v = $('#view-traveltimes'), b = (id, ic, label, title, fn, down) => el('button.btn', { id, type: 'button', title, onclick: e => fn(e.currentTarget) }, icon(ic, 's16'), label, down ? icon('down', 's14') : null);
    v.append(el('div.vhead', el('h1', 'Travel times'), el('span#ttSub.sub', ''), el('div.spacer'), el('span#ttAt.faint.db-at', ''),
      b('ttCmp', 'chart', 'Compare', 'Compare the selection with another period', compareMenu, true), b('ttImp', 'upload', 'Import', 'Import result files of the Mapbox collector script (LinkTT)', importFiles),
      el('button#ttSet.btn.ghost.icon', { type: 'button', title: 'Limits used in the analysis', 'aria-label': 'Analysis settings', onclick: openSettings }, icon('sliders')), el('button.btn.ghost.icon', { type: 'button', title: 'Refresh now', 'aria-label': 'Refresh now', onclick: () => D.load(true) }, icon('refresh'))),
      el('div#ttFilters'), el('div#ttNotes.db-notes'), el('div#ttScroll.db-scroll', el('div#ttBody.db-body')));
    D.mapBox = el('div.tt-mapbox', el('div.tt-lmap'), el('div.lv-legend'));
    A.bus.on('view', x => { hideTip(); if (x === 'traveltimes') D.load(); });
    A.bus.on('project', () => { Object.assign(D, { r: null, stats: null, key: null, cmpQ: null, options: [], on: [], lines: {}, fitFor: null, rec: { show: 'all', offset: 0, id: null, at: null } }); D.seq++; D.color.clear(); D.series.clear(); D.links.clear(); if (S.view === 'traveltimes') D.load(); });
    let wait = null, rt = null;
    argus.on.travelTimes(e => { if (!S.project || e.projectId !== pid()) return; D.ver++; D.series.clear(); clearTimeout(wait); wait = setTimeout(() => { if (S.view === 'traveltimes') D.load(); else if (S.view === 'dashboard' && A.dash) A.dash.load(true); }, 400); });
    new ResizeObserver(() => { const w = $('#ttBody').clientWidth; if (!D.r || !w || Math.abs(w - D.lastW) < 8) return; clearTimeout(rt); rt = setTimeout(charts, 120); }).observe($('#ttBody'));
  };
  D.describe = describeQ;
  A.openTravelTimes = function (o = {}) { const x = q(); if (o.q) Object.assign(x, blankQ(), o.q, { _pid: pid() }); D.key = null; if (S.view === 'traveltimes') changed(); else A.setView('traveltimes'); };

  D.load = async function (force) {
    const body = $('#ttBody'); if (!S.project || !body) return;
    const id = pid(), key = JSON.stringify([id, apiQ(), D.cmpQ, D.ver]);
    if (!force && key === D.key && D.stats) { filters(); render(); return; }
    const my = ++D.seq;
    if (D.r) body.classList.add('lv-loading'); else clear(body).append(el('div.lv-empty', el('span.spin'), el('div', el('b', 'Reading the travel times…'))));
    filters();
    try {
      const [st, sp] = await Promise.all([argus.travelTimes.stats(id), argus.subpaths.list(id)]);
      const r = st.readings ? await argus.travelTimes.analyse(id, apiQ(), D.cmpQ) : null;
      const miss = r ? [...new Set(r.items.map(i => i.geom).filter(h => h && !D.lines[h]))] : [], lines = miss.length ? await argus.travelTimes.lines(id, miss) : {};
      if (my !== D.seq || pid() !== id) return;
      Object.assign(D.lines, lines); Object.assign(D, { stats: st, r, key, at: new Date() });
      const opt = new Map(sp.items.map(i => [i.id, i])); for (const i of r ? r.items : []) if (!opt.has(i.id)) opt.set(i.id, i);
      D.options = [...opt.values()].map(i => ({ id: i.id, ref: i.ref, name: i.name, from: i.from, to: i.to, route: i.route || '' }));
    } catch (e) {
      if (my !== D.seq) return;
      if (D.r) toast(e.message, 'err'); else clear(body).append(el('div.notice.err', icon('warn', 's16'), el('div', { style: { flex: 1 } }, el('b', 'The travel times could not be read. '), e.message), el('button.btn.sm', { type: 'button', onclick: () => D.load(true) }, 'Try again')));
      return;
    } finally { if (my === D.seq) body.classList.remove('lv-loading'); }
    filters(); render();
    for (const i of chosen()) readings(i.id);
  };
  // The stored readings of one subpath, for its breakdowns and its line over time.
  async function readings(id) {
    const k = D.key; if (D.series.has(id) && D.series.get(id).key === k) return;
    try { const l = await argus.travelTimes.series(pid(), id, apiQ()); if (k !== D.key) return; l.key = k; D.series.set(id, l); if (D.on.includes(id)) charts(); } catch (e) { toast(e.message, 'err'); }
  }

  // ================================================================= selected subpaths (up to four, each with its colour)
  function pick(id, add) {
    if (add && !D.on.includes(id) && D.on.length >= SERIES.length) { toast('Up to four subpaths can be compared at a time.', 'info'); return; }
    D.on = add ? (D.on.includes(id) ? D.on.filter(x => x !== id) : D.on.concat(id)) : D.on.length === 1 && D.on[0] === id ? [] : [id];
    for (const k of [...D.color.keys()]) if (!D.on.includes(k)) D.color.delete(k);
    for (const k of D.on) if (!D.color.has(k)) D.color.set(k, SERIES.find(c => ![...D.color.values()].includes(c)));
    drawSide(); drawLines(true); charts(); drawTable();
    if (D.on.includes(id)) readings(id);
  }

  // ================================================================= render
  function card(id, title, metric, sub, o = {}) {
    const head = el('div.db-card-h', el('h3.ex-labeled', el('span', title), metric ? info(metric) : null), metric && o.badge !== false ? badge(metric) : null, el('div.spacer'), o.tools || null);
    if (o.toggle) { const t = D.tables.has(id); head.append(el('div.seg.sm', { role: 'group', 'aria-label': 'Show as' }, el('button' + (t ? '' : '.on'), { type: 'button', onclick: () => { D.tables.delete(id); render(); } }, 'Chart'), el('button' + (t ? '.on' : ''), { type: 'button', onclick: () => { D.tables.add(id); render(); } }, 'Table'))); }
    return el('section.db-card' + (o.wide ? '.wide' : ''), { 'data-card': id }, head, sub ? el('div.db-card-sub', sub) : null, ...(o.body || []));
  }
  const slot = id => el('div.db-chart', { 'data-id': id });
  // Tables by day, time of day, round and route explain their own rows: written out is the row with the largest delay.
  const topOf = l => { const t = l.filter(x => x && x.delayPct != null); return t.length ? t.reduce((a, b) => (b.delayPct > a.delayPct ? b : a)) : l.find(x => x && x.n) || null; };
  const rowOf = (l, name, what, sums) => () => { const x = topOf(l); return x ? { r: D.r, group: { row: x, sums: sums ? sums(x) : x.sums, name: name(x) + (l.length > 1 && x.delayPct != null ? `, ${what} with the largest delay` : '') } } : all(); };
  const COL = { n: 'tt.reading', travel: 'tt.travelTime', typical: 'tt.typical', delay: 'tt.delay', pct: 'tt.delayPct', speed: 'tt.speed' };
  // cols: [title, numeric, explanation, context].
  function table(cols, rows, o = {}) {
    return el('div.db-tbl', el('table', el('thead', el('tr', cols.map(c => el('th' + (c[1] ? '.n' : ''), c[2] ? el('span.ex-labeled', el('span', c[0]), info(c[2], c[3])) : c[0])))),
      el('tbody', rows.map(r => el('tr' + (o.onRow ? '.click' : ''), o.onRow ? { tabindex: 0, title: o.hint || 'Open', onclick: () => o.onRow(r), onkeydown: e => { if (e.key === 'Enter' && e.target.tagName === 'TR') o.onRow(r); } } : {}, r.cells.map((v, i) => el('td' + (cols[i][1] ? '.n' : ''), v == null ? '–' : v)))))));
  }
  function render() {
    const r = D.r, st = D.stats, body = $('#ttBody'), sc = $('#ttScroll'), top = sc.scrollTop;
    if (!st) return;
    hideTip(); clear(body); clear($('#ttNotes'));
    const has = !!st.readings;
    $('#ttCmp').disabled = !has;
    $('#ttCmp').classList.toggle('on', !!D.cmpQ);
    $('#ttSub').textContent = has ? `${plural(r.totals.n, 'valid reading')} · ${describeQ()}` : ''; $('#ttAt').textContent = `Updated ${fmt.hm24(D.at)}`;
    if (!has) { body.append(empty()); return; }
    notes();
    if (!r.items.length) { body.append(A.kit.emptyMsg('No readings in this selection', `The project has ${plural(st.readings, 'reading')} from ${X.dates(st)}. Widen the filters above.`, [el('button.btn.sm', { type: 'button', onclick: () => { Object.assign(q(), blankQ(), { _pid: pid() }); changed(); } }, 'Show every reading')])); return; }
    if (!r.totals.n) body.append(el('div.notice.err', icon('warn', 's16'), el('div', el('b', 'No valid reading in this selection. '), `All ${plural(r.totals.failed, 'reading')} failed: ${r.quality.failedWhy.map(([w, n]) => `${TT.statusText(w)} (${n0(n)})`).join(', ')}. The records below show each one.`)));
    else {
      if (!D.cmpQ) body.append(A.explain.findings(X.summary(r), { state: D, info, id: 'ttMore' }));
      body.append(kpis(r));
      if (r.compare) body.append(comparison(r.compare));
      body.append(mapCard(), hoursCard(r), el('div.db-grid2', daysCard(r), routesCard(r)), heatCard(r), tableCard(r), roundsCard(r));
    }
    body.append(quality(r), records(), about());
    mountMap(); drawSide(); drawTable(); charts(); fillRecords();
    sc.scrollTop = top;
  }
  function notes() {
    const box = $('#ttNotes'), r = D.r, sim = r.meta.sources.simulated;
    if (sim) box.append(el('div.notice.err', icon('warn', 's16'), el('div', el('b', 'Not real traffic. '), `${plural(sim, 'reading')} of this selection ${sim === 1 ? 'comes' : 'come'} from a test server. Do not use these figures for planning.`)));
    if (D.cmpQ) box.append(el('div.notice.db-cmpnote', icon('chart', 's16'), el('div', { style: { flex: 1 } }, el('b', 'Comparing '), `A: ${describeQ()} `, el('b', 'with '), `B: ${X.dates(D.cmpQ)}, same times, weekdays and subpaths`, r.compare && !r.compare.readings ? el('div', 'Period B has no readings, so there is nothing to compare.') : null), el('button.btn.sm', { type: 'button', onclick: () => { D.cmpQ = null; D.load(); } }, 'Stop comparing')));
  }
  function empty() {
    const j = A.captures.list().find(x => x.source === 'mapbox' && (x.state === 'active' || x.state === 'paused')), n = D.stats.subpathsDefined;
    return el('section.db-card.tt-empty', icon('clock', 's20'), el('div', el('h3', 'No travel times yet'),
      el('p', 'A Mapbox capture asks for the current travel time of each of your subpaths at fixed intervals. As soon as the first round is in, this screen shows travel time, delay, speed and congestion for each subpath, route and time of day.'),
      j ? el('p', el('b', j.name), j.busy ? ' is collecting right now.' : j.next ? ` collects its next round ${A.captureAt(j.next)}.` : ` is ${j.label.toLowerCase()}.`) : el('p', n ? `This project has ${plural(n, 'subpath')} ready.` : 'This project has no subpaths yet. You can add your table while you set up the capture.'),
      el('div.row', j ? el('button.btn.primary', { type: 'button', onclick: () => A.setView('capture') }, 'Open Capture') : el('button.btn.accent', { type: 'button', onclick: () => A.startCapture({ source: 'mapbox' }) }, icon('rec', 's16'), 'Start Capture'), el('button.btn', { type: 'button', onclick: e => importFiles(e.currentTarget) }, icon('upload', 's16'), 'Import collector results')),
      el('p.faint', 'Mapbox gives the traffic of the moment only, so days that are over cannot be collected afterwards.')));
  }
  function kpis(r) {
    return el('div.db-kpis', X.KPIS.map(k => el('div.db-kpi', { 'data-kpi': k.key }, el('div.l.ex-labeled', el('span', k.label), info(k.id)), el('div.v', k.v(r.totals)), el('div.s', k.sub(r.totals)), A.explain.nowLine(k.id, { r }), el('div.f', badge(k.id)))));
  }
  function comparison(k) {
    const c = card('compare', 'Difference between the two periods', 'tt.compare', k.pairs ? `${plural(k.pairs, 'matched pair')} of subpath and time of day; readings without a partner in the other period are left out here` : null, { wide: true });
    if (!k.pairs) { c.append(el('div.faint', 'The two periods have no reading of the same subpath at the same time of day.')); return c; }
    const row = (l, f, d, key, dk, id) => ({ cells: [el('span.ex-labeled', l, info(id)), f(k.a[key]), f(k.b[key]), el('b', d(k.diff[dk || key]))] });
    const list = k.items.filter(i => i.diff.travelPct != null).sort((a, b) => b.diff.travelPct - a.diff.travelPct), few = list.length > 8 ? list.slice(0, 4).concat(list.slice(-4)) : list;
    c.append(el('div.db-grid2', table([['Average of the matched pairs'], ['A: selection', 1], ['B: comparison', 1], ['Difference', 1]], [row('Travel time', F.min, F.dmin, 'travel', null, 'tt.travelTime'), row('Delay', F.dmin, F.dmin, 'delay', null, 'tt.delay'), row('Speed', F.kmh, F.dkmh, 'speed', null, 'tt.speed'), { cells: [el('span.ex-labeled', 'Travel time in percent', info('tt.compare')), '', '', el('b', F.dpct(k.diff.travelPct))] }]),
      table([[list.length > 8 ? 'Largest changes' : 'By subpath'], ['A', 1], ['B', 1], ['Change', 1, 'tt.compare']], few.map(i => ({ i, cells: [X.label(itemOf(i.id)), F.min(i.a.travel), F.min(i.b.travel), F.dpct(i.diff.travelPct)] })), { onRow: x => pick(x.i.id), hint: 'Show this subpath' })));
    return c;
  }

  // ---------------- map ----------------
  const scale = () => {
    const m = MEASURES[D.measure];
    if (D.measure === 'delayPct') return { color: delayColor, legend: DELAY.map(c => [c[1], c[2]]) };
    const c = A.kit.classes5(D.r.items.map(m.get)), R = m.low ? A.kit.RAMP5.slice().reverse() : A.kit.RAMP5, step = (c.hi - c.lo) / 5;
    return { color: v => (v == null ? NONE : R[c.k(v)]), legend: c.empty ? [] : c.hi === c.lo ? [[R[c.k(c.lo)], m.f(c.lo)]] : R.map((x, i) => [x, `${m.f(c.lo + step * i)} to ${m.f(c.lo + step * (i + 1))}`]) };
  };
  function mapCard() {
    const seg = el('div.seg.sm.tt-meas', { role: 'group', 'aria-label': 'Colour by' }, Object.entries(MEASURES).map(([k, m]) => el('button' + (D.measure === k ? '.on' : ''), { type: 'button', 'data-m': k, onclick: e => { D.measure = k; seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.currentTarget)); drawLines(); drawSide(); } }, m.label)));
    return card('map', 'Subpaths on the map', 'tt.map', 'Click a line for its details; hold Ctrl to compare up to four. After a click on the map the mouse wheel zooms.', { wide: true, badge: false, tools: seg, body: [el('div.tt-map', D.mapBox, el('div#ttSide.tt-side')), el('div#ttMapNote')] });
  }
  const LEG = [190, 40];   // room for the legend on the left
  function mountMap() {
    if (!D.mapBox.isConnected) return;
    if (!D.map) {
      const host = D.mapBox.querySelector('.tt-lmap'), m = D.map = L.map(host, { zoomControl: false, zoomSnap: 0.25, scrollWheelZoom: false });
      L.control.zoom({ position: 'bottomright' }).addTo(m); L.control.scale({ position: 'bottomleft', imperial: false }).addTo(m); A.basemap(m); m.setView([20.59, 78.96], 5);
      D.layer = L.featureGroup().addTo(m);
      m.on('click', () => m.scrollWheelZoom.enable()); m.on('mouseout', () => m.scrollWheelZoom.disable()); m.on('zoomend', () => drawLines());
      new ResizeObserver(() => m.invalidateSize()).observe(host);
    }
    D.map.invalidateSize(); drawLines();
    if (D.fitFor !== pid() && D.layer.getLayers().length) { D.map.fitBounds(D.layer.getBounds(), { paddingTopLeft: LEG, paddingBottomRight: [40, 40], maxZoom: 16, animate: false }); D.fitFor = pid(); }
  }
  // The route line of Mapbox; without one the straight line from start to end, drawn dashed.
  const lineOf = i => (i.geom && D.lines[i.geom]) || null, straight = i => [i.start, ...(i.via || []), i.end].map(p => [p.lon, p.lat]);
  // Moved a little to the left of the travel direction, so that both directions of a road stay visible.
  function beside(pts, px) {
    const z = D.map.getZoom(), P = []; for (const p of pts) { const a = D.map.project([p[1], p[0]], z), b = P[P.length - 1]; if (!b || Math.hypot(a.x - b.x, a.y - b.y) > 0.7) P.push(a); }
    if (P.length < 2) return pts.map(p => [p[1], p[0]]);
    const nm = (a, b) => { const d = Math.hypot(b.x - a.x, b.y - a.y); return [(b.y - a.y) / d, -(b.x - a.x) / d]; };
    return P.map((p, i) => { const a = i ? nm(P[i - 1], p) : null, b = i < P.length - 1 ? nm(p, P[i + 1]) : null, n = a && b ? [a[0] + b[0], a[1] + b[1]] : a || b, l = Math.hypot(n[0], n[1]) || 1; return D.map.unproject(L.point(p.x + n[0] / l * px, p.y + n[1] / l * px), z); });
  }
  function drawLines(show) {
    const r = D.r; if (!D.map || !r) return;
    const m = MEASURES[D.measure], s = scale(), v = i => { const x = m.get(i); return x == null ? -1e9 : m.low ? -x : x; };
    D.layer.clearLayers();
    let sel = null;
    for (const i of r.items.slice().sort((a, b) => D.on.includes(a.id) - D.on.includes(b.id) || v(a) - v(b))) {
      const g = lineOf(i), ll = beside(g || straight(i), 3), on = D.on.includes(i.id);
      L.polyline(ll, { color: on ? NAVY : '#FFFFFF', weight: on ? 11 : 7, opacity: 1, interactive: false }).addTo(D.layer);
      const p = L.polyline(ll, { color: s.color(m.get(i)), weight: on ? 6 : 5, opacity: 1, lineCap: 'butt', dashArray: g ? null : '7 6' }).addTo(D.layer);
      p.bindTooltip(() => el('div', el('b', X.label(i)), el('div', `${m.label}: ${m.f(m.get(i))}`), el('div', plural(i.n, 'reading') + (g ? '' : ' · route line not stored'))), { sticky: true, className: 'argus-tt' });
      p.on('click', e => { L.DomEvent.stopPropagation(e); pick(i.id, e.originalEvent.ctrlKey || e.originalEvent.metaKey || e.originalEvent.shiftKey); });
      const c = L.polyline(ll, { weight: 16, opacity: 0 }).addTo(D.layer); c.on('click', e => p.fire('click', e)); c.on('mouseover mousemove', e => p.openTooltip(e.latlng)); c.on('mouseout', () => p.closeTooltip());   // a wider area to hit
      if (on) {
        for (const [pt, l, fill] of [[i.start, `Start: ${i.from || i.ref}`, '#FFFFFF'], [i.end, `End: ${i.to || i.ref}`, NAVY]]) L.circleMarker([pt.lat, pt.lon], { radius: 6, color: NAVY, weight: 2.5, fillColor: fill, fillOpacity: 1 }).bindTooltip(l, { className: 'argus-tt' }).addTo(D.layer);
        sel = p;
      }
    }
    // Moved only when the chosen line is not in view, or behind the legend.
    const legend = L.latLngBounds(D.map.containerPointToLatLng([0, D.map.getSize().y]), D.map.containerPointToLatLng([LEG[0], D.map.getSize().y - 180]));
    if (show && sel && (!D.map.getBounds().contains(sel.getBounds()) || legend.intersects(sel.getBounds()))) D.map.fitBounds(sel.getBounds(), { paddingTopLeft: LEG, paddingBottomRight: [40, 40], maxZoom: Math.max(15, Math.floor(D.map.getZoom())) });
    const lg = clear(D.mapBox.querySelector('.lv-legend')), none = r.items.some(i => m.get(i) == null), dash = r.items.some(i => !lineOf(i));
    lg.append(el('div.lt.ex-labeled', el('span', m.label), info(m.id)), el('div.lr', s.legend.map(([c, l]) => el('span', el('i', { style: { background: c } }), l)), none ? el('span', el('i', { style: { background: NONE } }), 'no value') : null, dash ? el('span', el('i.tt-dash'), 'route line not stored') : null));
    clear($('#ttMapNote')).append(A.explain.chartNote(X.chartNote('map', r, { measure: D.measure })) || '');
  }

  // ---------------- beside the map: the list, or the details of the chosen subpath ----------------
  function drawSide() {
    const box = $('#ttSide'), r = D.r; if (!box || !r) return;
    clear(box);
    const on = chosen();
    if (on.length) { box.append(details(on[on.length - 1])); return; }
    const m = MEASURES[D.measure], s = scale(), v = i => m.get(i), l = r.items.slice().sort((a, b) => (v(a) == null) - (v(b) == null) || (m.low ? v(a) - v(b) : v(b) - v(a)));
    box.append(el('div.tt-side-h', el('b', m.low ? 'Slowest first' : D.measure === 'travel' ? 'Longest first' : 'Highest first'), el('span.faint', m.label.toLowerCase())), el('div.tt-list', l.map(i => el('button.tt-li', { type: 'button', 'data-id': i.id, onclick: e => pick(i.id, e.ctrlKey || e.metaKey || e.shiftKey) }, el('i', { style: { background: s.color(v(i)) } }), el('span', X.label(i)), el('b', m.f(v(i)))))));
  }
  function details(i) {
    const c = () => ({ r: D.r, item: i, series: D.series.get(i.id) }), st = D.r.meta.settings, d = i.latest && TT.derive(i.latest, i.refLengthM);
    const f = (k, v, id) => el('div', el('span.ex-labeled', el('span', k), id ? info(id, c) : null), el('b', v)), sect = (t, rows, b) => el('div.tt-sec', el('h4', t, b || null), rows);
    const few = `needs ${n0(st.p95Min)} readings`, ref = i.refTime == null ? `needs ${n0(st.refMin)} readings from ${st.refFrom} to ${st.refTo}, has ${n0(i.refN)}` : null, roads = el('div.tt-roads');
    const head = el('div.tt-det-h', el('i.tt-key', { style: { background: D.color.get(i.id) } }), el('div', el('b', X.label(i)), el('span', [i.id, i.route ? `route ${i.route}` : 'no route', i.removed ? 'no longer in the subpath table' : null].filter(Boolean).join(' · '))), el('button.btn.ghost.icon', { type: 'button', title: 'Close', 'aria-label': 'Close details', onclick: () => pick(i.id, true) }, icon('close', 's16')));
    return el('div.tt-det', { 'data-id': i.id }, head,
      chosen().length > 1 ? el('div.tt-tabs', chosen().map(x => el('button.chip' + (x === i ? '.on' : ''), { type: 'button', onclick: () => { D.on = D.on.filter(k => k !== x.id).concat(x.id); drawSide(); } }, el('i', { style: { background: D.color.get(x.id) } }), x.ref || x.id))) : null,
      d ? sect(`Latest reading, ${at(i.latest.slot)}`, [f('Travel time', F.min(d.travelMin), 'tt.reading'), f('Typical time', d.typicalMin == null ? 'not returned' : F.min(d.typicalMin), 'tt.reading'), f('Delay, calculated', d.delayMin == null ? '–' : `${F.dmin(d.delayMin)} (${F.dpct(d.delayPct)})`, 'tt.reading')], badge('tt.reading')) : null,
      sect('Average of the selection', [f('Travel time', F.min(i.travel), 'tt.travelTime'), f('Typical time', F.min(i.typical), 'tt.typical'), f('Delay', F.dmin(i.delay), 'tt.delay'), f('Delay in percent', F.dpct(i.delayPct), 'tt.delayPct'), f('Ratio to the typical time', F.x(i.ratio), 'tt.ratio'), f('Speed', F.kmh(i.speed), 'tt.speed'), f('Speed over the whole distance', F.kmh(i.flowSpeed), 'tt.flowSpeed'), f('Congested length', F.share(i.congShare), 'tt.congShare'), f('Coverage', `${F.share(i.coverage)} (${n0(i.n)} of ${n0(i.expected)})`, 'tt.coverage')]),
      sect('How regular', [f('Slow readings', `${F.share(i.slowShare)}${i.enough ? (i.consistent ? ', consistently slow' : '') : ', too few to judge'}`, 'tt.slowShare'), f('Median', F.min(i.median), 'tt.median'), f('Shortest and longest', `${F.min(i.min)} and ${F.min(i.max)}`, 'tt.range'), f('Spread', F.min(i.sd), 'tt.sd'), f('95th percentile', i.p95 == null ? few : F.min(i.p95), 'tt.p95'), f('Buffer index', i.buffer == null ? few : F.share(i.buffer), 'tt.buffer')]),
      sect('Against low traffic', [f('Reference time', ref || F.min(i.refTime), 'tt.refTime'), f('Travel Time Index', i.tti == null ? '–' : F.x(i.tti), 'tt.tti'), f('Planning time index', i.pti == null ? '–' : F.x(i.pti), 'tt.pti')], badge('tt.tti')),
      sect('Route', [f('Length from Mapbox', F.km(i.distM), 'tt.distance'), f('Length in your table', F.km(i.refLengthM)), f('Difference', F.dpct(i.deviation), 'tt.deviation'), f('Same route line', i.mainRouteShare == null ? 'no line stored' : `${F.share(i.mainRouteShare)} of the readings`, 'tt.mainRoute')]),
      el('div.row.tt-acts', el('button.btn.sm', { type: 'button', 'data-act': 'records', onclick: () => { D.rec = { show: 'all', offset: 0, id: i.id, at: null }; fillRecords(true); } }, 'Records'), i.geom ? el('button.btn.sm', { type: 'button', 'data-act': 'roads', onclick: e => roadLinks(i, roads, e.currentTarget) }, 'Road links') : null, i.removed ? null : el('button.btn.sm', { type: 'button', onclick: () => A.subpaths.open() }, 'Open Subpaths')), roads);
  }
  // Argus road links along the route line of Mapbox, for the congestion figures of the traffic map.
  async function roadLinks(i, box, btn) {
    if (box.firstChild) { clear(box); return; }
    await A.busy(btn, async () => {
      const m = D.links.get(i.geom) || (await argus.travelTimes.links(pid(), [i.geom]))[i.geom]; if (m) D.links.set(i.geom, m);
      const sum = (m || []).reduce((s, x) => s + x[1], 0);
      clear(box).append(m && m.length ? el('div', el('div.faint', `${plural(m.length, 'road link')} of Argus, ${F.km(sum)} of ${F.km(i.distM)}. Click one to open it on Links.`), el('div.tt-lk', m.map(([id, len]) => el('button.chip', { type: 'button', onclick: () => A.openLink(id) }, `${id} · ${n0(len)} m`)))) : el('div.faint', 'No road links were found along this route. They need the road network of the project (Links).'));
    });
  }

  // ---------------- charts ----------------
  const T0 = Date.UTC(2000, 0, 1), cells = i => D.r.heat.rows.find(x => x.id === i.id).cells;
  const BY = { delayPct: ['Delay in percent', F.dpct, v => `${Math.round(v)}%`.replace('-', '−'), 'delayPct'], travel: ['Travel time', F.min, v => +v.toFixed(1), 'travelMin'], speed: ['Speed', F.kmh, v => Math.round(v), 'speedKmh'] };
  const key = (name, color, dash) => el('span', el('i' + (dash ? '.dash' : ''), { style: { background: color, borderColor: color } }), name);
  function legendFor(on) { return el('div.db-legend', on.length > 1 ? on.map(i => key(X.label(i), D.color.get(i.id))) : [key('Travel time', on[0] ? D.color.get(on[0].id) : SERIES[0]), key('Typical time', REF, true)]); }
  const bySeg = () => el('div.seg.sm', { role: 'group', 'aria-label': 'Compare by' }, Object.entries(BY).map(([k, b]) => el('button' + (D.cmpBy === k ? '.on' : ''), { type: 'button', 'data-by': k, onclick: () => { D.cmpBy = k; charts(); } }, b[0])));
  function hoursCard(r) { return card('hours', 'By time of day', 'tt.byTime', r.meta.exact ? 'Average of the readings at each scheduled time' : 'Average per hour of the day', { wide: true, toggle: true, body: [el('div', { 'data-legend': 'hours' }), D.tables.has('hours') ? el('div', { 'data-table': 'hours' }) : slot('hours'), el('div', { 'data-note': 'hours' })] }); }
  function daysCard(r) {
    const c = card('days', 'By day', 'tt.byDay', 'Delay against the typical time, all chosen subpaths together. Click a day to filter by it.', { toggle: true }), day = rowOf(r.days, d => SCH.toDMY(d.date), 'the day');
    c.append(D.tables.has('days') ? table([['Day'], ['Readings', 1, COL.n], ['Travel time', 1, COL.travel, day], ['Typical', 1, COL.typical, day], ['Delay', 1, COL.delay, day], ['Delay %', 1, COL.pct, day], ['Speed', 1, COL.speed, day]], r.days.map(d => ({ d, cells: [`${DN[SCH.weekday(d.date)]} ${SCH.toDMY(d.date)}`, n0(d.n), F.min(d.travel), F.min(d.typical), F.dmin(d.delay), F.dpct(d.delayPct), F.kmh(d.speed)] })), { onRow: x => oneDay(x.d.date), hint: 'Show only this day' }) : slot('days'), A.explain.chartNote(X.chartNote('days', r)) || '');
    return c;
  }
  const oneDay = d => { const x = q(); x.dateFrom = x.dateTo = d; changed(); };
  function routesCard(r) {
    const c = card('routes', 'Routes', 'tt.routes', 'A trip time is given where subpaths follow each other without sharing road');
    if (!r.routes.length) { c.append(el('div.faint', 'The subpaths of this selection have no route. Fill in the route column of your subpath table to see routes and trips.')); return c; }
    const rows = r.routes.flatMap(x => [{ x, cells: [el('b', x.route), plural(x.ids.length, 'subpath'), F.dpct(x.delayPct), F.kmh(x.speed), '', ''] }, ...x.trips.map(t => ({ x, cells: [el('span.tt-trip', `${t.from || t.ids[0]} to ${t.to || t.ids[t.ids.length - 1]}`, t.overlap ? null : info('tt.trip', () => ({ r, trip: t }))), t.overlap ? 'share road, not added' : `${plural(t.n, 'round')}`, F.dpct(t.delayPct), F.kmh(t.speed), F.min(t.travel), F.min(t.typical)] }))]);
    const one = rowOf(r.routes, x => `route ${x.route}`, 'the route'), trips = r.routes.flatMap(x => x.trips).filter(t => !t.overlap && t.n), trip = () => ({ r, trip: topOf(trips) });
    c.append(table([['Route and trips'], ['Based on'], ['Delay %', 1, COL.pct, one], ['Speed', 1, COL.speed, one], ['Trip time', 1, 'tt.trip', trip], ['Typical', 1, trips.length ? COL.typical : null, trip]], rows, { onRow: x => { q().routes = [x.x.route]; changed(); }, hint: 'Show only this route' }), A.explain.chartNote(X.chartNote('routes', r)) || '');
    return c;
  }
  function heatCard(r) {
    const n = r.heat.rows.length, allOn = D.more.has('heat');
    return card('heat', 'Subpaths by time of day', 'tt.heat', 'Delay against the typical time. Click a field to select the subpath.', { wide: true, toggle: true, body: [el('div.db-legend', DELAY.map(c => key(c[2], c[1])), el('span', el('i.nd'), 'no reading')), D.tables.has('heat') ? heatTable(r) : slot('heat'), n > ROWS && !D.tables.has('heat') ? moreBtn('heat', n, allOn) : '', A.explain.chartNote(X.chartNote('heat', r)) || ''] });
  }
  const moreBtn = (id, n, on) => el('button.btn.sm.ghost', { type: 'button', onclick: () => { if (on) D.more.delete(id); else D.more.add(id); render(); } }, on ? `Show the first ${ROWS}` : `Show all ${n0(n)} subpaths`);
  const heatTable = r => table([['Subpath'], ...r.heat.bins.map(b => [b.label, 1])], r.heat.rows.map(x => ({ x, cells: [X.label(itemOf(x.id)), ...x.cells.map(c => (c ? (c.delayPct == null ? F.min(c.travel) : F.dpct(c.delayPct)) : null))] })), { onRow: x => pick(x.x.id), hint: 'Show this subpath' });
  function roundsCard() { return card('rounds', 'Over time', 'tt.overTime', 'Every round in the order of time, days side by side. Click a point for the readings of that round.', { wide: true, toggle: true, body: [el('div', { 'data-legend': 'rounds' }), D.tables.has('rounds') ? el('div', { 'data-table': 'rounds' }) : slot('rounds'), el('div', { 'data-note': 'rounds' })] }); }

  // Everything that depends on the chosen subpaths or on the width of the window.
  function charts() {
    const r = D.r, body = $('#ttBody'); if (!r || !r.totals.n || !body.querySelector('[data-card="map"]')) return;
    hideTip(); D.lastW = body.clientWidth;
    const on = chosen(), g = (a, id) => body.querySelector(`[${a}="${id}"]`), by = BY[D.cmpBy], set = (n, ...k) => { if (n) clear(n).append(...k.filter(Boolean)); };
    const put = (id, fig, o) => { const s = body.querySelector(`.db-chart[data-id="${id}"]`); if (!s) return; if (!fig || !fig.geo) { clear(s).append(el('div.faint.tt-nochart', 'Nothing to draw for this selection.')); return; } s.innerHTML = fig.svg; CH.hover(s.querySelector('svg'), fig.geo, o || {}); };   // the builders escape every label
    const w = id => Math.max(300, (body.querySelector(`.db-chart[data-id="${id}"]`) || body).clientWidth);
    // By time of day
    const bins = r.heat.bins, full = k => r.hours[k].label, tOf = b => T0 + b.tod * 60000;
    if (on.length < 2) {
      const src = on[0] ? cells(on[0]) : r.hours, pts = (k, tip) => bins.map((b, j) => (src[j] && src[j][k] != null ? { t: tOf(b), y: src[j][k], tip: tip && [F.min(src[j].travel), full(j), src[j].typical == null ? 'no typical time' : `typical ${F.min(src[j].typical)}, ${F.dmin(src[j].delay)} (${F.dpct(src[j].delayPct)})`, `${F.kmh(src[j].speed)} · ${plural(src[j].n, 'reading')}`] } : null)).filter(Boolean);
      put('hours', CH.timeSeries([{ name: 'Travel time', color: on[0] ? D.color.get(on[0].id) : SERIES[0], points: pts('travel', true) }, { name: 'Typical time', color: REF, dash: true, points: pts('typical') }], { w: w('hours'), h: 230, label: 'Average travel time and typical time in minutes by time of day' }));
      // One subpath: its cells hold no sums, so they come from its stored readings.
      const mine = on[0] && (D.series.get(on[0].id) || []), inBin = x => { const m = +x.hhmm.slice(0, 2) * 60 + +x.hhmm.slice(-2), j = src.indexOf(topOf(src)); return bins[j] && (r.meta.exact ? m : Math.floor(m / 60) * 60) === bins[j].tod; };
      const hour = rowOf(src, x => `${on[0] ? `${X.label(on[0])} at ` : ''}${full(src.indexOf(x))}`, 'the time of day', on[0] ? () => X.sumsOf(mine.filter(inBin)) : null);
      set(g('data-table', 'hours'), table([['Time'], ['Readings', 1, COL.n], ['Travel time', 1, COL.travel, hour], ['Typical', 1, COL.typical, hour], ['Delay', 1, COL.delay, hour], ['Delay %', 1, COL.pct, hour], ['Speed', 1, COL.speed, hour]], bins.map((b, j) => ({ cells: src[j] && src[j].n ? [full(j), n0(src[j].n), F.min(src[j].travel), F.min(src[j].typical), F.dmin(src[j].delay), F.dpct(src[j].delayPct), F.kmh(src[j].speed)] : [full(j), '0', null, null, null, null, null] }))));
    } else {
      const k = D.cmpBy;
      put('hours', CH.timeSeries(on.map(i => ({ name: X.label(i), color: D.color.get(i.id), plain: true, points: cells(i).map((c, j) => (c && c[k] != null ? { t: tOf(bins[j]), y: c[k] } : null)).filter(Boolean) })), { w: w('hours'), h: 230, yFmt: by[2], label: `${by[0]} by time of day for ${on.length} subpaths`, tips: bins.map((b, j) => ({ t: tOf(b), tip: [full(j), ...on.map(i => { const c = cells(i)[j]; return `${i.ref || i.id}: ${c ? `${by[1](c[k])} (${plural(c.n, 'reading')})` : 'no reading'}`; })] })) }));
      set(g('data-table', 'hours'), table([['Time'], ...on.map(i => [i.ref || i.id, 1])], bins.map((b, j) => ({ cells: [full(j), ...on.map(i => { const c = cells(i)[j]; return c ? by[1](c[k]) : null; })] }))));
    }
    const what = on.length === 1 ? el('div.db-card-sub', `Only ${X.label(on[0])}. Click it again to see all subpaths.`) : null;
    set(g('data-legend', 'hours'), what, el('div.tt-lg', legendFor(on), on.length > 1 ? bySeg() : null));
    set(g('data-note', 'hours'), on.length ? null : A.explain.chartNote(X.chartNote('hours', r)));
    // By day
    put('days', CH.columns(r.days.map(d => ({ label: SCH.toDMY(d.date).slice(0, 5), sub: DN[SCH.weekday(d.date)], value: d.delayPct, tip: [F.dpct(d.delayPct), `${DN[SCH.weekday(d.date)]} ${SCH.toDMY(d.date)}`, `${F.min(d.travel)}, typical ${F.min(d.typical)}`, plural(d.n, 'reading')] })), { w: w('days'), h: 220, sub: true, yFmt: v => `${+v.toFixed(1)}%`.replace('-', '−'), pick: true, label: 'Delay in percent of the typical time by day' }), { pickHint: 'Click to show only this day', onPick: x => oneDay(r.days[x.i].date) });
    // Subpaths by time of day
    const rows = D.more.has('heat') ? r.heat.rows : r.heat.rows.slice(0, ROWS);
    put('heat', CH.heat(rows.map(x => { const i = itemOf(x.id), l = X.label(i); return { label: l, on: D.on.includes(x.id), none: k => ['No reading', `${l}, ${full(k)}`], cells: x.cells.map((c, k) => (c ? { color: delayColor(c.delayPct), tip: [c.delayPct == null ? 'No typical time' : F.dpct(c.delayPct), `${l}, ${full(k)}`, `${F.min(c.travel)}, typical ${F.min(c.typical)}`, plural(c.n, 'reading')] } : null)), mean: { color: delayColor(i.delayPct), text: F.dpct(i.delayPct), tip: [F.dpct(i.delayPct), `${l}, whole selection`, plural(i.n, 'reading')] } }; }), { w: w('heat'), cols: bins.map(b => b.label), meanLabel: 'All', pick: true, label: 'Delay in percent of the typical time by subpath and time of day' }), { pickHint: 'Click to select this subpath', onPick: x => pick(rows[x.i].id) });
    // Over time
    const ser = on.map(i => D.series.get(i.id)), ready = on.length && ser.every(s => s && s.key === D.key), tm = s => CH.tOf(s.date, s.hhmm.replace(':', ''));
    if (on.length && !ready) { const s = body.querySelector('.db-chart[data-id="rounds"]') || g('data-table', 'rounds'); if (s) clear(s).append(el('div.faint.tt-nochart', 'Reading the readings of this subpath…')); }
    else {
      const src = on.length === 1 ? ser[0].map(s => ({ date: s.date, hhmm: s.hhmm, travel: s.travelMin, typical: s.typicalMin, delay: s.delayMin, delayPct: s.delayPct, n: s.travelMin == null ? 0 : 1, due: 1, why: TT.statusText(s.status) })) : r.slots;
      let keys, fig;
      if (on.length < 2) {
        const ok = src.filter(s => (on.length ? s.travel != null : s.whole)); keys = ok;
        fig = CH.timeSeries([{ name: 'Travel time', color: on[0] ? D.color.get(on[0].id) : SERIES[0], points: ok.map(s => ({ t: tm(s), y: s.travel, tip: [F.min(s.travel), `${SCH.toDMY(s.date)} ${s.hhmm}`, s.typical == null ? 'no typical time' : `typical ${F.min(s.typical)}, ${F.dpct(s.delayPct)}`, on.length ? null : `${n0(s.n)} of ${n0(s.due)} readings`] })) }, { name: 'Typical time', color: REF, dash: true, points: ok.filter(s => s.typical != null).map(s => ({ t: tm(s), y: s.typical })) }], { w: w('rounds'), h: 230, pick: true, label: 'Travel time and typical time in minutes per round' });
        const rnd = on.length ? rowOf(src, s => `${X.label(on[0])}, ${SCH.toDMY(s.date)} ${s.hhmm}`, 'the reading', s => X.sumsOf(ser[0].filter(x => x.date === s.date && x.hhmm === s.hhmm))) : rowOf(src.filter(s => s.sums), s => `the round of ${SCH.toDMY(s.date)} ${s.hhmm}${src.length > 1 && s.delayPct != null ? ', the complete round with the largest delay' : ''}`, 'the round');
        set(g('data-table', 'rounds'), table([['Round'], ['Readings', 1, COL.n], ['Travel time', 1, COL.travel, rnd], ['Typical', 1, COL.typical, rnd], ['Delay', 1, COL.delay, rnd], ['Delay %', 1, COL.pct, rnd]], src.slice(-2000).reverse().map(s => ({ s, cells: [`${DN[SCH.weekday(s.date)]} ${SCH.toDMY(s.date)} ${s.hhmm}`, on.length ? (s.n ? '1' : s.why) : `${n0(s.n)} of ${n0(s.due)}`, F.min(s.travel), F.min(s.typical), F.dmin(s.delay), F.dpct(s.delayPct)] })), { onRow: x => oneRound(x.s), hint: 'Show the readings of this round' }));
      } else {
        const f = by[3], maps = ser.map(l => new Map(l.filter(s => s[f] != null).map(s => [s.t, s]))), ts = [...new Set(maps.flatMap(m => [...m.keys()]))].sort((a, b) => a - b); keys = ts.map(t => maps.map(m => m.get(t)).find(Boolean));
        fig = CH.timeSeries(on.map((i, k) => ({ name: X.label(i), color: D.color.get(i.id), plain: true, points: [...maps[k].values()].map(s => ({ t: tm(s), y: s[f] })) })), { w: w('rounds'), h: 230, yFmt: by[2], pick: true, label: `${by[0]} per round for ${on.length} subpaths`, tips: keys.map((s, j) => ({ t: tm(s), tip: [`${SCH.toDMY(s.date)} ${s.hhmm}`, ...on.map((i, k) => { const x = maps[k].get(ts[j]); return `${i.ref || i.id}: ${x ? by[1](x[f]) : 'no reading'}`; })] })) });
        set(g('data-table', 'rounds'), table([['Round'], ...on.map(i => [i.ref || i.id, 1])], keys.map((s, j) => ({ s, cells: [`${SCH.toDMY(s.date)} ${s.hhmm}`, ...maps.map(m => { const x = m.get(ts[j]); return x ? by[1](x[f]) : null; })] })).slice(-2000).reverse(), { onRow: x => oneRound(x.s), hint: 'Show the readings of this round' }));
      }
      put('rounds', fig, { pickHint: 'Click for the readings of this round', onPick: x => oneRound(keys[x.i]) });
    }
    set(g('data-legend', 'rounds'), on.length === 1 ? el('div.db-card-sub', `Only ${X.label(on[0])}`) : null, el('div.tt-lg', legendFor(on), on.length > 1 ? bySeg() : null));
    set(g('data-note', 'rounds'), on.length ? null : A.explain.chartNote(X.chartNote('rounds', r)));
  }
  const oneRound = s => { if (!s) return; Object.assign(D.rec, { at: { date: s.date, hhmm: s.hhmm }, offset: 0 }); fillRecords(true); };

  // ---------------- table of subpaths ----------------
  const COLS = [
    ['Subpath', i => X.label(i).toLowerCase(), i => X.label(i)], ['Route', i => i.route, i => i.route || '–'], ['Length', i => i.distM, i => F.km(i.distM), 'tt.distance'], ['Readings', i => i.n, i => `${n0(i.n)} of ${n0(i.expected)}`, 'tt.coverage'], ['Travel time', i => i.travel, i => F.min(i.travel), 'tt.travelTime'], ['Typical', i => i.typical, i => F.min(i.typical), 'tt.typical'],
    ['Delay', i => i.delay, i => F.dmin(i.delay), 'tt.delay'], ['Delay %', i => i.delayPct, i => el('span.tt-dl', el('i', { style: { background: delayColor(i.delayPct) } }), F.dpct(i.delayPct)), 'tt.delayPct'], ['Speed', i => i.speed, i => F.kmh(i.speed), 'tt.speed'], ['Congested', i => i.congShare, i => F.share(i.congShare), 'tt.congShare'],
    ['Slow readings', i => i.slowShare, i => (i.enough ? F.share(i.slowShare) : 'too few'), 'tt.slowShare'], ['95th percentile', i => i.p95, i => F.min(i.p95), 'tt.p95'], ['Index (est.)', i => i.tti, i => F.x(i.tti), 'tt.tti'],
  ];
  const DELTA = ['A to B', i => { const c = D.r.compare.items.find(x => x.id === i.id); return c ? c.diff.travelPct : null; }, i => F.dpct(DELTA[1](i)), 'tt.compare'];
  const tableCard = r => card('table', 'Subpaths', 'tt.ranking', `${plural(r.items.length, 'subpath')}. Click a heading to sort, a row for its details, and tick up to four to compare them.`, { wide: true, badge: false, body: [el('div#ttTable')] });
  function drawTable() {
    const box = $('#ttTable'), r = D.r; if (!box || !r) return;
    // A column is written out for the subpath in the first row; its readings are read when the calculation opens.
    const first = () => (l.length ? { r, item: l[0], named: true, load: async x => { x.series = await argus.travelTimes.series(pid(), l[0].id, apiQ()); } } : { r });
    const cols = r.compare && r.compare.pairs ? COLS.concat([DELTA]) : COLS, [k, dir] = D.sort, get = (cols[k] || cols[7])[1], act = document.activeElement, back = act && box.contains(act) ? (act.dataset.sel ? `[data-sel="${act.dataset.sel}"]` : act.dataset.col ? `[data-col="${act.dataset.col}"]` : null) : null, st = box.querySelector('.db-tbl'), y = st ? [st.scrollTop, st.scrollLeft] : [0, 0];
    const l = r.items.slice().sort((a, b) => { const x = get(a), z = get(b); return (x == null) - (z == null) || (x < z ? -1 : x > z ? 1 : 0) * dir; }), shown = D.more.has('table') ? l : l.slice(0, ROWS);
    clear(box).append(el('div.db-tbl.tt-tbl', el('table', el('thead', el('tr', el('th', { title: 'Compare' }, ''), cols.map((c, j) => el('th' + (j > 1 ? '.n' : ''), { 'aria-sort': j === k ? (dir > 0 ? 'ascending' : 'descending') : null }, el('span.ex-labeled', el('button.tt-sort', { type: 'button', 'data-col': String(j), onclick: () => { D.sort = [j, j === k ? -dir : j < 2 ? 1 : -1]; drawTable(); } }, c[0], j === k ? (dir > 0 ? ' ▲' : ' ▼') : ''), c[3] ? info(c[3], c === DELTA ? null : first) : null))))),
      el('tbody', shown.map(i => el('tr.click' + (D.on.includes(i.id) ? '.on' : ''), { 'data-row': i.id, onclick: e => { if (!e.target.closest('input')) pick(i.id, e.ctrlKey || e.metaKey || e.shiftKey); } }, el('td', el('input', { type: 'checkbox', 'data-sel': i.id, checked: D.on.includes(i.id), 'aria-label': `Compare ${X.label(i)}`, onchange: () => pick(i.id, true), style: D.color.has(i.id) ? { accentColor: D.color.get(i.id) } : null })), cols.map((c, j) => el('td' + (j > 1 ? '.n' : ''), c[2](i)))))))), l.length > ROWS ? el('button.btn.sm.ghost', { type: 'button', onclick: () => { if (D.more.has('table')) D.more.delete('table'); else D.more.add('table'); drawTable(); } }, D.more.has('table') ? `Show the first ${ROWS}` : `Show all ${n0(l.length)} subpaths`) : '');
    const t = box.querySelector('.db-tbl'); t.scrollTop = y[0]; t.scrollLeft = y[1]; if (back) { const b = box.querySelector(back); if (b) b.focus({ preventScroll: true }); }
  }

  // ---------------- data quality, records ----------------
  function quality(r) {
    const t = r.totals, k = r.quality, s = r.meta.sources, row = (a, b, warn, id, c) => el('div.db-q' + (warn ? '.warn' : ''), el('span.ex-labeled', el('span', a), id ? info(id, c) : null), el('b', b)), miss = t.expected - t.n - t.failed, src = [s.mapbox ? `${n0(s.mapbox)} collected by Argus` : null, s.linktt ? `${n0(s.linktt)} imported` : null, s.simulated ? `${n0(s.simulated)} simulated` : null].filter(Boolean).join(', ');
    const why = [...k.failedWhy.map(([w, n]) => `${TT.statusText(w)}: ${plural(n, 'reading')}`), ...k.missedWhy.map(([w, n]) => `${w}: ${plural(n, 'round')}`)];
    return card('quality', 'Data quality', 'tt.coverage', null, { wide: true, badge: false, body: [el('div.db-qs', row('Coverage', `${F.share(t.coverage)}, ${n0(t.n)} of ${n0(t.expected)}`, t.coverage < 0.8), row('Failed readings', n0(t.failed), t.failed > 0, 'cap.failed'), row('Missed or skipped', plural(miss, 'reading'), miss > 0, 'cap.missed'), row('Source', src), row('Latest reading', D.stats.lastOk ? at(D.stats.lastOk) : '–'),
      row('Without typical time', n0(t.n - t.nTyp), t.n > t.nTyp, 'tt.typical'), row('Possibly without live traffic', n0(k.noTraffic), k.noTraffic > 0, 'tt.reading'), row('Without congestion level', n0(k.noLevels), false, 'tt.congShare'), row('Another route in some readings', plural(k.severalRoutes.length, 'subpath'), k.severalRoutes.length > 0, 'tt.mainRoute', () => ({ r, item: itemOf(k.severalRoutes[0]) || r.items[0] })), row('Definition changed meanwhile', plural(k.changedDefs.length, 'subpath'), k.changedDefs.length > 0), row('Repeated readings left out', n0(r.meta.duplicates)), row('Unreadable lines', n0(r.meta.bad), r.meta.bad > 0)),
      why.length ? el('div.faint.db-src', el('b', 'Reasons: '), why.join(' · ')) : null].filter(Boolean) });
  }
  function records() { return card('records', 'Records', 'tt.records', 'The single readings behind all figures, newest first. Click one to see everything that is stored.', { wide: true, body: [el('div#ttRec')] }); }
  async function fillRecords(show) {
    const box = $('#ttRec'); if (!box) return;
    if (show) box.closest('.db-card').scrollIntoView({ block: 'start' });
    const R = D.rec, my = (R.seq = (R.seq || 0) + 1), id = pid(), x = Object.assign(apiQ(), R.id ? { ids: [R.id] } : {}, R.at ? { dateFrom: R.at.date, dateTo: R.at.date, from: R.at.hhmm, to: R.at.hhmm } : {});
    let d; try { d = await argus.travelTimes.records(id, x, { show: R.show, offset: R.offset, limit: PAGE }); } catch (e) { clear(box).append(el('div.notice.err', icon('warn', 's16'), el('div', e.message))); return; }
    if (D.rec !== R || my !== R.seq || !box.isConnected) return;
    // The columns are written out for the first valid reading of the page.
    const first = () => ({ r: D.r, rec: d.rows.find(y => y.o.status === 'OK') || d.rows[0] });
    const go = p => { Object.assign(R, p); fillRecords(); }, one = R.id && (itemOf(R.id) || D.options.find(o => o.id === R.id)), chip = (t, p) => el('button.chip.on', { type: 'button', title: 'Remove this filter', onclick: () => go(Object.assign({ offset: 0 }, p)) }, t, ' ×');
    clear(box).append(el('div.row.tt-rb', el('div.seg.sm', [['all', `All (${n0(d.all)})`], ['failed', 'Failed only']].map(([k, l]) => el('button' + (R.show === k ? '.on' : ''), { type: 'button', 'data-show': k, onclick: () => go({ show: k, offset: 0 }) }, l))), one ? chip(X.label(one), { id: null }) : null, R.at ? chip(`${SCH.toDMY(R.at.date)} ${R.at.hhmm}`, { at: null }) : null, el('div.spacer'),
      d.total > PAGE ? [el('button.btn.sm', { type: 'button', disabled: !R.offset, onclick: () => go({ offset: Math.max(0, R.offset - PAGE) }) }, 'Newer'), el('span.faint', `${n0(R.offset + 1)}–${n0(Math.min(d.total, R.offset + PAGE))} of ${n0(d.total)}`), el('button.btn.sm', { type: 'button', disabled: R.offset + PAGE >= d.total, onclick: () => go({ offset: R.offset + PAGE }) }, 'Older')] : null),
      d.rows.length ? table([['Scheduled'], ['Subpath'], ['Result', 0, COL.n, first], ['Travel time', 1, COL.n, first], ['Typical', 1, COL.n, first], ['Delay', 1, COL.n, first], ['Distance', 1, COL.n, first], ['Speed', 1, COL.n, first], ['Source']], d.rows.map(y => ({ y, cells: [at(y.o.slot), X.label(y.def), y.o.status === 'OK' ? 'OK' : el('span.tt-bad', { title: y.o.status }, TT.statusText(y.o.status)), F.min(y.d.travelMin), F.min(y.d.typicalMin), y.d.delayMin == null ? '–' : `${F.dmin(y.d.delayMin)} (${F.dpct(y.d.delayPct)})`, F.km(y.d.distM), F.kmh(y.d.speedKmh), SRC[y.o.src] || y.o.src] })), { onRow: z => record(z.y), hint: 'Show the stored record' }) : el('div.faint', R.show === 'failed' ? 'No failed reading in this selection.' : 'No reading in this selection.'));
  }
  const SRC = { mapbox: 'Argus', linktt: 'Import', simulated: 'Simulated' };
  // The words and the stored status, which exports contain.
  const result = s => { const w = TT.statusText(s); return s === 'OK' ? s : w.includes(s) ? w : `${w} (${s})`; };
  function record(x) {
    const o = x.o, d = x.d, t = v => (v == null ? '–' : `${at(v)}:${String(Math.floor(v / 1000) % 60).padStart(2, '0')}`), g = (h, id, rows) => el('div.tt-sec', el('h4', el('span.ex-labeled', el('span', h), id ? info('tt.reading', () => ({ r: D.r, rec: x })) : null), id ? badge(id) : null), rows.map(([k, v, i]) => el('div', el('span', k, i ? info(i, () => ({ r: D.r, item: itemOf(o.id) })) : null), el('b', v == null || v === '' ? '–' : v)))), c = o.cong;
    A.modal({ title: X.label(x.def), sub: `Reading of ${at(o.slot)}`, cls: 'tt-recm', body: el('div.tt-recb.selectable',
      g('Returned by Mapbox', 'tt.reading', [['Travel time (duration)', o.dur == null ? null : `${o.dur} s`], ['Typical time (duration_typical)', o.typ == null ? 'not returned' : `${o.typ} s`], ['Length (distance)', o.dist == null ? null : `${o.dist} m`], ...(c ? [['Congestion along the route', ['low', 'moderate', 'heavy', 'severe', 'unknown'].filter(k => c.m[k] > 0).map(k => `${k} ${F.km(c.m[k])}`).join(', ')]] : [['Congestion along the route', 'not returned']]), ['Moved to the road (start, end)', o.snapS == null ? null : `${o.snapS} m, ${o.snapE} m`]]),
      g('Calculated by Argus', 'tt.delay', [['Travel time', F.min(d.travelMin)], ['Typical time', F.min(d.typicalMin)], ['Delay', d.delayMin == null ? '–' : `${F.dmin(d.delayMin)} (${F.dpct(d.delayPct)})`], ['Speed', F.kmh(d.speedKmh)], ['Length check', d.deviationPct == null ? TT.CHECK_LABEL[d.check] : `${F.dpct(d.deviationPct)}: ${TT.CHECK_LABEL[d.check]}`, 'tt.deviation'],
        ...(d.noLive ? [['Live traffic', `possibly missing: ${d.typicalMin == null ? 'Mapbox gave no typical time' : 'the travel time equals the typical one'}`]] : [])]),
      g('Collection', null, [['Result', result(o.status)], ['Scheduled', t(o.slot)], ['Request sent', t(o.req)], ['Answer received', t(o.res)], ['Tries', o.tries], ['Capture or import', o.job || o.imp], ['Source', { mapbox: 'collected by Argus', linktt: 'imported from the collector script', simulated: 'test server, not real traffic' }[o.src]], ['Subpath', o.id], ['Stored in', x.file]]),
      el('details', el('summary', 'Stored line'), el('pre', JSON.stringify(o, null, 1)))) });
  }
  function about() {
    const l = (id, t) => el('div', badge(id), el('span', t));
    return card('about', 'About these figures', null, null, { wide: true, body: [el('div.db-types.tt-types', l('tt.reading', 'Travel time, typical time, distance and congestion level as Mapbox returned them.'), l('tt.travelTime', 'Calculated by Argus from these values: averages, delay, speed, shares and percentiles.'), l('tt.tti', 'Low-traffic reference time and the two indices based on it. Mapbox returns no free-flow time.')),
      el('div.faint.db-src', `Times are in the time zone of the project (${SCH.tzName(tz())}). Travel times: Mapbox Directions API, profile driving-traffic. `, el('a', { href: '#', onclick: e => { e.preventDefault(); A.openManual('Analytical metrics'); } }, 'Definitions and formulas in the manual'))] });
  }

  // ================================================================= compare, settings, import, export
  function compareMenu(anchor) {
    const x = q(), a = x.dateFrom || D.stats.dateFrom, b = x.dateTo || D.stats.dateTo, n = Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1, set = (f, t) => { D.cmpQ = { dateFrom: f, dateTo: t }; D.load(); }, add = SCH.addDays;
    const it = (label, f, t) => ({ label, sub: X.dates({ dateFrom: f, dateTo: t }), icon: 'calendar', onClick: () => set(f, t) });
    A.menu(anchor, [it(`Previous ${n === 1 ? 'day' : `${n} days`}`, add(a, -n), add(a, -1)), it('Same days one week earlier', add(a, -7), add(b, -7)), { label: 'Choose days…', sub: 'Any period; times, weekdays and subpaths stay the same', icon: 'calendar', onClick: chooseDays }, ...(D.cmpQ ? ['-', { label: 'Stop comparing', icon: 'close', onClick: () => { D.cmpQ = null; D.load(); } }] : [])]);
  }
  function chooseDays() {
    const c = D.cmpQ || D.stats, a = el('input.input', { type: 'date', value: c.dateFrom }), b = el('input.input', { type: 'date', value: c.dateTo });
    const m = A.modal({ title: 'Compare with another period', sub: 'Same times, weekdays and subpaths as the selection, on these days', cls: 'db-cmpm', body: el('div.db-cmpm-b', el('div.grid2', el('div.field', el('label', 'First day'), a), el('div.field', el('label', 'Last day'), b)), el('div.faint', `Readings exist from ${X.dates(D.stats)}.`)),
      footer: [el('div.spacer'), el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', { onclick: () => { if (!a.value || !b.value) { toast('Choose the first and last day.', 'err'); return; } const [f, t] = [a.value, b.value].sort(); m.close(); D.cmpQ = { dateFrom: f, dateTo: t }; D.load(); } }, 'Compare')] });
  }
  function openSettings() {
    if (!D.stats) return;
    const s = Object.assign({}, D.stats.settings), errs = el('div'), I = [
      ['slowPct', 'Slow from', 'param.slowPct', 1, 500, '% over typical'], ['consistentPct', 'Consistently slow from', 'param.consistentPct', 1, 100, '% of the readings'], ['minReadings', 'Readings needed for a judgement', 'param.minReadings', 1, 100000, 'readings'], ['refHours', 'Low-traffic hours', 'param.refHours'], ['refMin', 'Readings needed for the reference', 'param.refMin', 1, 1000, 'readings'], ['p95Min', 'Readings needed for the 95th percentile', 'param.p95Min', 5, 100000, 'readings']];
    const row = ([k, label, id, lo, hi, unit]) => el('div.lv-set', el('div', el('div.lv-set-l.ex-labeled', el('span', label), info(id)), el('div.faint', M.get(id).simple)), k === 'refHours' ? el('div.row', ['refFrom', 'refTo'].map((x, j) => el('input.input.lv-time', { type: 'time', 'data-k': x, 'aria-label': j ? 'To' : 'From', value: s[x], onchange: e => { s[x] = e.target.value; } }))) : el('div.row', el('input.input', { type: 'number', 'data-k': k, min: lo, max: hi, step: 1, 'aria-label': label, value: s[k], style: { width: '90px' }, oninput: e => { s[k] = e.target.value; } }), el('span.faint', unit)));
    const done = async patch => { D.ver++; await argus.travelTimes.settings(pid(), patch); m.close(); await D.load(true); toast(patch ? 'Limits saved' : 'Limits reset to the defaults'); };
    const m = A.modal({ title: 'Analysis settings', sub: 'Limits used for the travel times of this project', cls: 'lv-setm', body: el('div.lv-settings', I.map(row), errs), footer: [el('button.btn', { type: 'button', onclick: e => A.busy(e.currentTarget, () => done(null)) }, 'Reset to defaults'), el('div.spacer'), el('button.btn', { type: 'button', onclick: () => m.close() }, 'Cancel'),
      el('button.btn.primary', { type: 'button', onclick: e => { const bad = I.filter(i => i[3] && !(Number.isInteger(+s[i[0]]) && s[i[0]] !== '' && +s[i[0]] >= i[3] && +s[i[0]] <= i[4])).map(i => `${i[1]}: a whole number from ${n0(i[3])} to ${n0(i[4])}`); if (!s.refFrom || !s.refTo || s.refFrom === s.refTo) bad.push('Low-traffic hours: two different times'); clear(errs); if (bad.length) { errs.append(el('div.notice.err', icon('warn', 's16'), el('div', bad.join('. ') + '.'))); return; } A.busy(e.currentTarget, () => done(s)); } }, 'Save')] });
  }
  async function importFiles(btn) {
    const id = pid(); let rep = null;
    await A.busy(btn, async () => { rep = await argus.travelTimes.pick(id); });
    if (!rep) return;
    const line = (k, v) => el('div', el('span', k), el('b', v));
    const m = A.modal({ title: 'Import collector results', sub: 'LinkTT files written by the Mapbox collector script', cls: 'tt-impm', body: el('div.tt-imp',
      el('div.tt-sec', line('New readings', n0(rep.added)), line('Rounds', n0(rep.rounds)), line('Days', rep.dateFrom ? X.dates(rep) : '–'), line('Already in this project', n0(rep.duplicates)), line('Failed readings', n0(rep.failedReadings)), line('Subpaths added to the project', rep.newSubpaths.length ? `${n0(rep.newSubpaths.length)}: ${rep.newSubpaths.slice(0, 8).join(', ')}${rep.newSubpaths.length > 8 ? '…' : ''}` : 'none')),
      table([['File'], ['Rows', 1], ['New', 1], ['Already stored', 1], ['Route lines', 1]], rep.files.map(f => ({ cells: [f.name, n0(f.rows), n0(f.added), n0(f.duplicates), n0(f.routes)] }))),
      rep.errors.length ? el('div.notice.err', icon('warn', 's16'), el('div', el('b', `${plural(rep.errors.length, 'problem')}: `), rep.errors.slice(0, 8).map(e => el('div', `${e.file}${e.line ? `, line ${e.line}` : ''}: ${e.message}`)), rep.errors.length > 8 ? el('div', `… and ${n0(rep.errors.length - 8)} more`) : null)) : null,
      el('div.faint', 'Times in the files are read as India Standard Time, as the script writes them. Values are stored as they are; route lines come from the GeoJSON file beside each CSV.')),
    footer: [el('div.spacer'), el('button.btn', { type: 'button', onclick: () => m.close() }, 'Cancel'), el('button#ttImpGo.btn.primary', { type: 'button', disabled: !rep.added, onclick: e => A.busy(e.currentTarget, async () => { const x = await argus.travelTimes.importFiles(id, rep.token); m.close(); toast(`${plural(x.added, 'reading')} imported.`); }) }, rep.added ? `Import ${plural(rep.added, 'reading')}` : 'Nothing new to import')] });
  }
  // [kind, name, what it holds, icon]: the section of the Export button and the export window offer the same files.
  A.TT_EXPORTS = [
    ['package', 'Everything (ZIP)', 'Readings, results, route lines, and a description of every column', 'file'],
    ['readings-csv', 'Every reading (CSV)', 'One row per reading with the values of Mapbox and the calculated ones', 'table'], ['summary-csv', 'Results per subpath (CSV)', 'The figures of the Travel times screen with their inputs', 'table'],
    ['routes-geojson', 'Routes with results (GeoJSON)', 'For QGIS and other GIS programs', 'road'],
    ['collector-csv', 'Collector format, one table (CSV)', 'The columns of LinkTT_combined.csv', 'table'], ['collector-zip', 'Collector format, one file per round (ZIP)', 'CSV and GeoJSON per round, as the script writes them', 'file'],
  ];
  // Writes one of these files; resolves to { target }, or null when no place was chosen.
  A.exportTravelTimes = async function (kind, q) {
    const r = await argus.travelTimes.export(pid(), kind, q);
    if (r) toast(`Saved: ${r.target}`, 'ok', { actions: [{ label: 'Show in folder', onClick: () => argus.showItem(r.target) }] });
    return r;
  };
  A.exports.section({ place: 100, icon: 'clock', title: 'Travel times', view: 'traveltimes', items: exportItems });
  async function exportItems(anchor) {
    if (!(await argus.travelTimes.stats(pid())).readings) return [{ label: 'This project has no travel times yet', sub: 'Start Capture collects them from Mapbox', disabled: true }];
    const it = ([kind, label, sub, ic]) => ({ label, sub, icon: ic, onClick: () => A.busy(anchor, () => A.exportTravelTimes(kind, apiQ()), 'Writing…') }), l = A.TT_EXPORTS.map(it);
    return [l[0], '-', ...l.slice(1, 4), '-', ...l.slice(4)];
  }

  // ================================================================= card on the Dashboard
  // The travel times of the dashboard's days, times and weekdays; nothing while the project has no readings.
  A.travelTimesCard = async function (host, d) {
    const id = pid(), st = await argus.travelTimes.stats(id); if (!st.readings || pid() !== id || !host.isConnected) return false;
    const hm = v => (v ? `${v.slice(0, 2)}:${v.slice(2, 4)}` : null), x = { dateFrom: d.dateFrom, dateTo: d.dateTo, from: hm(d.from), to: hm(d.to), dows: d.dows, routes: [], ids: [] }, r = await argus.travelTimes.analyse(id, x, null); if (pid() !== id || !host.isConnected) return false;
    const open = () => A.openTravelTimes({ q: { dateFrom: x.dateFrom, dateTo: x.dateTo, win: x.from ? 'custom' : 0, from: x.from, to: x.to, dows: x.dows } }), c = () => ({ r }), t = r.totals;
    const box = el('section.db-card.wide', { 'data-card': 'traveltimes' }, el('div.db-card-h', el('h3', 'Travel times'), el('div.spacer'), el('button.btn.sm', { type: 'button', id: 'dbTT', onclick: open }, 'Open Travel times')), el('div.db-card-sub', `Mapbox readings of ${plural(t.subpaths, 'subpath')} for the days, times and weekdays above; road classes do not apply`));
    if (!t.n) box.append(el('div.faint', 'No valid travel-time reading in this selection.'));
    else {
      if (r.meta.sources.simulated) box.append(el('div.notice.err', icon('warn', 's16'), el('div', 'These readings come from a test server and are not real traffic.')));
      box.append(el('div.tt-mini', X.KPIS.filter(k => ['travel', 'delay', 'delayPct', 'speed', 'consistent', 'coverage'].includes(k.key)).map(k => el('div', { 'data-kpi': k.key }, el('span.ex-labeled', el('span', k.label), info(k.id, c)), el('b', k.v(t)), el('span.faint', k.sub(t))))));
      // The card has no chart, so it gives the findings of the selection instead of a note about one.
      const said = X.summary(r).filter(f => f.kind === 'when' || f.kind === 'where').slice(0, 2).map(f => f.text).join(' ');
      if (said) box.append(el('div.chart-note', icon('info', 's14'), el('span', el('b', 'What the readings show: '), said)));
    }
    clear(host).append(box);
    return r.meta.rounds > 0;
  };
})();
