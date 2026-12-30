'use strict';
/* What the window shows (A.S: the open project, its snapshots, the chosen day and time) and the events between the parts
   of the window (A.bus). Opening a project, a day or a snapshot goes through the functions here.

   Events: project (opened or closed), frames (the list of snapshots), time (the snapshot shown), view (the screen),
   mode, playing, settings, layout, wards, studyArea, contextReady (road network), captures, figures (read results again). */
(function () {
  const { hm } = A;
  const S = A.S = {
    info: null, settings: null, projects: [], project: null, frames: [], days: [], day: null, dayFrames: [], idx: -1, frame: null,
    mode: 'traffic', rings: true, labels: true, playing: false, fps: 4, view: null, capture: null, chatOpen: true,
  };
  // Every listener belongs to the module that added it: its fault is noted there and does not keep others from hearing the event.
  const handlers = {};
  A.bus = {
    on(e, fn) { const owner = A.loader.owner(); if (owner && !A.parts.ok(owner)) return; (handlers[e] = handlers[e] || []).push({ fn, owner }); },
    emit(e, d) { for (const h of (handlers[e] || []).slice()) { try { h.fn(d); } catch (err) { A.parts.fault(h.owner, `event "${e}"`, err); } } },
    drop(owner) { for (const e of Object.keys(handlers)) handlers[e] = handlers[e].filter(h => h.owner !== owner); },
  };
  // The figures of the project may have changed (snapshots, wards, road network, settings): results kept for an older
  // `ver` are out of date. The visible screen reads them again at the event "figures", which comes after every listener of
  // the event that caused it.
  let queued = false;
  A.figures = { ver: 0, changed() { A.figures.ver++; if (queued) return; queued = true; queueMicrotask(() => { queued = false; A.bus.emit('figures'); }); } };
  for (const e of ['frames', 'wards', 'contextReady', 'project']) A.bus.on(e, () => A.figures.changed());

  const frameCache = new Map();
  A.dropFrames = () => frameCache.clear();
  A.getFrame = async (date, hhmm) => {
    const k = S.project.id + date + hhmm;
    if (frameCache.has(k)) return frameCache.get(k);
    const f = await argus.frames.get(S.project.id, date, hhmm);
    frameCache.set(k, f);
    if (frameCache.size > 400) frameCache.delete(frameCache.keys().next().value);
    return f;
  };
  A.dataUrl = rel => `argus://app/data/${encodeURIComponent(S.project.id)}/${rel}`;
  A.frameUrl = (date, hhmm, file) => A.dataUrl(`frames/${date}/${hhmm}/${file}`);
  A.baseUrl = () => A.dataUrl('base/normal_preview.jpg');

  // ---------- projects ----------
  async function loadProjects() { S.projects = await argus.projects.list(); }
  A.loadProjects = loadProjects;
  async function openProject(id) {
    const p = await argus.projects.get(id);
    if (S.playing) A.play();
    S.project = p;
    frameCache.clear();
    A.layersCache = null;
    await argus.projects.opened(id);
    S.settings.lastProject = id;
    A.shell.projectButton();
    await reloadFrames(true);
    A.bus.emit('project', S.project);
  }
  A.openProject = openProject;
  // Closes the open project (after it was deleted or removed from the list) and shows the project screen.
  A.closeProject = async () => {
    if (S.playing) A.play();
    S.project = null; S.frames = []; S.days = []; S.day = null; S.dayFrames = []; S.idx = -1; S.frame = null;
    frameCache.clear();
    A.layersCache = null;
    A.shell.projectButton();
    A.timebar.days();
    A.timebar.draw();
    A.bus.emit('project', null);
    A.bus.emit('time', null);
    A.showHome();
  };
  async function reloadFrames(jumpToLatest) {
    if (!S.project) return;
    S.frames = await argus.frames.list(S.project.id);
    S.days = [...new Set(S.frames.map(f => f.date))];
    if (!S.day || !S.days.includes(S.day) || jumpToLatest) S.day = S.days[S.days.length - 1] || null;
    S.dayFrames = S.frames.filter(f => f.date === S.day);
    A.timebar.days();
    A.bus.emit('frames', S.frames);
    if (jumpToLatest || S.idx < 0 || S.idx >= S.dayFrames.length) await setIdx(S.dayFrames.length - 1);
    else await setIdx(S.idx, true);
  }
  A.reloadFrames = reloadFrames;
  async function setDay(d, keepTime) {
    const prevT = S.dayFrames[S.idx] && S.dayFrames[S.idx].hhmm;
    S.day = d;
    S.dayFrames = S.frames.filter(f => f.date === d);
    A.timebar.days();
    let i = S.dayFrames.length - 1;
    if (keepTime && prevT) i = nearestIdx(prevT);
    await setIdx(i);
  }
  A.setDay = setDay;
  function nearestIdx(hhmm) {
    let b = 0, bd = 1e9;
    S.dayFrames.forEach((f, i) => { const d = Math.abs(hm(f.hhmm) - hm(hhmm)); if (d < bd) { bd = d; b = i; } });
    return b;
  }
  let setSeq = 0;
  async function setIdx(i, force) {
    if (!S.dayFrames.length) { S.idx = -1; S.frame = null; A.bus.emit('time', null); A.timebar.now(); A.timebar.draw(); return; }
    i = Math.max(0, Math.min(S.dayFrames.length - 1, i));
    if (i === S.idx && S.frame && !force) return;
    S.idx = i;
    const f = S.dayFrames[i];
    const seq = ++setSeq;
    const fr = await A.getFrame(f.date, f.hhmm);
    if (seq !== setSeq) return;
    S.frame = fr;
    A.timebar.now();
    A.timebar.draw();
    A.bus.emit('time', fr);
  }
  A.setIdx = setIdx;
  A.goTo = async (date, hhmm) => {
    if (date && date !== S.day) { S.day = date; S.dayFrames = S.frames.filter(f => f.date === date); A.timebar.days(); S.idx = -1; }
    await setIdx(nearestIdx(hhmm));
  };
})();
