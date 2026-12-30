'use strict';
// Settings: access token and limits of the requests to Mapbox. Ranges as accepted by lib/mapbox.js.
(function () {
  const { el, icon } = A;
  A.settings.section({
    place: 20, icon: 'clock', title: 'Mapbox travel times',
    build({ st }) {
      const M = st.mapbox || {}, num = (label, info, v, min, max) => { const inp = el('input.input', { type: 'number', min, max, step: 1, value: v }); return { inp, field: el('div.field', el('label', label, A.explain.icon(info)), inp) }; };
      const mb = { rate: num('Requests per minute', 'param.ratePerMin', M.ratePerMin, 1, 300), attempts: num('Attempts per request', 'param.maxAttempts', M.maxAttempts, 1, 5), limit: num('Request limit per capture', 'param.requestLimit', M.requestLimit, 1, 10000000), cong: el('input', { type: 'checkbox', checked: M.congestion !== false }) };
      return {
        nodes: [el('div.field', el('label', 'Mapbox access token', A.explain.icon('param.mapboxToken')), A.mapboxToken({ id: 'setMbToken', removable: true })),
          el('div.grid3', mb.rate.field, mb.attempts.field, mb.limit.field), el('label.chk', mb.cong, el('span', 'Also ask for the congestion along each route (same request)'), A.explain.icon('param.mbCongestion'))],
        patch: () => ({ mapbox: { ratePerMin: +mb.rate.inp.value, maxAttempts: +mb.attempts.inp.value, requestLimit: +mb.limit.inp.value, congestion: mb.cong.checked } }),
      };
    },
  });
})();
