'use strict';
/* Starts the window: the core first, then every module by itself. A module lists its scripts and its start functions in
   module.json (ui.scripts, ui.styles, ui.start). A script that cannot be read or stops with an error, or a start function
   that fails, switches off that module only (parts.js, contracts.js); all others start as usual. */
(function () {
  const { toast } = A;
  let running = null;             // the module whose start function runs
  const loading = new Set();      // modules whose scripts are being loaded
  A.loader = {
    // The module that is calling: from its script while loading, else from the call itself.
    owner() { const s = document.currentScript; return (s && A.parts.of(s.src)) || running || A.parts.of(new Error().stack); },
    loading: id => loading.has(id),
  };
  const url = (p, f) => `modules/${p.id}/${f}`;

  // Styles apply in the order of the modules. One that cannot be read leaves its screens plain, but working.
  const addStyle = (p, file) => new Promise(done => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = url(p, file); l.dataset.module = p.id;
    l.onload = done;
    l.onerror = () => { A.parts.fault(p.id, 'styles', new Error(`${url(p, file)} is missing or cannot be read`), true); done(); };
    document.head.append(l);
  });
  // Scripts are fetched at the same time and run in the order given here.
  const addScript = (p, file) => new Promise(done => {
    const s = document.createElement('script');
    s.src = url(p, file); s.async = false;
    s.onload = done;
    s.onerror = () => { A.parts.off(p.id, 'ui', new Error(`${url(p, file)} is missing or cannot be read`)); done(); };
    document.head.append(s);
  });
  function start(p) {
    for (const fn of (p.ui && p.ui.start) || []) {
      if (p.state !== 'on') return;
      running = p.id;
      try {
        if (typeof A[fn] !== 'function') throw new Error(`The start function A.${fn} of module.json does not exist`);
        A[fn]();
      } catch (e) { A.parts.off(p.id, 'start', e); } finally { running = null; }
    }
  }

  async function boot() {
    const S = A.S;
    S.info = await argus.info();
    S.settings = S.info.settings;
    A.parts.set(await argus.parts());
    A.shell.build();
    A.timebar.build();
    argus.on.notice(n => toast(n.message, n.kind || 'info', { sticky: n.sticky }));
    for (const p of A.parts.list) if (p.state !== 'on') A.parts.mark(p);

    const on = A.parts.list.filter(p => p.state === 'on' && p.ui);
    for (const p of on) loading.add(p.id);
    await Promise.all(on.flatMap(p => [...(p.ui.styles || []).map(f => addStyle(p, f)), ...(p.ui.scripts || []).map(f => addScript(p, f))]));
    loading.clear();
    for (const p of on) {
      const lost = p.state === 'on' ? A.contracts.unset(p.id) : [];
      if (lost.length) A.parts.fault(p.id, 'ui', new Error(`${lost.join(', ')} is listed in core/ui/contracts.js but not provided`), true);
      start(p);
    }
    const bad = on.filter(p => p.state !== 'on');
    if (bad.length) toast(`${bad.length === 1 ? `The part "${bad[0].name}" of Argus is` : `${bad.length} parts of Argus are`} not working${bad.length === 1 ? '' : `: ${bad.map(p => p.name).join(', ')}`}. Everything else can be used. Settings → Parts of the program shows the details.`, 'err', { sticky: true });

    const views = A.shell.views();
    if (views.length) A.setView((views.find(v => v.id === 'network' && v.part.state === 'on') || views.find(v => v.part.state === 'on') || views[0]).id);
    argus.on.frames(async p => {
      if (!S.project || p.projectId !== S.project.id) return;
      const atEnd = S.idx >= S.dayFrames.length - 1;
      A.dropFrames();
      await A.reloadFrames(false);
      if (atEnd && !S.playing) await A.setIdx(S.dayFrames.length - 1);
    });
    // Start-up: the project screen. Nothing is opened until the user chooses a project.
    A.shell.projectButton();
    A.bus.emit('project', null);
    A.showHome();
    A.ready = true;
  }
  addEventListener('DOMContentLoaded', () => boot().catch(e => { console.error(e); toast('Start-up error: ' + e.message, 'err', { sticky: true }); A.ready = true; }));
})();
