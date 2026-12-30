'use strict';
// Settings: what is stored of the map with every snapshot, and the key for the licensed traffic source.
(function () {
  const { el } = A;
  const DETAIL = [['map', 'Sharp: up to two zoom levels closer than the capture zoom (recommended)'], ['map0', 'Up to the capture zoom (smaller files)'], ['map1', 'Always one zoom level closer'], ['map2', 'Always two zoom levels closer (for a large area very many tiles)'], ['off', 'Only the picture that is analysed (fewest requests)']];
  A.settings.section({
    place: 15, icon: 'image', title: 'Look of the snapshots',
    build({ st }) {
      const detail = el('select.input#setMapDetail', DETAIL.map(([v, l]) => el('option', { value: v, selected: st.mapDetail === v }, l)));
      return {
        nodes: [el('div.field', el('label', 'Map stored with every snapshot'), detail),
          el('div.note', 'A map service draws every zoom level anew. For the same look Argus loads the tiles of all these levels with every snapshot, in double resolution. The Capture screen shows how many there are for your study area and how much space and time they need. A closer level needs about four times the tiles of the one before it; "Sharp" therefore goes only one level closer, or none, when the study area is large. The figures do not depend on this choice. It applies to new snapshots; those already stored keep their look.')],
        patch: () => ({ mapDetail: detail.value }),
      };
    },
  });
  A.settings.section({
    place: 30, icon: 'gear', title: 'API keys',
    build: c => ({ nodes: [c.keyField('tomtom', 'TomTom Traffic API key (licensed traffic source)', 'Paste TomTom API key', 'TomTom')] }),
  });
})();
