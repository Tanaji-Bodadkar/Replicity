'use strict';
/* The Settings window. Each module adds its own sections: A.settings.section({ place, icon, title, build }).
   Sections stand in the order of `place`; those with the same title share one heading. build(c) returns
   { nodes, patch() } with the settings to save, where c = { st: settings, info, keyField(name, label, placeholder, short) }. */
(function () {
  const { el, icon, toast, modal } = A;
  const S = A.S, list = [];
  A.settings = { section(s) { list.push(Object.assign({ owner: A.loader.owner() }, s)); list.sort((a, b) => a.place - b.place); } };
  const { section } = A.settings;

  section({
    place: 10, icon: 'folder', title: 'Projects',
    build({ st }) {
      const root = el('input.input', { value: st.projectsRoot, readonly: true, style: { flex: 1 } });
      const tray = el('input', { type: 'checkbox', checked: st.closeToTray });
      return {
        nodes: [el('div.field', el('label', 'Projects folder'), el('div.row', root, el('button.btn', { onclick: async () => { const f = await argus.pickFolder(); if (f) root.value = f; } }, 'Change…'))),
          el('label.chk', tray, el('span', 'Keep capturing in the background (tray) when the window is closed'))],
        patch: () => ({ projectsRoot: root.value, closeToTray: tray.checked }),
      };
    },
  });
  // The fields of the keys come from the modules that use them; here is what holds for all of them.
  section({
    place: 39, icon: 'gear', title: 'API keys',
    build({ st, keys, close }) {
      const ks = st.keyStorage || {};
      const keyNote = ks.weak
        ? el('div.notice', icon('warn', 's16'), el('div', 'No system keyring was found, so keys are only obfuscated on disk. Install or unlock GNOME Keyring / KDE Wallet and restart Argus, or set ARGUS_GEMINI_API_KEY / ARGUS_ANTHROPIC_API_KEY / ARGUS_TOMTOM_API_KEY in the environment instead.'))
        : el('div.note', `Keys are encrypted with ${ks.label || 'the operating system'} and never leave this computer except in calls to their own service.`);
      const remove = k => el('button.btn.sm.danger', { onclick: async () => { S.settings = await argus.setSettings({ keys: { [k.name]: '' } }); S.info.settings = S.settings; toast(`${k.short} key removed`); close(); A.bus.emit('settings'); } }, `Remove ${k.short} key`);
      const saved = keys.filter(k => st.hasKey[k.name] && !(st.keyFromEnv && st.keyFromEnv[k.name]));
      return { nodes: [keyNote, keys.some(k => st.hasKey[k.name]) ? el('div.row', { style: { gap: '8px' } }, saved.map(remove)) : null] };
    },
  });
  section({
    place: 70, icon: 'sliders', title: 'Performance and exports',
    build({ st, info }) {
      const mem = info.memory || {};
      const memSel = el('select.input', [['auto', `Automatic (${mem.totalGiB || '?'} GiB detected: ${mem.low ? 'low-memory mode' : 'standard'})`], ['on', 'Low-memory mode (smaller caches)'], ['off', 'Standard caches']].map(([v, l]) => el('option', { value: v, selected: (st.lowMemory || 'auto') === v }, l)));
      const hw = el('input', { type: 'checkbox', checked: st.hardwareAcceleration !== false });
      return {
        nodes: [el('div.field', el('label', 'Memory use'), memSel),
          el('label.chk', hw, el('span', 'Use graphics hardware acceleration (turn off if the window flickers or stays blank; restart needed)'))],
        patch: () => ({ lowMemory: memSel.value, hardwareAcceleration: hw.checked }),
      };
    },
  });

  A.openSettings = async function () {
    const info = await argus.info(), st = info.settings, sys = info.system || {}, keys = [], built = [];
    // API keys: stored with the OS secret store; ARGUS_* environment variables override them.
    const c = {
      st, info, keys, close: () => m.close(),
      keyField(name, label, ph, short) {
        const env = st.keyFromEnv && st.keyFromEnv[name];
        const inp = el('input.input', { type: 'password', disabled: env, placeholder: env ? 'Set by an environment variable' : st.hasKey[name] ? 'Saved (hidden) - type to replace' : ph, autocomplete: 'off' });
        keys.push({ name, short, inp });
        return el('div.field', el('label', label), inp);
      },
    };
    const body = el('div.settings');
    let title = null;
    for (const s of list) {
      if (s.owner && !A.parts.ok(s.owner)) continue;
      let r;
      try { r = s.build(c); built.push(r); } catch (e) { A.parts.fault(s.owner, `settings "${s.title}"`, e, true); r = { nodes: [el('div.notice.err', icon('warn', 's16'), el('div', `These settings cannot be shown: ${e.message}`))] }; }
      if (s.title !== title) { body.append(el('div.set-h', icon(s.icon, 's14'), s.title)); title = s.title; }
      body.append(...r.nodes.filter(Boolean));
    }
    const off = A.parts.list.filter(p => p.state !== 'on').length;
    body.append(el('div.about', el('div', el('b', `Replicity Argus ${st.version}`), ` · ${sys.os || info.platform}${sys.session ? ` (${sys.session})` : ''} · Electron ${sys.versions ? sys.versions.electron : ''}`),
      el('button.btn.sm.ghost', { id: 'setParts', onclick: () => A.parts.dialog() }, icon(off ? 'warn' : 'check', 's14'), off ? `Parts of the program (${off} not working)` : 'Parts of the program'),
      el('button.btn.sm.ghost', { onclick: () => argus.openLogs() }, icon('folder', 's14'), 'Open log folder')));
    const m = modal({
      title: 'Settings', body, cls: 'settingsm',
      footer: [el('button.btn', { onclick: () => m.close() }, 'Cancel'), el('button.btn.primary', {
        onclick: e => A.busy(e.currentTarget, async () => {
          const patch = Object.assign({ keys: {} }, ...built.map(b => (b.patch ? b.patch() : {})));
          for (const k of keys) if (!k.inp.disabled && k.inp.value.trim()) patch.keys[k.name] = k.inp.value.trim();
          const restart = patch.hardwareAcceleration !== (st.hardwareAcceleration !== false);
          S.settings = await argus.setSettings(patch);
          S.info = await argus.info();
          S.settings = S.info.settings;
          m.close(); toast('Settings saved'); A.bus.emit('settings');
          if (restart) toast('Restart Argus to apply the graphics setting.', 'info');
          if (patch.projectsRoot !== st.projectsRoot) {
            await A.loadProjects();
            // The open project belongs to the old folder, unless it is one of the projects from other folders.
            if (S.project && !S.projects.some(p => p.id === S.project.id && p.external)) await A.closeProject(); else A.showHome();
          }
        }),
      }, 'Save')],
    });
  };
})();
