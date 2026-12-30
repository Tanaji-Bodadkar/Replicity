'use strict';
/* Shared UI helpers, icons, formatting, small chart components. Global namespace: A */
window.A = window.A || {};

(function () {
  // ---------- DOM ----------
  // el('div.cls#id', {attrs}, children...) ; strings become text nodes (never HTML).
  function el(spec, attrs, ...kids) {
    // 'tag.class1.class2#id'; spaces are read as class separators ('div.modal.a b' = div.modal.a.b).
    const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(String(spec).trim().replace(/\s+/g, '.')) || [];
    const n = document.createElement(m[1] || 'div');
    (m[2] || '').replace(/([.#])([\w-]+)/g, (_, t, v) => { if (t === '.') n.classList.add(v); else n.id = v; });
    if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (k === 'text') n.textContent = v;
      else if (k === 'cls') n.className += ' ' + v;
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(Infinity)) {
      if (k == null || k === false) continue;
      n.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
    return n;
  }
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }

  // ---------- icons ----------
  const P = {
    left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
    network: 'M3 7.5 12 3l9 4.5-9 4.5-9-4.5z|M3 12l9 4.5 9-4.5|M3 16.5 12 21l9-4.5',
    map: 'M9 4 3 6.2v13.8l6-2.2 6 2.2 6-2.2V4l-6 2.2L9 4z|M9 4v13.8|M15 6.2V20',
    flame: 'M12 3c.8 3.2 5 5.2 5 10.2a5 5 0 0 1-10 0c0-2.1.9-3.3 2-4.3 0 1.9.9 3.1 2 3.1 0-3.1-1.1-5.3 1-9z',
    radar: 'M12 3a9 9 0 1 0 9 9|M12 7.5a4.5 4.5 0 1 0 4.5 4.5|M12 12l6-6',
    chat: 'M4 5h16v11H9l-5 4V5z',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z|M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z|M9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6|M12 17h.01',
    play: '!M7 4.5v15l12.5-7.5z',
    pause: '!M6.5 4.5h4v15h-4z|!M13.5 4.5h4v15h-4z',
    prev: 'M15 6l-6 6 6 6',
    next: 'M9 6l6 6-6 6',
    up: 'M6 15l6-6 6 6',
    down: 'M6 9l6 6 6-6',
    first: 'M17 6l-6 6 6 6|M7 6v12',
    last: 'M7 6l6 6-6 6|M17 6v12',
    close: 'M6 6l12 12|M18 6 6 18',
    download: 'M12 4v11|M7 10l5 5 5-5|M5 20h14',
    video: 'M3 6.5h12v11H3z|M15 10.5l6-3.5v10l-6-3.5',
    fit: 'M4 9V4h5|M20 9V4h-5|M4 15v5h5|M20 15v5h-5',
    ring: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z',
    tag: 'M3 12V4h8l10 10-8 8L3 12z|M7.5 7.5h.01',
    pin: 'M12 21s-7-6.4-7-12a7 7 0 0 1 14 0c0 5.6-7 12-7 12z|M12 6.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
    edu: 'M2 9.5 12 5l10 4.5L12 14 2 9.5z|M6 11.5V16c3 2 9 2 12 0v-4.5|M22 9.5V15',
    health: 'M10 3.5h4V10h6.5v4H14v6.5h-4V14H3.5v-4H10z',
    worship: 'M12 3c-3 3-6 4-6 8v1h12v-1c0-4-3-5-6-8z|M5 12h14v9H5z|M10 21v-4a2 2 0 0 1 4 0v4',
    shop: 'M5 8h14l-1.2 12.5H6.2L5 8z|M9 8V6.5a3 3 0 0 1 6 0V8',
    food: 'M7 3v8|M5 3v5a2 2 0 0 0 4 0V3|M7 11v10|M17 21V3c-2.5 2-3 6-3 9h3',
    leisure: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7z|M14 7v10',
    tourism: 'M4 8h3l2-3h6l2 3h3v11H4V8z|M12 9.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    transit: 'M7 3h10a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2z|M5 10h14|M8.5 21l1.5-4|M15.5 21 14 17',
    bus: 'M5 4h14v12.5H5z|M5 11h14|M7.5 16.5V19|M16.5 16.5V19|M8 14h.01|M16 14h.01',
    parking: 'M5 3h14v18H5z|M10 17V7h3a3 3 0 0 1 0 6h-3',
    civic: 'M3 10l9-6 9 6|M5.5 10v8|M9.5 10v8|M14.5 10v8|M18.5 10v8|M3 21h18',
    bank: 'M4 10h16|M12 3l8 5H4l8-5z|M6 10v7|M10 10v7|M14 10v7|M18 10v7|M4 20h16',
    office: 'M3 8h18v12H3z|M9 8V5h6v3|M3 13h18',
    events: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3l-5.5 2.9 1-6.2L3 9.6l6.2-.9z',
    industry: 'M3 21V10l5 3v-3l5 3v-3l5 3V5h3v16z',
    signal: 'M9 3h6v18H9z|M12 7h.01|M12 12h.01|M12 17h.01',
    roundabout: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M12 2v6|M12 16v6|M2 12h6|M16 12h6',
    junction: 'M12 3v18|M3 12h18',
    road: 'M8 3 5 21|M16 3l3 18|M12 5v3|M12 11v3|M12 17v3',
    landuse: 'M3 3h8v8H3z|M13 3h8v8h-8z|M3 13h8v8H3z|M13 13h8v8h-8z',
    leaf: 'M5 19c0-9 6-14 15-14 0 9-5 15-14 15|M5 19l7-7',
    spark: 'M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z',
    send: 'M4 12 20 4l-6 16-2-7-8-1z',
    copy: 'M8 8h12v12H8z|M4 16V4h12',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7|M20 4v7h-7',
    stop: '!M6 6h12v12H6z',
    rec: '!M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z',
    calendar: 'M4 6h16v14H4z|M4 10h16|M8 3v5|M16 3v5',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z|M12 7v5l3 2',
    plus: 'M12 5v14|M5 12h14',
    folder: 'M3 6h6l2 2h10v11H3z',
    home: 'M3 11.5 12 4l9 7.5|M5.5 9.5V20h13V9.5|M10 20v-5.5h4V20',
    grid: 'M4 4h7v7H4z|M13 4h7v7h-7z|M4 13h7v7H4z|M13 13h7v7h-7z',
    more: '!M12 7.2a1.6 1.6 0 1 1 0-3.2 1.6 1.6 0 0 1 0 3.2z|!M12 13.6a1.6 1.6 0 1 1 0-3.2 1.6 1.6 0 0 1 0 3.2z|!M12 20a1.6 1.6 0 1 1 0-3.2 1.6 1.6 0 0 1 0 3.2z',
    archive: 'M3 4h18v4H3z|M5 8v12h14V8|M10 12h4',
    sort: 'M7 4v16|M3.5 16.5 7 20l3.5-3.5|M14 6h7|M14 11h5|M14 16h3',
    warn: 'M12 3.5 22 20H2L12 3.5z|M12 10v4|M12 17h.01',
    check: 'M5 12l5 5 9-10',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z|M12 11v6|M12 7.5h.01',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M21 21l-5-5',
    external: 'M14 4h6v6|M20 4l-9 9|M18 14v6H4V6h6',
    zoomin: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M21 21l-5-5|M11 8v6|M8 11h6',
    zoomout: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M21 21l-5-5|M8 11h6',
    layers: 'M3 7.5 12 3l9 4.5-9 4.5-9-4.5z|M3 12l9 4.5 9-4.5|M3 16.5 12 21l9-4.5',
    target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z|M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z|M12 12h.01',
    chart: 'M4 20V4|M4 20h16|M8 16l4-5 3 3 5-7',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z|M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    trash: 'M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13',
    book: 'M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z|M20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z',
    rect: 'M4 6h16v12H4z',
    polygon: 'M12 3l8.5 6.2-3.2 10H6.7L3.5 9.2z',
    edit: 'M4 20h4L19 9l-4-4L4 16v4z|M14 6l4 4',
    move: 'M12 3v18|M3 12h18|M12 3l-3 3|M12 3l3 3|M12 21l-3-3|M12 21l3-3|M3 12l3-3|M3 12l3 3|M21 12l-3-3|M21 12l-3 3',
    upload: 'M12 20V9|M7 14l5-5 5 5|M5 4h14',
    undo: 'M9 14 4 9l5-5|M4 9h10a6 6 0 0 1 0 12h-3',
    city: 'M3 21h18|M5 21V8l5-3v16|M10 21V3l9 5v13|M13 9h3|M13 13h3|M13 17h3',
    village: 'M3 21h18|M5 21v-8l5-4 5 4v8|M14 21v-5l3-3 4 3v5',
    crosshair: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z|M12 3v5|M12 16v5|M3 12h5|M16 12h5',
    globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z|M3 12h18|M12 3a14 14 0 0 1 0 18|M12 3a14 14 0 0 0 0 18',
    file: 'M6 3h8l4 4v14H6z|M14 3v4h4',
    table: 'M3 5h18v14H3z|M3 10h18|M3 15h18|M9 5v14',
    layersplus: 'M3 7.5 12 3l9 4.5-9 4.5-9-4.5z|M3 12l9 4.5 9-4.5|M18 15v6|M15 18h6',
    package: 'M3 7l9-4 9 4v10l-9 4-9-4z|M3 7l9 4 9-4|M12 11v10',
    sliders: 'M4 6h10|M18 6h2|M14 4v4|M4 12h4|M12 12h8|M8 10v4|M4 18h12|M20 18h0|M16 16v4',
    expand: 'M14 4h6v6|M10 20H4v-6|M20 4l-7 7|M4 20l7-7',
    image: 'M3 5h18v14H3z|M3 16l5-5 4 4 3-3 6 6|M15.5 8.5h.01',
    shield: 'M12 3 4.5 6v5.5c0 4.6 3.2 8.3 7.5 9.5 4.3-1.2 7.5-4.9 7.5-9.5V6L12 3z|M8.5 12l2.5 2.5 4.5-5',
    columns: 'M3 4h18v16H3z|M12 4v16',
    eyeoff: 'M3 3l18 18|M10.6 6.1A10.7 10.7 0 0 1 12 6c6.4 0 10 6 10 6a17 17 0 0 1-3.2 3.9|M6.1 7.6C3.5 9.4 2 12 2 12s3.6 6 10 6c1.6 0 3-.4 4.3-.9|M9.9 9.9a3 3 0 0 0 4.2 4.2',
  };
  function icon(name, cls) {
    const ns = 'http://www.w3.org/2000/svg';
    const s = document.createElementNS(ns, 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('class', 'i' + (cls ? ' ' + cls : ''));
    for (const d of (P[name] || P.info).split('|')) {
      const p = document.createElementNS(ns, 'path');
      if (d[0] === '!') { p.setAttribute('d', d.slice(1)); p.setAttribute('fill', 'currentColor'); p.setAttribute('stroke', 'none'); }
      else p.setAttribute('d', d);
      s.appendChild(p);
    }
    return s;
  }

  // ---------- formatting ----------
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const fmt = {
    hhmm: s => s ? s.slice(0, 2) + ':' + s.slice(2) : '--:--',
    ampm: s => { if (!s) return ''; let h = +s.slice(0, 2); const m = s.slice(2); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${String(h).padStart(2, '0')}:${m} ${ap}`; },
    date: d => { const x = new Date(d + 'T12:00:00'); return `${String(x.getDate()).padStart(2, '0')} ${MON[x.getMonth()]} ${x.getFullYear()}`; },
    dateLong: d => { const x = new Date(d + 'T12:00:00'); return `${String(x.getDate()).padStart(2, '0')} ${MON[x.getMonth()]} ${x.getFullYear()} (${DOW[x.getDay()]})`; },
    dow: d => DOW[new Date(d + 'T12:00:00').getDay()],
    dShort: d => { const x = new Date(d + 'T12:00:00'); return `${x.getDate()} ${MON[x.getMonth()]}`; },
    km: v => v == null ? '–' : v >= 100 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(1),
    m: v => v == null ? '–' : v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + ' km' : Math.round(v) + ' m',
    pct: v => v == null ? '–' : (v * 100).toFixed(v < 0.1 ? 1 : 0) + '%',
    n: v => v == null ? '–' : Number(v).toLocaleString('en-IN'),
    count: (n, one, many) => `${fmt.n(n)} ${n === 1 ? one : many || one + 's'}`,   // "1 snapshot", "12 snapshots"
    dist: v => v >= 1000 ? (v / 1000).toFixed(1) + ' km' : Math.round(v) + ' m',
    // DD/MM/YYYY from 'YYYY-MM-DD' or an ISO timestamp / Date (local time); 24-hour HH:MM.
    dmy: d => {
      if (!d) return '–';
      if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
      const x = d instanceof Date ? d : new Date(d);
      if (isNaN(x)) return '–';
      return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`;
    },
    hm24: d => { const x = d instanceof Date ? d : new Date(d); return isNaN(x) ? '--:--' : `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; },
    // Date and time in a time zone (default: that of the open project). hm24, dmyhm and when use the computer's clock.
    inZone: (d, tz) => {
      const SCH = window.ArgusSchedule, ms = d instanceof Date ? d.getTime() : typeof d === 'number' ? d : Date.parse(d), z = tz || (A.S && A.S.project && A.S.project.timezone);
      if (!Number.isFinite(ms)) return null;
      const p = SCH.localParts(ms, SCH.validTz(z) ? z : Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
      return { date: p.date, dmy: fmt.dmy(p.date), hm: SCH.fmtHM(p.min), hms: `${SCH.fmtHM(p.min)}:${String(p.sec).padStart(2, '0')}` };
    },
    dmyhm: d => (d ? `${fmt.dmy(d)} ${fmt.hm24(d)}` : '–'),
    // "today 14:05", "yesterday 09:30", else DD/MM/YYYY HH:MM.
    when: d => {
      if (!d) return '–';
      const x = d instanceof Date ? d : new Date(d);
      if (isNaN(x)) return '–';
      const day = t => new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
      const diff = Math.round((day(new Date()) - day(x)) / 864e5);
      return diff === 0 ? `today ${fmt.hm24(x)}` : diff === 1 ? `yesterday ${fmt.hm24(x)}` : fmt.dmyhm(x);
    },
  };
  fmt.MON = MON; fmt.DOW = DOW;
  const hm = s => +s.slice(0, 2) * 60 + +s.slice(2);
  const mh = m => String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');

  // ---------- toast / tooltip / menu / modal ----------
  // toast(message, kind?, opts?) — kind: 'ok' (default) | 'info' | 'warn' | 'err'.
  // opts: { actions: [{ label, onClick }], sticky: bool, ms }. Errors stay until closed when they carry actions.
  function toast(msg, kind, opts = {}) {
    let box = $('#toasts');
    if (!box) { box = el('div#toasts', { role: 'status', 'aria-live': 'polite' }); document.body.append(box); }
    const k = kind === 'err' || kind === 'warn' || kind === 'info' ? kind : 'ok';
    const ic = { ok: 'check', info: 'info', warn: 'warn', err: 'warn' }[k];
    const close = () => { t.classList.add('out'); setTimeout(() => t.remove(), 160); };
    const acts = (opts.actions || []).map(a => el('button.tact', { onclick: () => { close(); a.onClick && a.onClick(); } }, a.label));
    const t = el('div.toast.' + k, icon(ic, 's16'), el('span.tmsg', msg), acts.length ? el('span.tacts', acts) : null,
      el('button.tclose', { title: 'Dismiss', 'aria-label': 'Dismiss', onclick: close }, icon('close', 's14')));
    box.append(t);
    while (box.children.length > 5) box.firstChild.remove();
    const sticky = opts.sticky || (k === 'err' && acts.length);
    if (!sticky) setTimeout(close, opts.ms || (k === 'err' ? 9000 : k === 'warn' ? 7000 : acts.length ? 8000 : 3800));
    return { close, text: m => { $('.tmsg', t).textContent = m; } };
  }
  // Runs an async action while a button shows a busy state; errors become error toasts.
  async function busy(btn, fn, label) {
    const old = btn ? [...btn.childNodes] : null;
    if (btn) { btn.disabled = true; btn.classList.add('busy'); if (label) btn.replaceChildren(el('span.spin'), label); }
    try { return await fn(); } catch (e) { toast(e.message, 'err'); return undefined; }
    finally { if (btn) { btn.disabled = false; btn.classList.remove('busy'); if (label) btn.replaceChildren(...old); } }
  }
  // A tooltip belongs to what is under the pointer. A key, a click or the wheel can change or close that without the pointer
  // leaving it (Escape closes a window, an arrow key shows the next snapshot), so all of them end every tooltip.
  for (const ev of ['keydown', 'mousedown', 'wheel']) window.addEventListener(ev, () => document.querySelectorAll('.tip, .ac-tip').forEach(t => { t.style.display = 'none'; }), { capture: true, passive: true });
  let tipEl = null;
  function tip(x, y, content) {
    if (!tipEl) { tipEl = el('div.tip'); document.body.append(tipEl); }
    if (content == null) { tipEl.style.display = 'none'; return; }
    clear(tipEl); tipEl.append(content instanceof Node ? content : document.createTextNode(content));
    tipEl.style.display = 'block';
    const r = tipEl.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 14;
    tipEl.style.left = left + 'px'; tipEl.style.top = top + 'px';
  }
  function menu(anchor, items) {
    closeMenus();
    const m = el('div.menu');
    for (const it of items) {
      if (it === '-') { m.append(el('hr')); continue; }
      m.append(el('div.mi' + (it.danger ? '.danger' : '') + (it.disabled ? '.disabled' : ''), { role: 'menuitem', tabindex: -1, title: it.title || null, onclick: () => { if (it.disabled) return; closeMenus(); it.onClick && it.onClick(); } },
        el('span.ck', it.checked ? icon('check', 's16') : it.icon ? icon(it.icon, 's16') : ''),
        el('div', el('div', it.label), it.sub ? el('div.t2', it.sub) : null)));
    }
    document.body.append(m);
    const r = anchor.getBoundingClientRect();
    const mr = m.getBoundingClientRect();
    m.style.left = Math.min(r.left, innerWidth - mr.width - 8) + 'px';
    m.style.top = (r.bottom + 6 + mr.height > innerHeight ? r.top - mr.height - 6 : r.bottom + 6) + 'px';
    setTimeout(() => { if (m.isConnected) document.addEventListener('mousedown', outside, true); }, 0);   // closed at once: no listener stays behind; capture: map controls stop the event
    function outside(e) { if (!m.contains(e.target)) closeMenus(); }
    const keys = e => {
      const its = [...m.querySelectorAll('.mi:not(.disabled)')];
      const i = its.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); const n = its[(i + (e.key === 'ArrowDown' ? 1 : its.length - 1)) % its.length] || its[0]; if (n) n.focus(); }
      else if ((e.key === 'Enter' || e.key === ' ') && i >= 0) { e.preventDefault(); e.stopPropagation(); its[i].click(); }
    };
    document.addEventListener('keydown', keys, true);
    m._off = () => { document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', keys, true); };
    return m;
  }
  function closeMenus() { $$('.menu').forEach(m => { m._off && m._off(); m.remove(); }); }
  const modalStack = [];
  function modal({ title, sub, body, footer, cls, onClose, header, sticky }) {
    const ov = el('div.overlay');
    // Dialogs take keyboard focus (so Esc and Tab act on them, not on a field behind) and give it back.
    const prevFocus = document.activeElement;
    const close = () => {
      ov.remove(); const i = modalStack.indexOf(api); if (i >= 0) modalStack.splice(i, 1); onClose && onClose();
      if (prevFocus && prevFocus.focus && document.body.contains(prevFocus) && !modalStack.length) prevFocus.focus({ preventScroll: true });
    };
    const head = el('div.modal-h', el('div', { style: { minWidth: 0, flex: 1 } }, el('h2', title || ''), sub ? el('div.sub', sub) : null), header || null,
      el('button.btn.ghost.icon', { title: 'Close (Esc)', onclick: close }, icon('close')));
    const m = el('div.modal' + (cls ? '.' + cls : ''), head, el('div.modal-b', body), footer ? el('div.modal-f', footer) : null);
    ov.append(m);
    if (!sticky) ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.tabIndex = -1;
    document.body.append(ov);
    if (prevFocus && prevFocus.blur) prevFocus.blur();
    m.focus({ preventScroll: true });
    const api = {
      close, el: m, head, setTitle: (t, s) => {
        const h2 = head.querySelector('h2'); h2.textContent = t;
        let sb = head.querySelector('.sub');
        if (!sb && s) { sb = el('div.sub'); h2.after(sb); }
        if (sb && s != null) sb.textContent = s;
      },
    };
    modalStack.push(api);
    return api;
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if ($$('.menu').length) { e.preventDefault(); return closeMenus(); } const top = modalStack[modalStack.length - 1]; if (top) { top.close(); e.preventDefault(); } }
  });
  function confirmBox(title, text, okLabel = 'OK') {
    return new Promise(res => {
      let done = false;
      const m = modal({
        title, body: el('div', { style: { padding: '16px 18px', maxWidth: '460px' } }, text),
        footer: [el('button.btn', { onclick: () => { done = true; m.close(); res(false); } }, 'Cancel'), el('button.btn.primary', { onclick: () => { done = true; m.close(); res(true); } }, okLabel)],
        onClose: () => { if (!done) res(false); },
      });
    });
  }

  // ---------- charts ----------
  const RAMP = ['#FDECEA', '#F9C4BC', '#F19584', '#E2604E', '#C23A2C', '#8E2117', '#5E140D'];
  function rampColor(t) { if (!(t > 0)) return '#EEF1F5'; const i = Math.min(RAMP.length - 1, Math.floor(t * (RAMP.length - 1) + 0.5)); return RAMP[Math.max(1, i)]; }

  function inkOn(hex) { const v = parseInt(hex.slice(1), 16); const r = v >> 16, g = (v >> 8) & 255, b = v & 255; return (0.299 * r + 0.587 * g + 0.114 * b) > 160 ? '#0B0B0B' : '#FFFFFF'; }

  // Tall segmented bar (<= 6 parts) + legend list with shares.
  function segBar(parts, opts = {}) {
    const max = opts.max || 6;
    let items = parts.filter(p => p.pct > 0);
    if (items.length > max) {
      const keep = items.slice(0, max - 1);
      const rest = items.slice(max - 1).reduce((s, p) => s + p.pct, 0);
      items = keep.concat([{ label: 'Other', color: '#9AA6B2', pct: +rest.toFixed(1) }]);
    }
    const bar = el('div.segbar', { role: 'img', 'aria-label': items.map(p => `${p.label} ${p.pct}%`).join(', ') });
    const total = items.reduce((s, p) => s + p.pct, 0) || 1;
    for (const p of items) {
      const w = p.pct / total * 100;
      const seg = el('div', { style: { width: w + '%', background: p.color, color: inkOn(p.color) } });
      if (w >= 13) seg.textContent = Math.round(p.pct) + '%';
      seg.addEventListener('mousemove', e => tip(e.clientX, e.clientY, el('span', el('b', p.pct + '%'), ' ', el('span.t2', p.label))));
      seg.addEventListener('mouseleave', () => tip(0, 0, null));
      bar.append(seg);
    }
    const leg = el('div.seglegend');
    for (const p of (opts.legendAll ? parts : items)) leg.append(el('div.n', el('i', { style: { background: p.color } }), p.label), el('div.v', p.pct + '%'));
    return el('div', bar, leg);
  }

  // Horizontal bars, one series; value at the tip.
  function barList(items, opts = {}) {
    const max = Math.max(1, ...items.map(i => i.value));
    const box = el('div.barlist');
    for (const it of items) {
      const w = Math.max(2, it.value / max * 100);
      const row = el('div.br', el('div.ic', it.icon ? icon(it.icon, 's16') : ''), el('div', { style: { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, it.label),
        el('div.track', el('i', { style: { width: `calc(${w}% - 34px)` } }), el('span', fmt.n(it.value))));
      row.addEventListener('mousemove', e => tip(e.clientX, e.clientY, el('span', el('b', fmt.n(it.value)), ' ', el('span.t2', it.tip || it.label))));
      row.addEventListener('mouseleave', () => tip(0, 0, null));
      if (opts.onClick) { row.style.cursor = 'pointer'; row.addEventListener('click', () => opts.onClick(it)); }
      box.append(row);
    }
    return box;
  }

  // Heat strip of values over time; sequential red ramp.
  // A cell without a value (v null) is hatched: nothing is known then, which is not the same as clear traffic.
  function heatStrip(cells, opts = {}) {
    const max = Math.max(1e-9, ...cells.map(c => c.v || 0));
    const box = el('div.heat');
    cells.forEach((c, i) => {
      const d = el('div' + (opts.current === i ? '.cur' : '') + (c.v == null ? '.nd' : ''), c.v == null ? {} : { style: { background: rampColor(c.v / max) } });
      d.addEventListener('mousemove', e => tip(e.clientX, e.clientY, el('span', el('b', c.label), ' ', el('span.t2', c.time))));
      d.addEventListener('mouseleave', () => tip(0, 0, null));
      if (opts.onClick) d.addEventListener('click', () => opts.onClick(c, i));
      box.append(d);
    });
    const wrap = el('div', box);
    if (cells.length) wrap.append(el('div.heat-axis', el('span', cells[0].time), el('span', cells[cells.length - 1].time)));
    return wrap;
  }

  // Line/area chart on canvas with crosshair. series: [{x, y}], x in minutes of the day unless opts.ticks: [{x, label}] names
  // the marks of the x axis (see daySeries). opts: {yLabel, cursorX, onPick(x), tipFmt(pt), ticks}
  function lineChart(canvas, series, opts = {}) {
    const ctx = canvas.getContext('2d');
    let hover = null;
    const pad = Object.assign({ l: 40, r: 12, t: 10, b: 20 }, opts.pad || {});
    function layout() {
      const dpr = devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) { canvas.width = w * dpr; canvas.height = h * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    }
    function scales(w, h) {
      const xs = series.map(p => p.x);
      const x0 = opts.x0 ?? Math.min(...xs), x1 = opts.x1 ?? Math.max(...xs);
      const ymax = niceMax(Math.max(opts.yMin || 0, ...series.map(p => p.y || 0)));
      return {
        x0, x1, ymax,
        X: x => pad.l + (x - x0) / Math.max(1, x1 - x0) * (w - pad.l - pad.r),
        Y: y => h - pad.b - y / (ymax || 1) * (h - pad.t - pad.b),
        inv: px => x0 + (px - pad.l) / (w - pad.l - pad.r) * (x1 - x0),
      };
    }
    function draw() {
      const { w, h } = layout();
      ctx.clearRect(0, 0, w, h);
      if (!series.length) return;
      const s = scales(w, h);
      ctx.font = '10.5px Inter, sans-serif';
      ctx.fillStyle = '#8595A6'; ctx.strokeStyle = '#E7E7E7'; ctx.lineWidth = 1;
      const ticks = opts.yTicks === false ? [] : [0, s.ymax / 2, s.ymax];
      for (const t of ticks) {
        const y = Math.round(s.Y(t)) + 0.5;
        ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(opts.yFmt ? opts.yFmt(t) : (t >= 10 ? Math.round(t) : +t.toFixed(1)), pad.l - 6, y);
      }
      // x labels every hour
      ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      if (opts.ticks) {
        let right = -1;
        for (const k of opts.ticks) {
          const x = Math.round(s.X(k.x)) + 0.5, tw = ctx.measureText(k.label).width, lx = Math.max(0, Math.min(w - tw, x - tw / 2));
          ctx.beginPath(); ctx.moveTo(x, pad.t); ctx.lineTo(x, h - pad.b); ctx.stroke();
          if (lx < right + 8) continue;
          ctx.textAlign = 'left'; ctx.fillText(k.label, lx, h - pad.b + 5); right = lx + tw;
        }
      }
      const span = opts.ticks ? -1 : s.x1 - s.x0;
      const stepH = span > 16 * 60 ? 180 : span > 8 * 60 ? 120 : 60;
      for (let m = Math.ceil(s.x0 / stepH) * stepH; span >= 0 && m <= s.x1; m += stepH) {
        const t = String(Math.floor(m / 60)).padStart(2, '0') + ':00', tw = ctx.measureText(t).width;
        ctx.fillText(t, Math.max(tw / 2 + 1, Math.min(w - tw / 2 - 1, s.X(m))), h - pad.b + 5);
      }
      // area + line. A point without a value (y null) leaves a gap: no data is not zero.
      const col = opts.color || '#257DE0';
      const runs = [];
      series.forEach((p, i) => { if (p.y == null) return; if (i && series[i - 1].y != null) runs[runs.length - 1].push(p); else runs.push([p]); });
      for (const run of runs) {
        ctx.beginPath();
        run.forEach((p, i) => { const x = s.X(p.x), y = s.Y(p.y); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
        ctx.lineTo(s.X(run[run.length - 1].x), s.Y(0)); ctx.lineTo(s.X(run[0].x), s.Y(0)); ctx.closePath();
        ctx.fillStyle = hexA(col, 0.1); ctx.fill();
        ctx.beginPath();
        run.forEach((p, i) => { const x = s.X(p.x), y = s.Y(p.y); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
      }
      if (opts.dots !== false && series.length <= 160) {
        for (const p of series) {
          ctx.beginPath(); ctx.arc(s.X(p.x), s.Y(p.y || 0), p.y == null ? 2.5 : 1.6, 0, 7);
          if (p.y == null) { ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = '#8595A6'; ctx.lineWidth = 1.2; ctx.stroke(); } else { ctx.fillStyle = col; ctx.fill(); }
        }
      }
      if (opts.cursorX != null) {
        const x = Math.round(s.X(opts.cursorX)) + 0.5;
        ctx.strokeStyle = '#E8952B'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, pad.t - 4); ctx.lineTo(x, h - pad.b); ctx.stroke();
        const cp = nearest(opts.cursorX);
        if (cp && cp.y != null) { ctx.beginPath(); ctx.arc(s.X(cp.x), s.Y(cp.y), 5, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.beginPath(); ctx.arc(s.X(cp.x), s.Y(cp.y), 4, 0, 7); ctx.fillStyle = '#E8952B'; ctx.fill(); }
      }
      if (hover) {
        const x = Math.round(s.X(hover.x)) + 0.5;
        ctx.strokeStyle = 'rgba(18,38,58,.45)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, pad.t - 4); ctx.lineTo(x, h - pad.b); ctx.stroke();
        ctx.beginPath(); ctx.arc(s.X(hover.x), s.Y(hover.y || 0), 5, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(s.X(hover.x), s.Y(hover.y || 0), 4, 0, 7); ctx.fillStyle = hover.y == null ? '#8595A6' : col; ctx.fill();
      }
    }
    function nearest(x) { let b = null, bd = 1e9; for (const p of series) { const d = Math.abs(p.x - x); if (d < bd) { bd = d; b = p; } } return b; }
    canvas.onmousemove = e => {
      if (!series.length) return;
      const r = canvas.getBoundingClientRect();
      const s = scales(r.width, r.height);
      hover = nearest(s.inv(e.clientX - r.left));
      draw();
      if (hover && opts.tipFmt) tip(e.clientX, e.clientY, opts.tipFmt(hover)); else tip(0, 0, null);
    };
    canvas.onmouseleave = () => { hover = null; draw(); tip(0, 0, null); };
    canvas.onmousedown = e => {
      if (!series.length || !opts.onPick) return;
      const pick = ev => { const r = canvas.getBoundingClientRect(); const s = scales(r.width, r.height); const p = nearest(s.inv(ev.clientX - r.left)); if (p) opts.onPick(p); };
      pick(e);
      const mv = ev => pick(ev);
      const up = () => { removeEventListener('mousemove', mv); removeEventListener('mouseup', up); };
      addEventListener('mousemove', mv); addEventListener('mouseup', up);
    };
    draw();
    return { draw, set: (s2, o2) => { series = s2; Object.assign(opts, o2 || {}); draw(); }, setCursor: x => { opts.cursorX = x; draw(); } };
  }
  // Snapshots { date, hhmm } with a value as a series for lineChart: by clock time within one day; over several days one
  // after another, with a mark at the first snapshot of each day (x is then the position, not a time).
  function daySeries(items, y) {
    const many = new Set(items.map(f => f.date)).size > 1;
    const pts = items.map((f, i) => ({ x: many ? i : hm(f.hhmm), y: y(f, i), f }));
    if (!many) return { pts, opts: {}, many };
    return { pts, many, opts: { x0: 0, x1: pts.length - 1, ticks: pts.filter((p, i) => !i || p.f.date !== pts[i - 1].f.date).map(p => ({ x: p.x, label: `${p.f.date.slice(8)}/${p.f.date.slice(5, 7)}` })) } };
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const e = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * e >= v) return m * e;
    return 10 * e;
  }
  function hexA(hex, a) { const v = parseInt(hex.slice(1), 16); return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`; }

  // Base map for Leaflet views: OpenStreetMap tiles, muted to grey so data layers carry the colour.
  function basemap(map) {
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'base-tiles', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  }
  function bufToUrl(buf, type = 'image/jpeg') { return URL.createObjectURL(new Blob([buf], { type })); }
  function loadImage(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('image failed: ' + src)); im.src = src; }); }

  const SEV = { 2: { label: 'Slow', color: '#F5B731' }, 3: { label: 'Heavy', color: '#E5483B' }, 4: { label: 'Severe', color: '#8C1C1C' } };

  const SCH = window.ArgusSchedule;
  // Text for use inside HTML (map tooltips).
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tz = () => (A.S.project && SCH.validTz(A.S.project.timezone) ? A.S.project.timezone : 'UTC');
  // Times are shown in the project's time zone: "today 18:30", "tomorrow 08:00", else DD/MM/YYYY HH:MM.
  function captureAt(ms, zone) {
    if (ms == null) return '–';
    const z = SCH.validTz(zone) ? zone : tz(), p = SCH.localParts(ms, z), t = SCH.todayIn(z), h = SCH.fmtHM(p.min);
    return p.date === t ? `today ${h}` : p.date === SCH.addDays(t, 1) ? `tomorrow ${h}` : p.date === SCH.addDays(t, -1) ? `yesterday ${h}` : `${SCH.toDMY(p.date)} ${h}`;
  }
  // ---------- map maths of the snapshots (Web Mercator, tiles of 256 pixels) ----------
  // Metres per pixel of a snapshot, at the middle of the project.
  function mPerPx(f) {
    const lat = (A.S.project.bbox.s + A.S.project.bbox.n) / 2;
    return 2 * Math.PI * 6378137 * Math.cos(lat * Math.PI / 180) / (256 * Math.pow(2, f.zoom || 15));
  }
  // Place of a pixel. g: { z, x0, y0 } of the snapshot.
  const pxToLatLon = (g, px, py) => {
    const n = Math.pow(2, g.z);
    const lon = (g.x0 + px / 256) / n * 360 - 180;
    const y = g.y0 + py / 256;
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI;
    return { lat, lon };
  };

  Object.assign(A, { esc, captureAt, mPerPx, pxToLatLon, el, $, $$, clear, icon, fmt, hm, mh, toast, busy, tip, menu, closeMenus, modal, confirmBox, segBar, barList, heatStrip, lineChart, daySeries, rampColor, hexA, bufToUrl, loadImage, SEV, inkOn, basemap });
})();
