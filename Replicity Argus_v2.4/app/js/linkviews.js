'use strict';
/* Wards and Links views.
   Wards: choropleth, ranking, ward detail (hourly / weekday / daily profiles, road classes, land use, recurring and
   top links, junction hotspots), compare, exports. Links: link map and table, inspector (attributes, matching
   confidence, metrics, per-snapshot series), manual corrections with audit trail, compare, exports.
   Data: argus.links.analyse (analytics worker); every figure comes from observed map colours. */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S;
  const WINDOWS = [['All day', null, null], ['Morning peak', '0800', '1100'], ['Midday', '1100', '1600'], ['Evening peak', '1700', '2100']];
  const CLASSES = ['Arterial (highway)', 'Arterial', 'Sub-arterial', 'Collector', 'Local'];
  const SHORT = { 'Arterial (highway)': 'Highway', Arterial: 'Arterial', 'Sub-arterial': 'Sub-arterial', Collector: 'Collector', Local: 'Local' };
  const DOWS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
  const DOWN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const PAL = ['#257DE0', '#E5483B', '#00B894', '#7B5EA7', '#E8952B', '#12263A'];
  const num = (v, d = 1) => (v == null ? '–' : (+v).toFixed(d));
  const hh = h => (h == null ? '–' : `${String(h).padStart(2, '0')}:00`);
  const pctN = v => (v == null ? '–' : `${(v * 100).toFixed(1)}%`);
  const pct0 = v => (v == null ? '–' : `${Math.round(v * 100)}%`);
  const linkName = r => r.name || r.ref || `Unnamed ${String(r.functional || 'road').toLowerCase()} road`;

  // ---------------- shared query and data ----------------
  const st = { q: null, key: null, data: null, loading: null, ver: 0, geom: null, geomKey: null, prep: null, autoPrep: new Set() };
  const blankQ = () => ({ dateFrom: null, dateTo: null, win: 0, from: null, to: null, dows: [], classes: [] });
  function q() {
    if (!S.project) return blankQ();
    if (!st.q || st.q._pid !== S.project.id) {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem('argus.lq.' + S.project.id) || 'null'); } catch { saved = null; }
      st.q = Object.assign(blankQ(), saved || {}, { _pid: S.project.id });
    }
    return st.q;
  }
  function saveQ() { const x = Object.assign({}, st.q); delete x._pid; try { localStorage.setItem('argus.lq.' + S.project.id, JSON.stringify(x)); } catch { /* ignore */ } }
  function apiQ() {
    const x = q();
    const w = x.win === 'custom' ? [null, x.from, x.to] : WINDOWS[x.win] || WINDOWS[0];
    return { dateFrom: x.dateFrom || null, dateTo: x.dateTo || null, from: w[1] || null, to: w[2] || null, dows: x.dows, classes: x.classes };
  }
  function describeQ() {
    const x = q(), a = apiQ();
    const parts = [x.dateFrom || x.dateTo ? `${x.dateFrom ? fmt.dmy(x.dateFrom) : 'start'} – ${x.dateTo ? fmt.dmy(x.dateTo) : 'end'}` : 'all days'];
    parts.push(a.from || a.to ? `${fmt.hhmm(a.from || '0000')}–${fmt.hhmm(a.to || '2359')}` : 'all day');
    if (x.dows.length) parts.push(x.dows.map(d => DOWN[d]).join(' '));
    if (x.classes.length) parts.push(x.classes.map(c => SHORT[c]).join(', '));
    return parts.join(' · ');
  }
  async function getData(force) {
    if (!S.project) return null;
    const key = S.project.id + '|' + st.ver + '|' + JSON.stringify(apiQ());
    if (!force && st.key === key && st.data) return st.data;
    if (!force && st.key === key && st.loading) return st.loading;
    st.key = key; st.data = null;
    const p = argus.links.analyse(S.project.id, apiQ()).then(d => { if (st.key === key) { st.data = d; st.loading = null; } return d; }, e => { if (st.key === key) st.loading = null; throw e; });
    st.loading = p;
    return p;
  }
  async function getGeom() {
    if (!S.project) return null;
    const key = S.project.id + '|' + st.ver;
    if (st.geomKey === key && st.geom) return st.geom;
    const g = await argus.links.geometry(S.project.id);
    st.geomKey = key;
    st.geom = g ? { list: g.links, byId: new Map(g.links.map(l => [l.id, l])) } : null;
    return st.geom;
  }
  function invalidate() { st.ver++; st.data = null; st.loading = null; }
  // The Dashboard shares this query (filter bar) and refreshes with the Wards and Links screens.
  function refreshVisible() { if (S.view === 'wards') W.load(); else if (S.view === 'links') K.load(); else if (S.view === 'dashboard' && A.dash) A.dash.load(); }
  A.bus.on('frames', () => { invalidate(); refreshVisible(); });
  A.bus.on('wards', () => { invalidate(); refreshVisible(); });
  A.bus.on('contextReady', () => { invalidate(); st.geom = null; refreshVisible(); });
  A.bus.on('project', () => { invalidate(); st.q = null; st.geom = null; st.prep = null; W.sel = null; W.cmp.clear(); K.sel = null; K.cmp.clear(); W.fitFor = K.fitFor = null; refreshVisible(); });
  argus.on.linksPrepare(u => {
    if (!S.project || u.projectId !== S.project.id) return;
    st.prep = u.state === 'running' ? u : null;
    renderPrep();
    if (u.state !== 'running') {
      invalidate(); refreshVisible();
      if (u.state === 'done' && u.total) toast(`${u.total} snapshot${u.total === 1 ? '' : 's'} prepared for ward and link analysis.`);
      if (u.state === 'failed') toast(u.error || 'Preparing snapshots failed', 'err');
    }
  });

  // Banner: snapshots without (or with outdated) observation files. Preparing runs by itself once per project.
  function renderPrep() {
    for (const box of document.querySelectorAll('.lv-prep')) {
      clear(box);
      const d = st.data;
      if (st.prep) {
        const t = st.prep.total || 0, n = st.prep.done || 0;
        box.append(el('div.notice', el('span.spin'), el('div', { style: { flex: 1 } },
          el('div', `Preparing snapshots for ward and link analysis… ${n} / ${t || '…'}`),
          el('div.lv-bar', el('i', { style: { width: (t ? Math.round(100 * n / t) : 0) + '%' } }))),
        el('button.btn.sm', { onclick: () => argus.links.cancelPrepare(S.project.id) }, 'Cancel')));
        continue;
      }
      const miss = d && d.totals ? d.totals.missingObs + d.totals.staleObs : 0;
      if (miss > 0) {
        box.append(el('div.notice', icon('info', 's16'), el('div', { style: { flex: 1 } },
          `${miss} snapshot${miss === 1 ? ' is' : 's are'} not prepared for ward and link analysis yet (taken before this version, or matched to an older road network). They are left out until prepared.`),
        el('button.btn.sm', { onclick: () => startPrep() }, 'Prepare now')));
      }
    }
  }
  async function startPrep() {
    try { const s = await argus.links.prepare(S.project.id); st.prep = Object.assign({ projectId: S.project.id, state: 'running' }, s); renderPrep(); } catch (e) { toast(e.message, 'err'); }
  }
  function maybeAutoPrep(d) {
    if (!d || !d.totals || st.prep || (d.prepare && d.prepare.running)) return;
    if (d.totals.missingObs + d.totals.staleObs > 0 && !st.autoPrep.has(S.project.id)) { st.autoPrep.add(S.project.id); startPrep(); }
  }

  // ---------------- filter bar ----------------
  function filterBar(onChange) {
    const x = q();
    const days = S.days || [];
    const box = el('div.filters.lv-filters');
    const ch = () => { saveQ(); onChange(); };
    const dIn = k => el('input.input.lv-date', { type: 'date', value: x[k] || '', min: days[0] || null, max: days[days.length - 1] || null, title: k === 'dateFrom' ? 'First day' : 'Last day', onchange: e => { x[k] = e.target.value || null; ch(); } });
    box.append(el('span.fgrp', el('span.lab', 'Days'), dIn('dateFrom'), el('span.faint', '–'), dIn('dateTo'),
      x.dateFrom || x.dateTo ? el('button.btn.ghost.sm', { title: 'Every day', onclick: () => { x.dateFrom = x.dateTo = null; ch(); } }, 'All days') : null));
    const seg = el('div.seg', WINDOWS.map(([l, a, b], i) => el('button' + (x.win === i ? '.on' : ''), { title: a ? `${fmt.hhmm(a)}–${fmt.hhmm(b)}` : 'All snapshots', onclick: () => { x.win = i; ch(); } }, l)),
      el('button' + (x.win === 'custom' ? '.on' : ''), { title: 'Your own time window', onclick: () => { x.win = 'custom'; x.from = x.from || '0700'; x.to = x.to || '1000'; ch(); } }, 'Custom'));
    const tIn = k => el('input.input.lv-time', { type: 'time', value: fmt.hhmm(x[k]), onchange: e => { const v = e.target.value.replace(':', ''); if (/^\d{4}$/.test(v)) { x[k] = v; ch(); } } });
    box.append(el('span.fgrp', el('span.lab', 'Time'), seg, x.win === 'custom' ? [tIn('from'), el('span.faint', '–'), tIn('to')] : null));
    box.append(el('span.fgrp', el('span.lab', 'Weekdays'), el('div.chips', DOWS.map(([d, l]) => el('button.chip' + (x.dows.includes(d) ? '.on' : ''), { onclick: () => { x.dows = x.dows.includes(d) ? x.dows.filter(y => y !== d) : x.dows.concat(d); ch(); } }, l)))));
    box.append(el('span.fgrp', el('span.lab', 'Roads'), el('div.chips', CLASSES.map(c => el('button.chip' + (x.classes.includes(c) ? '.on' : ''), { title: c + ' roads only', onclick: () => { x.classes = x.classes.includes(c) ? x.classes.filter(y => y !== c) : x.classes.concat(c); ch(); } }, SHORT[c])))));
    return box;
  }

  // ---------------- analysis settings ----------------
  async function openSettings() {
    if (!S.project) return;
    let r;
    try { r = await argus.links.settings(S.project.id); } catch (e) { toast(e.message, 'err'); return; }
    const s = JSON.parse(JSON.stringify(r.settings)), D = r.defaults;
    const field = (label, help, get, set, o = {}) => {
      const inp = el('input.input', { type: 'number', min: o.min ?? 0, max: o.max ?? 100, step: o.step ?? 1, value: get(), style: { width: '90px' }, oninput: e => set(e.target.value) });
      return el('div.lv-set', el('div', el('div.lv-set-l', label), el('div.faint', help)), el('div.row', { style: { gap: '6px', alignItems: 'center' } }, inp, o.unit === '' ? null : el('span.faint', o.unit || '%')));
    };
    const pct = k => [() => Math.round(s[k] * 100), v => { s[k] = Math.min(1, Math.max(0, +v / 100)); }];
    const w = k => [() => s.weights[k], v => { s.weights[k] = Math.min(1, Math.max(0, +v)); }];
    const rwBox = el('div');
    const RW = { 'Arterial (highway)': 1.5, Arterial: 1.5, 'Sub-arterial': 1.25, Collector: 1, Local: 0.75 };
    const renderRw = () => {
      clear(rwBox);
      const cb = el('input', { type: 'checkbox', checked: !!s.roadWeights, onchange: e => { s.roadWeights = e.target.checked ? Object.assign({}, RW) : null; renderRw(); } });
      rwBox.append(el('label.lv-check', cb, el('span', 'Weight the ward index by road class (busier roads count more)')));
      if (s.roadWeights) rwBox.append(el('div.lv-rw', CLASSES.map(c => el('label', el('span', c), el('input.input', { type: 'number', min: 0, max: 5, step: 0.05, value: s.roadWeights[c] ?? 1, style: { width: '70px' }, oninput: e => { s.roadWeights[c] = Math.max(0, +e.target.value || 0); } })))));
    };
    renderRw();
    const body = el('div.lv-settings',
      el('div.sect-h', 'Links'),
      field('Valid link observation', 'Share of the link length (inside the study area) that must have traffic colour in a snapshot.', ...pct('linkMinCoverage')),
      field('Congested link observation', 'Share of the observed length that must be slow or worse.', ...pct('linkCongShare')),
      field('Minimum observations to rank', 'Links with fewer valid observations are listed but not ranked.', () => s.minValidObs, v => { s.minValidObs = Math.max(1, Math.round(+v || 1)); }, { min: 1, max: 1000, unit: 'snapshots' }),
      el('div.sect-h', 'Wards'),
      field('Valid ward snapshot', 'Share of the ward\'s analysed road length that must have traffic colour; other ward snapshots are left out (never counted as free flow).', ...pct('wardMinCoverage')),
      field('Congestion frequency threshold', 'A valid ward snapshot counts as congested when at least this share of the observed length is slow or worse.', ...pct('wardCongShare')),
      el('div.sect-h', 'Ward congestion index (WCI) weights'),
      el('div.faint', { style: { margin: '-4px 0 8px' } }, 'WCI = 100 × Σ weight × length / Σ length over the observed road length of valid ward snapshots (free flow weighs 0).'),
      field('Slow', '', ...w(2), { min: 0, max: 1, step: 0.05, unit: '' }), field('Heavy', '', ...w(3), { min: 0, max: 1, step: 0.05, unit: '' }), field('Severe / stopped', '', ...w(4), { min: 0, max: 1, step: 0.05, unit: '' }),
      rwBox,
      el('div.faint', { style: { marginTop: '10px' } }, `Defaults: valid link ${Math.round(D.linkMinCoverage * 100)}%, congested link ${Math.round(D.linkCongShare * 100)}%, valid ward snapshot ${Math.round(D.wardMinCoverage * 100)}%, frequency ${Math.round(D.wardCongShare * 100)}%, weights ${D.weights[2]} / ${D.weights[3]} / ${D.weights[4]}. Changes are recorded in the project log.`));
    const m = A.modal({
      title: 'Analysis settings', sub: 'Ward and link metrics of this project', body, cls: 'lv-setm',
      footer: [
        el('button.btn', { onclick: async () => { await argus.links.settings(S.project.id, 'defaults'); m.close(); invalidate(); refreshVisible(); toast('Analysis settings reset to the defaults'); } }, 'Reset to defaults'),
        el('div.spacer'),
        el('button.btn', { onclick: () => m.close() }, 'Cancel'),
        el('button.btn.primary', { onclick: async e => { await A.busy(e.currentTarget, () => argus.links.settings(S.project.id, s)); m.close(); invalidate(); refreshVisible(); toast('Analysis settings saved'); } }, 'Save'),
      ],
    });
  }

  // ---------------- exports ----------------
  function exportMenu(anchor, what) {
    const run = (kind, o) => A.busy(anchor, async () => { const r = await argus.links.export(S.project.id, kind, apiQ(), o); if (r) toast(`Saved ${r.target}`); });
    const items = what === 'wards' ? [
      { label: 'Ward ranking (CSV)', icon: 'table', onClick: () => run('wards-csv') },
      { label: 'Ward and link workbook (Excel)', icon: 'table', sub: 'Method and settings, ward ranking, hourly profile, links, corrections', onClick: () => run('wards-xlsx') },
      { label: 'Wards with metrics (GeoJSON)', icon: 'polygon', onClick: () => run('wards-geojson') },
      { label: 'Wards with metrics (KML)', icon: 'globe', sub: `Coloured by ${W.metricLabel()}`, onClick: () => run('wards-kml', { metric: W.metric }) },
    ] : [
      { label: 'Links table (CSV)', icon: 'table', onClick: () => run('links-csv') },
      { label: 'Ward and link workbook (Excel)', icon: 'table', onClick: () => run('links-xlsx') },
      { label: 'Links with metrics (GeoJSON)', icon: 'road', onClick: () => run('links-geojson') },
      { label: 'Links with metrics (KML)', icon: 'globe', sub: `Coloured by ${K.metricLabel()}`, onClick: () => run('links-kml', { metric: K.metric }) },
    ];
    A.menu(anchor, items);
  }

  // ---------------- small charts ----------------
  // Multi-series line chart over hours 0–23. series: [{ name, color, pts: [{ x: hour, y }] }]
  function hourChart(canvas, series, opts = {}) {
    const draw = () => {
      const dpr = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      canvas.width = w * dpr; canvas.height = h * dpr;
      const c = canvas.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, w, h);
      const pad = { l: 36, r: 8, t: 8, b: 18 };
      const ymax = opts.ymax || Math.max(0.05, ...series.flatMap(s => s.pts.map(p => p.y)));
      const X = x => pad.l + x / 23 * (w - pad.l - pad.r), Y = y => h - pad.b - y / ymax * (h - pad.t - pad.b);
      c.font = '10.5px Inter, sans-serif'; c.fillStyle = '#8595A6'; c.strokeStyle = '#E7E7E7'; c.lineWidth = 1;
      for (const t of [0, ymax / 2, ymax]) {
        const y = Math.round(Y(t)) + 0.5;
        c.beginPath(); c.moveTo(pad.l, y); c.lineTo(w - pad.r, y); c.stroke();
        c.textAlign = 'right'; c.textBaseline = 'middle'; c.fillText(opts.fmt ? opts.fmt(t) : t.toFixed(2), pad.l - 5, y);
      }
      c.textAlign = 'center'; c.textBaseline = 'top';
      for (let x = 0; x <= 23; x += 3) c.fillText(hh(x), X(x), h - pad.b + 4);
      for (const s of series) {
        if (!s.pts.length) continue;
        c.strokeStyle = s.color; c.lineWidth = 2; c.lineJoin = 'round';
        c.beginPath();
        let prev = null;
        for (const p of s.pts) { if (prev != null && p.x !== prev + 1) c.moveTo(X(p.x), Y(p.y)); else if (prev == null) c.moveTo(X(p.x), Y(p.y)); else c.lineTo(X(p.x), Y(p.y)); prev = p.x; }
        c.stroke();
        c.fillStyle = s.color;
        for (const p of s.pts) { c.beginPath(); c.arc(X(p.x), Y(p.y), 2.2, 0, 7); c.fill(); }
      }
    };
    canvas.onmousemove = e => {
      const r = canvas.getBoundingClientRect();
      const x = Math.round((e.clientX - r.left - 36) / (r.width - 44) * 23);
      if (x < 0 || x > 23) { A.tip(0, 0, null); return; }
      const rows = series.map(s => { const p = s.pts.find(v => v.x === x); return p ? el('div', el('b', { style: { color: s.color } }, s.name + ' '), opts.fmt ? opts.fmt(p.y) : p.y, p.n != null ? el('span.t2', ` (${p.n})`) : null) : null; }).filter(Boolean);
      A.tip(e.clientX, e.clientY, rows.length ? el('div', el('div.t2', hh(x)), ...rows) : null);
    };
    canvas.onmouseleave = () => A.tip(0, 0, null);
    requestAnimationFrame(draw);
    return { draw };
  }
  function legendRow(series) { return el('div.lv-leg', series.map(s => el('span', el('i', { style: { background: s.color } }), s.name))); }
  // Horizontal bars with labels and values.
  function bars(items, fmtV, opts = {}) {
    const max = opts.max || Math.max(1e-9, ...items.map(i => i.v || 0));
    return el('div.lv-bars', items.map(i => el('div.lv-b' + (i.onClick ? '.click' : ''), { title: i.tip || '', onclick: i.onClick || null },
      el('span.l', i.label), el('span.t', el('i', { style: { width: Math.max(1, 100 * (i.v || 0) / max) + '%', background: i.color || '#257DE0' } })), el('span.v', i.v == null ? '–' : fmtV(i.v)))));
  }
  function kpi(label, value, sub, tip) { return el('div.lv-kpi', { title: tip || '' }, el('div.k', label), el('div.v', value), sub ? el('div.s', sub) : null); }
  function emptyMsg(title, text, actions) {
    return el('div.lv-empty', icon('info', 's20'), el('div', el('b', title), el('div.faint', text), actions && actions.length ? el('div.row', { style: { gap: '8px', marginTop: '10px', flexWrap: 'wrap' } }, actions) : null));
  }
  function classes5(vals) { // five equal classes over the data range
    const v = vals.filter(x => x != null);
    if (!v.length) return { lo: 0, hi: 1, k: () => -1, empty: true };
    const lo = Math.min(...v), hi = Math.max(...v);
    const span = hi - lo || 1;
    return { lo, hi, k: x => (x == null ? -1 : Math.min(4, Math.floor((x - lo) / span * 5))) };
  }
  const RAMP5 = [0.2, 0.4, 0.6, 0.8, 1].map(t => A.rampColor(t));
  function legend(box, title, cls, f) {
    clear(box);
    if (cls.empty) { box.append(el('div.lt', title), el('div.lr', el('span', el('i.nd'), 'No value in this selection'))); return; }
    const step = (cls.hi - cls.lo) / 5;
    box.append(el('div.lt', title), el('div.lr', RAMP5.map((c, i) => el('span', el('i', { style: { background: c } }), `${f(cls.lo + step * i)}–${f(cls.lo + step * (i + 1))}`))), el('div.lr', el('span', el('i.nd'), 'No valid data')));
  }
  function common(d) {
    if (!d) return null;
    if (d.none) return emptyMsg('Road network not available yet', 'Ward and link analysis needs the OpenStreetMap road network. It is fetched automatically when the study area is saved; see Capture → Context data.', [el('button.btn.sm', { onclick: () => A.setView('capture') }, icon('radar', 's14'), 'Open Capture')]);
    if (!d.totals.snapshots) return emptyMsg('No snapshots in this selection', (S.frames || []).length ? 'Widen the days, time window or weekdays above.' : 'Start a capture on the Capture screen; ward and link metrics appear after the first snapshots.', [el('button.btn.sm', { onclick: () => A.setView('capture') }, icon('radar', 's14'), 'Open Capture')]);
    return null;
  }

  // ======================================================================== WARDS
  const METRICS = {
    wci: ['Ward congestion index', v => num(v, 1), 'WCI 0–100: severity-weighted share of observed road length'],
    pctCongested: ['Congested share', pctN, 'Share of observed road length that was slow or worse'],
    frequency: ['Congestion frequency', pctN, 'Share of valid ward snapshots with congestion above the threshold'],
    coverage: ['Coverage', pctN, 'Road length with traffic colour at least once / road length in the ward'],
    congestedKm: ['Congested km', v => num(v, 2), 'Mean congested length per valid snapshot (km)'],
  };
  const W = { map: null, layer: null, geo: null, sel: null, metric: 'wci', sort: ['rank', 1], search: '', cmp: new Set(), seq: 0, fitFor: null, data: null, wards: null };
  W.metricLabel = () => METRICS[W.metric][0];

  A.initWards = function () {
    const v = $('#view-wards');
    v.append(el('div.vhead', el('h1', 'Wards'), el('span#wdSub.sub', ''), el('div.spacer'),
      el('button#wdCmp.btn', { title: 'Compare the wards ticked in the ranking', onclick: compareWards, disabled: true }, icon('chart', 's16'), 'Compare'),
      el('button.btn', { title: 'Export the ward analysis', onclick: e => exportMenu(e.currentTarget, 'wards') }, icon('download', 's16'), 'Export', icon('down', 's14')),
      el('button.btn.ghost.icon', { title: 'Analysis settings (thresholds and index weights)', onclick: openSettings }, icon('sliders'))));
    v.append(el('div#wdFilters'), el('div.lv-prep#wdPrep'));
    v.append(el('div.vbody', el('div.mapwrap', el('div#wdMap', { style: { position: 'absolute', inset: 0 } }), el('div#wdMetric.lv-metric'), el('div#wdLegend.lv-legend')), el('div.panel.lv-panel', el('div#wdPanel.panel-scroll'))));
    W.map = L.map($('#wdMap'), { zoomControl: false, zoomSnap: 0.25 });
    L.control.zoom({ position: 'bottomright' }).addTo(W.map);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(W.map);
    A.basemap(W.map);
    W.map.setView([20.59, 78.96], 5);
    new ResizeObserver(() => W.map.invalidateSize()).observe($('#wdMap'));
    W.layer = L.layerGroup().addTo(W.map);
    A.bus.on('view', vw => { if (vw === 'wards') setTimeout(() => { W.map.invalidateSize(); W.load(); }, 30); });
  };
  W.load = async function () {
    if (!S.project || !$('#wdFilters')) return;
    clear($('#wdFilters')).append(filterBar(() => W.load()));
    const my = ++W.seq;
    $('#wdPanel').classList.add('lv-loading');
    let d, wd;
    try { [d, wd] = await Promise.all([getData(), A.wardsData(true)]); } catch (e) { if (my === W.seq) { $('#wdPanel').classList.remove('lv-loading'); toast(e.message, 'err'); } return; }
    if (my !== W.seq) return;
    $('#wdPanel').classList.remove('lv-loading');
    W.data = d; W.wards = wd;
    renderPrep(); maybeAutoPrep(d);
    renderWards();
  };
  function renderWards() {
    const d = W.data, wd = W.wards, panel = $('#wdPanel');
    clear(panel); W.layer.clearLayers(); clear($('#wdLegend')); clear($('#wdMetric'));
    $('#wdSub').textContent = d && d.totals ? `${d.wards.length} wards · ${d.totals.used} snapshots · ${describeQ()}` : '';
    const msg = common(d);
    if (!wd || !wd.features || !wd.features.length) {
      const offer = A.wardPartsOffer(S.project, () => A.bus.emit('wards'));
      panel.append(emptyMsg('No wards in this project', 'Import ward boundaries (KML, KMZ or GeoJSON with one polygon per ward) on the Capture screen: Import above the map. Every valid polygon becomes a ward with its name and attributes.',
        [el('button.btn.sm', { onclick: () => A.setView('capture') }, icon('upload', 's14'), 'Import wards on Capture')]));
      if (offer) panel.append(el('div', { style: { padding: '0 16px' } }, offer));
      return;
    }
    drawWardMap();
    if (msg) { panel.append(msg); return; }
    if (W.sel && d.wards.some(w => w.ward_id === W.sel)) renderWardDetail(W.sel); else { W.sel = null; renderRanking(); }
  }
  function swatch(w) { const k = W.cls ? W.cls.k(w[W.metric]) : -1; return k < 0 ? '#D9DEE5' : RAMP5[k]; }
  function drawWardMap() {
    const d = W.data, rows = new Map(((d && d.wards) || []).map(w => [w.ward_id, w]));
    const [label, f] = METRICS[W.metric];
    const cls = classes5([...rows.values()].map(w => w[W.metric]));
    W.cls = cls;   // the ranking's swatches use the map's classes, so a ward has the same colour in both
    W.layer.clearLayers();
    W.geo = L.geoJSON({ type: 'FeatureCollection', features: W.wards.features }, {
      style: ft => {
        const r = rows.get(ft.id), v = r ? r[W.metric] : null, k = cls.k(v), sel = W.sel === ft.id;
        return { color: sel ? '#E8952B' : '#12263A', weight: sel ? 3.2 : 1, opacity: 0.85, fillColor: k < 0 ? '#D9DEE5' : RAMP5[k], fillOpacity: k < 0 ? 0.35 : 0.7, dashArray: k < 0 ? '4 3' : null };
      },
      onEachFeature: (ft, l) => {
        l.on('click', () => selectWard(ft.id));
        l.on('mouseover', () => l.setStyle({ weight: 2.6 }));
        l.on('mouseout', () => W.geo.resetStyle(l));
        l.bindTooltip(() => { const r = rows.get(ft.id); return `<b>${A.esc(ft.properties.name)}</b> · ${A.esc(ft.id)}<br>${label}: ${r ? f(r[W.metric]) : '–'}${r && r.rank ? ` · rank ${r.rank}` : ''}`; }, { sticky: true, className: 'argus-tt' });
      },
    }).addTo(W.layer);
    legend($('#wdLegend'), label, cls, f);
    const mb = clear($('#wdMetric'));
    mb.append(el('select.input', { title: 'Colour the wards by', onchange: e => { W.metric = e.target.value; drawWardMap(); if (!W.sel) renderRanking(); } }, Object.entries(METRICS).map(([k, [l]]) => el('option', { value: k, selected: k === W.metric }, l))));
    if (W.fitFor !== S.project.id) { W.map.invalidateSize(); W.map.fitBounds(W.geo.getBounds(), { padding: [24, 24] }); W.fitFor = S.project.id; }
  }
  A.openWard = id => { W.sel = id; if (S.view === 'wards') W.load(); else A.setView('wards'); };
  function selectWard(id) {
    W.sel = id;
    drawWardMap();
    if (!common(W.data)) renderWardDetail(id);
  }
  function renderRanking() {
    const d = W.data, panel = clear($('#wdPanel'));
    const t = d.totals;
    panel.append(el('div.sect', el('div.lv-kpis',
      kpi('Area WCI', num(t.wci, 1), `${t.wards} wards`, 'Ward congestion index over all valid ward snapshots'),
      kpi('Congested share', pctN(t.pctCongested), 'of observed road length'),
      kpi('Analysed road', `${num(t.analysedKm, 1)} km`, `of ${num(t.roadKm, 1)} km in wards`),
      kpi('Valid ward snapshots', `${t.wardSnapshotsValid} / ${t.wardSnapshots}`, t.wardSnapshots ? pctN(t.wardSnapshotsValid / t.wardSnapshots) : ''))));
    const search = el('input.input', { type: 'search', placeholder: 'Search wards by name or ID', value: W.search, oninput: e => { W.search = e.target.value; fill(); } });
    panel.append(el('div.sect', { style: { paddingBottom: '6px' } }, el('div.row', { style: { gap: '8px' } }, search)));
    const cols = [['rank', '#'], ['name', 'Ward'], ['wci', 'WCI'], ['pctCongested', 'Cong.'], ['frequency', 'Freq.'], ['coverage', 'Cov.'], ['peakHour', 'Peak']];
    const head = el('tr', el('th', ''), cols.map(([k, l]) => el('th' + (k !== 'name' ? '.n' : '') + (W.sort[0] === k ? '.sorted' : ''), { title: k === 'name' ? 'Ward' : (METRICS[k] || [])[2] || '', onclick: () => { W.sort = [k, W.sort[0] === k ? -W.sort[1] : (k === 'name' || k === 'rank' ? 1 : -1)]; fill(); } }, l, W.sort[0] === k ? (W.sort[1] > 0 ? ' ▲' : ' ▼') : '')));
    const tb = el('tbody');
    panel.append(el('div', { style: { padding: '0 8px 16px' } }, el('table.tbl.lv-tbl', el('thead', head), tb)));
    function fill() {
      clear(tb);
      const s = W.search.trim().toLowerCase();
      const [k, dir] = W.sort;
      const rows = d.wards.filter(w => !s || w.name.toLowerCase().includes(s) || w.ward_id.toLowerCase().includes(s)).sort((a, b) => {
        const x = a[k], y = b[k];
        if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
        return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir;
      });
      for (const w of rows) {
        const cb = el('input', { type: 'checkbox', checked: W.cmp.has(w.ward_id), title: 'Tick to compare', onclick: e => e.stopPropagation(), onchange: e => { if (e.target.checked) W.cmp.add(w.ward_id); else W.cmp.delete(w.ward_id); $('#wdCmp').disabled = W.cmp.size < 2; } });
        tb.append(el('tr.r', { onclick: () => selectWard(w.ward_id), title: w.valid ? '' : 'No valid snapshots for this ward in the selection' },
          el('td', cb), el('td.rk', w.rank || '–'),
          el('td.nm', el('div', el('span.lv-sw', { title: 'Colour on the map (' + METRICS[W.metric][0] + ')', style: { background: swatch(w) } }), w.name), el('div.t2', w.ward_id)),
          el('td.n', num(w.wci, 1)),
          el('td.n', pct0(w.pctCongested)), el('td.n', pct0(w.frequency)), el('td.n', pct0(w.coverage)), el('td.n', hh(w.peakHour))));
      }
      if (!rows.length) tb.append(el('tr', el('td', { colSpan: 8, style: { padding: '16px', color: 'var(--ink-2)' } }, 'No ward matches the search.')));
    }
    fill();
    $('#wdCmp').disabled = W.cmp.size < 2;
    panel.append(el('div.sect.faint', { style: { fontSize: '12px' } }, `WCI and shares use only valid ward snapshots (at least ${Math.round(d.settings.wardMinCoverage * 100)}% of the analysed road length observed). Missing traffic colour is never counted as free flow. Settings: `, el('a', { href: '#', onclick: e => { e.preventDefault(); openSettings(); } }, 'thresholds and weights'), '.'));
  }
  function renderWardDetail(id) {
    const d = W.data, w = d.wards.find(x => x.ward_id === id);
    const ft = W.wards.features.find(f => f.id === id);
    const panel = clear($('#wdPanel'));
    if (!w) { renderRanking(); return; }
    const p = (ft && ft.properties) || {};
    panel.append(el('div.sect', el('button.btn.ghost.sm', { onclick: () => { W.sel = null; drawWardMap(); renderRanking(); } }, icon('prev', 's14'), 'All wards'),
      A.openValidation ? el('button.btn.ghost.sm', { title: 'Validation comparisons and review items in this ward', onclick: () => A.openValidation({ ward: w.name || w.ward_id }) }, icon('shield', 's14'), 'Validation') : null,
      el('div.big-name', { style: { marginTop: '8px' } }, w.name),
      el('div.tags', [w.ward_id, p.ward_no != null ? `No. ${p.ward_no}` : null, p.area_km2 != null ? `${p.area_km2.toFixed(2)} km²` : null, `${num(w.roadKm, 1)} km of road`, w.rank ? `rank ${w.rank} of ${d.wards.filter(x => x.rank).length}` : 'not ranked'].filter(Boolean).map(t => el('span.tagc', t)))));
    if (!w.valid) {
      panel.append(el('div.sect', el('div.notice', icon('warn', 's16'), el('div', w.analysedKm > 0 ? `No valid snapshot for this ward in the selection: in every snapshot less than ${Math.round(d.settings.wardMinCoverage * 100)}% of its analysed road length had traffic colour.` : 'No traffic colour was seen on the roads of this ward in the selected snapshots (outside the captured area, or no traffic data on its roads).'))));
      return;
    }
    panel.append(el('div.sect', el('div.lv-kpis',
      kpi('WCI', num(w.wci, 1), w.rank ? `rank ${w.rank}` : '', METRICS.wci[2]),
      kpi('Congested share', pctN(w.pctCongested), `heavy ${pctN(w.pctHeavy)} · severe ${pctN(w.pctSevere)}`),
      kpi('Frequency', pctN(w.frequency), `≥ ${Math.round(d.settings.wardCongShare * 100)}% congested`),
      kpi('Congested length', `${num(w.congestedKm, 2)} km`, 'mean per valid snapshot'),
      kpi('Coverage', pctN(w.coverage), `${num(w.analysedKm, 1)} of ${num(w.roadKm, 1)} km`),
      kpi('Valid snapshots', `${w.valid} / ${w.snapshots}`, pctN(w.validShare)),
      kpi('Peak hour', hh(w.peakHour), 'highest mean congested share'),
      kpi('Worst snapshot', w.peak ? `${fmt.dmy(w.peak.date)} ${fmt.hhmm(w.peak.hhmm)}` : '–', w.peak ? `${num(w.peak.congestedKm, 2)} km congested` : '', 'Click to open this snapshot'))));
    const worst = panel.querySelectorAll('.lv-kpi')[7];
    if (w.peak && worst) { worst.classList.add('click'); worst.onclick = () => A.goTo(w.peak.date, w.peak.hhmm).then(() => A.setView('network')); }
    const cv = el('canvas.lv-chart');
    const series = [{ name: w.name, color: PAL[0], pts: w.hourly.map(x => ({ x: x.h, y: x.share, n: x.n })) }];
    panel.append(el('div.sect', el('div.sect-h', icon('chart', 's14'), 'Congested share by hour', el('span.r.faint', 'mean of valid snapshots')), cv));
    hourChart(cv, series, { fmt: v => `${(v * 100).toFixed(0)}%` });
    if (w.dow.length > 1) panel.append(el('div.sect', el('div.sect-h', icon('calendar', 's14'), 'By weekday'), bars(w.dow.map(x => ({ label: DOWN[x.dow], v: x.share, tip: `${x.n} valid snapshots` })), pctN)));
    if (w.daily.length > 1) panel.append(el('div.sect', el('div.sect-h', icon('calendar', 's14'), 'By day'), bars(w.daily.map(x => ({ label: fmt.dmy(x.date), v: x.share, tip: `${x.n} valid snapshots`, onClick: () => { const qq = q(); qq.dateFrom = qq.dateTo = x.date; saveQ(); W.load(); } })), pctN)));
    if (w.byClass.length) panel.append(el('div.sect', el('div.sect-h', icon('road', 's14'), 'By road class'), el('table.tbl.lv-mini', el('thead', el('tr', el('th', 'Class'), el('th.n', 'Road km'), el('th.n', 'Observed km'), el('th.n', 'Congested'))),
      el('tbody', w.byClass.map(c => el('tr', el('td', c.cls), el('td.n', num(c.roadKm, 1)), el('td.n', num(c.observedKm, 1)), el('td.n', pctN(c.pctCongested))))))));
    if (w.byLanduse && w.byLanduse.length) panel.append(el('div.sect', el('div.sect-h', icon('landuse', 's14'), 'By land use along the road', el('span.r.faint', 'ranked links, length-weighted')), el('table.tbl.lv-mini', el('thead', el('tr', el('th', 'Land use (OSM)'), el('th.n', 'Link km'), el('th.n', 'Mean congested share'))),
      el('tbody', w.byLanduse.slice(0, 8).map(c => el('tr', el('td', c.label), el('td.n', num(c.km, 2)), el('td.n', pctN(c.meanCong))))))));
    const byId = new Map(d.links.map(l => [l.id, l]));
    const linkList = (ids, label, f) => {
      if (!ids || !ids.length) return null;
      return el('div.sect', el('div.sect-h', icon('road', 's14'), label), el('div.lv-links', ids.map(i => byId.get(i)).filter(Boolean).map(l => el('div.lv-lk', { onclick: () => A.openLink(l.id) }, el('span.nm', linkName(l), el('span.t2', ` ${l.id} · ${fmt.m(l.length)}`)), el('span.v', f(l))))));
    };
    panel.append(linkList(w.recurring, 'Recurring congested links (frequency ≥ 50%)', l => `${pctN(l.freq)} of ${l.valid}`) || '',
      linkList(w.top, 'Top links by congested time', l => `${num(l.congHours, 1)} h`) || '');
    if (w.junctions && w.junctions.length) panel.append(el('div.sect', el('div.sect-h', icon('junction', 's14'), 'Junctions next to congestion spots'),
      el('div.lv-links', w.junctions.map(j => el('div.lv-lk', { onclick: () => { if (j.lat != null) { A.setView('map'); A.focusPoint(j.lat, j.lon, 300); } } }, el('span.nm', j.label), el('span.v', `${j.snapshots} · ${pctN(j.recurrence)}`))))));
    panel.append(el('div.sect', el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
      el('button.btn.sm', { onclick: () => { K.ward = id; A.setView('links'); } }, icon('road', 's14'), 'Links of this ward'),
      el('button.btn.sm', { onclick: () => { const l = W.geo.getLayers().find(x => x.feature.id === id); if (l) W.map.fitBounds(l.getBounds(), { padding: [30, 30] }); } }, icon('fit', 's14'), 'Zoom to ward'))),
    el('div.sect.faint', { style: { fontSize: '12px' } }, `${w.valid} of ${w.snapshots} snapshots are valid for this ward (at least ${Math.round(d.settings.wardMinCoverage * 100)}% of its ${num(w.analysedKm, 1)} km analysed road length observed). ${w.spots} congestion spot${w.spots === 1 ? '' : 's'} were detected in the ward in the selection.`));
  }
  function compareWards() {
    const d = W.data;
    const ws = [...W.cmp].map(id => d.wards.find(w => w.ward_id === id)).filter(Boolean).slice(0, 6);
    if (ws.length < 2) return;
    const rowsDef = [['WCI', w => num(w.wci, 1)], ['Rank', w => w.rank || '–'], ['Congested share', w => pctN(w.pctCongested)], ['Heavy or severe share', w => pctN(w.pctHeavy)], ['Congestion frequency', w => pctN(w.frequency)],
      ['Congested km (mean)', w => num(w.congestedKm, 2)], ['Road length (km)', w => num(w.roadKm, 1)], ['Analysed length (km)', w => num(w.analysedKm, 1)], ['Coverage', w => pctN(w.coverage)],
      ['Valid snapshots', w => `${w.valid} / ${w.snapshots}`], ['Peak hour', w => hh(w.peakHour)], ['Worst snapshot', w => (w.peak ? `${fmt.dmy(w.peak.date)} ${fmt.hhmm(w.peak.hhmm)}` : '–')], ['Congestion spots', w => w.spots]];
    const series = ws.map((w, i) => ({ name: w.name, color: PAL[i], pts: w.hourly.map(x => ({ x: x.h, y: x.share, n: x.n })) }));
    const cv = el('canvas.lv-chart', { style: { height: '220px' } });
    const body = el('div',
      el('table.tbl.lv-cmp', el('thead', el('tr', el('th', ''), ws.map((w, i) => el('th.n', el('span.lv-dot', { style: { background: PAL[i] } }), w.name)))),
        el('tbody', rowsDef.map(([l, f]) => el('tr', el('td', l), ws.map(w => el('td.n', String(f(w)))))))),
      el('div.sect-h', { style: { marginTop: '16px' } }, 'Congested share by hour'), legendRow(series), cv);
    A.modal({ title: 'Compare wards', sub: describeQ(), body, cls: 'lv-cmpm' });
    hourChart(cv, series, { fmt: v => `${(v * 100).toFixed(0)}%` });
  }

  // ======================================================================== LINKS (see part 2)
  const K = { map: null, layer: null, lines: new Map(), sel: null, metric: 'freq', sort: ['freq', -1], search: '', ward: '', conf: '', rankedOnly: true, shown: 150, cmp: new Set(), seq: 0, fitFor: null, data: null };
  A._lv = { pct0, st, q, saveQ, apiQ, describeQ, getData, getGeom, invalidate, refreshVisible, renderPrep, startPrep, maybeAutoPrep, filterBar, openSettings, exportMenu, hourChart, legendRow, bars, kpi, emptyMsg, classes5, RAMP5, legend, common, K, W, PAL, num, hh, pctN, linkName, DOWN };
})();
