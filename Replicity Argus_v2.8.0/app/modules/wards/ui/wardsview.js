'use strict';
/* Wards screen: map coloured by a figure, ranking, detail of one ward (hours, weekdays, days, road classes, land use,
   recurring and top links, junctions), comparison and exports. The figures come from the links module (A.linkData). */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S, LD = A.linkData;
  const { num, hh, pctN, pct0, PAL, DOWN, RAMP5, hourChart, legendRow, legend, bars, kpi, emptyMsg, classes5, linkName } = A.kit;
  const { q, saveQ, describeQ, filterBar } = A.filter;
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
      el('button.btn', { title: 'Export the ward analysis', onclick: e => exportMenu(e.currentTarget) }, icon('download', 's16'), 'Export', icon('down', 's14')),
      el('button.btn.ghost.icon', { title: 'Analysis settings (thresholds and index weights)', onclick: () => LD.openSettings() }, icon('sliders'))));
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
    LD.showLoading('wd', W);
    let d, wd;
    try { [d, wd] = await Promise.all([LD.getData(), A.wardsData(true)]); } catch (e) { if (my === W.seq) { $('#wdPanel').classList.remove('lv-loading'); toast(e.message, 'err'); } return; }
    if (my !== W.seq) return;
    $('#wdPanel').classList.remove('lv-loading');
    W.data = d; W.wards = wd;
    LD.renderPrep(); LD.maybeAutoPrep(d);
    renderWards();
  };
  function renderWards() {
    const d = W.data, wd = W.wards, panel = $('#wdPanel');
    clear(panel); W.layer.clearLayers(); clear($('#wdLegend')); clear($('#wdMetric'));
    $('#wdSub').textContent = d && d.totals ? `${fmt.count(d.wards.length, 'ward')} · ${fmt.count(d.totals.used, 'snapshot')} · ${describeQ()}` : '';
    const msg = LD.common(d);
    if (!wd || !wd.features || !wd.features.length) {
      LD.showArea(W.map, W.layer, W);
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
    if (!LD.common(W.data)) renderWardDetail(id);
  }
  // What the explanations need: the analysis on the screen and the ward shown (none: all wards together).
  const wCtx = w => ({ fig: 'ward', r: W.data, w: w || null });
  const wInfo = (id, w) => A.explain.icon(id, () => wCtx(w));
  function renderRanking() {
    const d = W.data, panel = clear($('#wdPanel'));
    const t = d.totals;
    panel.append(el('div.sect', el('div.lv-kpis',
      kpi('Area WCI', num(t.wci, 1), `${t.wards} wards`, '', wInfo('area.wci')),
      kpi('Congested share', pctN(t.pctCongested), 'of observed road length', '', wInfo('ward.pctCongested')),
      kpi('Analysed road', `${num(t.analysedKm, 1)} km`, `of ${num(t.roadKm, 1)} km in wards`, '', wInfo('ward.coverage')),
      kpi('Valid ward snapshots', `${t.wardSnapshotsValid} / ${t.wardSnapshots}`, t.wardSnapshots ? pctN(t.wardSnapshotsValid / t.wardSnapshots) : '', '', wInfo('ward.valid')))));
    const search = el('input.input', { type: 'search', placeholder: 'Search wards by name or ID', value: W.search, oninput: e => { W.search = e.target.value; fill(); } });
    panel.append(el('div.sect', { style: { paddingBottom: '6px' } }, el('div.row', { style: { gap: '8px' } }, search)));
    const cols = [['rank', '#'], ['name', 'Ward'], ['wci', 'WCI'], ['pctCongested', 'Cong.'], ['frequency', 'Freq.'], ['coverage', 'Cov.'], ['peakHour', 'Peak']];
    // A column is explained with the values of the ward at the top of the ranking.
    const top = d.wards.find(w => w.rank === 1) || null;
    const head = el('tr', el('th', ''), cols.map(([k, l]) => el('th' + (k !== 'name' ? '.n' : '') + (W.sort[0] === k ? '.sorted' : ''), { title: k === 'name' ? 'Ward' : (METRICS[k] || [])[2] || '', onclick: () => { W.sort = [k, W.sort[0] === k ? -W.sort[1] : (k === 'name' || k === 'rank' ? 1 : -1)]; fill(); } }, l, W.sort[0] === k ? (W.sort[1] > 0 ? ' ▲' : ' ▼') : '', k === 'name' ? null : wInfo('ward.' + k, top))));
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
    panel.append(el('div.sect.faint', { style: { fontSize: '12px' } }, `WCI and shares use only valid ward snapshots (at least ${Math.round(d.settings.wardMinCoverage * 100)}% of the analysed road length observed). Missing traffic colour is never counted as free flow. Settings: `, el('a', { href: '#', onclick: e => { e.preventDefault(); LD.openSettings(); } }, 'thresholds and weights'), '.'));
  }
  function renderWardDetail(id) {
    const d = W.data, w = d.wards.find(x => x.ward_id === id);
    const ft = W.wards.features.find(f => f.id === id);
    const panel = clear($('#wdPanel'));
    if (!w) { renderRanking(); return; }
    const p = (ft && ft.properties) || {}, info = id => wInfo(id, w), note = kind => A.explain.chartNote(ArgusFigures.note(kind, wCtx(w)));
    panel.append(el('div.sect', el('button.btn.ghost.sm', { onclick: () => { W.sel = null; drawWardMap(); renderRanking(); } }, icon('prev', 's14'), 'All wards'),
      A.openValidation ? el('button.btn.ghost.sm', { title: 'Validation comparisons and review items in this ward', onclick: () => A.openValidation({ ward: w.name || w.ward_id }) }, icon('shield', 's14'), 'Validation') : null,
      el('div.big-name', { style: { marginTop: '8px' } }, w.name),
      el('div.tags', [w.ward_id, p.ward_no != null ? `No. ${p.ward_no}` : null, p.area_km2 != null ? `${p.area_km2.toFixed(2)} km²` : null, `${num(w.roadKm, 1)} km of road`, w.rank ? `rank ${w.rank} of ${d.wards.filter(x => x.rank).length}` : 'not ranked'].filter(Boolean).map(t => el('span.tagc', t)))));
    if (!w.valid) {
      panel.append(el('div.sect', el('div.notice', icon('warn', 's16'), el('div', w.analysedKm > 0 ? `No valid snapshot for this ward in the selection: in every snapshot less than ${Math.round(d.settings.wardMinCoverage * 100)}% of its analysed road length had traffic colour.` : 'No traffic colour was seen on the roads of this ward in the selected snapshots (outside the captured area, or no traffic data on its roads).'))));
      return;
    }
    panel.append(el('div.sect', el('div.lv-kpis',
      kpi('WCI', num(w.wci, 1), w.rank ? `rank ${w.rank}` : '', '', info('ward.wci')),
      kpi('Congested share', pctN(w.pctCongested), `heavy ${pctN(w.pctHeavy)} · severe ${pctN(w.pctSevere)}`, '', info('ward.pctCongested')),
      kpi('Frequency', pctN(w.frequency), `≥ ${Math.round(d.settings.wardCongShare * 100)}% congested`, '', info('ward.frequency')),
      kpi('Congested length', `${num(w.congestedKm, 2)} km`, 'mean per valid snapshot', '', info('ward.congestedKm')),
      kpi('Coverage', pctN(w.coverage), `${num(w.analysedKm, 1)} of ${num(w.roadKm, 1)} km`, '', info('ward.coverage')),
      kpi('Valid snapshots', `${w.valid} / ${w.snapshots}`, pctN(w.validShare), '', info('ward.valid')),
      kpi('Peak hour', hh(w.peakHour), 'highest mean congested share', '', info('ward.peakHour')),
      kpi('Worst snapshot', w.peak ? `${fmt.dmy(w.peak.date)} ${fmt.hhmm(w.peak.hhmm)}` : '–', w.peak ? `${num(w.peak.congestedKm, 2)} km congested` : '', 'Click to open this snapshot', info('ward.peak')))));
    const worst = panel.querySelectorAll('.lv-kpi')[7];
    if (w.peak && worst) { worst.classList.add('click'); worst.onclick = () => A.goTo(w.peak.date, w.peak.hhmm).then(() => A.setView('network')); }
    const cv = el('canvas.lv-chart');
    const series = [{ name: w.name, color: PAL[0], pts: w.hourly.map(x => ({ x: x.h, y: x.share, n: x.n })) }];
    panel.append(el('div.sect', el('div.sect-h', icon('chart', 's14'), 'Congested share by hour', info('ward.byTime'), el('span.r.faint', 'mean of valid snapshots')), cv, note('wardHours')));
    hourChart(cv, series, { fmt: v => `${(v * 100).toFixed(0)}%` });
    if (w.dow.length > 1) panel.append(el('div.sect', el('div.sect-h', icon('calendar', 's14'), 'By weekday', info('ward.byTime')), bars(w.dow.map(x => ({ label: DOWN[x.dow], v: x.share, tip: `${x.n} valid snapshots` })), pctN)));
    if (w.daily.length > 1) panel.append(el('div.sect', el('div.sect-h', icon('calendar', 's14'), 'By day', info('ward.byTime')), bars(w.daily.map(x => ({ label: fmt.dmy(x.date), v: x.share, tip: `${x.n} valid snapshots`, onClick: () => { const qq = q(); qq.dateFrom = qq.dateTo = x.date; saveQ(); W.load(); } })), pctN), note('wardDays')));
    if (w.byClass.length) panel.append(el('div.sect', el('div.sect-h', icon('road', 's14'), 'By road class', info('ward.byClass')), el('table.tbl.lv-mini', el('thead', el('tr', el('th', 'Class'), el('th.n', 'Road km'), el('th.n', 'Observed km'), el('th.n', 'Congested'))),
      el('tbody', w.byClass.map(c => el('tr', el('td', c.cls), el('td.n', num(c.roadKm, 1)), el('td.n', num(c.observedKm, 1)), el('td.n', pctN(c.pctCongested))))))));
    if (w.byLanduse && w.byLanduse.length) panel.append(el('div.sect', el('div.sect-h', icon('landuse', 's14'), 'By land use along the road', info('ward.byLanduse'), el('span.r.faint', 'ranked links, length-weighted')), el('table.tbl.lv-mini', el('thead', el('tr', el('th', 'Land use (OSM)'), el('th.n', 'Link km'), el('th.n', 'Mean congested share'))),
      el('tbody', w.byLanduse.slice(0, 8).map(c => el('tr', el('td', c.label), el('td.n', num(c.km, 2)), el('td.n', pctN(c.meanCong))))))));
    const byId = new Map(d.links.map(l => [l.id, l]));
    const linkList = (ids, label, f, id) => {
      if (!ids || !ids.length) return null;
      const first = byId.get(ids[0]);
      return el('div.sect', el('div.sect-h', icon('road', 's14'), label, A.explain.icon(id, () => ({ fig: 'link', r: d, l: first }))), el('div.lv-links', ids.map(i => byId.get(i)).filter(Boolean).map(l => el('div.lv-lk', { onclick: () => A.openLink(l.id) }, el('span.nm', linkName(l), el('span.t2', ` ${l.id} · ${fmt.m(l.length)}`)), el('span.v', f(l))))));
    };
    panel.append(linkList(w.recurring, 'Recurring congested links (frequency ≥ 50%)', l => `${pctN(l.freq)} of ${l.valid}`, 'link.freq') || '',
      linkList(w.top, 'Top links by congested time', l => `${num(l.congHours, 1)} h`, 'link.congHours') || '');
    if (w.junctions && w.junctions.length) panel.append(el('div.sect', el('div.sect-h', icon('junction', 's14'), 'Junctions next to congestion spots', A.explain.icon('junction.recurrence', () => ({ fig: 'junction', r: { frames: Array.from({ length: d.totals.withColour || 0 }, () => ({})) }, j: { label: w.junctions[0].label, frames: w.junctions[0].snapshots, recurrence: w.junctions[0].recurrence } }))),
      el('div.lv-links', w.junctions.map(j => el('div.lv-lk', { onclick: () => { if (j.lat != null) { A.setView('map'); A.focusPoint(j.lat, j.lon, 300); } } }, el('span.nm', j.label), el('span.v', `${j.snapshots} · ${pctN(j.recurrence)}`))))));
    panel.append(el('div.sect', el('div.row', { style: { gap: '8px', flexWrap: 'wrap' } },
      el('button.btn.sm', { onclick: () => { LD.K.ward = id; A.setView('links'); } }, icon('road', 's14'), 'Links of this ward'),
      el('button.btn.sm', { onclick: () => { const l = W.geo.getLayers().find(x => x.feature.id === id); if (l) W.map.fitBounds(l.getBounds(), { padding: [30, 30] }); } }, icon('fit', 's14'), 'Zoom to ward'))),
    el('div.sect.faint', { style: { fontSize: '12px' } }, `${w.valid} of ${w.snapshots} snapshots are valid for this ward (at least ${Math.round(d.settings.wardMinCoverage * 100)}% of its ${num(w.analysedKm, 1)} km analysed road length observed). ${w.spots} congestion spot${w.spots === 1 ? ' was' : 's were'} detected in the ward in the selection.`, info('ward.spots')));
  }
  function compareWards() {
    const d = W.data;
    const ws = [...W.cmp].map(id => d.wards.find(w => w.ward_id === id)).filter(Boolean).slice(0, 6);
    if (ws.length < 2) return;
    // Each row: title, value, explanation (written out for the first ward).
    const rowsDef = [['WCI', w => num(w.wci, 1), 'ward.wci'], ['Rank', w => w.rank || '–', 'ward.rank'], ['Congested share', w => pctN(w.pctCongested), 'ward.pctCongested'], ['Heavy or severe share', w => pctN(w.pctHeavy), 'ward.severity'], ['Congestion frequency', w => pctN(w.frequency), 'ward.frequency'],
      ['Congested km (mean)', w => num(w.congestedKm, 2), 'ward.congestedKm'], ['Road length (km)', w => num(w.roadKm, 1), 'ward.coverage'], ['Analysed length (km)', w => num(w.analysedKm, 1), 'ward.coverage'], ['Coverage', w => pctN(w.coverage), 'ward.coverage'],
      ['Valid snapshots', w => `${w.valid} / ${w.snapshots}`, 'ward.valid'], ['Peak hour', w => hh(w.peakHour), 'ward.peakHour'], ['Worst snapshot', w => (w.peak ? `${fmt.dmy(w.peak.date)} ${fmt.hhmm(w.peak.hhmm)}` : '–'), 'ward.peak'], ['Congestion spots', w => w.spots, 'ward.spots']];
    const series = ws.map((w, i) => ({ name: w.name, color: PAL[i], pts: w.hourly.map(x => ({ x: x.h, y: x.share, n: x.n })) }));
    const cv = el('canvas.lv-chart', { style: { height: '220px' } });
    const body = el('div',
      el('table.tbl.lv-cmp', el('thead', el('tr', el('th', ''), ws.map((w, i) => el('th.n', el('span.lv-dot', { style: { background: PAL[i] } }), w.name)))),
        el('tbody', rowsDef.map(([l, f, id]) => el('tr', el('td', l, wInfo(id, ws[0])), ws.map(w => el('td.n', String(f(w)))))))),
      el('div.sect-h', { style: { marginTop: '16px' } }, 'Congested share by hour', wInfo('ward.byTime', ws[0])), legendRow(series), cv);
    A.modal({ title: 'Compare wards', sub: describeQ(), body, cls: 'lv-cmpm' });
    hourChart(cv, series, { fmt: v => `${(v * 100).toFixed(0)}%` });
  }
  function exportMenu(anchor) {
    const run = (kind, o) => LD.runExport(anchor, kind, o);
    A.menu(anchor, [
      { label: 'Ward ranking (CSV)', icon: 'table', onClick: () => run('wards-csv') },
      { label: 'Ward and link workbook (Excel)', icon: 'table', sub: 'Method and settings, ward ranking, hourly profile, links, corrections', onClick: () => run('wards-xlsx') },
      { label: 'Wards with metrics (GeoJSON)', icon: 'polygon', onClick: () => run('wards-geojson') },
      { label: 'Wards with metrics (KML)', icon: 'globe', sub: `Coloured by ${W.metricLabel()}`, onClick: () => run('wards-kml', { metric: W.metric }) },
    ]);
  }
  A.bus.on('project', () => { W.sel = null; W.cmp.clear(); W.fitFor = null; W.data = null; });
  A.bus.on('studyArea', () => { W.fitFor = null; });
  A.bus.on('figures', () => { if (S.view === 'wards') W.load(); });
})();
