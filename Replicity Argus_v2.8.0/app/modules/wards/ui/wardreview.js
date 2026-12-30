'use strict';
(function () {
  const { el, clear, icon, fmt } = A;
  const Aoi = window.ArgusAoi;
  const km2 = v => (v >= 100 ? fmt.n(Math.round(v)) : v.toFixed(v < 10 ? 2 : 1)) + ' km²';

  // Review of an imported boundary file: summary, skipped features, optional per-feature choice, map layer.
  // Returns { el, selected(), layer, fit(), destroy() }. All valid polygons are selected.
  A.wardReview = function (r, map, opts = {}) {
    const cands = r.candidates;
    const on = cands.map(c => c.valid !== false);
    const layer = L.featureGroup().addTo(map);
    const shapes = cands.map((c, i) => {
      const g = L.geoJSON(c.geometry, { style: () => style(i), bubblingMouseEvents: false });
      g.bindTooltip(`<b>${A.esc(c.name)}</b>${c.number != null ? ` · no. ${c.number}` : ''}<br>${km2(c.areaKm2)}${c.valid === false ? '<br>⚠ ' + A.esc((c.problems || [])[0] || 'invalid outline') : ''}`, { sticky: true, className: 'argus-tt' });
      g.on('click', () => { if (!cands[i] || cands[i].valid === false) return; on[i] = !on[i]; sync(); });
      g.addTo(layer);
      return g;
    });
    function style(i) {
      const bad = cands[i].valid === false;
      return on[i] ? { color: '#E8952B', weight: 1.6, fillColor: '#E8952B', fillOpacity: 0.12 } : { color: bad ? '#B42318' : '#8595A6', weight: 1, dashArray: '4 4', fillOpacity: 0.02 };
    }
    const sumEl = el('div.wr-sum');
    const listEl = el('div.wr-list');
    const filt = el('input.input.wr-filter', { type: 'search', placeholder: 'Filter by name or number', 'aria-label': 'Filter features' });
    filt.addEventListener('input', () => renderList());
    const details = el('details.wr-adv', el('summary', `Choose features (${cands.length})`),
      el('div.row', { style: { gap: '6px', margin: '8px 0' } }, filt,
        el('button.btn.sm', { onclick: () => { cands.forEach((c, i) => { if (c.valid !== false) on[i] = true; }); sync(); } }, 'All'),
        el('button.btn.sm', { onclick: () => { on.fill(false); sync(); } }, 'None')),
      listEl);
    details.addEventListener('toggle', () => { if (details.open) renderList(); });
    const box = el('div.wr', sumEl, cands.length > 1 ? details : null);
    function renderList() {
      if (!details.open) return;
      const t = filt.value.trim().toLowerCase();
      clear(listEl);
      cands.forEach((c, i) => {
        if (t && !(`${c.name} ${c.number != null ? c.number : ''}`.toLowerCase().includes(t))) return;
        const cb = el('input', { type: 'checkbox', disabled: c.valid === false });
        cb.checked = on[i];
        cb.addEventListener('change', () => { on[i] = cb.checked; sync(false); });
        listEl.append(el('label.wr-row' + (c.valid === false ? '.bad' : ''), cb,
          el('span.wr-n', c.name), el('span.wr-no', c.number != null ? `#${c.number}` : ''), el('span.wr-a', km2(c.areaKm2)),
          c.valid === false ? el('span.wr-w', { title: (c.problems || []).join('; ') }, icon('warn', 's14')) : null));
        const row = listEl.lastChild;
        row.addEventListener('mouseenter', () => shapes[i].setStyle({ weight: 3 }));
        row.addEventListener('mouseleave', () => shapes[i].setStyle(style(i)));
      });
    }
    function sync(relist = true) {
      shapes.forEach((g, i) => g.setStyle(style(i)));
      const sel = cands.filter((_, i) => on[i]);
      const area = sel.reduce((s, c) => s + c.areaKm2, 0);
      const bad = cands.filter(c => c.valid === false);
      const skipped = r.skippedFeatures || [];
      const sk = r.skipped || {};
      const nonPoly = (sk.points || 0) + (sk.lines || 0) + (sk.other || 0);
      const kinds = [sk.points && `${sk.points} point${sk.points > 1 ? 's' : ''}`, sk.lines && `${sk.lines} line${sk.lines > 1 ? 's' : ''}`, sk.other && `${sk.other} other`].filter(Boolean).join(', ');
      clear(sumEl).append(...[
        el('div.wr-file', icon('file', 's16'), el('b', r.file), el('span.faint', r.format)),
        el('div.wr-big', sel.length > 1 ? `${sel.length} wards` : sel.length === 1 ? '1 polygon' : 'Nothing selected', el('span', sel.length ? ` · ${km2(area)}` : '')),
        el('div.wr-note', sel.length > 1 ? 'Each polygon is kept as a ward, with its name, number and attributes, for ward-level analysis. The study area is their combined boundary.'
          : sel.length === 1 ? 'This polygon becomes the study area.' : 'Select at least one polygon.'),
        sel.length < cands.length && sel.length ? el('div.wr-note', `${cands.length - sel.length} of ${cands.length} polygons not selected.`) : null,
        bad.length ? el('div.notice.warn', icon('warn', 's16'), el('span', `${bad.length} polygon${bad.length > 1 ? 's have' : ' has'} an invalid outline and ${bad.length > 1 ? 'are' : 'is'} not included: ${bad.slice(0, 3).map(c => `${c.name} (${(c.problems || [])[0] || 'invalid'})`).join('; ')}${bad.length > 3 ? '…' : ''}`)) : null,
        skipped.length ? el('div.notice', icon('info', 's16'), el('span', `${skipped.length} polygon feature${skipped.length > 1 ? 's' : ''} could not be used: ${skipped.slice(0, 4).map(s => `${s.name} – ${s.reason}`).join('; ')}${skipped.length > 4 ? '…' : ''}.`)) : null,
        nonPoly ? el('div.notice', icon('info', 's16'), el('span', `${nonPoly} feature${nonPoly > 1 ? 's' : ''} skipped because ${nonPoly > 1 ? 'they are' : 'it is'} not a polygon (${kinds}).`)) : null,
        ...(r.warnings || []).slice(0, 3).map(w => el('div.notice', icon('info', 's16'), el('span', w)))].filter(Boolean));
      if (relist) renderList();
      if (opts.onChange) opts.onChange(sel);
    }
    sync();
    return {
      el: box, layer,
      selected: () => cands.filter((_, i) => on[i]),
      fit: () => { const b = layer.getBounds(); if (b.isValid()) { map.invalidateSize(); map.fitBounds(b, { padding: [24, 24] }); } },
      destroy: () => layer.remove(),
    };
  };
})();
