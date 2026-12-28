'use strict';
// Settings: how CSV files start.
(function () {
  const { el } = A;
  A.settings.section({
    place: 71, icon: 'sliders', title: 'Performance and exports',
    build({ st }) {
      const bom = el('input', { type: 'checkbox', checked: st.csvBom !== false });
      return { nodes: [el('label.chk', bom, el('span', 'CSV files start with a UTF-8 byte-order mark (Excel on Windows reads non-English names correctly)'))], patch: () => ({ csvBom: bom.checked }) };
    },
  });
})();
