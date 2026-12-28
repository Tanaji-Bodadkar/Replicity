'use strict';
/* Capture set-up: a stepper (Capture › Dates › Times › Subpaths or Map area › Summary) with a form on the left and a
   calendar, a map or a preview of the rounds on the right. Used inside "New project" and for new or changed captures of
   an existing project. Every value goes into a capture of core/lib/capturejob.js; the checks shown here are the checks the
   runner makes. Data: argus.captures. */
(function () {
  const { el, clear, icon, toast, modal, menu } = A;
  const SCH = window.ArgusSchedule, CJ = window.ArgusCapture;
  const S = A.S;
  const n0 = v => Math.round(v).toLocaleString('en-IN'), plural = (n, w) => `${n0(n)} ${w}${n === 1 ? '' : 's'}`;
  const uid = p => p + Math.random().toString(36).slice(2, 8);
  const note = (kind, text) => el('div.notice' + (kind ? '.' + kind : ''), icon(kind === 'ok' ? 'check' : kind === 'err' || kind === 'warn' ? 'warn' : 'info', 's16'), el('div', text));
  const field = (label, input, hint, info) => el('div.field', el('label', label, info ? A.explain.icon(info) : null), input, hint ? el('div.faint.cw-hint', hint) : null);

  // ---------- calendar ----------
  // Two month grids, Monday first. value(): { from, to, openEnd, days, excluded }; pick(date); today: first usable day.
  function calendar(o) {
    let first = (o.value().from || o.today).slice(0, 7);
    const box = el('div.cw-cal');
    const add = (m, n) => { const k = +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1 + n; return `${Math.floor(k / 12)}-${String(k % 12 + 1).padStart(2, '0')}`; };
    function month(m) {
      const n = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate(), v = o.value(), last = v.openEnd ? '9999' : v.to || v.from;
      const cells = Array.from({ length: (SCH.weekday(m + '-01') + 6) % 7 }, () => el('span'));
      for (let d = 1; d <= n; d++) {
        const x = `${m}-${String(d).padStart(2, '0')}`, inside = v.from && x >= v.from && x <= last, ex = (v.excluded || []).some(e => e.date === x), on = inside && (!v.days || v.days.includes(SCH.weekday(x)));
        const cls = o.cls ? o.cls(x) : (inside ? '.in' : '') + (inside && !on ? '.off' : '') + (x === v.from ? '.first' : '') + (inside && x === v.to ? '.last' : '') + (ex ? '.ex' : '') + (x === o.today ? '.today' : '') + (x < o.today ? '.past' : '');
        cells.push(el('button.cw-day' + cls, { type: 'button', 'data-date': x, disabled: x < o.today && !inside, 'aria-label': `${SCH.toDMY(x)}${ex ? ', excluded' : on ? ', selected' : ''}`, 'aria-pressed': String(!!on && !ex), title: ex ? 'Excluded' : null, onclick: () => { o.pick(x); draw(); } }, String(d)));
      }
      return el('div.cw-month', el('div.cw-mname', `${A.fmt.MON[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`), el('div.cw-grid', ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(t => el('b', t)), cells));
    }
    function draw() {
      const nav = (n, ic, t) => el('button.btn.ghost.icon', { type: 'button', title: t, 'aria-label': t, onclick: () => { first = add(first, n); draw(); } }, icon(ic, 's16'));
      clear(box).append(el('div.cw-year', nav(-1, 'left', 'Earlier months'), el('i'), el('b', first.slice(0, 4)), el('i'), nav(1, 'right', 'Later months')), el('div.cw-months', month(first), month(add(first, 1)), month(add(first, 2)), month(add(first, 3))));
    }
    draw();
    return { el: box, draw, show: d => { if (d && (d.slice(0, 7) < first || d.slice(0, 7) > add(first, 3))) first = d.slice(0, 7); draw(); } };
  }
  // Text field DD/MM/YYYY with a calendar icon and × to clear. onChange(iso | '').
  function dateField(label, value, onChange, id) {
    const i = el('input', { id, placeholder: 'dd/mm/yyyy', value: value ? SCH.toDMY(value) : '', autocomplete: 'off', inputmode: 'numeric', 'aria-label': label });
    const box = el('div.cw-date', icon('calendar', 's16'), i, el('button', { type: 'button', title: 'Clear', 'aria-label': `Clear ${label}`, onclick: () => { i.value = ''; box.classList.remove('bad'); onChange(''); } }, icon('close', 's14')));
    i.addEventListener('change', () => { const t = i.value.trim(), d = t ? SCH.fromDMY(t) : ''; box.classList.toggle('bad', !!t && !d); if (!t || d) onChange(d || ''); });
    return { el: el('div.field', el('label', { for: id }, label), box), set: v => { i.value = v ? SCH.toDMY(v) : ''; box.classList.remove('bad'); } };
  }
  const timeInput = (value, onChange, label, id) => { const i = el('input.input', { type: 'time', value: value || '', id, 'aria-label': label }); i.addEventListener('change', () => onChange(i.value)); return i; };
  function intervalInput(value, onChange, id) {
    const list = SCH.INTERVALS.includes(+value) ? SCH.INTERVALS : SCH.INTERVALS.concat(+value).sort((a, b) => a - b);
    const s = el('select.input', { id }, list.map(v => el('option', { value: v, selected: v === +value }, `Every ${v} min`)), el('option', { value: 'x' }, 'Other…'));
    const n = el('input.input.hidden', { type: 'number', min: 1, max: 1440, step: 1, 'aria-label': 'Interval in minutes', placeholder: 'minutes' });
    s.addEventListener('change', () => { n.classList.toggle('hidden', s.value !== 'x'); if (s.value === 'x') n.focus(); else onChange(+s.value); });
    n.addEventListener('change', () => { const v = Math.round(+n.value); if (v >= 1 && v <= 1440) onChange(v); else toast('Enter an interval between 1 and 1440 minutes.', 'err'); });
    return el('div.cw-iv', s, n);
  }
  function dayChips(days, onChange) {
    const box = el('div');
    const presets = [['Everyday', SCH.EVERY_DAY], ['Weekdays', SCH.WEEKDAYS], ['Weekend', SCH.WEEKEND]], same = (a, b) => a.length === b.length && b.every(x => a.includes(x));
    function draw() {
      clear(box).append(el('div.cw-days', SCH.WEEK.map(d => el('button' + (days.includes(d) ? '.on' : ''), { type: 'button', 'aria-pressed': String(days.includes(d)), 'data-dow': d, onclick: () => set(days.includes(d) ? days.filter(x => x !== d) : days.concat(d)) }, SCH.DAY_SHORT[d]))),
        el('div.cw-presets', presets.map(([l, v]) => el('button' + (same(days, v) ? '.on' : ''), { type: 'button', onclick: () => set(v.slice()) }, l))));
    }
    function set(v) { days = v; draw(); onChange(v); }
    draw();
    return box;
  }
  // The 24 hours of a day with the time windows and their rounds.
  function dayBar(windows) {
    const bar = el('div.cw-bar'), put = (a, b, w) => bar.append(el('div.cw-win', { style: { left: `${a / 14.4}%`, width: `${Math.max(0.4, (b - a) / 14.4)}%` }, title: `${w.name || 'Time window'}: ${w.start}–${w.end}, every ${w.intervalMin} min` }));
    for (const w of windows.filter(x => x.enabled !== false && SCH.windowOk(x))) { const a = SCH.hm(w.start), b = SCH.hm(w.end); if (b >= a) put(a, b, w); else { put(a, 1440, w); put(0, b, w); } }
    return el('div.cw-24', bar, el('div.cw-ticks', [0, 3, 6, 9, 12, 15, 18, 21, 24].map(h => el('span', { style: { left: `${h / 0.24}%` } }, `${String(h).padStart(2, '0')}:00`))));
  }

  // ---------- model ----------
  function modelOf(job, tz) {
    const j = job || {}, today = SCH.todayIn(tz), at = t => { const p = SCH.localParts(t, tz); return { d: p.date, t: SCH.fmtHM(p.min) }; };
    const s = j.start != null ? at(j.start) : null, e = j.end || { kind: 'duration', minutes: 60 }, u = e.kind === 'until' && e.at != null ? at(e.at) : null;
    return { source: j.source || 'mapbox', mode: j.mode || 'now', name: j.name || '', timezone: tz, startDate: s ? s.d : today, startTime: s ? s.t : '', intervalMin: j.intervalMin || 10, end: { kind: e.kind, minutes: e.minutes == null ? 60 : e.minutes, rounds: e.rounds || 7, date: u ? u.d : today, time: u ? u.t : '' },
      ranges: j.plan ? JSON.parse(JSON.stringify(j.plan.dateRanges)) : [], windows: j.plan ? JSON.parse(JSON.stringify(j.plan.windows)) : [], subpaths: j.subpaths || null, options: Object.assign({}, j.options) };
  }
  function specOf(m) {
    const t = (d, h) => (d && h && SCH.hm(h) != null ? SCH.instant(d, SCH.hm(h), m.timezone) : null);
    const s = { source: m.source, mode: m.mode, name: m.name.trim(), timezone: m.timezone, subpaths: m.source === 'mapbox' ? m.subpaths : null, options: m.source === 'mapbox' ? m.options : {} };
    if (m.id) s.id = m.id;
    if (m.mode === 'recurring') { s.plan = { dateRanges: m.ranges, windows: m.windows }; return s; }
    s.start = m.mode === 'later' ? t(m.startDate, m.startTime) : m.startedAt || null;
    s.intervalMin = m.intervalMin;
    s.end = m.end.kind === 'duration' ? { kind: 'duration', minutes: m.end.minutes } : m.end.kind === 'rounds' ? { kind: 'rounds', rounds: m.end.rounds } : m.end.kind === 'until' ? { kind: 'until', at: t(m.end.date, m.end.time) } : { kind: 'manual' };
    return s;
  }
  const STEP_LABEL = { project: 'Project', capture: 'Capture', dates: 'Dates', times: 'Times', subpaths: 'Subpaths', area: 'Map area', summary: 'Summary' };
  const stepsOf = m => ['capture'].concat(m.mode === 'now' ? [] : ['dates'], 'times', m.source === 'mapbox' ? 'subpaths' : 'area', 'summary');
  // The step on which a message can be solved.
  function stepOf(f, m) {
    if (/^(token|timezone|name|source)/.test(f)) return 'capture';
    if (/^(start|dateRanges)/.test(f)) return m.mode === 'now' ? 'times' : 'dates';
    if (/^(subpaths|requestLimit)/.test(f)) return 'subpaths';
    if (/^overlap/.test(f)) return 'summary';
    return 'times';
  }

  /* The form. o: { projectId | null, job (to change), source, mode, timezone, place, lockTz, getSubpaths(): Promise<[defs]>,
       importSubpaths(): Promise, localContext(spec) for a project that does not exist yet, areaPane(): element,
       leading: [{ id, label, left, right, ready() }] steps before the capture, onStep(id) } */
  A.CaptureForm = function (o) {
    const tz = o.timezone || 'UTC';
    const m = modelOf(o.job || o.from, tz);
    if (o.job) { m.id = o.job.id; m.startedAt = o.job.startedAt && o.job.mode !== 'recurring' ? o.job.start : null; }
    if (!o.job) { if (o.source) m.source = o.source; if (o.mode) m.mode = o.mode; }
    const F = { model: m, step: null, check: { ok: false, errors: [], warnings: [] }, defs: null, sub: null };
    const stepper = el('ol.cw-steps', { 'aria-label': 'Steps' }), left = el('div.cw-left'), right = el('div.cw-right'), foot = el('div.cw-msg');
    F.el = el('div.cw', stepper, el('div.cw-body', left, right));
    F.message = foot;
    const lead = o.leading || [], ids = () => lead.map(l => l.id).concat(F.off ? [] : stepsOf(m));
    const errorsOf = id => { const l = lead.find(x => x.id === id); if (l) return l.ready() ? [] : [{ message: l.why ? l.why() : 'Complete this step first.' }]; return F.check.errors.filter(e => stepOf(e.field, m) === id); };

    // ----- checks -----
    let seq = 0, timer = null;
    F.refreshCheck = async function () {
      const my = ++seq, spec = specOf(m);
      let r;
      try {
        if (o.projectId) r = await argus.captures.check(o.projectId, spec);
        else {
          const ctx = Object.assign({ now: Date.now() }, o.localContext(spec)), v = CJ.validate(spec, ctx), est = v.errors.some(e => /^(start|end|intervalMin|dateRanges|windows|timezone)/.test(e.field)) ? null : CJ.estimate(v.job, ctx);
          r = { ok: v.ok, errors: v.errors, warnings: v.warnings, text: est ? CJ.describe(v.job, ctx) : null, estimate: est, spacings: est ? CJ.spacings(v.job, ctx) : null, context: ctx };
        }
      } catch (e) { r = { ok: false, errors: [{ field: 'source', message: e.message }], warnings: [] }; }
      if (my !== seq) return F.check;
      if (m.source === 'mapbox' && m.subpaths && !m.subpaths.length) r = Object.assign({}, r, { ok: false, errors: [{ field: 'subpaths', message: 'Select at least one subpath.' }].concat(r.errors) });
      F.check = r;
      drawSteps(); drawMessage(); drawRight();
      return r;
    };
    const changed = (now) => { clearTimeout(timer); timer = setTimeout(F.refreshCheck, now ? 0 : 180); };
    function drawMessage() {
      clear(foot);
      const e = errorsOf(F.step), w = F.check.warnings.filter(x => (F.step === 'summary' ? true : stepOf(x.field, m) === F.step));
      if (!F.sub && e.length && F.tried === F.step) foot.append(note('err', e[0].message)); else if (!F.sub && w.length && F.step !== 'summary') foot.append(note('', w[0].message));
      if (o.onState) o.onState(F);
    }
    // ----- stepper -----
    function drawSteps() {
      clear(stepper);
      const list = ids(), at = list.indexOf(F.step);
      list.forEach((id, i) => {
        const l = lead.find(x => x.id === id), done = i < at && !errorsOf(id).length;
        if (i) stepper.append(el('li.sep', { 'aria-hidden': 'true' }, icon('right', 's14')));
        stepper.append(el('li' + (i === at ? '.cur' : '') + (done ? '.done' : ''), el('button', { type: 'button', 'data-step': id, 'aria-current': i === at ? 'step' : null, onclick: () => { if (i <= at) F.go(id); else F.forward(id); } }, el('i', done ? icon('check', 's14') : String(i + 1)), el('span', l ? l.label : STEP_LABEL[id]))));
      });
    }
    // Forward only over steps without errors.
    F.forward = async function (target) {
      const list = ids();
      clearTimeout(timer);
      if (!F.off && !lead.some(l => l.id === F.step)) await F.refreshCheck();
      const want = target ? list.indexOf(target) : list.indexOf(F.step) + 1;
      for (let i = list.indexOf(F.step); i < want; i++) { if (errorsOf(list[i]).length) { F.tried = list[i]; F.go(list[i]); drawMessage(); return false; } }
      if (want < list.length) F.go(list[want]);
      return true;
    };
    F.back = () => { const l = ids(), i = l.indexOf(F.step); if (F.sub) { F.sub = null; draw(); } else if (i > 0) F.go(l[i - 1]); };
    F.isFirst = () => ids().indexOf(F.step) === 0;
    F.isLast = () => ids().indexOf(F.step) === ids().length - 1;
    F.go = function (id) { if (!ids().includes(id)) id = ids()[0]; F.step = id; F.sub = null; if (F.tried !== id) F.tried = null; draw(); if (o.onStep) o.onStep(id); if (!lead.some(l => l.id === id)) changed(true); };
    let rightDraw = null;
    function drawRight() { if (rightDraw) rightDraw(); }
    function draw() {
      if (F.map) { F.map.remove(); F.map = null; }
      rightDraw = null;
      drawSteps();
      const l = lead.find(x => x.id === F.step);
      clear(left); clear(right);
      F.el.classList.toggle('lead', !!l);
      if (l) { left.append(l.left); right.append(l.right); if (l.shown) l.shown(); } else PANES[F.step]();
      drawMessage();
    }
    F.draw = draw;
    const panel = (title, action, ...body) => left.append(el('div.cw-ph', el('span.cw-no', String(ids().indexOf(F.step) + 1)), el('h3', title), el('div.spacer'), action || null), ...body);

    const PANES = {
      // ---------------- what and when ----------------
      capture() {
        const started = !!(o.job && o.job.startedAt);
        const card = (on, ic, title, text, fn, attrs) => el('button.cw-card' + (on ? '.on' : ''), Object.assign({ type: 'button', 'aria-pressed': String(!!on), onclick: fn }, attrs), icon(ic, 's20'), el('span', el('b', title), el('span', text)));
        const MODES = [['now', 'play', 'The first round is collected at once. You set how long it runs.'], ['later', 'clock', 'One session that starts at a date and time you choose.'], ['recurring', 'calendar', 'Sessions repeat on chosen dates and weekdays, in one or more time windows.']];
        panel('Capture', null,
          el('div.cw-sec', el('div.cw-lab', 'When should Argus collect?'), el('div.cw-cards', MODES.map(([k, ic, t]) => card(m.mode === k, ic, CJ.MODES[k], t, () => { m.mode = k; draw(); changed(true); }, { 'data-mode': k, disabled: started && m.mode !== k })))),
          el('div.cw-sec', el('div.cw-lab', 'Data source'), el('div.cw-cards', Object.entries(CJ.SOURCES).map(([k, s]) => card(m.source === k, k === 'mapbox' ? 'clock' : 'map', s.label, s.text, () => { m.source = k; draw(); changed(true); }, { 'data-source': k, disabled: !!o.job && m.source !== k }))),
            m.source === 'mapbox' ? el('div.cw-sub', el('div.cw-lab', 'Mapbox access token', A.explain.icon('param.mapboxToken')), A.mapboxToken({ onChange: () => changed(true) })) : null),
          el('div.cw-sec', el('div.grid2', field('Name of the capture (optional)', (() => { const i = el('input.input', { value: m.name, maxlength: 120, id: 'cwName', placeholder: 'e.g. Evening peak, December' }); i.addEventListener('input', () => { m.name = i.value; }); return i; })()),
            field('Time zone', o.lockTz === false ? tzSelect() : el('input.input', { value: SCH.tzName(m.timezone).replace(/_/g, ' '), disabled: true, id: 'cwTz' }), o.lockTz === false ? null : 'Time zone of the project. Change it under Project details.', 'param.timezone'))));
        rightDraw = () => { clear(right).append(sourceText()); };
        rightDraw();
      },
      // ---------------- dates ----------------
      dates() { if (m.mode === 'later') startPane(); else if (F.sub) rangeForm(F.sub); else rangeList(); },
      times() { if (m.mode !== 'recurring') burstPane(); else if (F.sub) windowForm(F.sub); else windowList(); },
      subpaths() { subpathPane(); },
      area() {
        panel('Map area', null, el('div.cw-sec', o.areaPane ? o.areaPane(() => changed(true)) : note('', 'The whole study area is captured in every round.')));
        // The area itself on the map, with the figures of one snapshot below it.
        const g = o.areaGeometry ? o.areaGeometry() : null, mapBox = el('div.cw-map'), fig = el('div.cw-areafig'), AO = window.ArgusAoi, area = id => A.explain.icon(id, () => ({ fig: 'area', g, est: F.check.context }));
        if (g) {
          left.append(el('div.cw-sec', kv([['Size', `${A.fmt.n(+(AO.area(g) / 1e6).toFixed(2))} km²`, area('sa.area')], ['Shape', AO.isRectangle(g) ? 'Rectangle' : g.type === 'MultiPolygon' ? `${g.coordinates.length} polygons` : 'Polygon'], ['Perimeter', `${A.fmt.n(+(AO.perimeter(g) / 1000).toFixed(1))} km`, area('sa.perimeter')]])));
          right.append(mapBox, fig);
          const map = F.map = L.map(mapBox, { zoomControl: true, attributionControl: true }); A.basemap(map);
          const poly = L.polygon(AO.toLatLngs(g), { color: '#E8952B', weight: 2, fillOpacity: 0.12, interactive: false }).addTo(map);
          keepFit(map, mapBox, poly.getBounds(), { padding: [24, 24] });
        } else right.append(fig);
        rightDraw = () => { const c = F.check.context || {}, e = F.check.estimate; clear(fig).append(el('div.cw-prev', el('h4', 'Per snapshot'), kv([['Map tiles', c.tiles == null ? '–' : n0(c.tiles), area('sa.tiles')], ...(c.viewTiles ? [['Map tiles for display', n0(c.viewTiles), area('sa.viewTiles')]] : []), ['Time to download and analyse', c.captureSec == null ? '–' : `about ${CJ.dur(c.captureSec)}`, area('sa.secondsPerCapture')], ['Disk space', c.mbPerRound == null ? '–' : `about ${c.mbPerRound} MB`, area('sa.storagePerCapture')], ['Snapshots in total', e && e.rounds != null ? n0(e.rounds) : 'until you stop it', plan('sch.total')]]))); };
        rightDraw();
      },
      // ---------------- summary ----------------
      summary() {
        const box = el('div.cw-sec');
        panel('Summary', null, box);
        rightDraw = () => {
          const c = F.check, e = c.estimate;
          clear(box); clear(right);
          if (c.text) box.append(el('p#cwText.cw-text', c.text));
          for (const x of c.errors) box.append(el('div.cw-err', note('err', x.message), stepOf(x.field, m) !== 'summary' ? el('button.btn.sm', { type: 'button', onclick: () => F.go(stepOf(x.field, m)) }, `Go to ${STEP_LABEL[stepOf(x.field, m)]}`) : null));
          for (const x of c.warnings) box.append(note('', x.message));
          if (c.ok && !c.warnings.length) box.append(note('ok', 'Everything is ready.'));
          if (c.spacings) box.append(el('div.cw-lab', 'Three spacings'), el('div.cw-sp', c.spacings.map(s => el('div', el('span', s.label, s.metric ? A.explain.icon(s.metric) : null), el('b', s.value), el('span.faint', s.text)))));
          box.append(el('p.faint.cw-hint', 'Captures run in the background: the window can be closed (Argus stays in the tray), and after a restart a capture goes on. The computer must be on, awake and online; rounds that could not be taken are listed as missed and never filled in.'));
          if (!e) return;
          const rows = [['Rounds', e.rounds == null ? (e.perDay ? `about ${n0(e.perDay.typical)} per day, until you stop it` : `${A.fmt.n(e.perHour)} per hour, until you stop it`) : n0(e.rounds), plan('sch.total')], ['Sessions', e.sessions == null ? 'no end' : n0(e.sessions), plan('sch.sessions')], ['First round', e.first ? CJ.fmtAt(e.first, m.timezone) : '–'], ['Last round', e.last ? CJ.fmtAt(e.last, m.timezone) : 'none (until you stop it)']];
          // The schedule follows the time zone of the project, also on a computer that is set to another one.
          const zone = z => SCH.tzName(z).replace(/_/g, ' '), here = Intl.DateTimeFormat().resolvedOptions().timeZone, away = e.first && CJ.fmtAt(e.first, here) !== CJ.fmtAt(e.first, m.timezone);
          if (e.days != null) rows.splice(1, 0, ['Collection days', n0(e.days), plan('sch.days')]);
          rows.push(['Time zone', zone(m.timezone), A.explain.icon('param.timezone')]);
          if (m.source === 'mapbox') rows.push(['Subpaths per round', n0(e.perRound || 0)], ['Requests to Mapbox', e.requests == null ? `about ${n0(e.requestsPerDay)} per day` : n0(e.requests), plan('sch.requests')], ['Time per round', `about ${CJ.dur(e.roundSec)}`, plan('sch.roundTime')]);
          else rows.push(['Map tiles per round', n0(e.perRound || 0), A.explain.icon('sa.tiles', () => ({ fig: 'area', est: c.context }))], ...(c.context && c.context.viewTiles ? [['Map tiles for display', n0(c.context.viewTiles), A.explain.icon('sa.viewTiles', () => ({ fig: 'area', est: c.context }))]] : []), ['Disk space', e.diskMB == null ? '–' : `about ${e.diskMB >= 1024 ? (e.diskMB / 1024).toFixed(1) + ' GB' : Math.round(e.diskMB) + ' MB'}`, plan('sch.storage')]);
          const j = planJob(), now = Date.now();
          const ss = CJ.sessions(j, now, now + 60 * 864e5).slice(0, 12);
          right.append(el('div.cw-prev', el('h4', 'In numbers'), kv(rows), away ? el('p.faint.cw-hint#cwZone', `All times are those of the project. On this computer (${zone(here)}) the first round is at ${CJ.fmtAt(e.first, here)}.`) : null, el('h4', 'Next sessions'), ss.length ? el('table.tbl.cw-sess', el('thead', el('tr', el('th', 'Day'), el('th', 'From'), el('th', 'To'), el('th', 'Rounds'))), el('tbody', ss.map(s => { const a = SCH.localParts(s.start, m.timezone), b = s.end === Infinity ? null : SCH.localParts(s.end, m.timezone); return el('tr', el('td', `${SCH.DAY_SHORT[SCH.weekday(a.date)]} ${SCH.toDMY(a.date)}`), el('td', SCH.fmtHM(a.min)), el('td', b ? SCH.fmtHM(b.min) + (b.date !== a.date ? ` (${SCH.toDMY(b.date)})` : '') : 'until stopped'), el('td', s.rounds == null ? '–' : n0(s.rounds))); }))) : el('div.faint', 'No session in the next 60 days.')));
        };
        rightDraw();
      },
    };
    // Shows the whole of `bounds`, and keeps doing so while the box still changes its size (the figures below the map
    // arrive later), until the user moves or zooms the map.
    function keepFit(map, box, bounds, opts) {
      let own = false;
      const fit = () => { map.invalidateSize({ animate: false }); if (!own && box.clientHeight) map.fitBounds(bounds, Object.assign({ animate: false }, opts)); };
      for (const e of ['mousedown', 'wheel', 'keydown', 'touchstart']) box.addEventListener(e, () => { own = true; }, { passive: true });
      const ro = new ResizeObserver(fit); ro.observe(box); map.on('unload', () => ro.disconnect());
      fit();
    }
    const kv = rows => el('dl.cw-kv', rows.map(([k, v, info]) => [el('dt', k, info || null), el('dd', v)]).flat());
    // The figures of the plan, explained with the present dates and times.
    const planJob = () => { const j = CJ.normalize(specOf(m)); if (j.mode === 'now' && j.start == null) j.start = Math.floor(Date.now() / 60000) * 60000; return j; };
    const plan = id => A.explain.icon(id, () => ({ fig: 'plan', job: planJob(), est: F.check.estimate, ctx: F.check.context }));
    function tzSelect() {
      const s = el('select.input', { id: 'cwTz', 'aria-label': 'Time zone' }, SCH.zones(m.timezone).map(z => el('option', { value: z, selected: SCH.sameTz(z, m.timezone) }, z.replace(/_/g, ' '))));
      s.addEventListener('change', () => { m.timezone = s.value; if (o.onTimezone) o.onTimezone(s.value); changed(true); });
      return s;
    }
    F.setTimezone = z => { m.timezone = z; };
    function sourceText() {
      if (m.source === 'tiles') return el('div.cw-prev', el('h4', 'What a snapshot is'), el('p', 'Argus downloads the traffic map of the study area, reads its colours, and assigns them to the roads. It gives congestion lengths, spots, hotspots, wards and links. The colours show classes, so there is no travel time or speed.'));
      return el('div.cw-prev', el('h4', 'What one reading contains'),
        el('ul.cw-src', el('li', el('b', 'From Mapbox: '), 'travel time, typical travel time, length of the route, its line, and the congestion along it where Mapbox knows it.'), el('li', el('b', 'Calculated by Argus: '), 'speed, delay, ratio to the typical time, difference from your own length.'), el('li', el('b', 'Not available: '), 'a free-flow time. Mapbox gives a typical time instead: the travel time under typical conditions, without live traffic. It changes during the day, so everyday congestion is part of it.')),
        el('h4', 'Limits'), el('ul.cw-src', el('li', 'Only the traffic at the time of the request can be read. Past days cannot be collected afterwards.'), el('li', 'At most 300 requests per minute; Argus stays below that. One subpath is one request, and Mapbox bills by request.'), el('li', 'Where Mapbox has no live traffic, it uses the typical traffic and does not say so. Argus marks these readings.')));
    }
    // ----- one start (later) -----
    function startPane() {
      const started = !!m.startedAt;
      const cal = calendar({ today: SCH.todayIn(m.timezone), value: () => ({ from: m.startDate, to: m.startDate }), pick: d => { if (started) return; m.startDate = d; f.set(d); changed(true); } });
      const f = dateField('Start date', m.startDate, v => { m.startDate = v; cal.show(v); changed(true); }, 'cwStartDate');
      const t = timeInput(m.startTime, v => { m.startTime = v; changed(true); }, 'Start time', 'cwStartTime');
      if (started) { f.el.querySelector('input').disabled = true; t.disabled = true; }
      panel('Dates', null, el('div.cw-sec', el('div.grid2', f.el, field('Start time', t)), el('div.faint.cw-hint', started ? 'This capture has started, so its start stays as it is.' : `Times are in ${SCH.tzName(m.timezone).replace(/_/g, ' ')}. Choose the day on the calendar or type it.`)));
      right.append(el('div.cw-calbox', cal.el));
    }
    // ----- date ranges (recurring) -----
    const rangeName = r => r.name || `${SCH.toDMY(r.from) || '…'} - ${r.openEnd ? 'no end' : SCH.toDMY(r.to) || '…'}`;
    function template(e) {
      menu(e.currentTarget, SCH.PLAN_TEMPLATES.filter(t => t.lengthDays).map(t => ({ label: t.name, sub: t.description, onClick: () => { const p = SCH.fromTemplate(t, SCH.todayIn(m.timezone), m.timezone); m.ranges = p.dateRanges.map(r => Object.assign(r, { id: uid('dr') })); m.windows = p.windows.map(w => Object.assign(w, { id: uid('tw') })); F.sub = null; draw(); changed(true); toast('Template applied. Check the dates and times.', 'info'); } })));
    }
    function listItem(on, title, text, acts) { return el('div.cw-item' + (on ? '' : '.off'), el('div', el('b', title), el('span', text)), el('div.cw-acts', acts)); }
    const act = (ic, title, fn) => el('button.btn.ghost.icon.sm', { type: 'button', title, 'aria-label': title, onclick: fn }, icon(ic, 's14'));
    function rangeList() {
      const list = m.ranges.map(r => {
        const st = SCH.rangeStats(r.openEnd ? Object.assign({}, r, { to: SCH.addDays(r.from, 365) }) : r);
        return listItem(r.enabled, rangeName(r), `${SCH.dayList(r.days)}${r.openEnd ? ', no end date' : `, ${plural(st.effective, 'day')}`}${r.excluded.length ? `, ${plural(r.excluded.length, 'excluded day')}` : ''}`, [
          act(r.enabled ? 'pause' : 'play', r.enabled ? 'Leave out for now' : 'Use again', () => { r.enabled = !r.enabled; draw(); changed(true); }), act('edit', 'Change', () => { F.sub = { r: JSON.parse(JSON.stringify(r)), of: r }; draw(); }),
          act('copy', 'Duplicate', () => { m.ranges.push(Object.assign(JSON.parse(JSON.stringify(r)), { id: uid('dr'), name: `${rangeName(r)} (copy)` })); draw(); changed(true); }), act('trash', 'Remove', () => { m.ranges = m.ranges.filter(x => x !== r); draw(); changed(true); })]);
      });
      panel('Dates', el('button.cw-link', { type: 'button', onclick: template }, '+ Add from template'),
        el('div.cw-list', list.length ? list : el('div.cw-empty', el('b', 'Nothing here yet'), el('span', 'Add dates to finish the step'))), el('button#cwNewDate.cw-new', { type: 'button', onclick: () => { F.sub = { r: { id: uid('dr'), name: '', from: '', to: '', days: SCH.EVERY_DAY.slice(), excluded: [], enabled: true }, of: null }; draw(); } }, icon('plus', 's16'), 'Create new date'));
      const all = () => { const e = m.ranges.filter(r => r.enabled && r.from); return e; };
      if (!all().length) right.append(el('div.cw-ph0', icon('calendar'), el('b', 'Add date range'), el('span', 'Create a date range to see it on the calendar')));
      else {
        // All ranges together: a day is selected when one of them selects it.
        const today = SCH.todayIn(m.timezone), first = all().map(r => r.from).sort()[0];
        const cls = d => { const r = all().filter(x => d >= x.from && (x.openEnd || d <= x.to)), on = r.some(x => x.days.includes(SCH.weekday(d)) && !x.excluded.some(e => e.date === d)), ex = !on && r.some(x => x.excluded.some(e => e.date === d)); return (r.length ? '.in' : '') + (r.length && !on ? '.off' : '') + (ex ? '.ex' : '') + (r.some(x => x.from === d) ? '.first' : '') + (r.some(x => x.to === d && !x.openEnd) ? '.last' : '') + (d === today ? '.today' : '') + (d < today ? '.past' : ''); };
        const cal = calendar({ today, value: () => ({ from: first }), cls, pick: () => {} });
        right.append(el('div.cw-calbox', cal.el));
      }
    }
    function rangeForm(sub) {
      const r = sub.r, today = SCH.todayIn(m.timezone);
      const name = el('input.input', { id: 'cwRangeName', value: r.name, maxlength: 80, placeholder: 'Date range name' });
      name.addEventListener('input', () => { r.name = name.value; });
      const ph = () => { name.placeholder = r.from ? `${SCH.toDMY(r.from)} - ${r.openEnd ? 'no end' : SCH.toDMY(r.to) || '…'}` : 'Date range name'; };
      const exBox = el('div.cw-ex');
      const sync = d => { ph(); cal.show(d); drawEx(); };
      // Clicks on the calendar set the start, then the end; inside a complete range they exclude a day or take it back.
      const cal = calendar({ today, value: () => r, pick: d => {
        if (!r.from || (r.to && (d < r.from || d > r.to)) || (r.openEnd && d < r.from) || (!r.to && !r.openEnd && d < r.from)) { r.from = d; if (!r.openEnd) r.to = ''; r.excluded = []; } else if (!r.to && !r.openEnd) r.to = d;
        else if (r.excluded.some(x => x.date === d)) r.excluded = r.excluded.filter(x => x.date !== d); else if (r.days.includes(SCH.weekday(d))) r.excluded = r.excluded.concat({ date: d, reason: '' });
        from.set(r.from); to.set(r.to); ph(); drawEx();
      } });
      const from = dateField('From', r.from, v => { r.from = v; sync(v); }, 'cwFrom'), to = dateField('To', r.to, v => { r.to = v; if (v) { r.openEnd = false; open.checked = false; } sync(v); }, 'cwTo');
      const open = el('input', { type: 'checkbox', checked: !!r.openEnd, id: 'cwOpen' });
      open.addEventListener('change', () => { r.openEnd = open.checked; if (open.checked) { r.to = ''; to.set(''); } sync(r.from); });
      function drawEx() {
        clear(exBox).append(el('div.cw-lab', 'Excluded days'), r.excluded.length ? el('div.cw-exl', r.excluded.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).map(x => el('div', el('span', SCH.toDMY(x.date)), el('select.input.sm', { 'aria-label': `Reason for ${SCH.toDMY(x.date)}`, onchange: e => { x.reason = e.target.value; } }, el('option', { value: '' }, 'No reason'), SCH.REASONS.map(t => el('option', { value: t, selected: x.reason === t }, t))), act('close', 'Take back', () => { r.excluded = r.excluded.filter(y => y !== x); cal.draw(); drawEx(); }))))
          : el('div.cw-exh', icon('calendar', 's20'), el('span', 'To exclude some days, e.g. holidays, click them on the calendar. Excluded days turn red.')));
      }
      const save = () => {
        const rr = Object.assign(r, { name: r.name.trim() || name.placeholder }), v = SCH.validate({ timezone: m.timezone, dateRanges: [rr.openEnd ? Object.assign({}, rr, { to: rr.from && SCH.addDays(rr.from, 27) }) : rr], windows: [{ id: 'x', name: 'x', start: '00:00', end: '23:59', intervalMin: 60 }] }, { live: false });
        const e = v.errors.find(x => /^dateRanges/.test(x.field)); if (e) { toast(e.message, 'err'); return; }
        if (sub.of) Object.assign(sub.of, rr); else m.ranges.push(rr);
        F.sub = null; draw(); changed(true);
      };
      left.append(el('div.cw-form', el('h3', sub.of ? 'Change date' : 'Create new date'), el('div.cw-sec', name),
        el('div.cw-sec', el('div.grid2', from.el, to.el), el('label.chk.cw-open', open, el('span', 'No end date: repeat until I stop it')), el('div.cw-lab', 'Days of the week'), dayChips(r.days, d => { r.days = d; cal.draw(); })), el('div.cw-sec', exBox)),
        el('div.cw-pin', el('button.btn.pill', { type: 'button', onclick: () => { F.sub = null; draw(); } }, 'Cancel'), el('button#cwAddDate.btn.accent.pill', { type: 'button', onclick: save }, sub.of ? 'Save' : 'Add to schedule')));
      const quick = el('div.cw-quick', SCH.QUICK.map(([k, l]) => el('button.chip', { type: 'button', onclick: () => { Object.assign(r, SCH.quickRange(k, today), { excluded: [], openEnd: false }); open.checked = false; from.set(r.from); to.set(r.to); sync(r.from); } }, l)));
      drawEx(); ph();
      right.append(el('div.cw-calbox', quick, cal.el));
    }
    // ----- time windows (recurring) -----
    function windowList() {
      const list = m.windows.map(w => listItem(w.enabled !== false, w.name || 'Time window', `${w.start}–${w.end}${SCH.overnight(w) ? ' (next day)' : ''}, every ${w.intervalMin} min${w.days ? `, ${SCH.dayList(w.days)}` : ''}`, [
        act(w.enabled !== false ? 'pause' : 'play', w.enabled !== false ? 'Leave out for now' : 'Use again', () => { w.enabled = w.enabled === false; draw(); changed(true); }), act('edit', 'Change', () => { F.sub = { w: JSON.parse(JSON.stringify(w)), of: w }; draw(); }),
        act('copy', 'Duplicate', () => { m.windows.push(Object.assign(JSON.parse(JSON.stringify(w)), { id: uid('tw'), name: `${w.name || 'Time window'} (copy)` })); draw(); changed(true); }), act('trash', 'Remove', () => { m.windows = m.windows.filter(x => x !== w); draw(); changed(true); })]));
      panel('Times', el('button.cw-link', { type: 'button', onclick: e => menu(e.currentTarget, SCH.WINDOW_TEMPLATES.map(t => ({ label: t.name, sub: `${t.start}–${t.end}, every ${t.intervalMin} min`, onClick: () => { m.windows.push(Object.assign({}, t, { id: uid('tw'), ranges: null, days: null, enabled: true })); draw(); changed(true); } }))) }, '+ Add from template'),
        el('div.cw-list', list.length ? list : el('div.cw-empty', el('b', 'Nothing here yet'), el('span', 'Add times to finish the step'))), el('button#cwNewTime.cw-new', { type: 'button', onclick: () => { F.sub = { w: { id: uid('tw'), name: '', start: '', end: '', intervalMin: 10, ranges: null, days: null, enabled: true }, of: null }; draw(); } }, icon('plus', 's16'), 'Create new time'));
      rightDraw = () => { clear(right).append(roundsPreview()); };
      rightDraw();
    }
    function windowForm(sub) {
      const w = sub.w, name = el('input.input', { id: 'cwWinName', value: w.name, maxlength: 80, placeholder: 'Time window name' });
      name.addEventListener('input', () => { w.name = name.value; });
      const bar = el('div'), text = el('p.faint'), paint = () => { clear(bar).append(dayBar([w])); const ok = SCH.windowOk(w); text.textContent = ok ? `${plural(Math.floor(SCH.windowSpan(w) / w.intervalMin) + 1, 'round')} per day, first and last included.${SCH.overnight(w) ? ' The window ends on the next day.' : ''}` : 'Enter a start and an end time.'; };
      const some = el('div', w.days ? dayChips(w.days, d => { w.days = d; }) : null), only = el('input', { type: 'checkbox', checked: !!w.days, id: 'cwOnly' });
      only.addEventListener('change', () => { w.days = only.checked ? SCH.WEEKDAYS.slice() : null; clear(some).append(...(w.days ? [dayChips(w.days, d => { w.days = d; })] : [])); });
      const save = () => {
        w.name = w.name.trim() || 'Time window';
        const v = SCH.validate({ timezone: m.timezone, dateRanges: [{ id: 'd', name: 'd', from: '2027-01-04', to: '2027-01-10', days: SCH.EVERY_DAY, excluded: [], enabled: true }], windows: [w] }, { live: false }), e = v.errors.find(x => /^windows/.test(x.field)) || (w.days && !w.days.length ? { message: 'Select at least one day of the week.' } : null);
        if (e) { toast(e.message, 'err'); return; }
        if (sub.of) Object.assign(sub.of, w); else m.windows.push(w);
        F.sub = null; draw(); changed(true);
      };
      left.append(el('div.cw-form', el('h3', sub.of ? 'Change time' : 'Create new time'), el('div.cw-sec', name), el('div.cw-sec', el('div.grid2', field('From', timeInput(w.start, v => { w.start = v; paint(); }, 'From', 'cwWinFrom')), field('To', timeInput(w.end, v => { w.end = v; paint(); }, 'To', 'cwWinTo'))),
        field('Capture interval', intervalInput(w.intervalMin, v => { w.intervalMin = v; paint(); }, 'cwWinIv'), 'Time between two rounds inside this window.', 'param.captureInterval')), el('div.cw-sec', el('label.chk', only, el('span', 'Only on some weekdays')), some)),
        el('div.cw-pin', el('button.btn.pill', { type: 'button', onclick: () => { F.sub = null; draw(); } }, 'Cancel'), el('button#cwAddTime.btn.accent.pill', { type: 'button', onclick: save }, sub.of ? 'Save' : 'Add to schedule')));
      paint();
      right.append(el('div.cw-prev', el('h4', 'One collection day', A.explain.icon('sch.perWindow', () => ({ fig: 'plan', w }))), bar, text));
    }
    // ----- interval and end (now, later) -----
    function burstPane() {
      const E = m.end, opt = (k, label, body) => { const i = el('input', { type: 'radio', name: 'cwEnd', value: k, checked: E.kind === k }); i.addEventListener('change', () => { E.kind = k; changed(true); }); return el('label.cw-opt', i, el('span', label), body || null); };
      const num = (v, max, fn, id, label) => { const i = el('input.input', { type: 'number', min: 0, max, step: 1, value: v, id, 'aria-label': label }); i.addEventListener('change', () => { fn(Math.max(0, Math.round(+i.value) || 0)); changed(true); }); i.addEventListener('focus', () => { const r = i.closest('label').querySelector('input[type=radio]'); if (!r.checked) { r.checked = true; r.dispatchEvent(new Event('change')); } }); return i; };
      const h = E.minutes >= 120 && E.minutes % 60 === 0;
      let unit = h ? 60 : 1, val = E.minutes / unit;
      const us = el('select.input', { 'aria-label': 'Unit' }, [[1, 'minutes'], [60, 'hours'], [1440, 'days']].map(([v, l]) => el('option', { value: v, selected: v === unit }, l)));
      us.addEventListener('change', () => { unit = +us.value; E.minutes = val * unit; changed(true); });
      panel('Times', null, el('div.cw-sec', field('Capture interval', intervalInput(m.intervalMin, v => { m.intervalMin = v; changed(true); }, 'cwInterval'), 'Time between two rounds. In one round every selected subpath, or the whole map, is collected once.', 'param.captureInterval')),
        el('div.cw-sec', el('div.cw-lab', 'End', A.explain.icon('param.duration')), opt('duration', 'After', el('span.cw-in', num(val, 525600, v => { val = v; E.minutes = v * unit; }, 'cwDuration', 'Duration'), us)), opt('rounds', 'After a number of rounds', el('span.cw-in', num(E.rounds, 100000, v => { E.rounds = v; }, 'cwRounds', 'Rounds'))),
          opt('until', 'At a date and time', el('span.cw-in', (() => { const d = dateField('End date', E.date, v => { E.date = v; changed(true); }, 'cwEndDate'); return d.el.querySelector('.cw-date'); })(), timeInput(E.time, v => { E.time = v; changed(true); }, 'End time', 'cwEndTime'))), opt('manual', 'When I stop it'),
          el('div.faint.cw-hint', 'The first and the last round both count: 60 minutes every 10 minutes are 7 rounds, as in the Mapbox collector script.')));
      rightDraw = () => { clear(right).append(roundsPreview()); };
      rightDraw();
    }
    function roundsPreview() {
      const e = F.check.estimate, j = planJob(), now = Date.now(), box = el('div.cw-prev');
      if (m.mode === 'recurring') box.append(el('h4', 'One collection day'), dayBar(m.windows));
      if (!e || F.check.errors.some(x => /^(windows|dateRanges|start|end|intervalMin)/.test(x.field))) { box.append(el('div.cw-ph0', icon('clock'), el('b', 'Rounds'), el('span', m.mode === 'recurring' && !m.ranges.length ? 'Add dates and times to see the rounds' : 'Complete the times to see the rounds'))); return box; }
      const next = CJ.slots(j, m.mode === 'now' ? j.start : now, Infinity === e.last ? now + 864e5 : (e.last || now + 30 * 864e5), 24);
      box.append(el('h4', 'Rounds'), kv([['In total', e.rounds == null ? 'until you stop it' : n0(e.rounds), plan('sch.total')], e.perDay ? ['Per collection day', n0(e.perDay.typical), plan('sch.perWindow')] : ['Per hour', A.fmt.n(+(60 / m.intervalMin).toFixed(1)), A.explain.icon('param.captureInterval')], ['First', e.first ? CJ.fmtAt(e.first, m.timezone) : m.mode === 'now' ? 'as soon as you start it' : '–'], ['Last', e.last ? CJ.fmtAt(e.last, m.timezone) : 'none']]),
        el('h4', 'Next times'), ...byDay(next).map(([d, ts], i, all) => el('div.cw-tday', el('b', SCH.toDMY(d)), el('div.cw-times', ts.map(t => el('span', t)), i === all.length - 1 && (e.rounds == null || e.rounds > next.length) ? el('span.more', '…') : null))));
      return box;
    }
    // Collection times under their date.
    function byDay(list) { const d = new Map(); for (const s of list) { const p = SCH.localParts(s.t, m.timezone); if (!d.has(p.date)) d.set(p.date, []); d.get(p.date).push(SCH.fmtHM(p.min)); } return [...d]; }
    // ----- subpaths -----
    async function subpathPane() {
      const list = el('div.cw-splist'), search = el('input.input', { type: 'search', placeholder: 'Filter by ID, name or route', 'aria-label': 'Filter subpaths' }), info = el('span.faint'), step = F.step;
      const imp = o.importSubpaths ? el('button#cwImport.cw-link', { type: 'button', onclick: async e => { await A.busy(e.currentTarget, o.importSubpaths); F.defs = null; if (F.step === 'subpaths') draw(); changed(true); } }, '+ Import table') : null;
      panel('Subpaths', imp, el('div.cw-sec.cw-sphead', search, info), list);
      const mapBox = el('div.cw-map'); right.append(mapBox);
      if (!F.defs) { try { F.defs = await o.getSubpaths(); } catch (e) { F.defs = []; toast(e.message, 'err'); } }
      if (F.step !== step || !mapBox.isConnected) return;
      const defs = F.defs, chosen = () => (m.subpaths ? new Set(m.subpaths) : new Set(defs.map(d => d.id)));
      if (!defs.length) { clear(list).append(el('div.cw-empty', el('b', 'No subpaths yet'), el('span', 'A subpath is one directed path with a start and an end point. Import your table (Excel or CSV) with IDs and coordinates.'))); clear(right).append(el('div.cw-ph0', icon('road'), el('b', 'Subpaths'), el('span', 'They appear on this map'))); return; }
      const map = F.map = L.map(mapBox, { zoomControl: true, attributionControl: true }); A.basemap(map);
      const lines = new Map(), grp = L.featureGroup().addTo(map);
      const set = ids => { m.subpaths = o.selectable === false || ids.size === defs.length ? null : defs.map(d => d.id).filter(i => ids.has(i)); paint(); changed(); };
      for (const d of defs) { const pts = [d.start, ...(d.via || []), d.end].map(p => [p.lat, p.lon]); const l = L.polyline(pts, { weight: 4 }).bindTooltip(`${A.esc(d.ref || d.id)} · ${A.esc(d.name || `${d.from} → ${d.to}`)}`, { className: 'argus-tt', sticky: true }).addTo(grp); L.circleMarker(pts[0], { radius: 4, color: '#12263A', fillColor: '#fff', fillOpacity: 1, weight: 2 }).addTo(grp); lines.set(d.id, l); if (o.selectable !== false) l.on('click', () => { const c = chosen(); if (c.has(d.id)) c.delete(d.id); else c.add(d.id); set(c); }); }
      keepFit(map, mapBox, grp.getBounds(), { padding: [30, 30], maxZoom: 15 });
      const box = (on, some, fn, label) => { const i = el('input', { type: 'checkbox', checked: on, 'aria-label': label, disabled: o.selectable === false }); i.indeterminate = some; i.addEventListener('change', () => fn(i.checked)); return i; };
      function paint() {
        const c = chosen(), t = search.value.trim().toLowerCase(), shown = defs.filter(d => !t || `${d.id} ${d.ref} ${d.route} ${d.name} ${d.from} ${d.to}`.toLowerCase().includes(t)), routes = new Map();
        for (const [id, l] of lines) l.setStyle(c.has(id) ? { color: '#257DE0', opacity: 0.9, dashArray: null } : { color: '#8595A6', opacity: 0.5, dashArray: '4 6' });
        info.textContent = `${n0(defs.filter(d => c.has(d.id)).length)} of ${n0(defs.length)} selected`;
        for (const d of shown) { const k = d.route || ''; if (!routes.has(k)) routes.set(k, []); routes.get(k).push(d); }
        const toggle = (ds, v) => { const x = chosen(); for (const d of ds) if (v) x.add(d.id); else x.delete(d.id); set(x); };
        const top = list.scrollTop; clear(list);
        if (!t) list.append(el('label.cw-sprow.all', box(c.size >= defs.length, c.size > 0 && c.size < defs.length, v => toggle(defs, v), 'All subpaths'), el('b', 'All subpaths')));
        let left2 = 400;
        for (const [k, ds] of routes) {
          if (left2 <= 0) break;
          if (k || routes.size > 1) { const n = ds.filter(d => c.has(d.id)).length; list.append(el('label.cw-sprow.route', box(n === ds.length, n > 0 && n < ds.length, v => toggle(ds, v), k || 'Without a route'), el('b', k || 'Without a route'), el('span.faint', `${n} of ${ds.length}`))); }
          for (const d of ds.slice(0, left2)) list.append(el('label.cw-sprow', { 'data-sp': d.id }, box(c.has(d.id), false, v => toggle([d], v), d.ref || d.id), el('span', el('b', d.ref || d.id), ` ${d.name || `${d.from} → ${d.to}`}`), el('span.faint', d.refLengthM ? A.fmt.m(d.refLengthM) : '')));
          left2 -= ds.length;
        }
        if (shown.length > 400) list.append(el('div.faint.cw-hint', `${n0(shown.length - 400)} more: use the filter, or the check box of a route.`));
        list.scrollTop = top;
      }
      search.addEventListener('input', paint);
      paint();
    }
    F.spec = () => specOf(m);
    F.reloadSubpaths = () => { F.defs = null; };
    F.destroy = () => { clearTimeout(timer); seq++; if (F.map) { F.map.remove(); F.map = null; } };
    A.captureForm = F;   // for the window tests
    return F;
  };

  // ---------- stand-alone dialog for a project that exists ----------
  // o: { job, source, mode, start: step id }. Resolves with the capture, or null when it is closed.
  A.captureWizard = function (o = {}) {
    const p = S.project;
    if (!p) return Promise.resolve(null);
    return new Promise(resolve => {
      let done = null;
      const tz = SCH.validTz(p.timezone) ? p.timezone : 'UTC';
      const F = A.CaptureForm({ projectId: p.id, job: o.job, from: o.from, source: o.source, mode: o.mode, timezone: tz,
        getSubpaths: async () => (await argus.subpaths.list(p.id)).items, importSubpaths: () => A.subpaths.importFlow({ stay: true }),
        areaGeometry: () => { const s = window.ArgusAoi.studyAreaOf(p); return s ? s.geometry : null; },
        areaPane: () => el('div', kvRow('Study area', p.studyArea || p.bbox ? 'the whole study area of the project' : 'none yet: draw it on the Capture screen'), kvRow('Traffic source', (S.info.providers[p.provider] || {}).label || p.provider), kvRow('Zoom', String(p.zoom)), el('p.faint.cw-hint', 'Change these under "Traffic map settings" on the Capture screen.')),
        onState: () => sync() });
      const back = el('button.btn.pill', { type: 'button', onclick: () => F.back() }, 'Back');
      const next = el('button#cwNext.btn.primary.pill', { type: 'button', onclick: () => F.forward() }, 'Next');
      const go = el('button#cwGo.btn.accent.pill', { type: 'button', onclick: e => A.busy(e.currentTarget, async () => {
        const r = await F.refreshCheck();
        if (!r.ok) { F.tried = F.step; F.go(F.step); return; }
        const spec = F.spec();
        done = o.job ? await argus.captures.update(p.id, o.job.id, spec) : await argus.captures.create(p.id, spec);
        toast(o.job ? 'The capture was changed.' : done.status === 'scheduled' ? `Capture scheduled: first round ${CJ.fmtAt(done.next, tz)}.` : 'Capture started.');
        dlg.close();
      }) });
      function sync() { const last = F.isLast(), f = !!F.sub; back.classList.toggle('hidden', F.isFirst() || f); next.classList.toggle('hidden', last || f); go.classList.toggle('hidden', !last); go.replaceChildren(icon(o.job ? 'check' : 'rec', 's16'), o.job ? 'Save changes' : F.model.mode === 'now' ? 'Start capture' : 'Schedule capture'); go.disabled = !F.check.ok; }
      const dlg = modal({ title: o.job ? `Change ${o.job.name}` : 'Start Capture', sub: p.name, cls: 'cwm', sticky: true, body: F.el, footer: [F.message, back, next, go], onClose: () => { F.destroy(); resolve(done); } });
      F.go(o.start || 'capture');
    });
  };
  const kvRow = (k, v) => el('div.cw-row', el('span', k), el('b', v));
  A.captureParts = { calendar, dateField, dayBar, note, n0, plural };
})();
