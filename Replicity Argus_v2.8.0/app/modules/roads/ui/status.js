'use strict';
/* What the open project still needs, and what Argus is doing about it.
   - The strip above the screens: the road-network download (step, time, Cancel / Retry) and the warning that the
     study area is not where the project's name says (core/lib/areacheck.js). It is empty, and takes no room, otherwise.
   - A.readiness(host): the "Getting this project ready" list for a project without snapshots (Network, Dashboard).
   - A.needRoads(text): the message of a screen that cannot work without the road network.
   Global: A.initStatus, A.readiness, A.needRoads, A.fetchRoads, A.areaIssue, A.areaProposed. */
(function () {
  const { el, $, clear, icon, toast, busy } = A;
  const S = A.S;
  const AC = window.ArgusAreaCheck, Aoi = window.ArgusAoi;
  const st = { pid: null, job: null, active: false, cache: null, hidden: null, withOsm: false, proposed: null, sig: '', seq: 0, timer: null };
  const hosts = new Map(); // element → function that draws it again when the state changes
  let strip = null;

  A.initStatus = function () {
    strip = el('div#strip', { role: 'status', 'aria-live': 'polite' });
    $('#main').prepend(strip);
    new ResizeObserver(() => $('#main').style.setProperty('--strip', strip.offsetHeight + 'px')).observe(strip);
    argus.on.contextJob(u => {
      if (!S.project || u.projectId !== S.project.id) return;
      st.job = u;
      st.active = u.state === 'queued' || u.state === 'running' || u.state === 'waiting';
      if (u.stage === 'osm') st.withOsm = true;
      if (st.active) render(); else reload();
    });
    A.bus.on('project', () => { st.pid = null; st.job = null; st.active = false; st.cache = null; st.hidden = null; st.withOsm = false; st.proposed = null; render(); reload(); });
    A.bus.on('studyArea', reload);
    A.bus.on('contextReady', reload);
    A.bus.on('frames', () => render());
    A.bus.on('view', () => render());
  };

  async function reload() {
    const p = S.project, my = ++st.seq;
    if (!p) { render(); return; }
    let r = null;
    try { r = await argus.context.job(p.id); } catch { /* shown as not downloaded */ }
    if (my !== st.seq || !S.project || S.project.id !== p.id) return;
    st.pid = p.id;
    st.job = r && r.job; st.active = !!(r && r.active); st.cache = r && r.cache;
    render();
  }

  const areaIssue = () => (S.project && AC ? AC.check(S.project) : null);
  A.areaIssue = areaIssue;
  // Capture tells when it shows another area for this issue that is not saved yet (null = no longer).
  A.areaProposed = key => { if (st.proposed !== key) { st.proposed = key; render(); } };

  // Downloads the road network (and land cover) for the open project. Progress appears in the strip.
  A.fetchRoads = function () {
    if (!S.project) return null;
    // A failed or cancelled download is already reported by its job (the strip); anything else is said here.
    return argus.context.fetch(S.project.id, {}).catch(e => { if (!st.job || !['failed', 'cancelled'].includes(st.job.state)) toast(e.message, 'err'); });
  };

  // ---------------- wording ----------------
  const STEPS = ['roads and junctions', 'land use', 'places', 'preparing the road network', 'land cover'];
  function phase(j) {
    if (j.stage === 'match') return { text: j.total ? `matching snapshots to the roads, ${j.done} of ${j.total}` : 'matching snapshots to the roads', frac: j.total ? j.done / j.total : null };
    if (j.stage === 'landcover' && !st.withOsm) return { text: 'land cover', frac: j.total ? j.done / j.total : null };
    const i = j.stage === 'landcover' ? 4 : Math.min(3, Math.max(0, (j.done || 1) - 1));
    return { text: `step ${i + 1} of 5, ${STEPS[i]}`, frac: i / 5 };
  }
  function elapsed(j) {
    const t = j.startedAt ? Math.max(0, Math.round((Date.now() - Date.parse(j.startedAt)) / 1000)) : 0;
    return t < 60 ? `${t} s` : `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`;
  }
  // A network error in words a user can act on; the technical text stays in the tooltip.
  function plainError(msg) {
    const m = String(msg || '');
    if (/cannot connect|ENOTFOUND|EAI_AGAIN|network|fetch failed/i.test(m)) return 'this PC could not reach the OpenStreetMap servers. Check the internet connection';
    if (/HTTP (429|5\d\d)|no answer|timed out|timeout|too busy|rate/i.test(m)) return 'the public OpenStreetMap servers are busy';
    return m || 'unknown error';
  }

  // ---------------- actions ----------------
  function keepArea(issue) {
    return async e => busy(e.currentTarget, async () => {
      S.project = await argus.projects.update(S.project.id, { areaOk: issue.key });
      render(); reload();
    });
  }
  function areaActions(issue) {
    const n = (S.frames || []).length;
    const ok = el('button.btn.sm.ghost', { title: 'Keep the study area as it is and do not show this again', onclick: keepArea(issue) }, 'The area is right');
    if (issue.kind !== 'far') return [el('button.btn.sm', { onclick: () => A.setView('capture') }, 'Open Capture'), ok];
    if (!n) return [el('button.btn.sm.accent', { title: 'Shows the new area on Capture. Nothing is saved until you confirm it.', onclick: () => A.proposeArea(issue) }, `Move it to ${issue.city}`), ok];
    return [
      el('button.btn.sm', { onclick: () => A.renameProject(S.project, () => { A.renderProjectButton(); render(); reload(); }) }, 'Rename project…'),
      el('button.btn.sm', { title: 'This project and its snapshots stay as they are', onclick: () => A.newProject({ place: issue }) }, `New project for ${issue.city}…`), ok];
  }

  // ---------------- the strip ----------------
  function row(cls, ic, text, title, acts, frac) {
    return el('div.strip-row' + (cls ? '.' + cls : ''), ic, el('div.strip-t', { title: title || null }, text), el('div.strip-a', acts),
      frac !== undefined ? el('div.strip-bar' + (frac == null ? '.indet' : ''), el('i', { style: frac == null ? {} : { width: Math.round(100 * frac) + '%' } })) : null);
  }
  function jobRow() {
    const j = st.job;
    // The Capture screen shows the same job in its Context data card.
    if (!j || S.view === 'capture') return null;
    const id = S.project.id;
    const cancel = el('button.btn.sm.ghost', { onclick: e => busy(e.currentTarget, () => argus.context.cancel(id)) }, 'Cancel');
    if (st.active && j.state === 'running') {
      const p = phase(j);
      return row('', el('span.spin'), [el('b', 'Downloading map data'), `: ${p.text} · `, el('span#stripTime.num', elapsed(j)), el('span.strip-hint', 'You can keep working. Public servers can take several minutes.')], j.message, [cancel], p.frac);
    }
    if (st.active && j.state === 'queued') return row('', icon('clock', 's16'), j.queuePos > 1 ? 'Map data for this project is waiting: another project is downloading first.' : 'Starting the map data download…', '', [cancel]);
    if (st.active && j.state === 'waiting') return row('warn', icon('warn', 's16'), `The map data download did not finish: ${plainError(j.error)}. Argus tries again at ${A.fmt.hm24(j.nextRetryAt)}.`, j.error, [el('button.btn.sm', { onclick: () => A.fetchRoads() }, 'Retry now'), cancel]);
    if (j.state === 'failed' && st.hidden !== j.finishedAt) return row('warn', icon('warn', 's16'), `The map data could not be downloaded: ${plainError(j.error)}.`, j.error, [el('button.btn.sm', { onclick: () => A.fetchRoads() }, 'Retry'), el('button.btn.sm.ghost', { onclick: () => { st.hidden = j.finishedAt; render(); } }, 'Dismiss')]);
    return null;
  }
  function render() {
    if (!strip) return;
    const j = st.job, issue = areaIssue(), n = (S.frames || []).length;
    const sig = !S.project ? '' : JSON.stringify([S.project.id, S.view === 'capture', issue && issue.key, st.proposed, n > 0 && n, j && [j.state, j.stage, j.done, j.total, j.queuePos, j.nextRetryAt, j.finishedAt], st.active, st.hidden, st.cache && st.cache.reasons]);
    if (sig !== st.sig) {
      st.sig = sig;
      clear(strip);
      if (S.project) {
        if (issue && st.proposed === issue.key && S.view === 'capture') {
          strip.append(row('', icon('info', 's16'), [el('b', `New area for ${issue.city}, not saved yet. `), 'Adjust it on the map if needed, then press Confirm study area.'], '', []));
        } else if (issue) {
          const text = issue.kind === 'far' && n ? `This project is named ${S.project.name}, but its study area and ${n === 1 ? 'its snapshot' : `its ${n} snapshots`} cover ${issue.areaCity || 'a place'}${issue.areaCity ? ',' : ''} about ${issue.km.toLocaleString('en-IN')} km away.` : issue.text;
          strip.append(row('warn', icon('warn', 's16'), text, '', areaActions(issue)));
        }
        const jr = jobRow();
        if (jr) strip.append(jr);
      }
      for (const [h, fn] of [...hosts]) { if (h.isConnected) fn(h); else hosts.delete(h); }
    }
    // The clock ticks without rebuilding the row, so the buttons keep their focus.
    const ticking = !!(st.active && j && j.state === 'running');
    if (ticking && !st.timer) st.timer = setInterval(() => { const t = $('#stripTime'); if (t && st.job) t.textContent = elapsed(st.job); }, 1000);
    else if (!ticking && st.timer) { clearInterval(st.timer); st.timer = null; }
  }

  // ---------------- "Getting this project ready" ----------------
  const live = (host, fn) => { hosts.set(host, fn); fn(host); return host; };
  A.readiness = host => live(host, draw);

  A.needRoads = text => live(el('div'), host => {
    clear(host);
    const msg = (t, b) => host.append(A.kit.emptyMsg('Road network not available yet', [text, ' ', t], b));
    if (st.active) msg(st.job && st.job.state === 'waiting' ? 'It could not be downloaded yet: see the note above.' : 'The download is running: see the strip above.');
    else if (areaIssue()) msg('It is downloaded once the study area is settled: see the note above.');
    else msg('', [el('button.btn.sm', { onclick: () => A.fetchRoads() }, icon('download', 's14'), 'Download it now')]);
  });

  function draw(host) {
    clear(host);
    const p = S.project;
    if (!p) return;
    const issue = areaIssue(), c = st.cache, j = st.job;
    const items = [];
    const sa = Aoi.studyAreaOf(p);
    let size = '';
    try { size = sa ? `${(Aoi.area(sa.geometry) / 1e6).toFixed(0)} km²` : ''; } catch { /* unreadable outline */ }
    const near = AC ? AC.cityAt(p.bbox) : null;
    if (!sa) items.push(['todo', 'Study area', 'Not set. Argus records traffic only inside it.', ['Set it on Capture', () => A.setView('capture')]]);
    else if (issue && issue.kind === 'far') items.push(['warn', 'Study area', `Covers ${issue.areaCity || 'another place'}, not ${issue.city}.`, [`Move it to ${issue.city}`, () => A.proposeArea(issue)]]);
    else if (issue) items.push(['warn', 'Study area', `The ready-made box for ${issue.areaCity}. Check that it is the area you want.`, ['Check it on Capture', () => A.setView('capture')]]);
    else items.push(['ok', 'Study area', [size, near ? `at ${AC.shortLabel(near)}` : ''].filter(Boolean).join(' ')]);

    const get = ['Download', () => A.fetchRoads()];
    if (st.active && j && j.state === 'running') items.push(['busy', 'Road network', `Downloading: ${phase(j).text}`]);
    else if (st.active && j && j.state === 'queued') items.push(['busy', 'Road network', 'Waiting to start']);
    else if (st.active && j && j.state === 'waiting') items.push(['warn', 'Road network', `Argus tries again at ${A.fmt.hm24(j.nextRetryAt)}`, ['Retry now', () => A.fetchRoads()]]);
    else if (!c) items.push(['busy', 'Road network', 'Checking']);
    else if (!c.osm || !c.osm.present) items.push(['todo', 'Road network', issue ? 'Downloaded once the study area is settled.' : 'Needed for road lengths, peak hour, wards and links.', issue ? null : get]);
    else if (c.reasons && c.reasons.osm && !c.osm.covers) items.push(['warn', 'Road network', 'Covers only part of the study area.', get]);
    else items.push(['ok', 'Road network', 'Ready']);

    items.push(['todo', 'Snapshots', 'None yet. Past traffic cannot be downloaded: the record starts when you start capturing.', ['Open Capture', () => A.setView('capture')]]);

    let accent = false;
    host.append(el('div.ready', el('h2', 'Getting this project ready'), el('p', 'The traffic map and its results appear once these three are in place.'),
      el('ol', items.map(([state, name, text, act], i) => {
        const first = act && !accent; if (act) accent = true;
        return el('li.' + state, el('span.rd-i', state === 'ok' ? icon('check', 's14') : state === 'busy' ? el('span.spin') : state === 'warn' ? icon('warn', 's14') : String(i + 1)),
          el('div.rd-t', el('b', name), el('span', text)), act ? el('button.btn.sm' + (first ? '.accent' : ''), { onclick: act[1] }, act[0]) : null);
      })),
      el('p.ready-tt', 'Travel times between two points need neither roads nor snapshots. ', el('a', { href: '#', onclick: e => { e.preventDefault(); A.setView('traveltimes'); } }, 'Open Travel times'))));
  }
})();
