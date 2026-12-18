'use strict';
/* Dashboard screen: key figures, charts and tables for one selection (the filter bar shared with the Wards and
   Links screens), an optional comparison period, drill-down to the Network, Wards and Links screens, and exports
   (PDF / HTML report, Excel workbook, MP4 time-lapse) of the same selection.
   Data: argus.dash.data (src/dashboard.js, built in the analytics worker). Charts: src/charts.js and
   src/dashcharts.js, the same figures the report prints. Every key figure is labelled Observed, Derived or
   Estimated; a figure the snapshots cannot support is shown as "–" with the reason, never filled in. */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S;
  const CH = window.ArgusCharts, DC = window.ArgusDash;
  const D = { data: null, cmp: null, cmpQ: null, key: null, seq: 0, at: null, tables: new Set(), lastW: 0, offPrep: null };
  A.dash = D;

  const addDays = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const spanDays = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000) + 1;
  const range = (a, b) => `${fmt.dmy(a)} – ${fmt.dmy(b)}`;
  // The chart tooltip outlives its chart when the view changes or the dashboard re-renders: hide it then.
  const hideTip = () => { const t = document.querySelector('.ac-tip'); if (t) t.style.display = 'none'; };

  A.initDashboard = function () {
    const v = $('#view-dashboard');
    v.append(el('div.vhead', el('h1', 'Dashboard'), el('span#dbSub.sub', ''), el('div.spacer'),
      el('span#dbAt.faint.db-at', ''),
      el('button#dbCmpBtn.btn', { title: 'Compare the selection with another period', onclick: e => compareMenu(e.currentTarget) }, icon('chart', 's16'), 'Compare', icon('down', 's14')),
      el('button#dbExpBtn.btn', { title: 'Export the dashboard for this selection', onclick: e => exportMenu(e.currentTarget) }, icon('download', 's16'), 'Export', icon('down', 's14')),
      el('button.btn.ghost.icon', { title: 'Refresh now (the dashboard also refreshes after each new snapshot)', onclick: () => D.load(true) }, icon('refresh'))));
    v.append(el('div#dbFilters'), el('div#dbNotes.db-notes'));
    v.append(el('div.db-scroll', el('div#dbBody.db-body')));
    A.bus.on('view', vw => { hideTip(); if (vw === 'dashboard') D.load(); });
    // A comparison period belongs to one project; the reload itself comes from the shared refresh (linkviews.js).
    A.bus.on('project', () => { D.cmpQ = null; D.cmp = null; D.data = null; D.key = null; D.tables.clear(); });
    D.offPrep = argus.on.linksPrepare(u => { if (S.view === 'dashboard' && S.project && u.projectId === S.project.id) renderNotes(); });
    let rt = null;
    new ResizeObserver(() => {
      const w = $('#dbBody').clientWidth;
      if (!D.data || !w || Math.abs(w - D.lastW) < 8) return;
      clearTimeout(rt); rt = setTimeout(drawCharts, 120);
    }).observe($('#dbBody'));
  };

  // ---------------- data ----------------
  D.load = async function (force) {
    if (!S.project || !$('#dbBody')) return;
    const V = A._lv;
    clear($('#dbFilters')).append(V.filterBar(() => D.load()));
    const q = V.apiQ(), pid = S.project.id;
    const key = JSON.stringify([pid, q, D.cmpQ, V.st.ver, S.frames.length]);
    if (!force && key === D.key && D.data) { render(); return; }
    const my = ++D.seq;
    $('#dbBody').classList.add('lv-loading');   // the previous render stays, dimmed, until the new data arrives
    let d, c = null;
    try {
      d = await argus.dash.data(pid, q);
      if (D.cmpQ) c = await argus.dash.data(pid, Object.assign({}, q, { dateFrom: D.cmpQ.dateFrom, dateTo: D.cmpQ.dateTo }));
    } catch (e) {
      if (my === D.seq) { $('#dbBody').classList.remove('lv-loading'); toast(e.message, 'err'); }
      return;
    }
    if (my !== D.seq || !S.project || S.project.id !== pid) return;
    $('#dbBody').classList.remove('lv-loading');
    D.data = d; D.cmp = c; D.key = key; D.at = new Date();
    render();
    if (d.links) V.maybeAutoPrep({ totals: d.links.totals, prepare: d.prepare });
  };
  function bLabel() { return D.cmpQ ? `${range(D.cmpQ.dateFrom, D.cmpQ.dateTo)} · same times, weekdays and road classes` : ''; }

  // ---------------- notes: simulated data, comparison, preparing ----------------
  function renderNotes() {
    const box = clear($('#dbNotes')), d = D.data, V = A._lv;
    if (!d) return;
    if (d.meta.simulated) box.append(el('div.notice.err', icon('warn', 's16'), el('div', el('b', 'Simulated test snapshots. '), 'This project contains synthetic traffic from the test tile server. Do not use these figures for planning.')));
    if (D.cmpQ) {
      box.append(el('div.notice.db-cmpnote', icon('chart', 's16'), el('div', { style: { flex: 1 } },
        el('b', 'Comparing '), el('span.db-sw.a'), `A: ${V.describeQ()}  `, el('b', 'with '), el('span.db-sw.b'), `B: ${bLabel()}`,
        D.cmp && !D.cmp.frames.length ? el('div', 'Period B has no snapshots, so there is nothing to compare.') : null),
      el('button.btn.sm', { onclick: () => { D.cmpQ = null; D.load(); } }, 'Stop comparing')));
    }
    const p = V.st.prep;
    if (p) {
      const t = p.total || 0, n = p.done || 0;
      box.append(el('div.notice', el('span.spin'), el('div', { style: { flex: 1 } }, `Preparing snapshots for ward and link analysis… ${n} / ${t || '…'}`, el('div.lv-bar', el('i', { style: { width: (t ? Math.round(100 * n / t) : 0) + '%' } }))),
        el('button.btn.sm', { onclick: () => argus.links.cancelPrepare(S.project.id) }, 'Cancel')));
    } else if (d.links && d.links.totals.missingObs + d.links.totals.staleObs > 0) {
      const miss = d.links.totals.missingObs + d.links.totals.staleObs;
      box.append(el('div.notice', icon('info', 's16'), el('div', { style: { flex: 1 } }, `${miss} snapshot${miss === 1 ? ' is' : 's are'} not prepared for ward and link analysis yet and ${miss === 1 ? 'is' : 'are'} left out of the ward and link figures.`),
        el('button.btn.sm', { onclick: () => V.startPrep() }, 'Prepare now')));
    }
  }

  // ---------------- render ----------------
  // A card: title, data type and the Chart / Table switch on one line, the caption below.
  function card(id, title, type, sub, opts = {}) {
    const head = el('div.db-card-h', el('h3', title), type ? typeTag(type) : null, el('div.spacer'));
    if (opts.toggle) {
      const on = D.tables.has(id);
      head.append(el('div.seg.sm', { role: 'group', 'aria-label': 'Show as' }, el('button' + (on ? '' : '.on'), { onclick: () => { D.tables.delete(id); render(); } }, 'Chart'), el('button' + (on ? '.on' : ''), { onclick: () => { D.tables.add(id); render(); } }, 'Table')));
    }
    return el('section.db-card' + (opts.wide ? '.wide' : ''), { 'data-card': id }, head, sub ? el('div.db-card-sub', sub) : null);
  }
  function typeTag(type) {
    const t = (D.data && D.data.meta.dataTypes || []).find(x => x.type === type);
    return el('span.dtype.' + type, { title: t ? t.meaning : type }, type);
  }
  function render() {
    const d = D.data, body = $('#dbBody'), V = A._lv;
    if (!d) return;
    hideTip();
    clear(body);
    $('#dbSub').textContent = `${d.frames.length.toLocaleString('en-IN')} snapshot${d.frames.length === 1 ? '' : 's'} · ${V.describeQ()}`;
    $('#dbAt').textContent = D.at ? `Updated ${fmt.hm24(D.at)}` : '';
    $('#dbCmpBtn').classList.toggle('on', !!D.cmpQ);
    renderNotes();
    if (!d.frames.length) {
      const none = !(S.frames || []).length;
      body.append(V.emptyMsg(none ? 'No snapshots yet' : 'No snapshots in this selection',
        none ? 'Start a capture on the Capture screen. The dashboard fills in as snapshots arrive and refreshes by itself after each one.' : 'Widen the days, time window or weekdays above, or show every snapshot.',
        none ? [el('button.btn.sm', { onclick: () => A.setView('capture') }, icon('radar', 's14'), 'Open Capture')]
          : [el('button.btn.sm', { onclick: clearFilters }, 'Show every snapshot')]));
      return;
    }
    body.append(kpis(d));
    const km = d.meta.usesCongKm, cmp = D.cmp && D.cmp.frames.length ? D.cmp : null;
    // Over time
    const ct = card('time', km ? 'Congested road length per snapshot' : 'Congestion index per snapshot', 'Derived', km ? 'km · days side by side · click a point to open that snapshot' : '0–3 · congested length needs the road network', { toggle: true, wide: true });
    ct.append(D.tables.has('time') ? tableTime(d) : el('div.db-chart', { 'data-id': 'time' }));
    body.append(ct);
    // By hour and day
    const ch = card('hourly', km ? 'By hour of day' : 'Congestion index by hour of day', 'Derived', km ? 'mean congested km' : 'mean index', { toggle: true });
    if (cmp) ch.append(el('div.db-legend', el('span', el('i', { style: { background: CH.C.s1 } }), 'Period A'), el('span', el('i', { style: { background: CH.C.s2 } }), 'Period B')));
    ch.append(D.tables.has('hourly') ? tableHourly(d, cmp) : el('div.db-chart', { 'data-id': 'hourly' }));
    const cd = card('daily', km ? 'By day' : 'Congestion index by day', 'Derived', km ? 'mean congested km · click a day for its worst snapshot' : 'mean index', { toggle: true });
    cd.append(D.tables.has('daily') ? tableDaily(d) : el('div.db-chart', { 'data-id': 'daily' }));
    if (cmp) body.append(ch, cd); else body.append(el('div.db-grid2', ch, cd));
    // Severity mix
    const cs = card('severity', 'Severity mix', 'Observed', d.severity.length > 14 ? 'share of congested pixels by weekday' : 'share of congested pixels by day', { toggle: true, wide: true });
    cs.append(D.tables.has('severity') ? tableSeverity(d) : el('div.db-chart', { 'data-id': 'severity' }));
    body.append(cs);
    // Wards and road classes
    const cw = card('wards', 'Wards by congestion index', 'Derived', 'WCI 0–100 · click a ward to open it', { toggle: !!(d.wards && d.wards.length) });
    const cc = card('classes', 'Congested share by road class', 'Derived', 'length-weighted over observed links · a class seen on under 1 km or 5 links is listed, not drawn', { toggle: !!(d.byClass && d.byClass.length) });
    if (!d.links) {
      cw.append(networkMsg()); cc.append(networkMsg());
    } else {
      if (!d.wards || !d.wards.length) cw.append(V.emptyMsg('No wards in this project', 'Import ward boundaries (KML, KMZ or GeoJSON) on the Capture screen to rank wards.', [el('button.btn.sm', { onclick: () => A.setView('capture') }, icon('upload', 's14'), 'Import wards on Capture')]));
      else if (!d.wards.some(w => w.wci != null)) cw.append(V.emptyMsg('No valid ward snapshots', 'No ward had enough observed road length in the selected snapshots.'));
      else cw.append(D.tables.has('wards') ? tableWards(d, cmp) : el('div.db-chart', { 'data-id': 'wards' }));
      if (!d.byClass || !d.byClass.length) cc.append(V.emptyMsg('No observed links', 'No link had a valid observation in the selection.'));
      else cc.append(D.tables.has('classes') ? tableClasses(d) : el('div.db-chart', { 'data-id': 'classes' }));
    }
    body.append(el('div.db-grid2', cw, cc));
    // Links and corridors
    const cl = card('links', 'Most frequently congested links', 'Derived', 'frequency = congested ÷ valid observations · click a link to inspect it', { wide: true });
    if (!d.links) cl.append(networkMsg());
    else if (!d.topLinks.length) cl.append(V.emptyMsg('No ranked links', `Links need at least ${d.links.settings ? d.links.settings.minValidObs : 'the minimum number of'} valid observations to be ranked. Widen the selection or wait for more snapshots.`));
    else cl.append(tableLinks(d));
    body.append(cl);
    if (d.corridors.length) {
      const co = card('corridors', 'Corridors by congestion-hours', 'Derived', 'named roads, congested km × hours over the selection', { wide: true });
      co.append(tableCorridors(d));
      body.append(co);
    }
    body.append(quality(d), validation(d), about(d));
    drawCharts();
  }
  function networkMsg() {
    return A._lv.emptyMsg('Road network not available yet', 'Ward and link figures need the OpenStreetMap road network. It is fetched automatically when the study area is saved; see Capture → Context data.', [el('button.btn.sm', { onclick: () => A.setView('capture') }, icon('radar', 's14'), 'Open Capture')]);
  }
  function clearFilters() {
    const x = A._lv.q();
    Object.assign(x, { dateFrom: null, dateTo: null, win: 0, from: null, to: null, dows: [], classes: [] });
    A._lv.saveQ(); D.load();
  }

  // Key figures: one tile each, value first, with its data type and, when comparing, period B and the change.
  function kpis(d) {
    const box = el('div.db-kpis');
    const b = D.cmp && D.cmp.frames.length ? D.cmp.kpis : null;
    for (const k of DC.KPI_ORDER) {
      const a = d.kpis[k];
      if (!a) continue;
      const dl = b ? DC.delta(a, b[k]) : null;
      box.append(el('div.db-kpi', { title: a.def },
        el('div.l', a.label),
        el('div.v', DC.kpiText(a)),
        el('div.s', a.sub || ''),
        b ? el('div.d' + (dl && dl.cls ? '.' + dl.cls : ''), `B ${DC.kpiText(b[k])}${dl ? ' · ' + dl.text : ''}`) : null,
        el('div.f', typeTag(a.type))));
    }
    return box;
  }

  // ---------------- charts ----------------
  function drawCharts() {
    const d = D.data, body = $('#dbBody');
    if (!d || !body) return;
    hideTip();
    D.lastW = body.clientWidth;
    const slot = id => body.querySelector(`.db-chart[data-id="${id}"]`);
    const anyHalf = slot('wards') || slot('classes') || (!D.cmp && (slot('hourly') || slot('daily')));
    const full = (slot('time') || slot('severity') || body).clientWidth;
    const half = anyHalf ? anyHalf.clientWidth : Math.round(full / 2);
    const cmp = D.cmp && D.cmp.frames.length ? D.cmp : null;
    const figs = DC.figures(d, cmp, { w: Math.max(320, full), half: Math.max(260, half), pick: true, timeH: 240 });
    const put = (id, opts) => {
      const box = slot(id), f = figs[id];
      if (!box) return;
      if (!f) { box.replaceChildren(el('div.faint', { style: { padding: '12px 0' } }, 'Nothing to draw for this selection.')); return; }
      box.innerHTML = f.svg;   // built by src/charts.js: every label is XML-escaped there
      CH.hover(box.querySelector('svg'), f.geo, opts || {});
    };
    put('time', { pickHint: 'Click to open this snapshot on the Network screen', onPick: t => { const k = figs.time.keys[t.i]; if (k) openSnapshot(k[0], k[1]); } });
    put('hourly', cmp ? {} : { pickHint: 'Click to open the worst snapshot of this hour', onPick: t => worstInHour(d, t.i) });
    put('daily', { pickHint: 'Click to open the worst snapshot of this day', onPick: t => worstOfDay(d, figs.daily.keys[t.i]) });
    put('severity');
    put('wards', { pickHint: 'Click to open this ward', onPick: t => { const id = figs.wards.keys[t.i]; if (id != null) A.openWard(id); } });
    put('classes');
  }
  function openSnapshot(date, hhmm) { A.setView('network'); A.goTo(date, hhmm); }
  function worstInHour(d, h) {
    const km = d.meta.usesCongKm;
    const fs = d.frames.filter(f => +f.hhmm.slice(0, 2) === h);
    if (!fs.length) return;
    const w = fs.reduce((a, b) => ((km ? b.congKm : b.ci) > (km ? a.congKm : a.ci) ? b : a), fs[0]);
    openSnapshot(w.date, w.hhmm);
  }
  function worstOfDay(d, date) {
    const km = d.meta.usesCongKm;
    const fs = d.frames.filter(f => f.date === date);
    if (!fs.length) return;
    const w = fs.reduce((a, b) => ((km ? b.congKm : b.ci) > (km ? a.congKm : a.ci) ? b : a), fs[0]);
    openSnapshot(w.date, w.hhmm);
  }

  // ---------------- table views (every chart has one; values without hovering) ----------------
  function table(cols, rows, onRow) {
    const t = el('table', el('thead', el('tr', cols.map(c => el('th' + (c[1] ? '.n' : ''), c[0])))),
      el('tbody', rows.map(r => el('tr' + (onRow ? '.click' : ''), onRow ? { onclick: () => onRow(r), title: 'Open' } : {}, r.cells.map((v, i) => el('td' + (cols[i][1] ? '.n' : ''), v == null ? '–' : String(v)))))));
    return el('div.db-tbl', t);
  }
  const nf = DC.nf, pct = DC.pct;
  function tableTime(d) {
    const km = d.meta.usesCongKm;
    const cols = [['Snapshot'], ...(km ? [['Congested km', 1]] : []), ['Index', 1], ['Congested share', 1], ['Spots', 1]];
    const rows = d.frames.map(f => ({ f, cells: [`${DC.dowOf(f.date)} ${fmt.dmy(f.date)} ${fmt.hhmm(f.hhmm)}`, ...(km ? [nf(f.congKm, 2)] : []), nf(f.ci, 2), pct(f.slowShare, 1), f.spots] }));
    return table(cols, rows, r => openSnapshot(r.f.date, r.f.hhmm));
  }
  function tableHourly(d, cmp) {
    const km = d.meta.usesCongKm, hb = cmp ? Object.fromEntries(cmp.hourly.map(x => [x.hour, x])) : null;
    const cols = [['Hour'], ['Snapshots', 1], ['Days', 1], ...(km ? [['Mean km', 1]] : []), ...(hb && km ? [['B: mean km', 1]] : []), ['Mean index', 1], ...(hb ? [['B: mean index', 1]] : []), ['Congested share', 1], ['Mean spots', 1]];
    const rows = d.hourly.map(x => ({ x, cells: [DC.hourLabel(x.hour), x.frames, x.days, ...(km ? [nf(x.meanCongKm, 2)] : []), ...(hb && km ? [hb[x.hour] ? nf(hb[x.hour].meanCongKm, 2) : '–'] : []), nf(x.meanCi, 2), ...(hb ? [hb[x.hour] ? nf(hb[x.hour].meanCi, 2) : '–'] : []), pct(x.meanSlowShare, 1), nf(x.meanSpots, 1)] }));
    return table(cols, rows, cmp ? null : r => worstInHour(d, r.x.hour));
  }
  function tableDaily(d) {
    const km = d.meta.usesCongKm;
    const cols = [['Day'], ['Snapshots', 1], ['Captured', 1], ...(km ? [['Mean km', 1], ['Max km', 1], ['Peak'], ['km·h', 1]] : []), ['Mean index', 1]];
    const rows = d.daily.map(x => ({ x, cells: [`${DC.dowOf(x.date)} ${fmt.dmy(x.date)}`, x.frames, pct(x.completeness), ...(km ? [nf(x.meanCongKm, 2), nf(x.maxCongKm, 2), x.peakTime ? DC.hm(x.peakTime) : '–', nf(x.congKmh, 2)] : []), nf(x.meanCi, 2)] }));
    return table(cols, rows, r => worstOfDay(d, r.x.date));
  }
  function tableSeverity(d) {
    const rows = d.severity.map(x => { const t = x.slow + x.heavy + x.severe; return { cells: [`${DC.dowOf(x.date)} ${fmt.dmy(x.date)}`, t ? pct(x.slow / t) : '–', t ? pct(x.heavy / t) : '–', t ? pct(x.severe / t) : '–'] }; });
    return table([['Day'], ['Slow', 1], ['Heavy', 1], ['Severe or stopped', 1]], rows);
  }
  function tableWards(d, cmp) {
    const bw = cmp && cmp.wards ? new Map(cmp.wards.map(x => [x.ward_id, x])) : null;
    const cols = [['Rank', 1], ['Ward'], ['WCI', 1], ...(bw ? [['WCI (B)', 1]] : []), ['% congested', 1], ['Frequency', 1], ['Coverage', 1], ['Valid snapshots', 1], ['Peak hour', 1]];
    const rows = d.wards.map(x => { const b = bw ? bw.get(x.ward_id) : null; return { x, cells: [x.rank || '–', x.name || x.ward_id, nf(x.wci, 1), ...(bw ? [b ? nf(b.wci, 1) : '–'] : []), pct(x.pctCongested), pct(x.frequency), pct(x.coverage), `${x.valid} / ${x.snapshots}`, DC.hourLabel(x.peakHour)] }; });
    return table(cols, rows, r => A.openWard(r.x.ward_id));
  }
  function tableClasses(d) {
    return table([['Road class'], ['Observed links', 1], ['Analysed length', 1], ['Mean congested share', 1], ['Note']], d.byClass.map(x => ({ cells: [x.functional, nf(x.links, 0), DC.kmText(x.analysedKm), pct(x.meanCong, 1), x.small ? 'Small sample' : ''] })));
  }
  function tableLinks(d) {
    const cols = [['Link'], ['Road'], ['Class'], ['Length', 1], ['Frequency', 1], ['Mean congested share', 1], ['Valid obs.', 1], ['Confidence']];
    const rows = d.topLinks.map(x => ({ x, cells: [x.id, x.name, x.functional || '', x.length >= 1000 ? `${nf(x.length / 1000, 2)} km` : `${Math.round(x.length)} m`, pct(x.freq), pct(x.meanCong), x.valid, x.conf || ''] }));
    return table(cols, rows, r => A.openLink(r.x.id));
  }
  function tableCorridors(d) {
    const cols = [['#', 1], ['Corridor'], ['Class'], ['km·h', 1], ['Recurrence', 1], ['Days', 1], ['Worst snapshot']];
    const rows = d.corridors.map((c, i) => ({ c, cells: [i + 1, [c.name || c.ref || 'Unnamed road', c.ref && c.name ? ` (${c.ref})` : ''].join(''), c.classLabel || '', nf(c.kmh, 2), pct(c.recurrence), c.days, c.peakDate ? `${fmt.dmy(c.peakDate)} ${c.peakTime || ''}` : '–'] }));
    return table(cols, rows, r => { if (r.c.peakDate && r.c.peakTime) openSnapshot(r.c.peakDate, r.c.peakTime.replace(':', '')); });
  }
  function quality(d) {
    const q = d.quality, c = card('quality', 'Data quality', null, null, { wide: true });
    const row = (k, v, warn) => el('div.db-q' + (warn ? '.warn' : ''), el('span', k), el('b', v));
    c.append(el('div.db-qs',
      row('Snapshots', `${q.snapshots.toLocaleString('en-IN')} on ${q.days} day${q.days === 1 ? '' : 's'}`),
      row('Captured of schedule', q.completeness != null ? `${pct(q.completeness)} (mean per day)` : '–', q.completeness != null && q.completeness < 0.8),
      row('Missing map tiles', q.missingTiles ? `${q.missingTiles.toLocaleString('en-IN')} in ${q.framesWithMissingTiles} snapshot${q.framesWithMissingTiles === 1 ? '' : 's'}` : 'none', q.missingTiles > 0),
      row('Ward and link analysis', q.missingObs == null ? 'needs the road network' : q.missingObs + q.staleObs ? `${q.missingObs + q.staleObs} snapshot${q.missingObs + q.staleObs === 1 ? '' : 's'} not prepared` : 'every snapshot included', q.missingObs + q.staleObs > 0),
      row('Simulated snapshots', q.simulated ? `${q.simulated} (test data)` : 'none', q.simulated > 0)));
    return c;
  }
  // Validation, from the last run of the Validation screen; the three questions stay apart.
  function validation(d) {
    const v = d.validation;
    const c = card('validation', 'Validation', null, v ? `Last checked ${fmt.dmyhm(v.at)}. Capture quality, source consistency and independent accuracy are separate questions.` : null, { wide: true });
    const open = el('a', { href: '#', onclick: e => { e.preventDefault(); A.setView('validation'); } }, 'Open Validation');
    if (!v) { c.append(el('div.faint.db-src', 'Validation has not been run for this project, so nothing is claimed about the accuracy of these figures. ', open)); return c; }
    const s = v.consistency.sample, ind = v.independent;
    const col = (title, main, sub, tone) => el('div.db-vcol' + (tone ? '.' + tone : ''), el('span.db-vlab', title), el('b', main), el('div.faint', sub));
    const tone = x => (x && x.outcome === 'pass' ? 'ok' : x && x.outcome === 'fail' ? 'bad' : x && x.outcome === 'insufficient' ? 'warn' : null);
    c.append(el('div.db-vgrid',
      col('Capture quality', `${v.capture.ok} of ${v.capture.total} snapshots without issues`, `${v.capture.problem} with problems · ${v.capture.excluded} marked invalid`, v.capture.problem ? 'warn' : 'ok'),
      col('Source consistency', s.items ? (s.n ? `${pct(s.agreement)} agreement on ${s.n} reviewed stretches` : 'no stretch reviewed yet') : 'no review sample', s.items ? `${s.text}${s.pending ? ` · ${s.pending} pending` : ''}` : 'Argus’s reading of its own source has not been reviewed', tone(s)),
      col('Independent accuracy', ind.refs.length ? (ind.combined && ind.combined.n ? `${pct(ind.combined.agreement)} agreement on ${ind.combined.n} comparisons` : 'no comparable observations') : 'not assessed',
        ind.refs.length ? (ind.combined ? ind.combined.text : '') : 'No independent reference data', ind.refs.length ? tone(ind.combined) : 'na')), el('div.faint.db-src', open));
    return c;
  }
  function about(d) {
    const c = card('about', 'About these figures', null, null, { wide: true });
    c.append(el('div.db-types', (d.meta.dataTypes || []).filter(t => t.type !== 'Simulated' || d.meta.simulated).map(t => el('div', el('span.dtype.' + t.type, t.type), el('span', t.meaning)))));
    c.append(el('div.faint.db-src', 'Map colours are categories, not measured speeds, volumes or travel times. Sources: ', (d.meta.sources || []).map(s => String(s).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, '$3/$2/$1')).join(' '), ' ',
      el('a', { href: '#', onclick: e => { e.preventDefault(); A.openManual('Dashboard'); } }, 'Definitions in the manual')));
    return c;
  }

  // ---------------- compare ----------------
  function compareMenu(anchor) {
    const x = A._lv.q(), days = S.days || [];
    const from = x.dateFrom || days[0], to = x.dateTo || days[days.length - 1];
    const set = (a, b) => { D.cmpQ = { dateFrom: a, dateTo: b }; D.load(); };
    const items = [];
    if (from && to) {
      const n = spanDays(from, to);
      const pf = addDays(from, -n), pt = addDays(from, -1), wf = addDays(from, -7), wt = addDays(to, -7);
      items.push({ label: `Previous ${n} day${n === 1 ? '' : 's'}`, sub: range(pf, pt), icon: 'calendar', onClick: () => set(pf, pt) });
      items.push({ label: 'Same days one week earlier', sub: range(wf, wt), icon: 'calendar', onClick: () => set(wf, wt) });
    }
    items.push({ label: 'Choose days…', sub: 'Any period; the time window, weekdays and road classes stay the same', icon: 'calendar', onClick: chooseDays });
    if (D.cmpQ) items.push('-', { label: 'Stop comparing', icon: 'close', onClick: () => { D.cmpQ = null; D.load(); } });
    A.menu(anchor, items);
  }
  function chooseDays() {
    const days = S.days || [];
    const cur = D.cmpQ || {};
    const a = el('input.input', { type: 'date', value: cur.dateFrom || days[0] || '' }), b = el('input.input', { type: 'date', value: cur.dateTo || days[days.length - 1] || '' });
    const m = A.modal({
      title: 'Compare with another period', sub: 'Period B: the same time window, weekdays and road classes as the filter, on these days', cls: 'db-cmpm',
      body: el('div.db-cmpm-b', el('div.grid2', el('div.field', el('label', 'First day'), a), el('div.field', el('label', 'Last day'), b)),
        el('div.faint', days.length ? `Snapshots exist from ${fmt.dmy(days[0])} to ${fmt.dmy(days[days.length - 1])}.` : 'This project has no snapshots yet.')),
      footer: [el('div.spacer'), el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', { onclick: () => {
        if (!a.value || !b.value) { toast('Choose the first and last day.', 'err'); return; }
        const [f, t] = a.value <= b.value ? [a.value, b.value] : [b.value, a.value];
        m.close(); D.cmpQ = { dateFrom: f, dateTo: t }; D.load();
      } }, 'Compare')],
    });
  }

  // ---------------- exports ----------------
  function exportMenu(anchor) {
    const d = D.data, V = A._lv;
    const has = !!(d && d.frames.length);
    const q = V.apiQ();
    const report = kind => A.busy(anchor, async () => {
      const r = await argus.dash.report(S.project.id, q, { format: kind, compare: D.cmpQ ? Object.assign({}, q, { dateFrom: D.cmpQ.dateFrom, dateTo: D.cmpQ.dateTo }) : null, labels: { a: V.describeQ(), b: D.cmpQ ? bLabel() : '' } });
      if (r) toast(`Report saved: ${r.target}`, 'ok', { actions: [{ label: 'Open', onClick: () => argus.openPath(r.target) }, { label: 'Show in folder', onClick: () => argus.showItem(r.target) }] });
    }, kind === 'pdf' ? 'Writing the PDF…' : 'Writing the report…');
    A.menu(anchor, [
      { label: 'Report (PDF)', icon: 'file', sub: 'Key figures, charts, tables, methodology and limitations for this selection', disabled: !has, onClick: () => report('pdf') },
      { label: 'Report (HTML)', icon: 'globe', sub: 'The same report as one web page with chart tooltips; opens in any browser', disabled: !has, onClick: () => report('html') },
      '-',
      { label: 'Analysis workbook (Excel)', icon: 'table', sub: 'Every table for this selection: snapshots, corridors, hotspots, wards, links', disabled: !has, onClick: () => A.busy(anchor, () => A.runExport({ format: 'xlsx', filters: { dateFrom: q.dateFrom, dateTo: q.dateTo, timeFrom: q.from, timeTo: q.to, dows: q.dows, classes: q.classes, minSeverity: 2 }, options: { charts: true } }), 'Exporting…') },
      { label: 'Time-lapse video (MP4)', icon: 'video', sub: has ? `The ${d.frames.length} snapshot${d.frames.length === 1 ? '' : 's'} of this selection` : 'No snapshots in this selection', disabled: !has, onClick: () => {
        const keys = new Set(d.frames.map(f => f.date + f.hhmm));
        A.exportVideo({ frames: S.frames.filter(f => keys.has(f.date + f.hhmm)) });
      } },
    ]);
  }
})();
