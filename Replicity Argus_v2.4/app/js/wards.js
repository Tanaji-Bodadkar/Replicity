'use strict';
/* Ward boundaries on the maps (Capture and Spatial). Data from wards:get, cached per project and ward-set hash. */
(function () {
  const { el, icon, fmt, toast } = A;
  const S = A.S;
  let cache = { id: null, data: null, at: 0 };

  // { meta, features } or null when the project has no wards.
  A.wardsData = async (force) => {
    if (!S.project) return null;
    if (!force && cache.id === S.project.id && Date.now() - cache.at < 60000) return cache.data;
    let d = null;
    try { d = await argus.wards.get(S.project.id); } catch { d = null; }
    cache = { id: S.project.id, data: d, at: Date.now() };
    return d;
  };
  A.bus.on('project', () => { cache = { id: null, data: null, at: 0 }; });
  A.bus.on('wards', () => { cache = { id: null, data: null, at: 0 }; });

  // Draws ward outlines into a Leaflet layer group. opts: { interactive, renderer, labels (min zoom), onClick(feature) }
  A.drawWards = function (group, data, map, opts = {}) {
    group.clearLayers();
    if (!data || !data.features || !data.features.length) return null;
    const layer = L.geoJSON({ type: 'FeatureCollection', features: data.features }, {
      renderer: opts.renderer,
      interactive: opts.interactive !== false,
      bubblingMouseEvents: true,
      style: () => ({ color: '#12263A', weight: 1.2, opacity: 0.75, dashArray: '5 4', fillColor: '#12263A', fillOpacity: opts.fill || 0.015 }),
      onEachFeature: (f, l) => {
        if (opts.interactive === false) return;
        const p = f.properties || {};
        l.bindTooltip(`<b>${A.esc(p.name)}</b>${p.ward_no != null ? ` · no. ${p.ward_no}` : ''}<br>${A.esc(f.id)} · ${p.area_km2 != null ? p.area_km2.toFixed(2) + ' km²' : ''}`, { sticky: true, className: 'argus-tt' });
        l.on('mouseover', () => l.setStyle({ weight: 2.4, opacity: 1, fillOpacity: 0.06 }));
        l.on('mouseout', () => layer.resetStyle(l));
        if (opts.onClick) l.on('click', () => opts.onClick(f));
      },
    }).addTo(group);
    // Ward names at their centres once zoomed in far enough to read them.
    if (opts.labels && map && data.features.length <= 400) {
      const labels = L.layerGroup().addTo(group);
      const sync = () => {
        labels.clearLayers();
        if (map.getZoom() < opts.labels) return;
        const vb = map.getBounds();
        for (const f of data.features) {
          const c = ArgusAoi.centroid(f.geometry);
          if (!vb.contains([c.lat, c.lon])) continue;
          labels.addLayer(L.marker([c.lat, c.lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'ward-lbl', html: `<span>${A.esc(f.properties.name)}</span>`, iconSize: null }) }));
        }
      };
      map.on('zoomend moveend', sync);
      group.on('remove', () => map.off('zoomend moveend', sync));
      sync();
    }
    return layer;
  };

  // Notice for a v0.2 project whose study area has several separate parts and no wards yet.
  A.wardPartsOffer = function (project, after) {
    const sa = ArgusAoi.studyAreaOf(project);
    if (!sa || sa.legacy) return null;
    const n = ArgusAoi.polygonsOf(sa.geometry).length;
    if (n < 2) return null;
    return el('div.notice', icon('info', 's16'), el('div',
      el('div', `This study area has ${n} separate parts. Use them as wards to get ward-level analysis (each part becomes a ward, named "Part 1…${n}"; you can import named ward boundaries instead).`),
      el('div.row', { style: { gap: '6px', marginTop: '6px' } }, el('button.btn.sm', {
        onclick: e => A.busy(e.currentTarget, async () => {
          const s = await argus.wards.fromParts(project.id);
          A.bus.emit('wards', s);
          toast(`${s.count} wards created from the study-area parts.`);
          if (after) after(s);
        }),
      }, `Use the ${n} parts as wards`))));
  };
})();
