'use strict';
/* Links view: link map coloured by a metric, sortable / filterable table, inspector with attributes, matching
   confidence, metrics, per-snapshot series and hourly profile, manual corrections with audit trail, compare. */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S;
  const { num, hh, pctN, linkName } = A.kit, { K } = A.linkData;
  const LMETRICS = {
    freq: ['Congestion frequency', pctN, 1, 'Congested valid observations / valid observations'],
    meanCong: ['Mean congested share', pctN, 1, 'Mean share of the observed length that was slow or worse'],
    index: ['Link congestion index', v => num(v, 1), 100, '100 × severity-weighted share of observed length'],
    heavyFreq: ['Heavy-or-severe frequency', pctN, 1, 'Share of valid observations with heavy or severe traffic'],
    coverage: ['Mean coverage', pctN, 1, 'Mean observed share of the link length'],
  };
  const CONF = { high: 'High', medium: 'Medium', low: 'Low', verified: 'Verified', excluded: 'Excluded' };
  const CONF_TIP = {
    high: 'No parallel road nearby and at least 10 valid observations.', medium: 'Some length near a parallel road, or 3–9 valid observations.',
    low: 'Much of the link runs within 10 m of a parallel road (its colour may belong to the other road), or fewer than 3 valid observations.',
    verified: 'Matching checked against the imagery and marked as verified.', excluded: 'Excluded from analysis by a manual correction.',
  };
  K.metricLabel = () => LMETRICS[K.metric][0];
  A.bus.on('figures', () => { if (S.view === 'links') K.load(); });
  function exportMenu(anchor) {
    const run = (kind, o) => A.linkData.runExport(anchor, kind, o);
    A.menu(anchor, [
      { label: 'Links table (CSV)', icon: 'table', onClick: () => run('links-csv') },
      { label: 'Ward and link workbook (Excel)', icon: 'table', onClick: () => run('links-xlsx') },
      { label: 'Links with metrics (GeoJSON)', icon: 'road', onClick: () => run('links-geojson') },
      { label: 'Links with metrics (KML)', icon: 'globe', sub: `Coloured by ${K.metricLabel()}`, onClick: () => run('links-kml', { metric: K.metric }) },
    ]);
  }

  A.initLinks = function () {
    const v = $('#view-links');
    v.append(el('div.vhead', el('h1', 'Links'), el('span#lkSub.sub', ''), el('div.spacer'),
      el('button.btn', { title: 'Start–end paths (for example the travel-time subpaths of a traffic model) analysed along their road route', onclick: () => A.subpaths && A.subpaths.open() }, icon('road', 's16'), 'Subpaths'),
      el('button.btn', { title: 'External link networks (a city GIS layer, a model network…) matched to Argus links', onclick: () => A.extLinks && A.extLinks.open() }, icon('layersplus', 's16'), 'Link sets'),
      el('button#lkCmp.btn', { title: 'Compare the links ticked in the table', onclick: compareLinks, disabled: true }, icon('chart', 's16'), 'Compare'),
      el('button.btn', { title: 'Export the link analysis', onclick: e => exportMenu(e.currentTarget) }, icon('download', 's16'), 'Export', icon('down', 's14')),
      el('button.btn.ghost.icon', { title: 'Analysis settings (thresholds and index weights)', onclick: A.linkData.openSettings }, icon('sliders'))));
    v.append(el('div#lkFilters'), el('div.lv-prep#lkPrep'));
    v.append(el('div.vbody', el('div.mapwrap', el('div#lkMap', { style: { position: 'absolute', inset: 0 } }), el('div#lkMetric.lv-metric'), el('div#lkLegend.lv-legend')), el('div.panel.lv-panel.lv-wide', el('div#lkPanel.panel-scroll'))));
    K.map = L.map($('#lkMap'), { zoomControl: false, preferCanvas: true, zoomSnap: 0.25 });
    L.control.zoom({ position: 'bottomright' }).addTo(K.map);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(K.map);
    A.basemap(K.map);
    K.map.setView([20.59, 78.96], 5);
    K.renderer = L.canvas({ padding: 0.3, tolerance: 6 });
    new ResizeObserver(() => K.map.invalidateSize()).observe($('#lkMap'));
    K.layer = L.layerGroup().addTo(K.map);
    A.bus.on('view', vw => { if (vw === 'links') setTimeout(() => { K.map.invalidateSize(); K.load(); }, 30); });
  };
  // Opens the Links view on one link (from the Wards view, chat, …).
  A.openLink = id => { K.sel = id; K.zoomTo = id; if (S.view === 'links') K.load(); else A.setView('links'); };

  K.load = async function () {
    if (!S.project || !$('#lkFilters')) return;
    clear($('#lkFilters')).append(A.filter.filterBar(() => K.load()));
    const my = ++K.seq;
    A.linkData.showLoading('lk', K);
    let d, g;
    try { [d, g] = await Promise.all([A.linkData.getData(), A.linkData.getGeom()]); } catch (e) { if (my === K.seq) { $('#lkPanel').classList.remove('lv-loading'); toast(e.message, 'err'); } return; }
    if (my !== K.seq) return;
    $('#lkPanel').classList.remove('lv-loading');
    K.data = d; K.geom = g;
    K.rows = d && d.links ? new Map(d.links.map(l => [l.id, l])) : new Map();
    A.linkData.renderPrep(); A.linkData.maybeAutoPrep(d);
    render();
  };
  function render() {
    const d = K.data, panel = clear($('#lkPanel'));
    K.layer.clearLayers(); K.lines.clear(); clear($('#lkLegend')); clear($('#lkMetric'));
    const t = d && d.totals;
    $('#lkSub').textContent = t ? `${t.links.toLocaleString('en-IN')} links · ${t.linksAnalysed.toLocaleString('en-IN')} with valid observations · ${t.linksRanked.toLocaleString('en-IN')} ranked · ${A.filter.describeQ()}` : '';
    const msg = A.linkData.common(d);
    if (msg && (!d || d.none)) { A.linkData.showArea(K.map, K.layer, K); panel.append(msg); return; }
    drawMap();
    if (A.subpaths && A.subpaths.active()) { A.subpaths.render(panel, msg); return; }   // subpaths (start–end paths) are open
    if (msg) { panel.append(msg); return; }
    if (A.extLinks && A.extLinks.active()) { A.extLinks.render(panel); return; }   // an external link set is open
    if (K.sel && K.rows.has(K.sel)) renderInspector(K.sel); else { K.sel = null; renderTable(); }
    if (K.zoomTo) { zoomToLink(K.zoomTo); K.zoomTo = null; }
  }
  function styleOf(r, sel, cls) {
    if (!r) return { color: '#C5CED8', weight: 1, opacity: 0.6, dashArray: null };
    if (r.excluded) return { color: '#8595A6', weight: sel ? 5 : 2, opacity: 0.9, dashArray: '4 4' };
    const v = r.ranked ? r[K.metric] : null;
    const k = cls.k(v);
    const base = k < 0 ? { color: r.valid ? '#9AA6B2' : '#C5CED8', weight: r.valid ? 1.6 : 1, opacity: r.valid ? 0.8 : 0.55 } : { color: A.kit.RAMP5[k], weight: 2 + k * 0.6, opacity: 0.95 };
    if (sel) return Object.assign(base, { weight: base.weight + 4, color: k < 0 ? '#12263A' : base.color });
    return Object.assign(base, { dashArray: null });
  }
  function drawMap() {
    const g = K.geom;
    if (!g) return;
    const cls = A.kit.classes5(K.data.links.filter(r => r.ranked).map(r => r[K.metric]));
    K.cls = cls;
    K.layer.clearLayers(); K.lines.clear();
    // Unobserved links first, so coloured links draw on top.
    const order = g.list.slice().sort((a, b) => { const ra = K.rows.get(a.id), rb = K.rows.get(b.id); return ((ra && ra.ranked) ? 1 : 0) - ((rb && rb.ranked) ? 1 : 0) || a.rank - b.rank; });
    for (const l of order) {
      const pts = [];
      for (let i = 0; i < l.g.length; i += 2) pts.push([l.g[i], l.g[i + 1]]);
      const r = K.rows.get(l.id);
      const line = L.polyline(pts, Object.assign({ renderer: K.renderer, interactive: true, bubblingMouseEvents: false }, styleOf(r, K.sel === l.id, cls))).addTo(K.layer);
      line.on('click', () => select(l.id));
      line.on('mouseover', e => { const rr = K.rows.get(l.id); A.tip(e.originalEvent.clientX, e.originalEvent.clientY, el('span', el('b', linkName(l)), el('span.t2', `  ${l.id} · ${fmt.m(l.length)}`), rr && rr.valid ? el('div', `${K.metricLabel()}: ${LMETRICS[K.metric][1](rr[K.metric])} · ${rr.valid} valid obs.`) : el('div.t2', 'No valid observation'))); });
      line.on('mouseout', () => A.tip(0, 0, null));
      K.lines.set(l.id, line);
    }
    A.kit.legend($('#lkLegend'), K.metricLabel() + ' (ranked links)', cls, LMETRICS[K.metric][1]);
    clear($('#lkMetric')).append(el('select.input', { title: 'Colour the links by', onchange: e => { K.metric = e.target.value; restyle(); if (!K.sel) renderTable(); } }, Object.entries(LMETRICS).map(([k, [l]]) => el('option', { value: k, selected: k === K.metric }, l))));
    if (K.fitFor !== S.project.id && g.list.length) {
      const b = S.project.bbox;
      K.map.invalidateSize(); K.map.fitBounds([[b.s, b.w], [b.n, b.e]], { padding: [16, 16] }); K.fitFor = S.project.id;
    }
  }
  function restyle() {
    K.cls = A.kit.classes5(K.data.links.filter(r => r.ranked).map(r => r[K.metric]));
    for (const [id, line] of K.lines) line.setStyle(styleOf(K.rows.get(id), K.sel === id, K.cls));
    A.kit.legend($('#lkLegend'), K.metricLabel() + ' (ranked links)', K.cls, LMETRICS[K.metric][1]);
  }
  function zoomToLink(id) { const line = K.lines.get(id); if (line) K.map.fitBounds(line.getBounds(), { padding: [80, 80], maxZoom: 17 }); }
  function select(id) {
    const prev = K.sel;
    K.sel = id;
    if (prev && K.lines.get(prev)) K.lines.get(prev).setStyle(styleOf(K.rows.get(prev), false, K.cls));
    if (K.lines.get(id)) { K.lines.get(id).setStyle(styleOf(K.rows.get(id), true, K.cls)); K.lines.get(id).bringToFront(); }
    renderInspector(id);
  }

  // ---------------- table ----------------
  function filtered() {
    const s = K.search.trim().toLowerCase();
    const [k, dir] = K.sort;
    return K.data.links.filter(r => (!K.rankedOnly || r.ranked || r.excluded) && (!K.ward || r.ward === K.ward) && (!K.conf || r.conf === K.conf) &&
      (!s || (r.name || '').toLowerCase().includes(s) || (r.ref || '').toLowerCase().includes(s) || r.id.toLowerCase().includes(s) || (r.ways || []).some(w => String(w) === s.replace(/^way\/?/, ''))))
      .sort((a, b) => {
        const x = k === 'name' ? linkName(a) : a[k], y = k === 'name' ? linkName(b) : b[k];
        if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
        return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir || b.length - a.length;
      });
  }
  // What the explanations need: the analysis on the screen, the link (none: all links), and its snapshots, read on demand.
  function kInfo(id, link) {
    return A.explain.icon(id, () => {
      const l = link ? link() : null;
      return { fig: 'link', r: K.data, l, g: l && K.geom ? K.geom.byId.get(l.id) : null, load: l && l.valid ? async x => { x.series = ((await argus.links.series(S.project.id, l.id, A.filter.apiQ())) || {}).series || []; } : null };
    });
  }
  function renderTable() {
    const d = K.data, panel = clear($('#lkPanel'));
    const t = d.totals;
    panel.append(el('div.sect', el('div.lv-kpis',
      A.kit.kpi('Links', t.links.toLocaleString('en-IN'), `${num(t.linkAnalysedKm, 1)} km observed`, '', kInfo('link.count')),
      A.kit.kpi('With valid observations', t.linksAnalysed.toLocaleString('en-IN'), `${t.linksRanked.toLocaleString('en-IN')} ranked (≥ ${d.settings.minValidObs})`, '', kInfo('link.valid')),
      A.kit.kpi('Recurring', t.linksRecurring.toLocaleString('en-IN'), 'frequency ≥ 50%', '', kInfo('kpi.recurringLinks')),
      A.kit.kpi('Snapshots', `${t.used}`, `every ${Math.round(t.intervalMin)} min`, '', kInfo('dq.interval')))));
    const wards = [...new Set(d.links.map(r => r.ward).filter(Boolean))].sort();
    const wardNames = new Map(d.wards.map(w => [w.ward_id, w.name]));
    const search = el('input.input', { type: 'search', placeholder: 'Search name, road number, link ID or OSM way', value: K.search, oninput: e => { K.search = e.target.value; K.shown = 150; fill(); } });
    const wardSel = el('select.input', { title: 'Ward', onchange: e => { K.ward = e.target.value; K.shown = 150; fill(); } }, el('option', { value: '' }, 'All wards'), wards.map(w => el('option', { value: w, selected: K.ward === w }, `${wardNames.get(w) || w} (${w})`)));
    const confSel = el('select.input', { title: 'Confidence', onchange: e => { K.conf = e.target.value; K.shown = 150; fill(); } }, el('option', { value: '' }, 'Any confidence'), Object.entries(CONF).map(([k, l]) => el('option', { value: k, selected: K.conf === k, title: CONF_TIP[k] }, l)));
    const ranked = el('label.lv-check', el('input', { type: 'checkbox', checked: K.rankedOnly, onchange: e => { K.rankedOnly = e.target.checked; K.shown = 150; fill(); } }), el('span', 'Ranked links only'));
    panel.append(el('div.sect.lv-tools', search, el('div.row', { style: { gap: '8px', flexWrap: 'wrap', alignItems: 'center' } }, wards.length ? wardSel : null, confSel, ranked)));
    const cols = [['id', 'Link'], ['name', 'Road'], ['functional', 'Class'], ['length', 'Length'], ['valid', 'Obs.'], ['freq', 'Freq.'], ['index', 'Index'], ['peakHour', 'Peak'], ['conf', 'Conf.']];
    const head = el('tr', el('th', ''), cols.map(([k, l]) => el('th' + (['length', 'valid', 'freq', 'index', 'peakHour'].includes(k) ? '.n' : '') + (K.sort[0] === k ? '.sorted' : ''), { onclick: () => { K.sort = [k, K.sort[0] === k ? -K.sort[1] : (['name', 'id', 'functional', 'conf'].includes(k) ? 1 : -1)]; fill(); } }, l, K.sort[0] === k ? (K.sort[1] > 0 ? ' ▲' : ' ▼') : '', ['id', 'name', 'functional'].includes(k) ? null : kInfo('link.' + k, () => first))));
    let first = null;   // a column is explained with the values of the first link in the list
    const tb = el('tbody');
    const more = el('div', { style: { padding: '8px 12px 16px' } });
    panel.append(el('div', { style: { padding: '0 8px' } }, el('table.tbl.lv-tbl', el('thead', head), tb)), more);
    function fill() {
      clear(tb); clear(more);
      const rows = filtered();
      first = rows.find(r => r.valid) || null;
      for (const r of rows.slice(0, K.shown)) {
        const cb = el('input', { type: 'checkbox', checked: K.cmp.has(r.id), title: 'Tick to compare', onclick: e => e.stopPropagation(), onchange: e => { if (e.target.checked) K.cmp.add(r.id); else K.cmp.delete(r.id); $('#lkCmp').disabled = K.cmp.size < 2; } });
        tb.append(el('tr.r', { onclick: () => { select(r.id); zoomToLink(r.id); } },
          el('td', cb), el('td.mono', r.id), el('td.nm', { title: linkName(r) }, linkName(r)), el('td', { style: { color: 'var(--ink-2)' } }, r.functional),
          el('td.n', fmt.m(r.length)), el('td.n', String(r.valid)), el('td.n', A.kit.pct0(r.freq)), el('td.n', num(r.index, 1)), el('td.n', hh(r.peakHour)),
          el('td', el('span.lv-conf.' + r.conf, { title: CONF_TIP[r.conf] }, CONF[r.conf]))));
      }
      if (!rows.length) tb.append(el('tr', el('td', { colSpan: 10, style: { padding: '16px', color: 'var(--ink-2)' } }, K.rankedOnly ? 'No ranked link matches. Untick "Ranked links only" to see links with few observations.' : 'No link matches the filters.')));
      if (rows.length > K.shown) more.append(el('button.btn.sm', { onclick: () => { K.shown += 300; fill(); } }, `Show more (${(rows.length - K.shown).toLocaleString('en-IN')} more)`));
      else if (rows.length) more.append(el('span.faint', { style: { fontSize: '12px' } }, `${rows.length.toLocaleString('en-IN')} link${rows.length === 1 ? '' : 's'}`));
    }
    fill();
    $('#lkCmp').disabled = K.cmp.size < 2;
  }

  // ---------------- inspector ----------------
  async function renderInspector(id) {
    const r = K.rows.get(id), g = K.geom && K.geom.byId.get(id);
    const panel = clear($('#lkPanel'));
    if (!r || !g) { renderTable(); return; }
    const d = K.data, info = id2 => kInfo(id2, () => r);
    panel.append(el('div.sect', el('button.btn.ghost.sm', { onclick: () => { const prev = K.sel; K.sel = null; if (prev && K.lines.get(prev)) K.lines.get(prev).setStyle(styleOf(K.rows.get(prev), false, K.cls)); renderTable(); } }, icon('prev', 's14'), 'All links'),
      el('div.big-name', { style: { marginTop: '8px' } }, linkName(r)),
      el('div.tags', [el('span.tagc.mono.selectable', r.id), el('span.tagc', g.functional), el('span.tagc', g.oneway ? 'One-way' : 'Two-way'), el('span.tagc', fmt.m(g.length)),
        g.bridge ? el('span.tagc', 'Bridge / flyover') : null, g.tunnel ? el('span.tagc', 'Tunnel / underpass') : null, g.roundabout ? el('span.tagc', 'Roundabout') : null,
        el('span.lv-conf.' + r.conf, { title: CONF_TIP[r.conf] }, `${CONF[r.conf]} confidence`)])));
    if (r.excluded) panel.append(el('div.sect', el('div.notice', icon('warn', 's16'), el('div', 'Excluded from analysis by a manual correction: this link is left out of link and ward metrics. Its length is not counted as free flow.'))));
    // Metrics
    if (r.valid) {
      panel.append(el('div.sect', el('div.lv-kpis',
        A.kit.kpi('Frequency', pctN(r.freq), `${r.cong} of ${r.valid} valid obs.`, '', info('link.freq')),
        A.kit.kpi('Mean congested share', pctN(r.meanCong), `index ${num(r.index, 1)}`, '', info('link.meanCong')),
        A.kit.kpi('Heavy or severe', pctN(r.heavyFreq), 'of valid observations', '', info('link.heavyFreq')),
        A.kit.kpi('Congested time', `${num(r.congHours, 1)} h`, `peak hour ${hh(r.peakHour)}`, '', info('link.congHours')),
        A.kit.kpi('Coverage', pctN(r.coverage), `seen in ${r.seen} snapshots`, '', info('link.coverage')),
        A.kit.kpi('Worst snapshot', r.peak ? `${fmt.dmy(r.peak.date)} ${fmt.hhmm(r.peak.hhmm)}` : '–', r.peak ? `${pctN(r.peak.share)} congested` : '', '', info('link.peak')))));
      const worst = panel.querySelectorAll('.lv-kpi')[5];
      if (r.peak && worst) { worst.classList.add('click'); worst.title = 'Open this snapshot'; worst.onclick = () => A.goTo(r.peak.date, r.peak.hhmm).then(() => A.setView('network')); }
    } else {
      panel.append(el('div.sect', el('div.notice', icon('info', 's16'), el('div', r.seen ? `Traffic colour covered less than ${Math.round(d.settings.linkMinCoverage * 100)}% of this link in every snapshot (${r.seen} partial). Partial observations are not used.` : 'No traffic colour was seen on this link in the selected snapshots: the provider may not colour this road. It is not treated as free-flowing.'))));
    }
    const seriesBox = el('div.sect', el('div.faint', 'Reading the snapshots…'));
    panel.append(seriesBox);
    // Network attributes
    const wardNames = new Map(d.wards.map(w => [w.ward_id, w.name]));
    const kv = (k, v, id) => [el('div.k', k, id ? info(id) : null), el('div', v)];
    panel.append(el('div.sect', el('div.sect-h', icon('road', 's14'), 'Network (OpenStreetMap)'), el('div.kv',
      ...kv('OSM ways', el('span', (g.ways || []).map((w, i) => [i ? ', ' : '', el('a', { href: '#', title: 'Open the way on openstreetmap.org', onclick: e => { e.preventDefault(); argus.openExternal(`https://www.openstreetmap.org/way/${w}`); } }, String(w))]))),
      ...kv('Road', [g.name || (g.ref ? '' : 'No name or number tagged'), g.ref ? (g.name ? ` (${g.ref})` : g.ref) : '', ` · highway=${g.hw}`].join('')),
      ...kv('Direction', g.oneway ? 'One-way, in the drawing direction (forward)' : 'Two-way: the traffic map colour of both directions is combined', 'link.dir'),
      ...kv('Lanes / limit', `${g.lanes ? g.lanes + ' lanes' : 'lanes not tagged'} · ${g.maxspeed ? 'limit ' + g.maxspeed : 'no limit tagged'}`),
      ...kv('From', g.fromJunction ? g.fromJunction.label : 'Road end or minor junction'),
      ...kv('To', g.toJunction ? g.toJunction.label : 'Road end or minor junction'),
      ...kv('Wards', g.wards && g.wards.length ? g.wards.map(([w, m]) => `${wardNames.get(w) || w} ${fmt.m(m)}`).join(' · ') : 'Outside every ward'),
      ...kv('Study area', `${fmt.m(g.inArea)} of ${fmt.m(g.length)} inside`, 'link.length'),
      ...kv('Land use', g.landuse ? String(g.landuse).replace(/_/g, ' ') : '–'))));
    // Matching
    panel.append(el('div.sect', el('div.sect-h', icon('target', 's14'), 'Matching'), el('div.kv',
      ...kv('Geometry', `${{ high: 'High', medium: 'Medium', low: 'Low' }[g.match]}: ${pctN(g.amb)} of the length runs within 10 m of a parallel road that does not join it here${g.amb >= 0.1 ? ' (its traffic colour may belong to that road)' : ''}.`, 'link.amb'),
      ...kv('Observations', `${r.valid} valid (${{ high: 'enough', medium: 'limited', low: 'too few to rank' }[r.sufficiency]})`, 'link.valid'),
      ...kv('Overall', el('span.lv-conf.' + r.conf, CONF[r.conf]), 'link.conf'))));
    const corrBox = el('div.sect', el('div.sect-h', icon('edit', 's14'), 'Corrections'), el('div.faint', 'Reading…'));
    panel.append(corrBox);
    // Async parts: per-snapshot series, corrections and ID history.
    const my = id;
    try {
      const [ser, corr, reg] = await Promise.all([argus.links.series(S.project.id, id, A.filter.apiQ()), argus.links.corrections(S.project.id, id), argus.links.registry(S.project.id, id)]);
      if (K.sel !== my) return;
      renderSeries(seriesBox, r, ser);
      renderCorrections(corrBox, r, corr, reg);
    } catch (e) { if (K.sel === my) { clear(seriesBox).append(el('div.faint', e.message)); } }
  }
  function renderSeries(box, r, ser) {
    clear(box);
    const s = (ser && ser.series) || [];
    if (!s.length) { box.append(el('div.faint', 'No snapshots in the selection.')); return; }
    const valid = s.filter(x => x.valid), x = { fig: 'link', r: K.data, l: r, series: s }, info = id => A.explain.icon(id, () => x), note = kind => A.explain.chartNote(ArgusFigures.note(kind, x)) || '';
    box.append(el('div.sect-h', icon('chart', 's14'), 'Congested share by snapshot', info('link.meanCong'), el('span.r.faint', `${valid.length} valid of ${s.length}`)));
    if (valid.length) {
      const cv = el('canvas', { style: { width: '100%', height: '140px', display: 'block' } });
      box.append(cv);
      const { pts, opts } = A.daySeries(valid, x => x.congShare * 100);
      requestAnimationFrame(() => A.lineChart(cv, pts, Object.assign({
        pad: { l: 34, r: 8, t: 8, b: 18 }, color: '#E5483B', yMin: 100,
        yFmt: t => `${Math.round(t)}%`, tipFmt: p => el('span', el('b', `${p.y.toFixed(0)}% congested`), el('span.t2', `  ${fmt.dmy(p.f.date)} ${fmt.hhmm(p.f.hhmm)} · ${Math.round(p.f.coverage * 100)}% observed`)),
        onPick: p => A.goTo(p.f.date, p.f.hhmm),
      }, opts)));
      box.append(note('link'));
      // Frequency by hour.
      const byH = new Map();
      for (const x of valid) { const h = +x.hhmm.slice(0, 2); const a = byH.get(h) || [0, 0]; a[0]++; if (x.congested) a[1]++; byH.set(h, a); }
      const series = [{ name: 'Frequency', color: '#E5483B', pts: [...byH.entries()].sort((a, b) => a[0] - b[0]).map(([h, [n, c]]) => ({ x: h, y: c / n, n })) }];
      const hc = el('canvas.lv-chart', { style: { height: '120px' } });
      box.append(el('div.sect-h', { style: { marginTop: '10px' } }, 'Congestion frequency by hour', info('link.peakHour')), hc, note('linkHours'));
      A.kit.hourChart(hc, series, { ymax: 1, fmt: v => `${Math.round(v * 100)}%` });
    }
    const invalid = s.length - valid.length;
    if (invalid) box.append(el('div.faint', { style: { fontSize: '12px', marginTop: '6px' } }, `${invalid} snapshot${invalid === 1 ? '' : 's'} without a valid observation of this link (less than ${Math.round(K.data.settings.linkMinCoverage * 100)}% of its length coloured) are left out, not counted as free flow.`));
  }
  function renderCorrections(box, r, corr, reg) {
    clear(box);
    box.append(el('div.sect-h', icon('edit', 's14'), 'Corrections', el('span.r.faint', 'every change is recorded')));
    const excluded = corr.excluded.includes(r.id), verified = corr.verified.includes(r.id);
    const act = (action, needReason, title) => async () => {
      let reason = '';
      if (needReason !== false) { reason = await askReason(title, needReason === 'required'); if (reason == null) return; }
      try { await argus.links.correct(S.project.id, { action, ids: [r.id], reason }); } catch (e) { toast(e.message, 'err'); return; }
      toast('Correction recorded');
      A.linkData.invalidate(); K.load();
    };
    box.append(el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } },
      excluded ? el('button.btn.sm', { onclick: act('include', 'optional', 'Include this link again') }, icon('check', 's14'), 'Include again')
        : el('button.btn.sm', { title: 'Leave this link out of link and ward metrics (wrong matching)', onclick: act('exclude', 'required', 'Exclude this link from analysis') }, icon('close', 's14'), 'Exclude from analysis…'),
      verified ? el('button.btn.sm', { onclick: act('unverify', 'optional', 'Remove the verification') }, 'Remove verification')
        : el('button.btn.sm', { title: 'You checked the matching against the imagery', onclick: act('verify', 'optional', 'Mark the matching as verified') }, icon('check', 's14'), 'Mark verified'),
      el('button.btn.sm', { onclick: act('note', 'required', 'Add a note to this link') }, icon('edit', 's14'), 'Add note…'),
      A.openValidation ? el('button.btn.sm', { title: 'Validation comparisons and review items on this link', onclick: () => A.openValidation({ link: r.id }) }, icon('shield', 's14'), 'Validation') : null));
    if (corr.notes[r.id]) box.append(el('div.notice', { style: { marginTop: '8px' } }, icon('info', 's16'), el('div', corr.notes[r.id])));
    const list = corr.entries.slice().reverse();
    if (list.length) {
      const NAMES = { exclude: 'Excluded', include: 'Included again', verify: 'Verified', unverify: 'Verification removed', note: 'Note' };
      box.append(el('div.lv-audit', list.map(e => el('div', el('span.t2', `#${e.seq} · ${fmt.dmyhm(e.at)}`), ' ', el('b', NAMES[e.action] || e.action), e.reason ? `: ${e.reason}` : '', e.by ? el('span.t2', ` · ${e.by}`) : null))));
    } else box.append(el('div.faint', { style: { fontSize: '12px', marginTop: '8px' } }, 'No corrections for this link.'));
    if (reg && reg.crosswalk && reg.crosswalk.length) {
      box.append(el('div.sect-h', { style: { marginTop: '12px' } }, 'ID history'), el('div.lv-audit', reg.crosswalk.map(c => el('div', c.from === r.id ? `Retired in network version ${c.g}; covered by ${c.to.map(t => `${t[0]} (${Math.round(t[1] * 100)}%)`).join(', ') || 'no current link'}` : `Replaces ${c.from}${c.name ? ` (${c.name})` : ''} from network version ${c.g} (${Math.round((c.to.find(t => t[0] === r.id) || [0, 0])[1] * 100)}% of it)`))));
    }
  }
  function askReason(title, required) {
    return new Promise(res => {
      let done = false;
      const ta = el('textarea.input', { rows: 3, placeholder: required ? 'Reason (required), e.g. "service road beside the flyover picks up the flyover colour"' : 'Reason (optional)', style: { width: '100%' } });
      const m = A.modal({
        title, body: el('div', ta), cls: 'lv-reason', onClose: () => { if (!done) res(null); },
        footer: [el('div.spacer'), el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', { onclick: () => { const v = ta.value.trim(); if (required && !v) { ta.focus(); toast('Please give a reason', 'err'); return; } done = true; m.close(); res(v); } }, 'Save')],
      });
      setTimeout(() => ta.focus(), 30);
    });
  }

  // ---------------- compare ----------------
  async function compareLinks() {
    const ids = [...K.cmp].slice(0, 6);
    const rows = ids.map(id => K.rows.get(id)).filter(Boolean);
    if (rows.length < 2) return;
    const defs = [['Road', r => linkName(r)], ['Class', r => r.functional], ['Length', r => fmt.m(r.length), 'link.length'], ['Valid observations', r => r.valid, 'link.valid'], ['Frequency', r => pctN(r.freq), 'link.freq'], ['Heavy or severe', r => pctN(r.heavyFreq), 'link.heavyFreq'],
      ['Mean congested share', r => pctN(r.meanCong), 'link.meanCong'], ['Index', r => num(r.index, 1), 'link.index'], ['Congested time', r => `${num(r.congHours, 1)} h`, 'link.congHours'], ['Peak hour', r => hh(r.peakHour), 'link.peakHour'], ['Confidence', r => CONF[r.conf], 'link.conf']];
    const cv = el('canvas.lv-chart', { style: { height: '200px' } });
    const legendBox = el('div');
    const body = el('div', el('table.tbl.lv-cmp', el('thead', el('tr', el('th', ''), rows.map((r, i) => el('th.n', el('span.lv-dot', { style: { background: A.kit.PAL[i] } }), r.id)))),
      el('tbody', defs.map(([l, f, id]) => el('tr', el('td', l, id ? kInfo(id, () => rows[0]) : null), rows.map(r => el('td.n', String(f(r)))))))),
    el('div.sect-h', { style: { marginTop: '16px' } }, 'Congestion frequency by hour', kInfo('link.freq', () => rows[0])), legendBox, cv);
    A.modal({ title: 'Compare links', sub: A.filter.describeQ(), body, cls: 'lv-cmpm' });
    const all = await Promise.all(rows.map(r => argus.links.series(S.project.id, r.id, A.filter.apiQ())));
    const series = rows.map((r, i) => {
      const byH = new Map();
      for (const x of ((all[i] && all[i].series) || []).filter(x => x.valid)) { const h = +x.hhmm.slice(0, 2); const a = byH.get(h) || [0, 0]; a[0]++; if (x.congested) a[1]++; byH.set(h, a); }
      return { name: r.id, color: A.kit.PAL[i], pts: [...byH.entries()].sort((a, b) => a[0] - b[0]).map(([h, [n, c]]) => ({ x: h, y: c / n, n })) };
    });
    legendBox.append(A.kit.legendRow(series));
    A.kit.hourChart(cv, series, { ymax: 1, fmt: v => `${Math.round(v * 100)}%` });
  }
})();
