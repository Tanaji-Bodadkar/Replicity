'use strict';
/* The bar at the bottom: days, play controls and the curve of the day. */
(function () {
  const { el, $, $$, clear, icon, fmt, hm } = A;
  const S = A.S;

  let tl = null;
  function renderDays() {
    const box = $('#days');
    clear(box);
    for (const d of S.days) {
      const n = S.frames.filter(f => f.date === d).length;
      box.append(el('button.day' + (d === S.day ? '.on' : ''), { title: `${fmt.dateLong(d)} · ${n} snapshots`, onclick: () => A.setDay(d, true) }, el('div.dw', fmt.dow(d)), el('div.dd', fmt.dShort(d))));
    }
    if (!S.days.length) box.append(el('div.faint', { style: { fontSize: '12px', padding: '0 4px' } }, 'No snapshots yet'));
    // Nothing to play: the controls are off rather than silently doing nothing.
    for (const b of $$('#timebar .play button, #fpsSel')) b.disabled = !S.dayFrames.length;
  }
  // A snapshot without a single traffic-coloured pixel: a blank render, or no live traffic there. Its stored index is 0
  // by definition; screens say "no traffic data" instead, because 0 would read as free flow.
  A.blankFrame = f => !!(f && f.stats && f.stats.trafficPx === 0);
  // The figure compared between snapshots, or null when the snapshot has none (blank, or not matched to roads yet) or was
  // marked invalid on the Snapshots screen: such a snapshot can be opened, but it is part of no analysis.
  A.frameValue = (f, useKm) => (A.blankFrame(f) || f.excluded ? null : useKm ? (f.links && f.links.congKm != null ? f.links.congKm : null) : f.stats ? f.stats.ci : null);
  A.noValue = f => (f.excluded ? 'Marked invalid' : A.blankFrame(f) ? 'No traffic data' : 'Not matched to roads yet');
  function seriesOf(frames) {
    const useKm = frames.some(f => f.links && f.links.congKm != null);
    return { useKm, pts: frames.map(f => ({ x: hm(f.hhmm), y: A.frameValue(f, useKm), f })) };
  }
  function drawTimeline() {
    const c = $('#tlCanvas');
    const { useKm, pts } = seriesOf(S.dayFrames);
    const cur = S.dayFrames[S.idx];
    const opts = {
      pad: { l: 34, r: 10, t: 8, b: 18 }, cursorX: cur ? hm(cur.hhmm) : null, color: '#257DE0',
      x0: pts.length ? Math.floor(Math.min(...pts.map(p => p.x)) / 60) * 60 : 0, x1: pts.length ? Math.ceil(Math.max(...pts.map(p => p.x)) / 60) * 60 : 60,
      yFmt: t => useKm ? (t >= 10 ? Math.round(t) : +t.toFixed(1)) : t.toFixed(2),
      tipFmt: p => (p.y == null ? el('span', el('b', A.noValue(p.f)), el('span.t2', `  ${fmt.hhmm(p.f.hhmm)}`))
        : el('span', el('b', useKm ? `${fmt.km(p.y)} km congested` : `CI ${p.y.toFixed(2)}`), el('span.t2', `  ${fmt.hhmm(p.f.hhmm)} · ${p.f.spots} spots`))),
      onPick: p => A.setIdx(S.dayFrames.indexOf(p.f)),
    };
    if (!tl) tl = A.lineChart(c, pts, opts); else tl.set(pts, opts);
  }
  function renderNow() {
    const f = S.dayFrames[S.idx];
    $('#tNow').textContent = f ? fmt.hhmm(f.hhmm) : '--:--';
    $('#tDate').textContent = f ? fmt.dateLong(f.date) : '';
  }
  let playTimer = null;
  function play(on) {
    S.playing = (on == null ? !S.playing : on) && S.dayFrames.length > 0;
    const b = $('#ppBtn'); clear(b); b.append(icon(S.playing ? 'pause' : 'play', 's20'));
    clearTimeout(playTimer);
    if (S.playing) tick();
    A.bus.emit('playing', S.playing);
  }
  A.play = play;
  async function tick() {
    if (!S.playing) return;
    const t0 = performance.now();
    if (S.idx >= S.dayFrames.length - 1) await A.setIdx(0); else await A.setIdx(S.idx + 1);
    const wait = Math.max(0, 1000 / S.fps - (performance.now() - t0));
    playTimer = setTimeout(tick, wait);
  }
  function buildTimebar() {
    const tb = $('#timebar');
    clear(tb);
    tb.append(
      el('div#days.days'),
      el('div.play',
        el('button.btn.ghost.icon', { title: 'First snapshot (Home)', onclick: () => A.setIdx(0) }, icon('first', 's16')),
        el('button.btn.ghost.icon', { title: 'Previous snapshot (←)', onclick: () => A.setIdx(S.idx - 1) }, icon('prev', 's16')),
        el('button#ppBtn.pp', { title: 'Play / pause (Space)', onclick: () => play() }, icon('play', 's20')),
        el('button.btn.ghost.icon', { title: 'Next snapshot (→)', onclick: () => A.setIdx(S.idx + 1) }, icon('next', 's16')),
        el('button.btn.ghost.icon', { title: 'Latest snapshot (End)', onclick: () => A.setIdx(S.dayFrames.length - 1) }, icon('last', 's16'))),
      el('div.tl', el('canvas#tlCanvas')),
      el('select#fpsSel.input', { title: 'Playback speed', style: { width: '78px' }, onchange: e => { S.fps = +e.target.value; } },
        [1, 2, 4, 8, 12].map(v => el('option', { value: v, selected: v === S.fps }, v + ' fps'))),
      el('div.tnow', el('div#tNow.tt', '--:--'), el('div#tDate.td', '')),
    );
    new ResizeObserver(() => drawTimeline()).observe($('#timebar .tl'));
  }
  A.timebar = { build: buildTimebar, days: renderDays, now: renderNow, draw: drawTimeline };
})();
