'use strict';
/* Subpaths in the Links view: paths between a start and an end coordinate (for example the travel-time subpaths of a
   traffic model), imported from an Excel workbook or CSV, or typed in / picked on the map. Argus routes each one over
   the OpenStreetMap roads and reads the traffic colour of every 20 m of the route in each selected snapshot.
   Data: argus.subpaths (modules/subpaths/lib/subpaths.js in the analytics worker). Results are derived from map colours: they are not
   travel times or speeds. Unobserved road is never counted as free flow. */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S;
  const { num, hh, pctN } = A.kit, { K } = A.linkData;
  const Y = { on: false, data: null, key: null, ver: 0, sel: null, snap: null, form: null, pick: null, layer: null, lines: new Map(), search: '', filter: '', seq: 0, shown: 80, fitted: null, preview: null };
  const pid = () => S.project && S.project.id;
  const css = (v, f) => { try { return getComputedStyle(document.documentElement).getPropertyValue(v).trim() || f; } catch { return f; } };
  const CLS = () => [css('--line', '#C5CED8'), css('--free', '#1DB97A'), css('--slow', '#F5B731'), css('--heavy', '#E5483B'), css('--severe', '#8C1C1C')];
  const CLASS_NAME = ['Not observed', 'Free flow', 'Slow', 'Heavy', 'Severe'];
  // Colour of a route cell by the share of valid snapshots in which it was congested.
  const FREQ = [[-1, '#B8C2CC', 'Never observed'], [0, '#1DB97A', 'Never congested'], [10, '#F5B731', 'Congested in up to 10%'], [25, '#F08A24', '10–25%'], [50, '#E5483B', '25–50%'], [101, '#8C1C1C', 'More than 50%']];
  const freqColor = v => (v < 0 ? FREQ[0][1] : v === 0 ? FREQ[1][1] : (FREQ.slice(2).find(([lim]) => v <= lim) || FREQ[5])[1]);
  const CHECK = { 'Within 5%': 'high', 'Review (5–10%)': 'medium', 'Mismatch (over 10%)': 'low', 'No reference length': 'medium' };
  const km = m => (m == null ? '–' : m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);
  const ll = p => `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`;
  const label = d => d.name || (d.from && d.to ? `${d.from} → ${d.to}` : d.route || d.ref || d.id);

  A.subpaths = { open, importFlow, active: () => Y.on, render: renderPanel, exit, deactivate: () => { Y.on = false; Y.sel = null; Y.snap = null; Y.form = null; stopPick(); if (Y.layer) Y.layer.clearLayers(); Y.lines.clear(); } };
  A.bus.on('project', () => { Y.on = false; Y.data = null; Y.key = null; Y.sel = null; Y.snap = null; Y.form = null; Y.fitted = null; stopPick(); if (Y.layer) Y.layer.clearLayers(); Y.lines.clear(); });

  function open() {
    if (!pid()) return;
    if (A.extLinks && A.extLinks.active()) A.extLinks.exit();
    Y.on = true; Y.sel = null; Y.snap = null; Y.form = null; Y.fitted = null;
    if (S.view !== 'links') A.setView('links'); else K.load();
  }
  function exit() {
    Y.on = false; Y.sel = null; Y.snap = null; Y.form = null; stopPick();
    if (Y.layer) Y.layer.clearLayers();
    Y.lines.clear();
    if (S.view === 'links') K.load();
  }
  const invalidate = () => { Y.ver++; Y.key = null; };

  // ---------------- data ----------------
  async function getData() {
    const q = A.filter.apiQ();
    const detail = Y.sel && Y.snap ? { id: Y.sel, key: Y.snap } : null;
    const key = [pid(), Y.ver, JSON.stringify(q), detail ? detail.id + detail.key : ''].join('|');
    if (Y.key === key && Y.data) return Y.data;
    const d = await argus.subpaths.analyse(pid(), q, detail);
    Y.key = key;
    return d;
  }
  // Called by the Links view after it drew the Argus links (also after a filter change). msg: its notice, if any.
  async function renderPanel(panel, msg) {
    const my = ++Y.seq;
    clear(panel);
    panel.append(el('div.sect', el('div.faint', 'Routing the subpaths and reading the snapshots…')));
    let d;
    try { d = await getData(); } catch (e) {
      if (my !== Y.seq) return;
      clear(panel);
      panel.append(A.kit.emptyMsg('Subpaths cannot be analysed yet', e.message, [el('button.btn.sm', { onclick: exit }, 'Back to links')]));
      return;
    }
    if (my !== Y.seq || !Y.on) return;
    // The Argus links (their colouring control, legend and click-to-open) do not apply here: only subpaths are drawn.
    clear($('#lkMetric')); clear($('#lkLegend'));
    if (K.layer) { K.layer.clearLayers(); K.lines.clear(); }
    Y.data = d;
    Y.rows = new Map(d.items.map(r => [r.id, r]));
    Y.defs = new Map(d.defs.map(x => [x.id, x]));
    clear(panel);
    if (Y.form) { renderForm(panel); return; }
    drawOverlay();
    if (Y.sel && Y.rows.has(Y.sel)) renderDetail(panel); else { Y.sel = null; Y.snap = null; renderList(panel, msg); }
  }
  const refresh = () => renderPanel(clear($('#lkPanel')));

  // ---------------- map ----------------
  function ensureLayer() { if (!Y.layer) Y.layer = L.layerGroup().addTo(K.map); return Y.layer; }
  function cumOf(g) {
    const c = [0];
    for (let i = 1; i < g.length; i++) {
      const la = (g[i][0] + g[i - 1][0]) / 2 * Math.PI / 180;
      c.push(c[i - 1] + Math.hypot((g[i][0] - g[i - 1][0]) * 111320, (g[i][1] - g[i - 1][1]) * 111320 * Math.cos(la)));
    }
    return c;
  }
  // Part of a polyline between two distances along it.
  function slice(g, cum, a, b) {
    const out = [];
    const at = d => {
      let i = 1;
      while (i < cum.length - 1 && cum[i] < d) i++;
      const t = cum[i] - cum[i - 1] > 0 ? Math.max(0, Math.min(1, (d - cum[i - 1]) / (cum[i] - cum[i - 1]))) : 0;
      return [g[i - 1][0] + t * (g[i][0] - g[i - 1][0]), g[i - 1][1] + t * (g[i][1] - g[i - 1][1])];
    };
    out.push(at(a));
    for (let i = 0; i < g.length; i++) if (cum[i] > a && cum[i] < b) out.push(g[i]);
    out.push(at(b));
    return out;
  }
  function styleOf(r, sel) {
    const s = r.summary;
    const col = !s || s.freq == null ? '#8595A6' : freqColor(Math.round(s.freq * 100));
    const review = r.route.ok && r.route.check && r.route.check !== 'Within 5%';
    return { color: sel ? '#12263A' : col, weight: sel ? 9 : 4.5, opacity: sel ? 0.35 : 0.95, dashArray: review && !sel ? '8 6' : null };
  }
  function marker(p, txt, color) {
    return L.marker([p.lat, p.lon], { interactive: false, icon: L.divIcon({ className: 'sp-pin', html: '', iconSize: [22, 22], iconAnchor: [11, 11] }) }).on('add', e => {
      const n = e.target.getElement();
      if (n) { n.textContent = txt; n.style.background = color; }
    });
  }
  function drawOverlay() {
    const layer = ensureLayer();
    layer.clearLayers(); Y.lines.clear();
    const d = Y.data;
    if (!d) return;
    for (const r of d.items) {
      if (!r.route.ok) continue;
      const def = Y.defs.get(r.id);
      const line = L.polyline(r.route.geom, Object.assign({ renderer: K.renderer, interactive: true, bubblingMouseEvents: false }, styleOf(r, Y.sel === r.id))).addTo(layer);
      line.on('click', () => { if (!Y.form) select(r.id); });
      line.on('mouseover', e => A.tip(e.originalEvent.clientX, e.originalEvent.clientY, el('span', el('b', def.ref), el('span.t2', `  ${label(def)} · ${km(r.route.lengthM)}`),
        el('div', r.summary && r.summary.valid ? `Congested in ${A.kit.pct0(r.summary.freq)} of ${r.summary.valid} valid snapshots · mean congested share ${pctN(r.summary.meanCongShare)}` : 'No valid snapshot'))));
      line.on('mouseout', () => A.tip(0, 0, null));
      Y.lines.set(r.id, line);
    }
    const r = Y.sel && Y.rows.get(Y.sel);
    if (r && r.route.ok) {
      // The selected route, coloured along its length: by the classes of the chosen snapshot, or by congestion frequency.
      const g = r.route.geom, cum = cumOf(g);
      const k = cum[cum.length - 1] / (r.route.lengthM || cum[cum.length - 1] || 1);
      const runs = d.detail && d.detail.id === r.id && d.detail.runs ? d.detail.runs : null;
      const cls = CLS();
      if (runs) for (const [a, b, c] of runs) L.polyline(slice(g, cum, a * k, b * k), { renderer: K.renderer, interactive: false, color: cls[c], weight: c ? 6 : 4, opacity: c ? 1 : 0.9, dashArray: c ? null : '4 5' }).addTo(layer);
      else for (const [a, b, v] of r.profile || []) L.polyline(slice(g, cum, a * k, b * k), { renderer: K.renderer, interactive: false, color: freqColor(v), weight: v < 0 ? 4 : 6, opacity: 1, dashArray: v < 0 ? '4 5' : null }).addTo(layer);
      const def = Y.defs.get(r.id);
      marker(def.start, 'A', '#1B8A5A').addTo(layer);
      marker(def.end, 'B', '#C0392B').addTo(layer);
      (def.via || []).forEach((v, i) => marker(v, String(i + 1), '#5A6B7D').addTo(layer));
    }
    if (Y.fitted !== pid() + Y.ver && Y.lines.size && !Y.sel) {
      const b = L.latLngBounds([]);
      for (const l of Y.lines.values()) b.extend(l.getBounds());
      if (b.isValid()) K.map.fitBounds(b, { padding: [30, 30], maxZoom: 16 });
      Y.fitted = pid() + Y.ver;
    }
  }
  function select(id) {
    Y.sel = id; Y.snap = null;
    const line = Y.lines.get(id);
    if (line) K.map.fitBounds(line.getBounds(), { padding: [70, 70], maxZoom: 17 });
    refresh();
  }

  // ---------------- header and list ----------------
  function header(panel) {
    const exportBtn = el('button.btn.sm', { onclick: e => A.menu(e.currentTarget, [
      { label: 'Results by snapshot (CSV)', icon: 'table', sub: 'One row per subpath and snapshot: lengths by colour class, congested share, index', onClick: () => doExport('series-csv') },
      { label: 'Summary by subpath (CSV)', icon: 'table', sub: 'Route check, frequency, mean shares, peak hour', onClick: () => doExport('summary-csv') },
      { label: 'Routes with summary (GeoJSON)', icon: 'road', sub: 'For QGIS or ArcGIS', onClick: () => doExport('geojson') },
      { label: 'Import template (CSV)', icon: 'file', sub: 'The columns Argus reads', onClick: () => doExport('template-csv') },
    ]) }, icon('download', 's14'), 'Export', icon('down', 's12'));
    panel.append(el('div.sect',
      el('div.row', { style: { gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
        el('button.btn.ghost.sm', { onclick: exit }, icon('prev', 's14'), 'All links'), el('div.spacer'),
        el('button.btn.sm', { title: 'Import subpaths from an Excel workbook or CSV with start and end coordinates', onclick: e => A.busy(e.currentTarget, importFlow) }, icon('upload', 's14'), 'Import…'),
        el('button.btn.sm', { title: 'Type in a subpath or pick its start and end on the map', onclick: () => openForm(null) }, icon('plus', 's14'), 'Add'),
        exportBtn,
        el('button.btn.ghost.icon.sm', { title: 'Routing settings', onclick: settingsDialog }, icon('sliders', 's14'))),
      el('div.big-name', { style: { marginTop: '8px' } }, 'Subpaths', el('span.faint', { style: { fontWeight: 400, fontSize: '12.5px' } }, `  ${A.filter.describeQ()}`))));
  }
  function doExport(kind) { A.busy(null, async () => { const r = await argus.subpaths.export(pid(), kind, A.filter.apiQ()); if (r) toast(`Saved ${r.target}`); }); }
  function explainBox() {
    return el('details.sp-explain', el('summary', icon('info', 's14'), 'What Argus measures on a subpath'),
      el('p', 'Argus follows each subpath along the OpenStreetMap roads, from the road nearest its start point to the road nearest its end point (one-way streets respected), and reads the traffic colour of every 20 m of that route in each selected snapshot.'),
      el('p', 'Per snapshot: how much of the route showed a colour (coverage), how much was slow, heavy or severe, the congested share (slow or worse ÷ observed length) and a severity index (0–100, the link index weights). A snapshot counts when at least the link coverage threshold of the route is coloured; it is congested when the congested share reaches the link threshold (Analysis settings).'),
      el('p', 'These figures describe congestion seen on the traffic map. Road without colour is not observed, never free flow. They are not travel times, speeds or delays: a Mapbox capture collects those for the same subpaths. ', A.explain.icon('sp.travelTime'), ' ', el('a', { href: '#', onclick: e => { e.preventDefault(); A.setView('traveltimes'); } }, 'Open Travel times')));
  }
  // What the explanations need: the analysis on the screen and the subpath (none: all subpaths).
  const sCtx = r => ({ fig: 'subpath', r: Y.data, s: r || null, def: r ? Y.defs.get(r.id) : null });
  const sInfo = (id, r) => A.explain.icon(id, () => sCtx(typeof r === 'function' ? r() : r));
  function renderList(panel, msg) {
    header(panel);
    const d = Y.data;
    if (!d.defs.length) {
      panel.append(el('div.sect', A.kit.emptyMsg('No subpaths yet', 'Import a table with the start and end coordinates of your subpaths (Excel or CSV, for example a traffic model\'s travel-time subpaths), or add one by typing its coordinates or picking them on the map.', [
        el('button.btn.sm.primary', { onclick: e => A.busy(e.currentTarget, importFlow) }, icon('upload', 's14'), 'Import Excel or CSV…'),
        el('button.btn.sm', { onclick: () => openForm(null) }, icon('plus', 's14'), 'Add a subpath'),
        el('button.btn.sm.ghost', { onclick: () => doExport('template-csv') }, icon('download', 's14'), 'Template')])), el('div.sect', explainBox()));
      return;
    }
    const items = d.items;
    const routed = items.filter(r => r.route.ok);
    const within = routed.filter(r => r.route.check === 'Within 5%').length;
    const review = routed.filter(r => r.route.check && r.route.check !== 'Within 5%' && r.route.check !== 'No reference length').length;
    const withValid = items.filter(r => r.summary && r.summary.valid);
    const meanFreq = withValid.length ? withValid.reduce((s, r) => s + r.summary.freq, 0) / withValid.length : null;
    panel.append(el('div.sect', el('div.lv-kpis',
      A.kit.kpi('Subpaths', String(items.length), `${routed.length} routed${items.length - routed.length ? ` · ${items.length - routed.length} not routed` : ''}`, '', sInfo('sp.count')),
      A.kit.kpi('Route length check', `${within} within 5%`, review ? `${review} to review` : 'against the reference lengths', 'Argus route length compared with the reference length of each subpath', sInfo('sp.lengthCheck')),
      A.kit.kpi('Snapshots', `${d.used} of ${d.frames}`, d.missing || d.stale ? `${d.missing + d.stale} without current road observations` : 'with road observations', '', sInfo('sp.valid')),
      A.kit.kpi('Congested (mean)', meanFreq == null ? '–' : A.kit.pct0(meanFreq), `of valid snapshots, ${withValid.length} subpath${withValid.length === 1 ? '' : 's'}`, '', sInfo('sp.freq'))),
    msg || null, d.missing || d.stale ? el('div.faint', { style: { fontSize: '12px', marginTop: '6px' } }, `${d.missing ? `${d.missing} snapshot${d.missing === 1 ? ' has' : 's have'} no road observations yet` : ''}${d.missing && d.stale ? '; ' : ''}${d.stale ? `${d.stale} ${d.stale === 1 ? 'was' : 'were'} matched to an older road network` : ''}. Prepare the link analysis to include ${d.missing + d.stale === 1 ? 'it' : 'them'}.`) : null));
    panel.append(el('div.sect', explainBox()));
    const tools = el('div.lv-tools',
      el('input.input', { type: 'search', placeholder: 'Search ID, route, name', value: Y.search, oninput: e => { Y.search = e.target.value; Y.shown = 80; fill(); } }),
      el('select.input', { onchange: e => { Y.filter = e.target.value; Y.shown = 80; fill(); } }, [['', 'All subpaths'], ['review', 'Route length to review'], ['unrouted', 'Not routed'], ['congested', 'Congested at least once']].map(([v, t]) => el('option', { value: v, selected: Y.filter === v }, t))));
    const tb = el('tbody'), more = el('div');
    let first = null;   // a column is explained with the values of the first subpath in the list
    panel.append(el('div.sect', tools, el('table.tbl.lv-tbl.sp-tbl', el('thead', el('tr', ['ID', 'Subpath', 'Length', 'Check', 'Cov.', 'Cong.', 'Freq.'].map((h, i) => el(i >= 2 && i !== 3 ? 'th.n' : 'th', h, i < 2 ? null : sInfo(['sp.routeLength', 'sp.lengthCheck', 'sp.coverage', 'sp.congShare', 'sp.freq'][i - 2], () => first))))), tb), more,
      el('div.sp-leg', el('span.faint', 'Map: congestion frequency'), FREQ.slice(1).map(([, c, t]) => el('span', el('i', { style: { background: c } }), t)), el('span', el('i.dash'), 'Route length to review'))));
    function fill() {
      clear(tb); clear(more);
      const s = Y.search.trim().toLowerCase();
      const rows = items.filter(r => {
        const df = Y.defs.get(r.id);
        if (s && ![df.ref, df.id, df.route, df.name, df.from, df.to].some(v => String(v || '').toLowerCase().includes(s))) return false;
        if (Y.filter === 'review') return r.route.ok && r.route.check && r.route.check !== 'Within 5%';
        if (Y.filter === 'unrouted') return !r.route.ok;
        if (Y.filter === 'congested') return r.summary && r.summary.congested > 0;
        return true;
      });
      first = rows.find(r => r.summary && r.summary.valid) || rows[0] || null;
      for (const r of rows.slice(0, Y.shown)) {
        const df = Y.defs.get(r.id), sm = r.summary;
        tb.append(el('tr.r', { onclick: () => select(r.id) },
          el('td.mono', df.ref),
          el('td.nm', el('div', label(df)), df.route ? el('div.faint', { style: { fontSize: '11.5px' } }, df.route) : null),
          el('td.n', r.route.ok ? km(r.route.lengthM) : '–'),
          el('td', r.route.ok ? el('span.lv-conf.' + (CHECK[r.route.check] || 'medium'), { title: df.refLengthM ? `Reference ${km(df.refLengthM)}; Argus route ${km(r.route.lengthM)} (${r.route.deviationPct > 0 ? '+' : ''}${r.route.deviationPct}%)` : 'No reference length to compare' }, r.route.check === 'Within 5%' ? 'OK' : r.route.check === 'No reference length' ? 'No ref.' : r.route.check.split(' ')[0]) : el('span.lv-conf.low', { title: r.route.message }, 'Not routed')),
          el('td.n', sm && sm.meanCoverage != null ? A.kit.pct0(sm.meanCoverage) : '–'),
          el('td.n', sm && sm.meanCongShare != null ? pctN(sm.meanCongShare) : '–'),
          el('td.n', sm && sm.freq != null ? A.kit.pct0(sm.freq) : '–')));
      }
      if (!rows.length) tb.append(el('tr', el('td', { colSpan: 7, style: { padding: '14px', color: 'var(--ink-2)' } }, 'No subpath matches.')));
      if (rows.length > Y.shown) more.append(el('button.btn.sm.ghost', { style: { marginTop: '8px' }, onclick: () => { Y.shown += 200; fill(); } }, `Show more (${rows.length - Y.shown} left)`));
    }
    fill();
  }

  // ---------------- detail ----------------
  function renderDetail(panel) {
    const d = Y.data, r = Y.rows.get(Y.sel), df = Y.defs.get(Y.sel), rt = r.route, sm = r.summary, info = id => sInfo(id, r);
    panel.append(el('div.sect',
      el('div.row', { style: { gap: '8px', alignItems: 'center' } },
        el('button.btn.ghost.sm', { onclick: () => { Y.sel = null; Y.snap = null; refresh(); } }, icon('prev', 's14'), 'All subpaths'), el('div.spacer'),
        el('button.btn.sm', { onclick: () => openForm(df) }, icon('edit', 's14'), 'Edit'),
        el('button.btn.sm', { title: 'Add the same subpath in the opposite direction (end to start)', onclick: e => A.busy(e.currentTarget, async () => { const rr = await argus.subpaths.save(pid(), reverseDef(df)); toast(`Added ${rr.item.ref}`); invalidate(); Y.sel = rr.item.id; refresh(); }) }, icon('refresh', 's14'), 'Reverse'),
        el('button.btn.sm.ghost', { title: 'Remove this subpath…', onclick: async () => {
          if (!(await A.confirmBox('Remove this subpath?', `${df.ref} (${label(df)}) is moved to "removed" in the project's subpaths file; nothing is deleted.`, 'Remove'))) return;
          try { await argus.subpaths.remove(pid(), [df.id]); toast('Subpath removed'); invalidate(); Y.sel = null; refresh(); } catch (e) { toast(e.message, 'err'); }
        } }, icon('trash', 's14'))),
      el('div.big-name', { style: { marginTop: '8px' } }, [df.ref || df.id, label(df)].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ')),
      el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } }, df.route ? el('span.tagc', df.route) : null, df.from || df.to ? el('span.tagc', `${df.from || '?'} → ${df.to || '?'}`) : null, el('span.tagc.mono', df.id),
        df.source && df.source.kind === 'import' ? el('span.tagc', { title: 'Where this subpath came from' }, `${df.source.file || 'import'}${df.source.row ? `, row ${df.source.row}` : ''}`) : el('span.tagc', 'Added by hand'))));
    // Route check
    if (!rt.ok) {
      panel.append(el('div.sect', el('div.notice.err', icon('warn', 's16'), el('span', `Not routed: ${rt.message} Check the coordinates (start ${ll(df.start)}, end ${ll(df.end)}), raise the joining distance in the routing settings, or add a via point.`))));
      return;
    }
    const twoWay = 1 - rt.onewayShare;
    panel.append(el('div.sect', el('div.sect-h', icon('road', 's14'), 'Route', el('span.r.faint', rt.prefer === 'shortest' ? 'shortest distance' : 'main roads preferred')),
      el('div.sp-kv', el('span', 'Argus route', info('sp.routeLength')), el('b', km(rt.lengthM)), el('span', 'Reference length'), el('b', df.refLengthM ? km(df.refLengthM) : '–'),
        el('span', 'Difference', info('sp.lengthCheck')), el('b', rt.deviationPct == null ? '–' : el('span', `${rt.deviationPct > 0 ? '+' : ''}${rt.deviationPct}% `, el('span.lv-conf.' + (CHECK[rt.check] || 'medium'), rt.check))),
        el('span', 'Joins the roads', info('sp.snap')), el('b', `${num(rt.snapStartM, 1)} m from A · ${num(rt.snapEndM, 1)} m from B`),
        el('span', 'Straight line', info('sp.detour')), el('b', `${km(rt.straightM)} (route ${num(rt.detour, 2)}×)`),
        el('span', 'On one-way roads', info('sp.oneway')), el('b', A.kit.pct0(rt.onewayShare))),
      twoWay > 0.05 ? el('div.notice', { style: { marginTop: '8px' } }, icon('info', 's16'), el('span', `${A.kit.pct0(twoWay)} of this route runs on two-way roads mapped as a single line. There the traffic map's colour cannot be told apart by direction, so the opposite direction gets the same reading on that part.`)) : null,
      rt.check && rt.check !== 'Within 5%' && rt.check !== 'No reference length' ? el('div.notice.warn', { style: { marginTop: '8px' } }, icon('warn', 's16'), el('span', 'The Argus route differs from the reference length. Check the route on the map; if it takes another road, add a via point on the intended road (Edit).')) : null,
      el('div.sp-via', rt.names.map((n, i) => el('span', i ? el('span.faint', ' › ') : null, el('b', n.name), el('span.faint', ` ${km(n.m)}`))))));
    // Metrics
    panel.append(el('div.sect', el('div.sect-h', icon('chart', 's14'), 'Traffic colours along the route', el('span.r.faint', `${sm.valid} valid of ${sm.used} snapshots (${{ high: 'enough', medium: 'limited', low: 'too few to judge' }[sm.sufficiency]})`, info('sp.sufficiency'))),
      !sm.valid ? el('div.faint', sm.used ? `In no snapshot was at least ${A.kit.pct0(d.linkSettings.linkMinCoverage)} of the route coloured, so nothing is reported (missing colour is not free flow).` : 'No snapshot in the selection has road observations.') :
        el('div.lv-kpis',
          A.kit.kpi('Congestion frequency', A.kit.pct0(sm.freq), `${sm.congested} of ${sm.valid} valid snapshots`, `Share of valid snapshots with a congested share of at least ${A.kit.pct0(d.linkSettings.linkCongShare)}`, info('sp.freq')),
          A.kit.kpi('Mean congested share', pctN(sm.meanCongShare), [`heavy or severe ${pctN(sm.meanHeavyShare)}`, info('sp.heavyShare')], 'Slow, heavy or severe length ÷ observed length, averaged over valid snapshots', info('sp.congShare')),
          A.kit.kpi('Congestion index', num(sm.meanIndex, 1), `max ${num(sm.maxIndex, 1)}${sm.maxAt ? ` at ${fmt.dmy(sm.maxAt.date)} ${fmt.hhmm(sm.maxAt.hhmm)}` : ''}`, '0–100, severity-weighted share of the observed length (link index weights)', info('sp.index')),
          A.kit.kpi('Coverage', A.kit.pct0(sm.meanCoverage), [`${sm.congHours} congestion hours`, info('sp.congHours'), sm.peakHour != null ? [` · peak ${hh(sm.peakHour)}`, info('sp.peakHour')] : null], 'Mean share of the route that showed a traffic colour', info('sp.coverage')))));
    const box = el('div.sect');
    panel.append(box);
    renderSeries(box, r);
    // Map colouring and legend
    const cls = CLS();
    panel.append(el('div.sect', el('div.sect-h', icon('map', 's14'), Y.snap ? `Map: colours on ${fmt.dmy(Y.snap.slice(0, 10))} ${fmt.hhmm(Y.snap.slice(11))}` : 'Map: how often each part was congested', Y.snap ? null : info('sp.profile'),
      Y.snap ? el('button.btn.ghost.sm.r', { onclick: () => { Y.snap = null; refresh(); } }, 'Show frequency') : null),
    el('div.sp-leg', Y.snap ? CLASS_NAME.map((t, i) => el('span', el('i', { style: { background: cls[i] } }), t)) : FREQ.map(([, c, t]) => el('span', el('i', { style: { background: c } }), t)))));
    // Argus links along the route
    if (r.links && r.links.length) {
      const list = el('div.lv-links');
      for (const [id, m] of r.links.slice(0, 40)) {
        const ar = K.rows && K.rows.get(id);
        list.append(el('div.lv-lk', { title: 'Open this Argus link', onclick: () => { exit(); A.openLink(id); } }, el('span.mono', id), el('span.nm', ar ? A.kit.linkName(ar) : el('span.faint', 'outside the analysed study area')), el('span.v', km(m))));
      }
      panel.append(el('div.sect', el('div.sect-h', icon('road', 's14'), 'Argus links along the route', el('span.r.faint', `${r.links.length}`)), list));
    }
    panel.append(el('div.sect', el('div.faint', { style: { fontSize: '12px' } }, `A ${ll(df.start)} · B ${ll(df.end)}${(df.via || []).length ? ` · via ${df.via.map(ll).join('; ')}` : ''} · OSM ways ${rt.ways.length}`)));
  }
  function renderSeries(box, r) {
    const s = r.series.filter(x => x.status === 'ok');
    const valid = s.filter(x => x.valid);
    box.append(el('div.sect-h', icon('chart', 's14'), 'Congested share by snapshot', sInfo('sp.congShare', r), el('span.r.faint', 'click a point to colour the map')));
    if (valid.length) {
      const cv = el('canvas', { style: { width: '100%', height: '140px', display: 'block' } });
      box.append(cv);
      const { pts, opts } = A.daySeries(valid, x => x.congShare * 100);
      requestAnimationFrame(() => A.lineChart(cv, pts, Object.assign({
        pad: { l: 34, r: 8, t: 8, b: 18 }, color: '#E5483B', yMin: 100,
        yFmt: t => `${Math.round(t)}%`, tipFmt: p => el('span', el('b', `${p.y.toFixed(1)}% congested`), el('span.t2', `  ${fmt.dmy(p.f.date)} ${fmt.hhmm(p.f.hhmm)} · ${Math.round(p.f.coverage * 100)}% observed · index ${num(p.f.index, 1)}`)),
        onPick: p => { Y.snap = `${p.f.date} ${p.f.hhmm}`; refresh(); },
      }, opts)));
      box.append(A.explain.chartNote(ArgusFigures.note('subpath', sCtx(r))) || '');
    } else box.append(el('div.faint', 'No valid snapshot to chart.'));
    const tb = el('tbody');
    for (const x of r.series.slice().reverse()) {
      const key = `${x.date} ${x.hhmm}`;
      const ok = x.status === 'ok';
      tb.append(el('tr.r' + (Y.snap === key ? '.on' : ''), { onclick: () => { if (ok) { Y.snap = key; refresh(); } } },
        el('td', fmt.dmy(x.date)), el('td', fmt.hhmm(x.hhmm)),
        el('td.n', ok ? A.kit.pct0(x.coverage) : '–'), el('td.n', ok && x.valid ? pctN(x.congShare) : '–'), el('td.n', ok && x.valid ? num(x.index, 1) : '–'),
        el('td', ok ? (x.valid ? el('span', el('i.sp-dot', { style: { background: CLS()[x.worst] } }), CLASS_NAME[x.worst]) : el('span.faint', 'not enough colour')) : el('span.faint', x.status === 'stale' ? 'older network' : 'not matched yet')),
        el('td', ok ? el('a', { href: '#', title: 'Open this snapshot', onclick: e => { e.preventDefault(); e.stopPropagation(); A.goTo(x.date, x.hhmm); } }, icon('external', 's12')) : null)));
    }
    box.append(el('div.sp-series', el('table.tbl.lv-tbl', el('thead', el('tr', ['Date', 'Time', 'Cov.', 'Cong.', 'Index', 'Worst colour', ''].map((h, i) => el(i >= 2 && i <= 4 ? 'th.n' : 'th', h, i >= 2 && i <= 4 ? sInfo(['sp.coverage', 'sp.congShare', 'sp.index'][i - 2], r) : null)))), tb)));
    const invalid = s.length - valid.length;
    if (invalid) box.append(el('div.faint', { style: { fontSize: '12px', marginTop: '6px' } }, `${invalid} snapshot${invalid === 1 ? '' : 's'} with less than ${A.kit.pct0(Y.data.linkSettings.linkMinCoverage)} of the route coloured ${invalid === 1 ? 'is' : 'are'} left out, not counted as free flow.`));
  }
  function reverseDef(df) {
    return { ref: df.ref ? `${df.ref}-R` : '', route: df.route, name: df.from && df.to ? `${df.to} to ${df.from}` : (df.name ? `${df.name} (reverse)` : ''), from: df.to, to: df.from, start: df.end, end: df.start, via: (df.via || []).slice().reverse(), refLengthM: df.refLengthM };
  }

  // ---------------- add / edit form (in the panel, so the map stays clickable for picking points) ----------------
  function openForm(df) {
    Y.form = df ? { id: df.id, ref: df.ref, route: df.route, name: df.name, from: df.from, to: df.to, start: ll(df.start), end: ll(df.end), via: (df.via || []).map(ll).join('\n'), lengthKm: df.refLengthM ? String(+(df.refLengthM / 1000).toFixed(3)) : '', notes: df.notes || '', reverse: false }
      : { id: null, ref: '', route: '', name: '', from: '', to: '', start: '', end: '', via: '', lengthKm: '', notes: '', reverse: false };
    if (S.view !== 'links') A.setView('links'); else refresh();
  }
  // A typed point. Numbers that only make sense the other way round (outside the study area, inside it when swapped)
  // are read as "longitude, latitude" and flagged, as the import does.
  function parsePoint(s) {
    const t = String(s || '').trim();
    if (!t) return null;
    const c = window.ArgusCoords ? ArgusCoords.parse(t) : null;
    let p = c && Number.isFinite(c.lat) && Number.isFinite(c.lon) ? { lat: c.lat, lon: c.lon } : null;
    if (!p) { const m = t.match(/^([-+]?\d+(?:\.\d+)?)\s*[,; ]\s*([-+]?\d+(?:\.\d+)?)$/); p = m ? { lat: +m[1], lon: +m[2] } : null; }
    if (!p || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null;
    const b = S.project && S.project.bbox;
    if (b && !(c && c.explicit)) {
      const padLat = (b.n - b.s) * 0.5 + 0.01, padLon = (b.e - b.w) * 0.5 + 0.01;
      const near = (la, lo) => la >= b.s - padLat && la <= b.n + padLat && lo >= b.w - padLon && lo <= b.e + padLon;
      if (!near(p.lat, p.lon) && near(p.lon, p.lat)) return { lat: p.lon, lon: p.lat, swapped: true };
    }
    return p;
  }
  // A Google Maps directions link (…/maps/dir/<lat,lon>/<lat,lon>/…) gives the start, any stops and the end.
  function dirPoints(s) {
    const m = String(s || '').match(/\/maps\/dir\/([^?#]*)/);
    if (!m) return null;
    const pts = [];
    for (const seg of m[1].split('/')) {
      if (/^(@|data=)/.test(seg)) break;
      let v = seg;
      try { v = decodeURIComponent(seg.replace(/\+/g, ' ')); } catch { /* keep as is */ }
      const q = v.match(/^\s*([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)\s*$/);
      if (q) pts.push(`${(+q[1]).toFixed(6)}, ${(+q[2]).toFixed(6)}`);
    }
    return pts.length >= 2 ? pts : null;
  }
  function formDef() {
    const f = Y.form;
    const start = parsePoint(f.start), end = parsePoint(f.end);
    const via = f.via.split(/\n+/).map(x => x.trim()).filter(Boolean).map(parsePoint);
    const lenKm = f.lengthKm.trim() === '' ? null : Number(f.lengthKm.replace(',', '.'));
    return { id: f.id || undefined, ref: f.ref.trim(), route: f.route.trim(), name: f.name.trim(), from: f.from.trim(), to: f.to.trim(), start, end, via, refLengthM: lenKm == null ? null : lenKm * 1000, notes: f.notes, _bad: { start: f.start.trim() && !start, end: f.end.trim() && !end, via: via.some(v => !v), len: lenKm != null && !(lenKm > 0) } };
  }
  function stopPick() {
    Y.pick = null;
    if (K.map) { K.map.off('click', onMapPick); const c = K.map.getContainer(); if (c) c.classList.remove('sp-picking'); }
  }
  function onMapPick(e) {
    if (!Y.form || !Y.pick) return;
    const v = `${e.latlng.lat.toFixed(6)}, ${e.latlng.lng.toFixed(6)}`;
    if (Y.pick === 'via') Y.form.via = (Y.form.via.trim() ? Y.form.via.trim() + '\n' : '') + v; else Y.form[Y.pick] = v;
    const next = Y.pick === 'start' && !Y.form.end ? 'end' : null;
    stopPick();
    renderForm(clear($('#lkPanel')));
    if (next) startPick(next);
  }
  function startPick(which) {
    stopPick();
    Y.pick = which;
    K.map.on('click', onMapPick);
    K.map.getContainer().classList.add('sp-picking');
    const hint = $('#spPickHint');
    if (hint) hint.textContent = `Click the map to place ${which === 'start' ? 'the start point (A)' : which === 'end' ? 'the end point (B)' : 'a via point'}. Esc cancels.`;
  }
  let previewTimer = null;
  function renderForm(panel) {
    const f = Y.form;
    const inp = (k, attrs = {}) => el('input.input', Object.assign({ value: f[k], oninput: e => {
      f[k] = e.target.value;
      const dir = (k === 'start' || k === 'end') && dirPoints(f[k]);
      if (dir) {   // a directions link pasted into either point fills start, end and the stops in between
        f.start = dir[0]; f.end = dir[dir.length - 1];
        if (dir.length > 2 && !f.via.trim()) f.via = dir.slice(1, -1).join('\n');
        renderForm(clear($('#lkPanel')));
        toast(`Start, end${dir.length > 2 ? ' and via points' : ''} taken from the Google Maps directions link`);
        return;
      }
      if (['start', 'end', 'via', 'lengthKm'].includes(k)) schedulePreview();
    } }, attrs));
    const row = (lbl, input, help) => el('div.sp-f', el('label', lbl), el('div', input, help ? el('div.faint', help) : null));
    const pickBtn = which => el('button.btn.sm' + (Y.pick === which ? '.accent' : ''), { title: 'Pick on the map', onclick: () => (Y.pick === which ? stopPick() : startPick(which)) }, icon('crosshair', 's14'));
    const via = el('textarea.input', { rows: 2, placeholder: 'Optional: one "lat, lon" per line, in travel order', oninput: e => { f.via = e.target.value; schedulePreview(); } });
    via.value = f.via;
    const notes = el('textarea.input', { rows: 2, placeholder: 'Optional notes', oninput: e => { f.notes = e.target.value; } });
    notes.value = f.notes;
    panel.append(el('div.sect',
      el('div.row', { style: { gap: '8px', alignItems: 'center' } }, el('button.btn.ghost.sm', { onclick: closeForm }, icon('prev', 's14'), 'Cancel'), el('div.spacer')),
      el('div.big-name', { style: { marginTop: '8px' } }, f.id ? `Edit ${f.ref || f.id}` : 'Add a subpath'),
      el('div.faint', { style: { fontSize: '12.5px' } }, 'Type the coordinates as "latitude, longitude" (decimal degrees, WGS84; a Google Maps link or degrees-minutes-seconds also work) or pick them on the map.')),
    el('div.sect.sp-form',
      row('Start point (A)', el('div.sp-pt', inp('start', { placeholder: '26.900392, 80.873282' }), pickBtn('start'))),
      row('End point (B)', el('div.sp-pt', inp('end', { placeholder: '26.872926, 80.910974' }), pickBtn('end'))),
      row('Via points', el('div.sp-pt', via, pickBtn('via')), 'Use them only when the route takes another road than intended.'),
      el('div#spPickHint.sp-hint', Y.pick ? `Click the map to place ${Y.pick === 'start' ? 'the start point (A)' : Y.pick === 'end' ? 'the end point (B)' : 'a via point'}. Esc cancels.` : ''),
      row('Subpath ID', inp('ref', { placeholder: 'e.g. 143952 (yours; leave empty for an automatic ID)', maxLength: 80 })),
      row('Route / corridor', inp('route', { placeholder: 'Optional, e.g. 1. Prakash fuel station - Kudiya Ghat' })),
      row('Direction / name', inp('name', { placeholder: 'Optional, e.g. Prakash fuel station to Kudiya Ghat' })),
      row('From / to (names)', el('div.sp-two', inp('from', { placeholder: 'From' }), inp('to', { placeholder: 'To' }))),
      row('Reference length', el('div.sp-pt', inp('lengthKm', { placeholder: 'km, optional', style: { maxWidth: '140px' } }), el('span.faint', 'km')), 'From your model or survey; Argus compares its route with it.'),
      row('Notes', notes),
      f.id ? null : el('label.sp-check', el('input', { type: 'checkbox', checked: f.reverse, onchange: e => { f.reverse = e.target.checked; } }), 'Also add the opposite direction (B to A)'),
      el('div#spPrev.sp-prev'),
      el('div.row', { style: { gap: '8px', marginTop: '10px' } }, el('div.spacer'), el('button.btn', { onclick: closeForm }, 'Cancel'),
        el('button.btn.primary', { onclick: e => A.busy(e.currentTarget, saveForm) }, f.id ? 'Save changes' : 'Add subpath'))));
    drawFormMap();
    schedulePreview(0);
  }
  function closeForm() { stopPick(); Y.form = null; Y.preview = null; refresh(); }
  async function saveForm() {
    const d = formDef();
    if (!d.start || d._bad.start) { toast('Enter the start point as "latitude, longitude"', 'err'); return; }
    if (!d.end || d._bad.end) { toast('Enter the end point as "latitude, longitude"', 'err'); return; }
    if (d._bad.via) { toast('A via point is not "latitude, longitude"', 'err'); return; }
    if (d._bad.len) { toast('The reference length must be a positive number of kilometres', 'err'); return; }
    delete d._bad;
    const plain = p => (p ? { lat: p.lat, lon: p.lon } : p);
    d.start = plain(d.start); d.end = plain(d.end); d.via = d.via.map(plain);
    const r = await argus.subpaths.save(pid(), d, { reverse: !!Y.form.reverse });
    toast(Y.form.id ? 'Subpath saved' : `Added ${r.item.ref}${r.reverse ? ` and ${r.reverse.ref}` : ''}`);
    stopPick();
    Y.form = null; Y.preview = null; invalidate(); Y.sel = r.item.id; Y.snap = null;
    refresh();
  }
  function schedulePreview(ms = 450) {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(runPreview, ms);
  }
  async function runPreview() {
    const box = $('#spPrev');
    if (!box || !Y.form) return;
    const d = formDef();
    if (!d.start || !d.end || d._bad.via) { clear(box).append(el('div.faint', 'Enter or pick the start and end points to see the route.')); Y.preview = null; drawFormMap(); return; }
    delete d._bad;
    clear(box).append(el('div.faint', 'Routing…'));
    let r;
    try { r = await argus.subpaths.route(pid(), d); } catch (e) { clear(box).append(el('div.notice.err', icon('warn', 's16'), el('span', e.message))); Y.preview = null; drawFormMap(); return; }
    if (!Y.form) return;
    Y.preview = r;
    clear(box).append(r.ok
      ? el('div.notice' + (r.check && r.check !== 'Within 5%' && r.check !== 'No reference length' ? '.warn' : '.ok'), icon(r.check === 'Within 5%' ? 'check' : 'info', 's16'), el('span',
        el('b', `Argus route ${km(r.lengthM)}`), r.deviationPct != null ? ` (${r.deviationPct > 0 ? '+' : ''}${r.deviationPct}% against the reference: ${r.check})` : '', `. Joins the roads ${num(r.snapStartM, 1)} m from A and ${num(r.snapEndM, 1)} m from B. Via ${r.names.slice(0, 4).map(n => n.name).join(' › ')}${r.names.length > 4 ? ' …' : ''}.`))
      : el('div.notice.err', icon('warn', 's16'), el('span', r.message)));
    const sw = ['start', 'end'].filter(k => d[k] && d[k].swapped).concat(d.via.some(v => v && v.swapped) ? ['via'] : []);
    if (sw.length) box.append(el('div.notice.warn', { style: { marginTop: '6px' } }, icon('info', 's16'), el('span', `Read ${sw.map(k => (k === 'via' ? 'a via point' : k === 'start' ? 'the start point' : 'the end point')).join(' and ')} as "longitude, latitude": the numbers only fall in the study area that way round. Swap them in the field if this is wrong.`)));
    drawFormMap();
  }
  function drawFormMap() {
    const layer = ensureLayer();
    layer.clearLayers(); Y.lines.clear();
    const d = formDef();
    if (Y.preview && Y.preview.ok) L.polyline(Y.preview.geom, { renderer: K.renderer, interactive: false, color: '#257DE0', weight: 6, opacity: 0.9 }).addTo(layer);
    if (d.start && !d._bad.start) marker(d.start, 'A', '#1B8A5A').addTo(layer);
    if (d.end && !d._bad.end) marker(d.end, 'B', '#C0392B').addTo(layer);
    d.via.forEach((v, i) => { if (v) marker(v, String(i + 1), '#5A6B7D').addTo(layer); });
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && Y.pick) { stopPick(); const h = $('#spPickHint'); if (h) h.textContent = ''; } });

  // ---------------- import ----------------
  // o.stay: import into the open project without changing the screen. o.later: only choose the file and its columns for a
  // project that does not exist yet; resolves with { token, choice, mode, preview } for argus.subpaths.import.
  async function importFlow(o = {}) {
    const id = o.later ? null : pid();
    let p = await argus.subpaths.pick(id);
    if (!p) return;
    let mode = 'update';
    const choice = () => ({ sheet: p.sheet, headerRow: p.headerRow, twoRow: p.twoRow, roles: Object.assign({}, p.roles), lengthUnit: p.lengthUnit });
    const body = el('div.sp-imp');
    let m, resolve = null;
    const colName = i => { let t = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) t = String.fromCharCode(65 + ((n - 1) % 26)) + t; return t; };
    const goBtn = el('button.btn.primary', { onclick: e => A.busy(e.currentTarget, async () => {
      if (o.later) { const done = resolve; resolve = null; m.close(); if (done) done({ token: p.token, choice: choice(), mode, preview: p }); return; }
      const r = await argus.subpaths.import(id, p.token, choice(), mode);
      toast(`Subpaths: ${r.added} added${r.updated ? `, ${r.updated} updated` : ''}${r.kept ? `, ${r.kept} kept` : ''}${r.skipped ? `, ${r.skipped} skipped` : ''}`);
      const done = resolve; resolve = null;
      m.close();
      invalidate();
      if (o.stay) { if (done) done(r); return; }
      Y.on = true; Y.sel = null; Y.snap = null; Y.form = null; Y.fitted = null;
      if (A.extLinks && A.extLinks.active()) A.extLinks.exit();
      if (S.view !== 'links') A.setView('links'); else K.load();
      if (done) done(r);
    }, 'Importing…') }, o.later ? 'Use this table' : 'Import');
    const refresh2 = async ch => {
      try { p = Object.assign(await argus.subpaths.preview(id, p.token, ch), { token: p.token }); } catch (e) { toast(e.message, 'err'); return; }
      draw();
    };
    function draw() {
      clear(body);
      const ROLE_ORDER = ['ref', 'route', 'name', 'from', 'to', 'startLat', 'startLon', 'endLat', 'endLon', 'length', 'startXY', 'endXY', 'url'];
      const colSel = role => el('select.input', { onchange: e => { const c = choice(); c.roles[role] = e.target.value === '' ? null : +e.target.value; refresh2(c); } },
        el('option', { value: '' }, '—'), p.columns.map((c, i) => el('option', { value: i, selected: p.roles[role] === i }, `${colName(i)}: ${c || '(empty)'}`)));
      body.append(el('div.ex-sum', el('b', p.file), el('div.faint', `${p.format}${p.sheets.length > 1 ? ` · ${p.sheets.length} sheets` : ''} · ${p.count} subpath${p.count === 1 ? '' : 's'} found${p.existing ? ` · ${p.existing} with an ID that already exists` : ''}${p.skippedCount ? ` · ${p.skippedCount} row${p.skippedCount === 1 ? '' : 's'} skipped` : ''}`)));
      if (p.error) body.append(el('div.notice.warn', icon('warn', 's16'), el('span', p.error)));
      for (const w of p.warnings || []) body.append(el('div.faint.sp-w', icon('info', 's12'), ' ', w));
      body.append(el('div.faint.sp-w', icon('info', 's12'), ' Only the definitions are read (IDs, names, coordinates, reference length). Results of the Mapbox collector script (LinkTT files) are imported on the Travel times screen.'));
      const grid = el('div.sp-map-grid',
        p.sheets.length > 1 ? el('label', 'Sheet') : null,
        p.sheets.length > 1 ? el('select.input', { onchange: e => refresh2({ sheet: e.target.value }) }, p.sheets.map(s => el('option', { value: s.name, selected: s.name === p.sheet }, `${s.name} (${s.rows} rows)${s.usable ? '' : ' – no coordinates found'}`))) : null,
        el('label', 'Header row'),
        el('div.row', { style: { gap: '8px', alignItems: 'center' } }, el('input.input', { type: 'number', min: 1, max: 999, value: p.headerRow + 1, style: { width: '80px' }, onchange: e => { const c = choice(); c.headerRow = Math.max(0, (+e.target.value || 1) - 1); c.roles = null; refresh2(c); } }),
          el('label.sp-check', el('input', { type: 'checkbox', checked: !!p.twoRow, onchange: e => { const c = choice(); c.twoRow = e.target.checked; c.roles = null; refresh2(c); } }), 'Two header rows (e.g. "Start" above "Latitude")')),
        ...ROLE_ORDER.flatMap(role => [el('label', p.roleLabels[role]), colSel(role)]),
        el('label', 'Length unit'),
        el('select.input', { onchange: e => { const c = choice(); c.lengthUnit = e.target.value; refresh2(c); } }, [['km', 'kilometres'], ['m', 'metres']].map(([v, t]) => el('option', { value: v, selected: p.lengthUnit === v }, t))));
      body.append(el('details.sp-cols', { open: !p.ok }, el('summary', 'Columns'), grid));
      if (p.sample && p.sample.length) {
        body.append(el('table.tbl.sp-sample', el('thead', el('tr', ['Row', 'ID', 'From → to', 'Start', 'End', 'Length'].map(h => el('th', h)))),
          el('tbody', p.sample.map(s => el('tr', el('td', String(s.row)), el('td.mono', s.ref || '(auto)'), el('td', s.name || (s.from || s.to ? `${s.from} → ${s.to}` : '–')), el('td.mono', ll(s.start)), el('td.mono', ll(s.end)), el('td', s.refLengthM ? km(s.refLengthM) : '–'))))));
        if (p.count > p.sample.length) body.append(el('div.faint', { style: { fontSize: '12px' } }, `… and ${p.count - p.sample.length} more.`));
      }
      if (p.skipped && p.skipped.length) body.append(el('details', el('summary', `${p.skippedCount} skipped row${p.skippedCount === 1 ? '' : 's'}`), el('div.faint', p.skipped.map(s => el('div', `Row ${s.row}: ${s.reason}`)))));
      if (p.existing) body.append(el('div.sp-f', el('label', 'Existing IDs'), el('select.input', { onchange: e => { mode = e.target.value; } },
        [['update', 'Update the existing subpaths with the same ID'], ['add', 'Add as new subpaths (keep both)'], ['skip', 'Keep the existing ones, skip these rows']].map(([v, t]) => el('option', { value: v, selected: mode === v }, t)))));
      goBtn.disabled = !p.ok || !p.count;
    }
    return new Promise(res => {
      resolve = res;
      draw();
      m = A.modal({
        title: 'Import subpaths', sub: 'Start and end coordinates from an Excel workbook or CSV', body, cls: 'sp-impm', onClose: () => { if (resolve) { const r = resolve; resolve = null; r(null); } },
        footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'), goBtn],
      });
    });
  }

  // ---------------- settings ----------------
  async function settingsDialog() {
    let cur;
    try { cur = (await argus.subpaths.list(pid())).settings; } catch (e) { toast(e.message, 'err'); return; }
    const radius = el('input.input', { type: 'number', min: 10, max: 200, step: 5, value: cur.snapRadius, style: { width: '90px' } });
    const prefer = el('select.input', [['main', 'Prefer main roads (minor roads count longer)'], ['shortest', 'Shortest distance']].map(([v, t]) => el('option', { value: v, selected: cur.prefer === v }, t)));
    const m = A.modal({
      title: 'Subpath routing', cls: 'sp-set',
      body: el('div', { style: { display: 'grid', gap: '12px' } },
        el('div.sp-f', el('label', 'Joining distance', A.explain.icon('param.snapRadius')), el('div', el('div.row', { style: { gap: '6px', alignItems: 'center' } }, radius, el('span.faint', 'metres')), el('div.faint', 'How far a start, end or via point may be from a mapped road (10–200 m).'))),
        el('div.sp-f', el('label', 'Route choice', A.explain.icon('param.routePrefer')), el('div', prefer, el('div.faint', '"Prefer main roads" counts residential roads 1.25×, unclassified 1.1× and service roads 2× their length, so a route does not cut through lanes. One-way streets are always respected; turn restrictions are not modelled.'))),
        el('div.faint', 'Which snapshots count (coverage) and when a subpath is congested follow the link thresholds in Analysis settings.'),
        el('button.btn.sm', { style: { justifySelf: 'start' }, onclick: () => { m.close(); A.linkData.openSettings(); } }, icon('sliders', 's14'), 'Analysis settings…')),
      footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', { onclick: e => A.busy(e.currentTarget, async () => {
        await argus.subpaths.settings(pid(), { snapRadius: +radius.value, prefer: prefer.value });
        m.close(); invalidate(); toast('Routing settings saved'); if (Y.on && S.view === 'links') K.load();
      }) }, 'Save')],
    });
  }
})();
