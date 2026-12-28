'use strict';
(function () {
  const { el, clear, icon } = A;
  const S = A.S;
  const note = (kind, text) => el('div.notice.' + kind, icon(kind === 'ok' ? 'check' : 'warn', 's16'), el('div', text));

  // ---------- Mapbox access token ----------
  // Shows whether a token is stored, takes a new one, and checks it with Mapbox (a token check, no route request).
  A.mapboxToken = function (o = {}) {
    const box = el('div.cw-token'), res = el('div');
    const show = r => clear(res).append(note(r.ok ? 'ok' : 'err', r.message));
    function draw() {
      const st = S.settings || {}, has = st.hasKey && st.hasKey.mapbox, env = st.keyFromEnv && st.keyFromEnv.mapbox;
      const inp = el('input.input', { type: 'password', autocomplete: 'off', id: o.id || 'mbToken', 'aria-label': 'Mapbox access token', disabled: env, placeholder: env ? 'Set by an environment variable' : has ? 'Saved (hidden) – paste to replace' : 'Paste the access token (pk.… or sk.…)' });
      const check = el('button.btn', { type: 'button', onclick: e => A.busy(e.currentTarget, async () => {
        const v = inp.value.trim();
        const r = await argus.mapbox.check(v || null);
        if (v && r.ok) { S.settings = await argus.setSettings({ keys: { mapbox: v } }); if (S.info) S.info.settings = S.settings; A.bus.emit('settings'); draw(); if (o.onChange) o.onChange(); }
        show(r);
      }, 'Checking…') }, has ? 'Check' : 'Save and check');
      inp.addEventListener('input', () => { check.textContent = inp.value.trim() ? 'Save and check' : 'Check'; });
      clear(box).append(el('div.cw-tokrow', el('span.badge' + (has ? '.ok' : '.warn'), has ? 'Token saved' : 'No token'), inp, check,
        has && !env && o.removable ? el('button.btn.danger', { type: 'button', onclick: async () => { if (!(await A.confirmBox('Remove the Mapbox token?', 'Captures from Mapbox stop with the status Failed until a token is set again. Collected readings are kept.', 'Remove'))) return; S.settings = await argus.setSettings({ keys: { mapbox: '' } }); if (S.info) S.info.settings = S.settings; A.bus.emit('settings'); clear(res); draw(); } }, 'Remove') : null),
        !has && !env ? el('div.faint.np-hint', 'You find your access tokens in your Mapbox account: ', el('a', { href: '#', onclick: e => { e.preventDefault(); argus.openExternal('https://console.mapbox.com/account/access-tokens/'); } }, 'console.mapbox.com'), '. The token is stored encrypted on this computer.') : '', res);
    }
    draw();
    return box;
  };
})();
