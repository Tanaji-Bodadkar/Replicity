'use strict';
/* Map search bar: cities, villages, localities, roads, junctions, landmarks and coordinates.
   Study-area presets (Indian cities) and coordinates are matched on this PC; place names go to the
   search service chosen in Settings. With the public Nominatim server searches run only on Enter
   (its usage policy forbids search-as-you-type); providers that allow it suggest while typing. */
(function () {
  // Ready-made city boxes: [label, place, box].
  const CITIES = window.ArgusAreaCheck.CITIES.map(c => [c.label, c.place, c.bbox]);
  const { el, icon } = A;
  const KIND_ICON = { city: 'city', village: 'village', locality: 'map', road: 'road', junction: 'junction', landmark: 'pin', region: 'globe', coordinates: 'crosshair', preset: 'target' };
  const KIND_LABEL = { city: 'City / town', village: 'Village', locality: 'Locality', road: 'Road', junction: 'Junction', landmark: 'Landmark', region: 'Region', coordinates: 'Coordinates', preset: 'Study-area preset' };
  const MAX_ZOOM = { city: 13, village: 15, locality: 16, road: 17, junction: 17, landmark: 17, region: 9, coordinates: 17, preset: 13 };
  const RECENT = 'argus.recentPlaces', SCOPE = 'argus.searchScope';
  let providerInfo = null;
  const info = async () => { if (!providerInfo) { try { providerInfo = await argus.geocode.info(); } catch { providerInfo = { autocomplete: false, attribution: '', policy: '' }; } } return providerInfo; };
  A.bus && A.bus.on('settings', () => { providerInfo = null; });
  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const dms = (lat, lon) => (window.ArgusCoords ? ArgusCoords.formatDms(lat, lon) : '');

  function recent() { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } }
  function remember(r) {
    if (r.kind === 'coordinates') return;
    const list = recent().filter(x => !(x.name === r.name && Math.abs(x.lat - r.lat) < 1e-4));
    list.unshift({ id: r.id, name: r.name, label: r.label, kind: r.kind, context: r.context, lat: r.lat, lon: r.lon, bbox: r.bbox, zoom: r.zoom, preset: r.preset });
    localStorage.setItem(RECENT, JSON.stringify(list.slice(0, 8)));
  }
  function presets(q) {
    const n = norm(q);
    if (n.length < 2) return [];
    return CITIES.filter(c => norm(c[0]).includes(n) || norm(c[1]).includes(n)).slice(0, 3).map(c => ({
      id: 'preset:' + c[0], name: c[0], label: c[1], kind: 'preset', context: `${c[1]} · curated study box`, lat: (c[2].s + c[2].n) / 2, lon: (c[2].w + c[2].e) / 2, bbox: Object.assign({}, c[2]), preset: true, source: 'local',
    }));
  }
  function dedupe(list) {
    const seen = new Set();
    return list.filter(r => { const k = norm(r.name) + '|' + r.lat.toFixed(4) + '|' + r.lon.toFixed(4); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // Search bar on a Leaflet map. opts: { onSelect(result), placeholder, position }
  A.MapSearch = function (map, opts = {}) {
    let results = [], hi = -1, seq = 0, timer = null, marker = null, selected = null;
    const input = el('input.ms-input', { type: 'search', placeholder: opts.placeholder || 'Search a city, locality, road, junction or lat, lon', autocomplete: 'off', spellcheck: false, 'aria-label': 'Search places' });
    const scope = el('select.ms-scope', { title: 'Search area', 'aria-label': 'Search area' },
      [['world', 'Worldwide'], ['india', 'India'], ['view', 'This map area']].map(([v, l]) => el('option', { value: v, selected: (localStorage.getItem(SCOPE) || 'world') === v }, l)));
    const go = el('button.ms-go', { type: 'submit', title: 'Search (Enter)', 'aria-label': 'Search' }, icon('search', 's16'));
    const list = el('div.ms-results.hidden', { role: 'listbox' });
    const chip = el('div.ms-chip.hidden');
    const form = el('form.ms-bar', { onsubmit: e => { e.preventDefault(); run(false); } }, icon('search', 's16 ms-lead'), input, scope, go);
    const box = el('div.msearch', form, list, chip);
    scope.addEventListener('change', () => { localStorage.setItem(SCOPE, scope.value); if (input.value.trim()) run(false); });
    const Ctl = L.Control.extend({ options: { position: opts.position || 'topleft' }, onAdd: () => box });
    new Ctl().addTo(map);
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);

    function view() { const b = map.getBounds(); return { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }; }
    function close() { list.classList.add('hidden'); hi = -1; }
    function message(text, kind) { list.replaceChildren(el('div.ms-msg' + (kind ? '.' + kind : ''), text)); list.classList.remove('hidden'); }
    async function footer() {
      const p = await info();
      return el('div.ms-foot', p.attribution || '', p.autocomplete ? '' : el('span', ' · press Enter to search'));
    }
    async function show(rs, note) {
      results = rs; hi = rs.length ? 0 : -1;
      list.replaceChildren();
      if (note) list.append(el('div.ms-note', note));
      rs.forEach((r, i) => {
        const row = el('div.ms-item' + (i === hi ? '.on' : ''), { role: 'option', onmousedown: e => { e.preventDefault(); choose(r); }, onmouseenter: () => mark(i) },
          el('span.ms-ic', icon(KIND_ICON[r.kind] || 'pin', 's16')),
          el('span.ms-main', el('span.ms-name', r.name), el('span.ms-sub', [KIND_LABEL[r.kind] || r.kind, r.context].filter(Boolean).join(' · '))),
          el('span.ms-ll', `${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`));
        list.append(row);
      });
      if (!rs.length) list.append(el('div.ms-msg', `No places found for “${input.value.trim()}”. Add the city or state, or check the spelling.`));
      list.append(await footer());
      list.classList.remove('hidden');
    }
    function mark(i) { hi = i; [...list.querySelectorAll('.ms-item')].forEach((n, k) => n.classList.toggle('on', k === i)); }
    async function run(suggest) {
      const q = input.value.trim();
      clearTimeout(timer);
      if (!q) { showRecent(); return; }
      const my = ++seq;
      const local = window.ArgusCoords && ArgusCoords.parse(q);
      const pre = local || opts.presets === false ? [] : presets(q);
      if (local) { const r = await argus.geocode.search(q, {}); if (my === seq) show(r.results); return; }
      if (suggest) { if (pre.length) show(pre, 'Study-area presets'); }
      else message('Searching…');
      try {
        const r = await argus.geocode.search(q, { scope: scope.value, view: view(), suggest: !!suggest });
        if (my !== seq) return;
        show(dedupe(pre.concat(r.results)));
      } catch (e) {
        if (my !== seq) return;
        if (pre.length) show(pre, e.message); else message(e.message, 'err');
      }
    }
    function showRecent() {
      const rs = recent();
      if (!rs.length) { close(); return; }
      results = rs; hi = -1;
      list.replaceChildren(el('div.ms-note', 'Recent places'), ...rs.map((r, i) => el('div.ms-item', { onmousedown: e => { e.preventDefault(); choose(r); }, onmouseenter: () => mark(i) },
        el('span.ms-ic', icon(KIND_ICON[r.kind] || 'pin', 's16')), el('span.ms-main', el('span.ms-name', r.name), el('span.ms-sub', r.context || KIND_LABEL[r.kind] || '')), el('span.ms-ll', `${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`))));
      list.classList.remove('hidden');
    }
    input.addEventListener('input', async () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (!q) { showRecent(); return; }
      const p = await info();
      const local = window.ArgusCoords && ArgusCoords.parse(q);
      if (local) { timer = setTimeout(() => run(false), 150); return; }
      if (p.autocomplete && q.length >= 3) timer = setTimeout(() => run(true), 450);
      else { const pre = opts.presets === false ? [] : presets(q); if (pre.length) show(pre, 'Study-area presets · press Enter to search everywhere'); else close(); }
    });
    input.addEventListener('focus', () => { if (!input.value.trim()) showRecent(); });
    input.addEventListener('blur', () => setTimeout(close, 150));
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' && results.length) { e.preventDefault(); mark(Math.min(results.length - 1, hi + 1)); }
      else if (e.key === 'ArrowUp' && results.length) { e.preventDefault(); mark(Math.max(0, hi - 1)); }
      else if (e.key === 'Enter' && !list.classList.contains('hidden') && hi >= 0 && results[hi] && !/Searching/.test(list.textContent)) { e.preventDefault(); choose(results[hi]); }
      else if (e.key === 'Escape') { if (!list.classList.contains('hidden')) close(); else { input.value = ''; } e.stopPropagation(); }
    });

    function choose(r) {
      close();
      selected = r;
      input.value = r.name;
      remember(r);
      const z = MAX_ZOOM[r.kind] || 15;
      map.invalidateSize();
      if (r.bbox && r.bbox.n > r.bbox.s && r.bbox.e > r.bbox.w) map.fitBounds([[r.bbox.s, r.bbox.w], [r.bbox.n, r.bbox.e]], { padding: [40, 40], maxZoom: z });
      else map.setView([r.lat, r.lon], r.zoom || z);
      if (marker) marker.remove();
      marker = L.marker([r.lat, r.lon], { keyboard: false, interactive: true, icon: L.divIcon({ className: '', html: '<div class="ms-pin"></div>', iconSize: [22, 30], iconAnchor: [11, 29] }) })
        .bindTooltip(`<b>${A.esc(r.name)}</b><br>${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}`, { className: 'argus-tt', direction: 'top', offset: [0, -28] }).addTo(map);
      chip.replaceChildren(el('span.ms-ic', icon(KIND_ICON[r.kind] || 'pin', 's14')),
        el('span.ms-cmain', el('b', r.name), el('span', `${r.lat.toFixed(5)}, ${r.lon.toFixed(5)} · ${dms(r.lat, r.lon)}`)),
        el('button.ms-x', { title: 'Clear the search marker', onclick: clearSel }, icon('close', 's14')));
      chip.classList.remove('hidden');
      if (opts.onSelect) opts.onSelect(r);
    }
    function clearSel() { selected = null; if (marker) { marker.remove(); marker = null; } chip.classList.add('hidden'); input.value = ''; if (opts.onClear) opts.onClear(); }
    return { el: box, input, focus: () => input.focus(), clear: clearSel, selected: () => selected, search: q => { input.value = q; return run(false); }, choose };
  };
})();
