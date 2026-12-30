'use strict';
// Settings: the service behind the place search.
(function () {
  const { el } = A;
  A.settings.section({
    place: 50, icon: 'search', title: 'Place search',
    build({ st, info }) {
      const g = Object.assign({ provider: 'nominatim', url: '', autocomplete: false }, st.geocoder || {});
      const gp = el('select.input', ((info.geocoder && info.geocoder.providers) || []).map(p => el('option', { value: p.id, selected: p.id === g.provider }, p.label)));
      const gUrl = el('input.input', { value: g.url || '', placeholder: 'https://nominatim.example.org' });
      const gAuto = el('input', { type: 'checkbox', checked: !!g.autocomplete });
      const gCustom = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, el('div.field', el('label', 'Server address (Nominatim-compatible)'), gUrl), el('label.chk', gAuto, el('span', 'Suggest places while typing (only if your server allows it)')));
      const gNote = el('div.note');
      const syncG = () => {
        gCustom.classList.toggle('hidden', gp.value !== 'custom');
        gNote.textContent = gp.value === 'nominatim' ? 'Public OpenStreetMap server: press Enter to search; one request per second; results are cached on this PC (OSMF usage policy).'
          : gp.value === 'photon' ? 'Komoot\'s free public Photon server suggests places as you type. Fair use only: heavy use is throttled.' : 'Requests go only to your server.';
      };
      gp.addEventListener('change', syncG); syncG();
      return {
        nodes: [el('div.field', el('label', 'Search service'), gp), gCustom, gNote],
        patch: () => ({ geocoder: { provider: gp.value, url: gUrl.value.trim(), autocomplete: gAuto.checked } }),
      };
    },
  });
})();
