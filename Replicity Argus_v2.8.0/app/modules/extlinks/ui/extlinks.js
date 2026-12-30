'use strict';
/* External link sets in the Links view: import a link network (GeoJSON, KML or KMZ lines) with its own IDs, see how
   each external link matches Argus links, correct a match by hand (a reason is required and every edit is kept),
   and export the crosswalk and the derived metrics. */
(function () {
  const { el, $, clear, icon, fmt, toast } = A;
  const S = A.S;
  const { num, hh, pctN } = A.kit, { K } = A.linkData;
  const X = { set: null, data: null, layer: null, lines: new Map(), sel: null, search: '', status: '', seq: 0, shown: 60, fitted: null };
  const STATUS = {
    matched: ['Matched', 'high', '#257DE0', '80% or more of its length runs along Argus links'],
    partial: ['Partial', 'medium', '#F2A600', '20–80% of its length runs along Argus links'],
    unmatched: ['Unmatched', 'low', '#E5483B', 'Less than 20% of its length runs along Argus links'],
    manual: ['Manual', 'verified', '#7B5EA7', 'Matched by hand'],
    none: ['No counterpart', 'excluded', '#8595A6', 'Marked by hand as having no Argus counterpart'],
  };
  const pid = () => S.project && S.project.id;
  // Explanation of a figure of an external link; pick() gives the link it is written out for.
  const info = (id, pick) => A.explain.icon(id, () => { const r = pick(); return r ? { fig: 'ext', r, rows: K.rows } : null; });

  A.extLinks = { open: manager, active: () => !!X.set, render: renderPanel, exit };
  A.bus.on('project', () => { X.set = null; X.data = null; X.sel = null; X.fitted = null; if (X.layer) X.layer.clearLayers(); X.lines.clear(); });

  // ---------------- manager ----------------
  async function manager() {
    if (!pid()) return;
    let sets;
    try { sets = await argus.extlinks.list(pid()); } catch (e) { toast(e.message, 'err'); return; }
    const body = el('div.ex-sets');
    const m = A.modal({
      title: 'External links', sub: 'Link networks from other sources, matched to Argus links', body, cls: 'ex-man',
      footer: [el('div.faint', { style: { marginRight: 'auto', fontSize: '12px' } }, 'GeoJSON, KML or KMZ lines in WGS84'),
        el('button.btn.primary', { onclick: e => A.busy(e.currentTarget, async () => { const r = await importFlow(); if (r) { m.close(); show(r.set.id); } }) }, icon('upload', 's16'), 'Import link file…')],
    });
    if (!sets.length) {
      body.append(A.kit.emptyMsg('No external link sets yet', 'Import a link network (for example the city\'s road-segment layer or a traffic-model network) to see which Argus links each of its links corresponds to, and to report Argus congestion metrics on its links. Import only data you are permitted to use.'));
      return;
    }
    for (const s of sets) {
      const c = s.counts || {};
      body.append(el('div.ex-set',
        el('div.ex-set-h', el('b', s.label), el('span.tagc', s.id), s.outdated ? el('span.lv-conf.medium', { title: 'The Argus network changed since the last match; it is re-matched when opened' }, 'Re-match due') : null),
        el('div.faint', `${s.file || '–'} · ${s.format} · ${s.features.toLocaleString('en-IN')} lines · ${num(s.lengthKm, 1)} km · imported ${fmt.dmyhm(s.importedAt)}${s.by ? ' by ' + s.by : ''}`),
        el('div.ex-src', icon('info', 's14'), el('span', s.source)),
        s.counts ? el('div.ex-chips', Object.entries(STATUS).map(([k, [l, cls]]) => c[k] ? el('span.lv-conf.' + cls, `${l} ${c[k]}`) : null), c.stale ? el('span.lv-conf.low', { title: 'Manual matches naming Argus links that no longer exist' }, `Stale ${c.stale}`) : null, s.edits ? el('span.faint', `${s.edits} manual edit${s.edits === 1 ? '' : 's'}`) : null, A.explain.icon('ext.match')) : el('div.faint', 'Not matched yet'),
        el('div.row', { style: { gap: '8px', marginTop: '8px' } },
          el('button.btn.sm', { onclick: () => { m.close(); show(s.id); } }, icon('eye', 's14'), 'Show'),
          el('button.btn.sm.ghost', { onclick: async () => {
            if (!(await A.confirmBox('Remove this link set?', `"${s.label}" (${s.id}) is moved to links/external/.removed in the project folder with its matches and edit history; nothing is deleted.`, 'Remove'))) return;
            try { await argus.extlinks.remove(pid(), s.id); toast('Link set removed'); if (X.set === s.id) exit(); m.close(); manager(); } catch (e) { toast(e.message, 'err'); }
          } }, icon('trash', 's14'), 'Remove…'))));
    }
  }

  // ---------------- import ----------------
  async function importFlow() {
    const p = await argus.extlinks.pick(pid());
    if (!p) return null;
    return new Promise(res => {
      let done = false;
      const label = el('input.input', { value: p.file.replace(/\.[^.]+$/, ''), maxLength: 120 });
      const idSel = el('select.input', [...p.idFields.map(k => el('option', { value: k, selected: k === p.idDefault }, k)), el('option', { value: '', selected: !p.idDefault }, 'Line number (no unique ID field)')]);
      const nmSel = el('select.input', [el('option', { value: '' }, 'None'), ...p.nameFields.map(k => el('option', { value: k, selected: k === p.nameDefault }, k))]);
      const tol = el('input.input', { type: 'number', min: 5, max: 40, step: 1, value: 15, style: { width: '80px' } });
      const src = el('textarea.input', { rows: 3, placeholder: 'Where the data comes from and the permission to use it, e.g. "Road segments, Municipal Corporation GIS cell, shared for this study under data-sharing letter no. …"' });
      const sk = p.skipped || {};
      const skippedTxt = [sk.points && `${sk.points} point${sk.points === 1 ? '' : 's'}`, sk.polygons && `${sk.polygons} polygon${sk.polygons === 1 ? '' : 's'}`, sk.invalid && `${sk.invalid} with coordinates outside WGS84`, sk.empty && `${sk.empty} empty`, sk.other && `${sk.other} other`].filter(Boolean).join(', ');
      const row = (l, input, help, id) => el('div.xl-f', el('label', l, id ? A.explain.icon(id) : null), el('div', input, help ? el('div.faint', help) : null));
      const body = el('div.ex-imp',
        el('div.ex-sum', el('b', p.file), el('div.faint', `${p.format} · ${p.features.toLocaleString('en-IN')} lines · ${num(p.lengthKm, 1)} km${p.inBbox != null ? ` · ${Math.round(p.inBbox * 100)}% of the length inside the project area` : ''}`),
          skippedTxt ? el('div.faint', `Not lines, left out: ${skippedTxt}.`) : null,
          p.inBbox != null && p.inBbox < 0.5 ? el('div.notice.warn', icon('warn', 's16'), el('span', 'Most of this network lies outside the project area. Check that it is the right file; only the part inside can match Argus links.')) : null,
          ...(p.warnings || []).map(w => el('div.faint', w))),
        row('Label', label),
        row('ID field', idSel, p.idFields.length ? 'Attribute with a unique value on every line; it is kept as the external link ID.' : 'No attribute is unique on every line, so lines are numbered in file order.'),
        row('Name field', nmSel),
        row('Matching distance', el('span.row', { style: { gap: '6px', alignItems: 'center' } }, tol, el('span.faint', 'metres')), 'How far an external line may run from an Argus link and still count as the same road (5–40 m; 15 m suits most city GIS layers).', 'param.extTolerance'),
        row('Source and permission', src, 'Required. Stored with the set and written into every export.'));
      const m = A.modal({
        title: 'Import external links', body, cls: 'ex-impm', onClose: () => { if (!done) res(null); },
        footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'),
          el('button.btn.primary', { onclick: e => A.busy(e.currentTarget, async () => {
            if (!src.value.trim()) { src.focus(); toast('Say where the link data comes from and that you may use it', 'err'); return; }
            const r = await argus.extlinks.import(pid(), p.token, { label: label.value, idField: idSel.value || null, nameField: nmSel.value || null, tolerance: +tol.value, source: src.value });
            const c = r.counts;
            toast(`Imported ${r.set.features} lines: ${c.matched} matched, ${c.partial} partial, ${c.unmatched} unmatched`);
            done = true; m.close(); res(r);
          }, 'Matching…') }, 'Import and match')],
      });
    });
  }

  // ---------------- show a set ----------------
  async function show(setId) {
    if (A.subpaths && A.subpaths.active()) A.subpaths.deactivate();
    X.set = setId; X.sel = null; X.search = ''; X.status = ''; X.shown = 60; X.data = null; X.fitted = null;
    if (S.view !== 'links') A.setView('links'); else K.load();
  }
  function exit() {
    X.set = null; X.data = null; X.sel = null;
    if (X.layer) X.layer.clearLayers();
    X.lines.clear();
    if (S.view === 'links') K.load();
  }
  // Called by the Links view after it drew the Argus links (also after a filter change).
  async function renderPanel(panel) {
    const my = ++X.seq;
    panel.append(el('div.sect', el('div.faint', 'Loading the link set…')));
    let d;
    try { d = await argus.extlinks.get(pid(), X.set, A.filter.apiQ()); } catch (e) { if (my === X.seq) { clear(panel); panel.append(A.kit.emptyMsg('The link set could not be opened', e.message, [el('button.btn.sm', { onclick: exit }, 'Back to links')])); } return; }
    if (my !== X.seq || !X.set) return;
    X.data = d;
    X.rows = new Map(d.rows.map(r => [r.id, r]));
    drawOverlay();
    if (X.sel && X.rows.has(X.sel)) renderDetail(panel); else { X.sel = null; renderList(panel); }
  }
  function styleOf(r, sel) {
    const st = STATUS[r.status] || STATUS.unmatched;
    return { color: st[2], weight: sel ? 6 : 3, opacity: sel ? 1 : 0.9, dashArray: sel ? null : '7 5' };
  }
  function drawOverlay() {
    if (!X.layer) X.layer = L.layerGroup().addTo(K.map);
    X.layer.clearLayers(); X.lines.clear();
    const d = X.data;
    if (X.sel) highlightArgus(X.rows.get(X.sel));
    for (const g of d.geometry) {
      const r = X.rows.get(g.id);
      const parts = g.parts.map(p => { const pts = []; for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]); return pts; });
      const line = L.polyline(parts, Object.assign({ renderer: K.renderer, interactive: true, bubblingMouseEvents: false }, styleOf(r, X.sel === g.id))).addTo(X.layer);
      line.on('click', () => select(g.id));
      line.on('mouseover', e => A.tip(e.originalEvent.clientX, e.originalEvent.clientY, el('span', el('b', r.name || r.id), el('span.t2', `  ${r.id} · ${fmt.m(r.length)}`), el('div', `${STATUS[r.status][0]} · ${r.to.length} Argus link${r.to.length === 1 ? '' : 's'}`))));
      line.on('mouseout', () => A.tip(0, 0, null));
      X.lines.set(g.id, line);
    }
    if (X.fitted !== X.set && X.lines.size) {
      const b = L.latLngBounds([]);
      for (const l of X.lines.values()) b.extend(l.getBounds());
      if (b.isValid()) K.map.fitBounds(b, { padding: [24, 24], maxZoom: 16 });
      X.fitted = X.set;
    }
  }
  // The Argus links matched to the selected external link, drawn underneath it in orange.
  function highlightArgus(r) {
    if (!r || !K.geom) return;
    const byId = K.geom.byId || (K.geom.byId = new Map(K.geom.list.map(l => [l.id, l])));
    for (const t of r.to) {
      const l = byId.get(t[0]);
      if (!l) continue;
      const pts = [];
      for (let i = 0; i < l.g.length; i += 2) pts.push([l.g[i], l.g[i + 1]]);
      L.polyline(pts, { renderer: K.renderer, interactive: false, color: '#E8952B', weight: 11, opacity: 0.45 }).addTo(X.layer);
    }
  }
  function select(id) {
    X.sel = id;
    drawOverlay();
    const line = X.lines.get(id);
    if (line) { line.bringToFront(); K.map.fitBounds(line.getBounds(), { padding: [90, 90], maxZoom: 17 }); }
    renderDetail(clear($('#lkPanel')));
  }

  function header(panel, compact) {
    const d = X.data, s = d.set;
    panel.append(el('div.sect',
      el('div.row', { style: { gap: '8px', alignItems: 'center' } }, el('button.btn.ghost.sm', { onclick: exit }, icon('prev', 's14'), 'All links'), el('div.spacer'),
        el('button.btn.sm.ghost', { title: 'Other link sets, import, remove', onclick: manager }, icon('layersplus', 's14'), 'Link sets')),
      el('div.big-name', { style: { marginTop: '8px' } }, s.label, compact ? el('span.faint', { style: { fontWeight: 400, fontSize: '12.5px' } }, `  ${s.id} · ±${s.tolerance} m`) : null),
      compact ? null : el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } }, el('span.tagc', s.id), el('span.tagc', s.format), el('span.tagc', `${s.features.toLocaleString('en-IN')} lines`), el('span.tagc', `${num(s.lengthKm, 1)} km`), el('span.tagc', { title: 'Matching distance' }, `±${s.tolerance} m`), A.explain.icon('param.extTolerance')),
      compact ? null : el('div.ex-src', { style: { marginTop: '8px' } }, icon('info', 's14'), el('span', s.source)),
      compact ? null : el('div.faint', { style: { marginTop: '4px', fontSize: '12px' } }, `Matched to Argus network generation ${d.generation} on ${fmt.dmyhm(d.matchedAt)}. Metrics are derived from the matched Argus links (length-weighted), for ${A.filter.describeQ()}.`)));
  }
  A.exports.section({
    place: 64, icon: 'layersplus', title: 'Link sets', view: 'links',
    async items() {
      const sets = await argus.extlinks.list(pid());
      if (!sets.length) return [{ label: 'This project has no link sets', sub: 'Links → Link sets brings one in', disabled: true }];
      return sets.flatMap((s, i) => [...(i ? ['-'] : []),
        { label: 'Crosswalk (CSV)', icon: 'table', sub: `${s.label}: one row per external link and Argus link, with the source of each match`, onClick: () => doExport(s.id, 'crosswalk-csv') },
        { label: 'External links with derived metrics (CSV)', icon: 'table', sub: s.label, onClick: () => doExport(s.id, 'metrics-csv') },
        { label: 'External links with derived metrics (GeoJSON)', icon: 'road', sub: `${s.label}: original attributes kept with a src_ prefix`, onClick: () => doExport(s.id, 'geojson') }]);
    },
  });
  function doExport(set, kind) {
    A.busy(null, async () => { const r = await argus.extlinks.export(pid(), set, kind, A.filter.apiQ()); if (r) toast(`Saved ${r.target}`); });
  }
  function renderList(panel) {
    clear(panel);
    header(panel);
    const d = X.data, c = d.counts;
    panel.append(el('div.sect', el('div.lv-kpis',
      kpiS('matched', c.matched), kpiS('partial', c.partial), kpiS('unmatched', c.unmatched),
      A.kit.kpi('Edited by hand', String(c.manual + c.none), c.stale ? `${c.stale} stale (Argus link gone)` : 'manual or no counterpart')),
    el('div.lv-leg', { style: { marginTop: '10px' } }, Object.entries(STATUS).map(([, [l, , col]]) => el('span', el('i', { style: { background: col, height: '4px' } }), l)), el('span', el('i', { style: { background: '#E8952B', height: '8px', opacity: 0.5 } }), 'Argus links of the selected line'))));
    const tools = el('div.lv-tools',
      el('input.input', { type: 'search', placeholder: 'Search external ID, name or Argus link ID', value: X.search, oninput: e => { X.search = e.target.value; X.shown = 60; fill(); } }),
      el('div.row', { style: { gap: '8px' } }, el('select.input', { onchange: e => { X.status = e.target.value; X.shown = 60; fill(); } }, el('option', { value: '' }, 'Any match status'), Object.entries(STATUS).map(([k, [l]]) => el('option', { value: k, selected: X.status === k }, l)))));
    const tb = el('tbody');
    const more = el('div');
    panel.append(el('div.sect', tools, el('table.tbl.lv-tbl', el('thead', el('tr', ['External ID', 'Name', 'Length', 'Match', 'Argus links', 'Freq.'].map((h, i) => el(i === 2 || i === 5 ? 'th.n' : 'th', h, i === 3 ? info('ext.match', () => d.rows.find(r => r.source !== 'manual') || d.rows[0]) : i === 5 ? info('ext.freq', () => d.rows.find(r => r.freq != null) || d.rows[0]) : null)))), tb), more));
    function fill() {
      clear(tb); clear(more);
      const s = X.search.trim().toLowerCase();
      const rows = d.rows.filter(r => (!X.status || r.status === X.status) && (!s || r.id.toLowerCase().includes(s) || (r.name || '').toLowerCase().includes(s) || r.to.some(t => t[0].toLowerCase() === s)));
      for (const r of rows.slice(0, X.shown)) {
        tb.append(el('tr.r', { onclick: () => select(r.id) },
          el('td.mono', r.id), el('td.nm', r.name || el('span.faint', '–')), el('td.n', fmt.m(r.length)),
          el('td', el('span.lv-conf.' + STATUS[r.status][1], { title: STATUS[r.status][3] }, STATUS[r.status][0]), r.stale && r.stale.length ? el('span.lv-conf.low', { title: 'Names an Argus link that no longer exists' }, ' stale') : null),
          el('td.mono', r.to.length ? r.to.slice(0, 2).map(t => t[0]).join(' ') + (r.to.length > 2 ? ` +${r.to.length - 2}` : '') : '–'),
          el('td.n', r.freq == null ? '–' : A.kit.pct0(r.freq))));
      }
      if (!rows.length) tb.append(el('tr', el('td', { colSpan: 6, style: { padding: '14px', color: 'var(--ink-2)' } }, 'No external link matches.')));
      if (rows.length > X.shown) more.append(el('button.btn.sm.ghost', { style: { marginTop: '8px' }, onclick: () => { X.shown += 200; fill(); } }, `Show more (${(rows.length - X.shown).toLocaleString('en-IN')} left)`));
    }
    fill();
  }
  function kpiS(k, n) { const [l, , col, t] = STATUS[k]; const b = A.kit.kpi(l, String(n), t, '', info('ext.match', () => X.data.rows.find(r => r.status === k) || X.data.rows[0])); b.style.borderLeft = `3px solid ${col}`; b.classList.add('click'); b.onclick = () => { X.status = X.status === k ? '' : k; X.shown = 60; renderList(clear($('#lkPanel'))); }; return b; }

  function renderDetail(panel) {
    clear(panel);
    header(panel, true);
    const d = X.data, r = X.rows.get(X.sel);
    const st = STATUS[r.status];
    panel.append(el('div.sect',
      el('button.btn.ghost.sm', { onclick: () => { X.sel = null; drawOverlay(); renderList(clear($('#lkPanel'))); } }, icon('prev', 's14'), 'All external links'),
      el('div.big-name', { style: { marginTop: '8px' } }, r.name || r.id),
      el('div.row', { style: { gap: '6px', flexWrap: 'wrap' } }, el('span.tagc', r.id), el('span.tagc', fmt.m(r.length)), el('span.lv-conf.' + st[1], { title: st[3] }, st[0]), el('span.tagc', `${Math.round(r.covered * 100)}% along Argus links`), info('ext.match', () => r))));
    if (r.stale && r.stale.length) panel.append(el('div.sect', el('div.notice.warn', icon('warn', 's16'), el('span', `This manual match names Argus link${r.stale.length === 1 ? '' : 's'} ${r.stale.join(', ')} that no longer exist${r.stale.length === 1 ? 's' : ''} in the current network. Set the match again or return it to the automatic match.`))));
    panel.append(el('div.sect', el('div.sect-h', icon('chart', 's14'), 'Derived metrics', el('span.r.faint', 'from the matched Argus links')),
      r.freq == null ? el('div.faint', r.to.length ? (r.excludedM > 0 && !r.observedM ? 'Its Argus links are excluded from the analysis.' : 'Its Argus links have no valid observation in this selection.') : 'No Argus link is matched, so there is nothing to report.') :
        el('div.lv-kpis',
          A.kit.kpi('Congestion frequency', pctN(r.freq), 'length-weighted', '', info('ext.freq', () => r)), A.kit.kpi('Mean congested share', pctN(r.meanCong), `index ${num(r.index, 1)}`, '', info('ext.meanCong', () => r)),
          A.kit.kpi('Observed length', fmt.m(r.observedM), `of ${fmt.m(r.matchedM)} matched${r.excludedM ? ` · ${fmt.m(r.excludedM)} excluded` : ''}`, '', info('ext.observed', () => r)),
          A.kit.kpi('Valid observations', r.minValid == null ? '–' : `≥ ${r.minValid}`, r.peakHour != null ? `peak hour ${hh(r.peakHour)}` : 'per matched link', '', info('ext.valid', () => r)))));
    const list = el('div.lv-links');
    for (const t of r.to) {
      const ar = K.rows.get(t[0]);
      list.append(el('div.lv-lk', { title: 'Open this Argus link', onclick: () => { exit(); A.openLink(t[0]); } },
        el('span.mono', t[0]), el('span.nm', ar ? A.kit.linkName(ar) : el('span.faint', (r.stale || []).includes(t[0]) ? 'no longer in the network' : 'outside the analysed study area')),
        el('span.v', t[1] == null ? el('span.faint', { title: 'Chosen by hand; it does not run along the line, so it is weighted by its own length' }, 'by hand') : `${Math.round(t[1] * 100)}% · ${fmt.m(t[2])}`), t[3] === 'against' ? el('span.lv-conf.medium', { title: 'The external line is drawn against the one-way direction of this Argus link' }, 'against one-way') : null));
    }
    panel.append(el('div.sect', el('div.sect-h', icon('road', 's14'), 'Argus links', el('span.r.faint', r.source === 'manual' ? `set by hand (edit #${r.edit})` : 'automatic')), r.to.length ? list : el('div.faint', r.status === 'none' ? 'Marked as having no Argus counterpart.' : 'No Argus link runs along this line within the matching distance.'),
      el('div.row', { style: { gap: '8px', marginTop: '10px', flexWrap: 'wrap' } },
        el('button.btn.sm', { onclick: () => editMatch(r, 'set') }, icon('edit', 's14'), 'Set Argus links…'),
        r.status !== 'none' ? el('button.btn.sm', { onclick: () => editMatch(r, 'none') }, icon('close', 's14'), 'No counterpart…') : null,
        r.source === 'manual' ? el('button.btn.sm.ghost', { onclick: () => editMatch(r, 'auto') }, icon('undo', 's14'), 'Back to automatic') : null)));
    const hist = d.edits.filter(e => e.extId === r.id).reverse();
    if (hist.length) {
      panel.append(el('div.sect', el('div.sect-h', icon('book', 's14'), 'Edit history', el('span.r.faint', 'every edit is kept')),
        el('div.lv-audit', hist.map(e => el('div', el('b', `#${e.seq} · ${fmt.dmyhm(e.at)} `), { set: `Set to ${e.to.map(t => t[0]).join(', ')}`, none: 'No counterpart', auto: 'Back to automatic' }[e.action], e.reason ? `: ${e.reason}` : '', e.by ? el('span.faint', ` · ${e.by}`) : null,
          el('div.faint', `Before: ${e.before.source}${e.before.to.length ? ' ' + e.before.to.map(t => t[0]).join(', ') : ' (none)'}`))))));
    }
  }
  function editMatch(r, action) {
    const ids = el('textarea.input', { rows: 2, placeholder: 'Argus link IDs separated by spaces or commas, e.g. LK000123 LK000124' });
    if (action === 'set') ids.value = r.to.map(t => t[0]).join(' ');   // a textarea takes its text as .value, not as an attribute
    const reason = el('textarea.input', { rows: 2, placeholder: action === 'auto' ? 'Reason (optional)' : 'Reason (required), e.g. "City layer is offset 30 m along this stretch"' });
    const title = { set: `Set the Argus links of ${r.id}`, none: `${r.id} has no Argus counterpart`, auto: `Return ${r.id} to the automatic match` }[action];
    const m = A.modal({
      title, cls: 'lv-reason',
      body: el('div', { style: { display: 'grid', gap: '10px' } },
        action === 'set' ? el('div', el('div.faint', { style: { marginBottom: '4px' } }, 'Argus link IDs (see the Links table or click a link on the map in the Links view)'), ids) : null,
        action === 'none' ? el('div.faint', 'Use this for a line with no Argus road: a proposed road, a footpath, a line outside the network.') : null, reason),
      footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', { onclick: e => A.busy(e.currentTarget, async () => {
        const rs = reason.value.trim();
        if (action !== 'auto' && !rs) { reason.focus(); toast('Please give a reason', 'err'); return; }
        const list = ids.value.split(/[\s,;]+/).filter(Boolean);
        if (action === 'set' && !list.length) { ids.focus(); toast('Give at least one Argus link ID', 'err'); return; }
        const en = await argus.extlinks.edit(pid(), X.set, { extId: r.id, action, ids: list, reason: rs });
        toast(`Edit #${en.seq} saved`);
        m.close();
        K.load();
      }) }, 'Save')],
    });
    setTimeout(() => (action === 'set' ? ids : reason).focus(), 30);
  }
})();
