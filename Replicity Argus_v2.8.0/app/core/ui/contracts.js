'use strict';
/* What the parts of the window offer each other. Every name (A.<name> or window.<Name>) that one module sets and another one
   uses is listed here under the module it belongs to, with a harmless stand-in. The stand-in answers while that module is
   missing or switched off, and once for a call that fails: the screen that asked carries on.
   A name that is not listed must not be used outside its module (npm run check:modules).

   off.say(): tells the user that the part is not working · off.no(): the same as an error · off.note(): the same as a box */
(function () {
  const { el, icon, toast } = A;
  const P = A.parts;
  const none = () => null, nothing = () => {};
  const unseen = () => el('span.hidden');   // for what is put into the page as it is: append(null) would show the word "null"

  const CONTRACTS = {
    explain: off => ({
      explain: { icon: unseen, label: unseen, nowLine: unseen, levelBadge: unseen, findings: unseen, chartNote: unseen, close: nothing },
      ArgusFigures: { note: none, roadRanking: () => [], valueSentence: none },
      ArgusExplain: { metric: none, explain: none, valueSentence: none, breakdown: none, CHART_METRIC: {}, KPI_METRIC: {} },
      ArgusInterpret: { summary: () => [], chartNote: none },
      ArgusMetrics: { get: none, list: () => [], newsText: () => '', CATEGORIES: {}, LEVELS: {}, REFERENCES: {}, VERSION: '' },
    }),
    places: off => ({
      AoiEditor: class {
        constructor() { this.mode = null; this.history = []; this.shape = L.layerGroup(); this.handles = L.layerGroup(); off.say(); }
        on() {} set() {} get() { return null; } clear() {} fit() {} undo() {} startRect() { off.say(); } startPolygon() { off.say(); } finishPolygon() {} cancelDraw() {}
        drawingPoints() { return 0; } tooManyCorners() { return false; } setEditing() {} destroy() {}
      },
      MapSearch: none,
    }),
    roads: off => ({
      areaProposed: nothing,
      readiness: box => { box.append(off.note()); return box; },
      needRoads: why => A.kit.emptyMsg(why, off.text()),
      renderContext: () => off.note(), POI_LABEL: {}, POI_ICON: {},
    }),
    trafficmap: off => ({
      imageFor: () => Promise.reject(off.no()), drawAoi: nothing, drawRings: nothing,
      spotBox: s => ({ x: s.x, y: s.y, w: s.w, h: s.h }), snapshotInfo: () => none, snapshotLoad: () => async () => {},
      mapView: () => ({ s: 1, tx: 0, ty: 0 }), mapPicture: async () => null, mapLayer: none,
      MapViewer: class { constructor() { this.off = true; this.fr = null; } show() { return Promise.resolve(false); } fit() {} zoom() {} to() {} put() {} destroy() {} },
    }),
    spatial: off => ({ focusPoint: off.say, focusRoad: off.say, spatialBounds: none }),
    hotspots: off => ({ openSpot: off.say }),
    captures: off => ({
      captures: { list: () => [], refresh: async () => [] },
      // A window with a first step of its own (New project) still shows it; only the capture after it is not available.
      CaptureForm: o => {
        const [first] = o.leading || [], F = {
          el: el('div.cw', off.note(), el('div.cw-body', el('div.cw-left', first ? first.left : null), el('div.cw-right', first ? first.right : null))), message: el('div.cw-msg'),
          model: { timezone: o.timezone, source: 'tiles', mode: 'now', subpaths: null }, step: null, sub: null, check: { ok: false, errors: [], warnings: [] },
          go(id) { F.step = id; if (o.onState) o.onState(F); if (first && first.shown) first.shown(); }, setTimezone(z) { F.model.timezone = z; },
          refreshCheck: async () => F.check, isLast: () => false, spec: none, back: nothing, forward: off.say, reloadSubpaths: nothing, destroy: nothing,
        };
        return F;
      },
      startCapture: off.say, proposeArea: off.say,
    }),
    exports: off => ({ exportMenu: off.say, openExport: off.say, runExport: () => Promise.reject(off.no()) }),
    links: off => ({
      linkData: {
        st: { ver: 0, prep: null, data: null }, K: { map: null, layer: null, lines: new Map(), rows: new Map(), geom: null, load: nothing },
        getData: () => Promise.reject(off.no()), getGeom: async () => null, invalidate: nothing, renderPrep: nothing, startPrep: off.say, maybeAutoPrep: nothing,
        showArea: nothing, showLoading: nothing, openSettings: off.say, runExport: off.say, common: () => A.kit.emptyMsg('Not available', off.text()),
      },
      openLink: off.say,
    }),
    wards: off => ({
      wardsData: async () => null, drawWards: none, wardPartsOffer: none, openWard: off.say,
      wardReview: () => ({ el: off.note(), selected: () => [], fit: nothing, destroy: nothing }),
    }),
    extlinks: off => ({ extLinks: { active: () => false, open: off.say, render: nothing, exit: nothing } }),
    subpaths: off => ({ subpaths: { active: () => false, open: off.say, render: nothing, deactivate: nothing, importFlow: async () => { off.say(); return null; } } }),
    dashboard: off => ({ dash: { load: nothing } }),
    traveltimes: off => ({
      openTravelTimes: off.say, tt: { r: null, describe: none }, travelTimesCard: async () => false, exportTravelTimes: () => Promise.reject(off.no()),
      TT_EXPORTS: [['none', 'Not available', 'The part "Travel times" is not working']], mapboxToken: () => off.note(),
      ArgusTravel: { F: {}, valueSentence: none, breakdown: none, summary: () => [], label: none, dates: () => '', period: () => '', noDiff: () => true },
    }),
    snapshots: off => ({ openSnapshot: off.say }),
    validation: off => ({ openValidation: off.say }),
    video: off => ({ exportVideo: off.say }),
    home: off => ({ showHome: () => A.shell.basicHome(off.text()), homeVisible: () => false, newProject: off.say, projectDetails: off.say, renameProject: off.say }),
    manual: off => ({ openManual: off.say }),
  };

  // ---------- the doors ----------
  // A.<name> stays one and the same object or function for the whole session and passes everything on: to the module, or to
  // the stand-in. So it does not matter when another module picks the name up, or when the module behind it fails.
  const real = new Map();   // name -> what the module has set
  const isClass = f => typeof f === 'function' && /^class\b/.test(Function.prototype.toString.call(f));
  function door(id, name, spare) {
    const works = () => real.has(name) && P.ok(id), now = () => (works() ? real.get(name) : spare);
    const run = (label, fn, self, args, instead) => {
      if (!works()) return fn.apply(self, args);
      try { return fn.apply(self, args); } catch (e) { P.fault(id, label, e); return typeof instead === 'function' ? instead.apply(spare, args) : null; }
    };
    if (isClass(spare)) return new Proxy(function () {}, {   // eslint-disable-line prefer-arrow-callback
      construct: (_t, args) => { if (works()) try { return Reflect.construct(real.get(name), args); } catch (e) { P.fault(id, name, e); } return Reflect.construct(spare, args); },
      get: (_t, k) => now()[k],
    });
    if (typeof spare === 'function') return function (...args) { return run(name, now(), this, args, spare); };
    if (spare && typeof spare === 'object' && Object.values(spare).some(v => typeof v === 'function')) {
      const kept = new Map();
      return new Proxy({}, {
        get(_t, k) {
          const o = now(), v = o == null ? undefined : o[k];
          if (typeof v !== 'function' || isClass(v)) return v;
          const old = kept.get(k);
          if (old && old.v === v) return old.f;
          const f = (...args) => run(`${name}.${String(k)}`, v, o, args, spare[k]);
          kept.set(k, { v, f });
          return f;
        },
        set(_t, k, v) { const o = now(); if (o) o[k] = v; return true; },
        has: (_t, k) => { const o = now(); return !!o && k in o; },
        ownKeys: () => Reflect.ownKeys(now() || {}), getOwnPropertyDescriptor: (_t, k) => { const d = Object.getOwnPropertyDescriptor(now() || {}, k); return d && Object.assign(d, { configurable: true }); },
      });
    }
    return null;   // plain values are read as they are
  }
  for (const [id, make] of Object.entries(CONTRACTS)) {
    const off = { text: () => P.message(id), no: () => new Error(P.message(id)), say: () => { P.say(id); return null; }, note: () => el('div.notice.err', icon('warn', 's16'), el('div', P.message(id))) };
    for (const [name, spare] of Object.entries(make(off))) {
      const d = door(id, name, spare), on = /^Argus[A-Z]/.test(name) ? window : A;
      Object.defineProperty(on, name, { configurable: true, enumerable: true, get: () => d || (real.has(name) && P.ok(id) ? real.get(name) : spare), set: v => { real.set(name, v); } });
    }
  }
  A.contracts = {
    of: id => Object.keys(CONTRACTS[id] ? CONTRACTS[id]({ text: none, no: none, say: none, note: none }) : {}),
    unset: id => A.contracts.of(id).filter(n => !real.has(n)),
    raw: name => real.get(name),   // for the tests
  };
})();
