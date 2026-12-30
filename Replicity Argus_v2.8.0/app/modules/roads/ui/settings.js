'use strict';
// Settings: when map data is fetched.
(function () {
  const { el, icon } = A;
  A.settings.section({
    place: 60, icon: 'layers', title: 'Context data (OpenStreetMap and land cover)',
    build({ st }) {
      const autoCtx = el('input', { type: 'checkbox', checked: st.autoContext !== false });
      const ctxAge = el('input.input', { type: 'number', min: 7, max: 3650, step: 1, value: st.contextMaxAgeDays || 365, style: { width: '110px' } });
      return {
        nodes: [el('label.chk', autoCtx, el('span', 'Fetch automatically when a project is created, its boundary changes, it is opened without data, or a capture starts')),
          el('div.row', { style: { gap: '8px' } }, el('span', 'Refresh OpenStreetMap data when a capture starts and it is older than'), ctxAge, el('span', 'days'), A.explain.icon('param.contextAge')),
          el('div.faint', { style: { fontSize: '12px' } }, 'Data from the OpenStreetMap Overpass API (© OpenStreetMap contributors, ODbL) and ESA WorldCover 2021 (CC BY 4.0). Requests are queued one at a time and retried with back-off when a server is busy. Refresh manually on the Capture screen (Context data → Advanced).')],
        patch: () => ({ autoContext: autoCtx.checked, contextMaxAgeDays: +ctxAge.value }),
      };
    },
  });
})();
