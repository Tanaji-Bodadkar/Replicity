'use strict';
/* Capture runner: carries out the captures of every project in the main process, so that they go on while the window
   is closed to the tray, the screen shows another project or the page reloads. What to collect and when is decided by
   capturejob.js; the two sources are passed in as functions (exec.mapbox, exec.tiles).

   Files in <project>/capture/:
     jobs.json       the captures with their state, counts and `cursor` (every round up to this time is dealt with)
     history.jsonl   one line per round: { job, t, key, st, at, end, n, ok, failed, req, err, retry }
                     st: ok | partial | failed | missed | skipped | interrupted. Several missed or skipped rounds in a
                     row are one line with { t: first, to: last, n: how many, why }.
   Rules:
     * a round more than a minute late (the computer slept, Argus was closed) is recorded as missed, not collected under
       the old time; a round that waits for another one is still collected until half the interval has passed;
     * rounds of one source run one after another, across all projects: they share the request limit and the network;
     * a round that failed for a passing reason is tried once more after 75 s when the next round is over 4 min away;
     * a refused token or a used-up request limit stops the capture as Failed. Readings are kept;
     * a project folder that cannot be reached or written (its drive is not connected, the disk is full) ends nothing:
       nothing is requested, the rounds are missed, the user is told, and the capture goes on when the folder is back.
       Only readings that could not be stored twice in a row stop it, because they are paid for in vain;
     * a project folder that was deleted or moved ends its captures. It is never created again;
     * the clock is read again at least every 30 s: timers do not advance while a computer sleeps;
     * captures of a project that is opened later (added from another folder, or Argus started with --no-resume) are
       held: they are shown as paused and only go on here when the user resumes them.
   Events: change (a view is out of date), round, ended, problem (something the user should know while captures go on). */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const J = require('../../../core/lib/jsonfile');
const CJ = require('../../../core/lib/capturejob');

const MIN = 60000;
const FIRE_TOLERANCE = MIN, TICK = 30000, RETRY_GAP = 4 * MIN;
const ENDED = new Set(['completed', 'failed', 'stopped']);
const ROUND_ST = ['ok', 'partial', 'failed', 'missed', 'skipped', 'interrupted'];
const zero = () => ({ rounds: 0, partial: 0, failedRounds: 0, missed: 0, skipped: 0, ok: 0, failed: 0, requests: 0 });
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const dirOf = pdir => path.join(pdir, 'capture');
const plural = (n, w) => `${n.toLocaleString('en-IN')} ${w}${n === 1 ? '' : 's'}`;
const isStorage = e => /ENOSPC|EDQUOT|EROFS|EACCES|EPERM|EBUSY|EIO|ENODEV|ENXIO|ENOENT|ENOTDIR|ESTALE/.test(e.code || '');
const whyOf = e => (/ENOSPC|EDQUOT/.test(e.code || '') ? 'The disk is full' : e.code === 'UNREADABLE' ? 'The file project.json cannot be read'
  : /ENOENT|ENOTDIR|ENODEV|ENXIO|EIO|ENOTCONN|ESTALE|EHOST|ENET|ETIMEDOUT|UNKNOWN/.test(e.code || '') ? 'The project folder could not be reached' : `The project folder cannot be written (${e.code || e.message})`);
const UNTIL = 'Rounds are missed until this is solved; the capture then goes on by itself.';
const past = w => (w ? w.message.replace(' ' + UNTIL, '') : null);   // the same for a capture that is over

// ---------- one capturing process per project and source ----------
// tiles keeps the file name of earlier versions, so that they respect each other.
const lockFile = (pdir, source) => (source === 'tiles' ? path.join(pdir, 'capture.lock') : path.join(dirOf(pdir), source + '.lock'));
function otherProcess(pdir, source, staleMs, now = Date.now()) {
  const l = readJSON(lockFile(pdir, source), null);
  if (!l || !l.pid || now - Date.parse(l.at) > staleMs || !(Date.parse(l.at) > 0)) return null;
  const here = !l.host || l.host === os.hostname();
  if (here) { if (l.pid === process.pid) return null; try { process.kill(l.pid, 0); } catch (e) { if (e.code !== 'EPERM') return null; } }
  return here ? `another Argus process (pid ${l.pid})` : `Argus on the computer "${l.host}"`;
}
function holdLock(pdir, source) { try { fs.writeFileSync(lockFile(pdir, source), JSON.stringify({ pid: process.pid, host: os.hostname(), at: new Date().toISOString() })); } catch { /* reported when the round is stored */ } }
function releaseLock(pdir, source) { const f = lockFile(pdir, source), l = readJSON(f, null); if (l && l.pid === process.pid && (!l.host || l.host === os.hostname())) { try { fs.unlinkSync(f); } catch { /* gone */ } } }

class CaptureRunner extends EventEmitter {
  /* o: { projects: { ids(), load(id), dir(id), log(id, text) }, exec: { mapbox(ctx), tiles(ctx) },
          context(project, job) -> validation context (capturejob.validate), stored(project, job, slot) -> { ok, failed } | null,
          sync(project, jobs) keeps project.schedule of earlier versions up to date, now, retryMs, timers,
          probe(folder, write) -> promise: does this project folder answer, and can it be written } */
  constructor(o) {
    super();
    this.P = o.projects; this.exec = o.exec; this.context = o.context || (() => ({})); this.stored = o.stored || (() => null); this.sync = o.sync || (() => {});
    this.now = o.now || Date.now; this.retryMs = o.retryMs || 75000;
    this.setTimer = (o.timers && o.timers.set) || setTimeout; this.clearTimer = (o.timers && o.timers.clear) || clearTimeout;
    this.probe = o.probe || (async (dir, write) => (await J.answers(path.join(dir, 'project.json'))) && (!write || J.answers(dir, fs.constants.W_OK)));
    this.books = new Map();     // project ID -> { version, seq, jobs, removed }
    this.stuck = new Map();     // project ID -> { since, why, error, looked, told } while its folder cannot be reached or written
    this.late = new Map();      // project ID -> history lines that wait for the folder
    this.disk = new Map();      // project ID -> the drive its folder is on
    this.live = new Map();      // 'project|job' -> { busy, preparing, progress, retryAt, next, abort }
    this.queue = { mapbox: [], tiles: [] }; this.current = { mapbox: null, tiles: null };
    this.timer = null; this.lastTick = this.now(); this.closed = false; this.hist = new Map();
  }

  // ------------------------------------------------------------------ files
  file(pid) { return path.join(dirOf(this.P.dir(pid)), 'jobs.json'); }
  histFile(pid) { return path.join(dirOf(this.P.dir(pid)), 'history.jsonl'); }
  book(pid) {
    let b = this.books.get(pid);
    if (b) return b;
    const j = J.read(this.file(pid), null), dir = this.P.dir(pid);
    b = { version: 1, seq: (j && j.seq) | 0, jobs: (j && Array.isArray(j.jobs) && j.jobs) || [], removed: (j && j.removed) || [] };
    if (!j && !fs.existsSync(dir)) return b;   // its drive is not connected: the captures are read when it is
    this.books.set(pid, b);
    try { this.disk.set(pid, fs.statSync(path.dirname(dir)).dev); } catch { /* unknown */ }
    if (!this.attaching) for (const x of b.jobs) if (x.state === 'active') this.rt(pid, x.id).held = true;
    return b;
  }
  // Writes the captures of a project and the history lines that wait. When that fails, both stay in memory and `tick`
  // looks for the folder again. Returns the error, or null.
  save(pid) { const s = this.stuck.get(pid); return s ? s.error : this.store(pid); }
  store(pid) {
    const b = this.books.get(pid), late = this.late.get(pid), s = this.stuck.get(pid);
    if (!b) return null;
    try {
      J.subfolder(dirOf(this.P.dir(pid)));
      if (late) { J.append(this.histFile(pid), late.map(r => JSON.stringify(r) + '\n').join('')); this.late.delete(pid); }
      J.write(this.file(pid), b);
    } catch (e) { this.hold(pid, e); return e; }
    if (s) {
      this.stuck.delete(pid);
      const n = (late || []).reduce((a, r) => a + (r.st === 'missed' ? r.n : 0), 0);
      if (s.told) {
        const now = this.now(), text = `${s.why} from ${CJ.fmtAt(s.since, this.zone(pid))} to ${CJ.fmtAt(now, this.zone(pid))}. ${n ? `${plural(n, 'round')} missed in this time.` : 'No round was missed.'}`;
        this.P.log(pid, text);
        for (const j of b.jobs) if (j.warning && j.warning.message.endsWith(UNTIL)) j.warning = { at: now, message: text };
        try { J.write(this.file(pid), b); } catch (e) { this.hold(pid, e); return e; }
        this.emit('problem', { projectId: pid, solved: true, why: s.why, missed: n });
      }
    }
    return null;
  }
  // The folder of a project cannot be reached or written. That ends nothing; often it is over after a few seconds.
  hold(pid, e) {
    const s = this.stuck.get(pid), at = this.now();
    if (s) { s.error = e; s.why = whyOf(e); } else if (this.books.has(pid)) this.stuck.set(pid, { since: at, why: whyOf(e), error: e, looked: at, told: null });
  }
  // Tells the user, once per reason: when a round is missed, or when it lasts.
  tell(pid) {
    const s = this.stuck.get(pid), on = this.books.get(pid).jobs.filter(j => j.state === 'active');
    if (!s || s.told === s.why) return;
    s.told = s.why;
    for (const j of on) j.warning = { at: this.now(), message: `${s.why}. ${UNTIL}` };
    this.emit('problem', { projectId: pid, why: s.why, active: on.length > 0 });
    this.changed(pid);
  }
  // Looks for such a folder again, at most every 10 s and without holding up the program.
  async look(pid) {
    const s = this.stuck.get(pid), now = this.now();
    if (!s || s.looking || now - s.looked < 10000) return;
    s.looking = true; s.looked = now;
    const there = await this.probe(this.P.dir(pid), true);
    s.looking = false;
    if (this.closed || this.stuck.get(pid) !== s) return;
    if (there && this.P.load(pid) && !this.store(pid)) this.changed(pid); else this.tell(pid);
  }
  zone(pid) { const j = this.books.get(pid).jobs.at(-1); return j ? j.timezone : 'UTC'; }
  record(pid, rec) {
    if (!this.stuck.has(pid)) { try { J.subfolder(dirOf(this.P.dir(pid))); J.append(this.histFile(pid), JSON.stringify(rec) + '\n'); return; } catch (e) { this.hold(pid, e); } }
    if (!this.books.has(pid)) return;
    const late = this.late.get(pid) || [], l = late.findLast(x => x.job === rec.job);
    // Missed rounds in a row are one line, as after a restart.
    if (l && l.n && l.why && l.st === rec.st && l.key === rec.key && l.why === rec.why) { l.to = rec.to; l.n += rec.n; } else late.push(rec);
    this.late.set(pid, late);
  }
  // Rounds of a project, one entry per scheduled time (a retry replaces the first try).
  history(pid) {
    const f = this.histFile(pid), late = this.late.get(pid);
    const rowsOf = list => { const by = new Map(); for (const r of list) if (r && r.job && ROUND_ST.includes(r.st)) by.set(r.job + '|' + r.t + (r.manual ? 'm' : ''), r); return [...by.values()].sort((a, b) => a.t - b.t); };
    let st = null, c = this.hist.get(pid);
    try { st = fs.statSync(f); } catch { if (!this.stuck.has(pid)) c = null; } // out of reach: what was read before is shown
    if (st && !(c && c.size === st.size && c.mtime === st.mtimeMs)) {
      const lines = fs.readFileSync(f, 'utf8').split('\n').map(l => { try { return l ? JSON.parse(l) : null; } catch { return null; /* cut-off line */ } });
      c = { size: st.size, mtime: st.mtimeMs, rows: rowsOf(lines) };
      this.hist.set(pid, c);
    }
    const rows = c ? c.rows : [];
    return late ? rowsOf(rows.concat(late)) : rows;
  }
  // Sessions of one capture (or of all), newest first.
  sessions(pid, jobId) {
    const by = new Map();
    for (const r of this.history(pid)) {
      if (jobId && r.job !== jobId) continue;
      const k = r.job + '|' + r.key;
      let s = by.get(k);
      if (!s) { s = { job: r.job, key: r.key, start: r.t, end: r.t, planned: 0, rounds: 0, partial: 0, failedRounds: 0, missed: 0, skipped: 0, ok: 0, failed: 0, requests: 0, startedAt: null, endedAt: null, errors: [] }; by.set(k, s); }
      const many = r.st === 'missed' || r.st === 'skipped', n = many ? r.n || 1 : 1;
      s.planned += n; s.start = Math.min(s.start, r.t); s.end = Math.max(s.end, r.to || r.t);
      if (r.st === 'missed') s.missed += n; else if (r.st === 'skipped') s.skipped += n; else { if (r.st === 'failed') s.failedRounds++; else s.rounds++; if (r.st === 'partial' || r.st === 'interrupted') s.partial++; s.ok += r.ok || 0; s.failed += r.failed || 0; s.requests += r.req || 0; if (r.at && (s.startedAt == null || r.at < s.startedAt)) s.startedAt = r.at; if (r.end && r.end > s.endedAt) s.endedAt = r.end; }
      const e = r.err || (many ? r.why : null);
      if (e && !s.errors.includes(e) && s.errors.length < 5) s.errors.push(e);
    }
    return [...by.values()].sort((a, b) => b.start - a.start);
  }

  // ------------------------------------------------------------------ views
  rt(pid, id) { const k = pid + '|' + id; if (!this.live.has(k)) this.live.set(k, {}); return this.live.get(k); }
  find(pid, id) { const j = this.book(pid).jobs.find(x => x.id === id); if (!j) throw new Error('This capture no longer exists.'); return j; }
  view(pid, j) {
    const now = this.now(), rt = this.rt(pid, j.id), status = rt.held ? 'paused' : CJ.statusOf(j, now, rt), t = CJ.totals(j, now);
    const cur = j.state === 'active' ? CJ.sessions(j, now, now)[0] : null, next = j.state === 'active' ? this.nextOf(pid, j) : null;
    return Object.assign({}, j, { projectId: pid, status, label: CJ.STATUS[status].label, tone: CJ.STATUS[status].tone, statusText: rt.held ? 'It was active when this project was last open. Resume it to go on collecting on this computer.' : CJ.STATUS[status].text, held: !!rt.held, totals: t, next: next ? next.t : null,
      session: cur ? { key: cur.key, start: cur.start, end: cur.end === Infinity ? null : cur.end, rounds: cur.rounds } : null, busy: !!rt.busy, queued: this.waiting(pid, j), progress: rt.progress || null, retryAt: rt.retryAt || null,
      durationMs: j.startedAt ? (j.endedAt || now) - j.startedAt : 0, openEnded: CJ.openEnded(j) });
  }
  // A round of this capture is due and has not begun: it waits for its turn, or for the project folder.
  waiting(pid, j) { const own = x => !!x && x.pid === pid && x.id === j.id; return this.queue[j.source].some(own) || (own(this.current[j.source]) && !this.rt(pid, j.id).busy); }
  list(pid) { return this.book(pid).jobs.map(j => this.view(pid, j)).reverse(); }
  // Captures that are waiting, running or paused, over all projects.
  active() { const out = []; for (const [pid, b] of this.books) for (const j of b.jobs) if (j.state === 'active' || j.state === 'paused') out.push(this.view(pid, j)); return out; }
  projectStatus(pid) { return CJ.projectStatus(this.book(pid).jobs.map(j => (this.rt(pid, j.id).held ? 'paused' : CJ.statusOf(j, this.now(), this.rt(pid, j.id))))); }
  busy(source) { return !!this.current[source]; }
  changed(pid, extra) { if (!this.closed) this.emit('change', Object.assign({ projectId: pid }, extra)); }
  // Tells the user why a capture that goes on collects nothing: once, until a round brings something again.
  tellOnce(pid, j, key, message) { const rt = this.rt(pid, j.id); if (rt.told === key) return; rt.told = key; this.emit('problem', { projectId: pid, job: j.id, message: `${j.name}: ${message}` }); }

  // ------------------------------------------------------------------ start-up and shutdown
  // Loads the captures of all projects and goes on with the active ones.
  start(ids) {
    for (const pid of ids || this.P.ids()) { try { this.attach(pid); } catch (e) { const message = `The captures of this project could not be read: ${e.message}`; this.P.log(pid, message); this.emit('problem', { projectId: pid, message }); } }
    this.lastTick = this.now();
    this.tick('Argus was not running');
  }
  attach(pid) {
    this.attaching = true;
    let b; try { b = this.book(pid); } finally { this.attaching = false; }
    for (const j of b.jobs) {
      // Argus ended while a round was waiting for its turn.
      if (j.waiting && j.waiting.length) { const w = j.waiting; j.waiting = []; this.pass(pid, j, w, 'missed', 'Argus was closed before this round began'); this.save(pid); }
      if (!j.current) continue;
      // Argus ended in the middle of a round: keep what was stored and say so.
      const c = j.current, s = this.stored({ id: pid }, j, c.t) || { ok: 0, failed: 0 };
      j.counts = Object.assign(zero(), j.counts);
      this.record(pid, { job: j.id, t: c.t, key: c.key, st: s.ok ? 'interrupted' : 'failed', at: c.at, end: null, n: s.ok + s.failed, ok: s.ok, failed: s.failed, err: 'Argus was closed during this round' });
      if (s.ok) { j.counts.rounds++; j.counts.partial++; j.lastOk = Math.max(j.lastOk || 0, c.at); } else j.counts.failedRounds++;
      j.counts.ok += s.ok; j.counts.failed += s.failed;
      j.current = null; this.save(pid);
      this.P.log(pid, `[${j.id}] The round ${CJ.fmtAt(c.t, j.timezone)} was interrupted; ${plural(s.ok, 'reading')} kept.`);
    }
    return b;
  }
  // Forgets a project (deleted or removed from the list). Its files are not touched.
  detach(pid) {
    const b = this.books.get(pid);
    for (const j of b ? b.jobs : []) { const rt = this.rt(pid, j.id); this.dropRetry(pid, j.id); if (rt.abort) rt.abort.abort(); this.live.delete(pid + '|' + j.id); }
    for (const s of Object.keys(this.queue)) this.queue[s] = this.queue[s].filter(x => x.run || x.pid !== pid);
    for (const m of [this.books, this.hist, this.stuck, this.late, this.disk]) m.delete(pid);
  }
  // The project folder was deleted or moved: its captures end here, there is no place left to store anything.
  lost(pid) {
    const on = this.books.get(pid).jobs.filter(j => j.state === 'active' || j.state === 'paused'), dir = this.P.dir(pid);
    this.detach(pid);
    for (const j of on) this.emit('ended', { projectId: pid, job: j.id, name: j.name, state: 'failed', message: `The project folder ${dir} is no longer there. It was deleted, moved or renamed.` });
    this.changed(pid);
  }
  // Deleted or moved, as opposed to a drive that is not connected: the folder around it is still there, on the same drive.
  gone(pid) {
    const dir = this.P.dir(pid);
    try { fs.lstatSync(dir); return false; } catch (e) { if (e.code !== 'ENOENT') return false; }
    try { return fs.statSync(path.dirname(dir)).dev === this.disk.get(pid); } catch { return false; }
  }
  // Ends rounds in progress; the states stay as they are, so that everything goes on at the next start.
  shutdown() {
    this.closed = true;
    if (this.timer) this.clearTimer(this.timer);
    this.timer = null;
    for (const [k, rt] of this.live) { if (rt.retryTimer) this.clearTimer(rt.retryTimer); if (rt.abort) rt.abort.abort(); void k; }
    for (const pid of this.books.keys()) for (const s of ['tiles', 'mapbox']) releaseLock(this.P.dir(pid), s);
  }

  // ------------------------------------------------------------------ commands
  validate(pid, spec) {
    const project = this.P.load(pid);
    if (!project) throw J.noProject(this.P.dir(pid));
    // A capture that has already started keeps its start, which is then in the past: that is not an error.
    const own = spec && spec.id && this.book(pid).jobs.find(j => j.id === spec.id);
    if (own && own.startedAt && own.mode === 'later' && spec.mode === 'later' && spec.start === own.start) {
      const v = this.validate(pid, Object.assign({}, spec, { mode: 'now' }));
      v.job.mode = 'later';
      return v;
    }
    return CJ.validate(Object.assign({ timezone: project.timezone }, spec), Object.assign({ now: this.now(), others: this.book(pid).jobs }, this.context(project, CJ.normalize(spec))));
  }
  create(pid, spec, extra) {
    const v = this.validate(pid, spec);
    if (!v.ok) throw Object.assign(new Error(v.errors[0].message), { errors: v.errors });
    this.mustStore(pid);
    const b = this.book(pid), now = this.now(), j = v.job;
    b.seq++;
    Object.assign(j, { id: 'C' + String(b.seq).padStart(4, '0'), state: 'active', createdAt: now, updatedAt: now, startedAt: null, endedAt: null, lastOk: null, error: null, warning: null, current: null, counts: zero() }, extra || {});
    j.name = j.name || `${CJ.SOURCES[j.source].short} ${j.mode === 'recurring' ? 'schedule' : 'capture'} ${CJ.fmtAt(j.mode === 'recurring' ? now : j.start, j.timezone)}`;
    // "Start immediately": the round of the current minute is taken at once, although this minute has begun.
    j.cursor = j.mode === 'now' ? j.start - 1 : now;
    j.immediate = j.mode === 'now' ? j.start : null;
    b.jobs.push(j);
    this.save(pid);
    this.P.log(pid, `[${j.id}] Capture "${j.name}" created. ${CJ.describe(j, Object.assign({ now }, this.context(this.P.load(pid), j)))}`);
    this.after(pid);
    return this.view(pid, j);
  }
  // Changes a waiting, running or paused capture. Rounds already taken are not affected.
  update(pid, id, patch) {
    const j = this.find(pid, id);
    if (ENDED.has(j.state)) throw new Error('This capture has ended. Start it again to use new times.');
    const spec = Object.assign({}, j);
    for (const k of ['name', 'mode', 'timezone', 'start', 'intervalMin', 'end', 'plan', 'subpaths', 'options']) if (k in patch) spec[k] = patch[k];
    if (j.startedAt && spec.mode !== j.mode) throw new Error('A capture that has started keeps its type. Stop it and create a new one.');
    if (j.startedAt && j.mode !== 'recurring' && spec.start !== j.start) throw new Error('The capture has started: its start can no longer be changed.');
    const v = this.validate(pid, spec);
    if (!v.ok) throw Object.assign(new Error(v.errors[0].message), { errors: v.errors });
    this.mustStore(pid);
    const n = v.job;
    for (const k of ['name', 'timezone', 'start', 'intervalMin', 'end', 'plan', 'subpaths', 'options']) j[k] = n[k];
    j.mode = spec.mode; j.name = j.name || `Capture ${j.id}`;
    j.updatedAt = this.now();
    if (!j.startedAt && j.mode !== 'now') j.cursor = this.now();
    this.rt(pid, id).next = undefined;
    this.save(pid);
    this.P.log(pid, `[${id}] Capture changed. ${CJ.describe(j, Object.assign({ now: this.now() }, this.context(this.P.load(pid), j)))}`);
    this.after(pid);
    return this.view(pid, j);
  }
  // Before a command that is of no use when it cannot be stored. Nothing has been changed yet.
  mustStore(pid) { this.book(pid); const e = this.store(pid); if (e) throw new Error(`${whyOf(e)}: ${this.P.dir(pid)}. Nothing was changed.`); }
  // After a command that is carried out in any case.
  keep(pid, j, what) {
    const e = this.save(pid);
    if (e) this.emit('problem', { projectId: pid, message: `The capture "${j.name}" is ${what}, but this could not be saved yet (${whyOf(e)}). Leave Argus open until the folder can be written again, otherwise the capture goes on at the next start.` });
  }
  pause(pid, id) {
    const j = this.find(pid, id);
    if (j.state !== 'active' || this.rt(pid, id).held) throw new Error('Only a scheduled or running capture can be paused.');
    this.tick();
    j.state = 'paused'; j.pausedAt = this.now(); this.dropRetry(pid, id);
    this.keep(pid, j, 'paused'); this.P.log(pid, `[${id}] Capture paused.`); this.after(pid);
    return this.view(pid, j);
  }
  // Goes on after a pause or a failure, from the next round. Rounds in between are recorded, not made up.
  resume(pid, id) {
    const j = this.find(pid, id), now = this.now(), rt = this.rt(pid, id);
    if (rt.held && j.state === 'active') { rt.held = false; this.P.log(pid, `[${id}] Capture goes on on this computer.`); this.tick('Argus was not running'); this.after(pid); return this.view(pid, j); }
    if (j.state !== 'paused' && j.state !== 'failed') throw new Error('Only a paused or failed capture can be resumed.');
    const others = this.book(pid).jobs.filter(o => o.id !== id && (o.state === 'active' || o.state === 'paused')).find(o => CJ.overlap(j, o, now));
    if (others) throw new Error(`It overlaps with the capture "${others.name}" (${others.id}). Stop that capture first.`);
    if (!CJ.nextSlot(j, now)) throw new Error('No scheduled round is left. Use "Start again" to collect once more with the same settings.');
    this.mustStore(pid);
    const project = this.P.load(pid);
    if (!project) throw J.noProject(this.P.dir(pid));
    const ctx = this.context(project, j);
    if (j.source === 'mapbox' && ctx.hasToken === false) throw new Error('No Mapbox access token is set. Add it in Settings first.');
    if (j.source === 'mapbox' && ctx.requestLimit && j.counts.requests >= ctx.requestLimit) throw new Error(`The request limit of this capture (${ctx.requestLimit.toLocaleString('en-IN')}) is used up. Raise it in the capture's settings first.`);
    this.passOver(pid, j, now, 'skipped', j.state === 'paused' ? 'Paused' : 'Stopped by an error');
    j.state = 'active'; j.error = null; j.endedAt = null; j.pausedAt = null;
    this.rt(pid, id).next = undefined;
    this.save(pid); this.P.log(pid, `[${id}] Capture resumed.`); this.after(pid);
    return this.view(pid, j);
  }
  stop(pid, id) {
    const j = this.find(pid, id);
    if (ENDED.has(j.state)) return this.view(pid, j);
    this.tick();
    if (ENDED.has(j.state)) return this.view(pid, j);   // its last round was over just now
    this.end(pid, j, 'stopped');
    this.keep(pid, j, 'stopped');
    const rt = this.rt(pid, id);
    if (rt.abort) rt.abort.abort();
    this.P.log(pid, `[${id}] Capture stopped by the user. ${this.tally(j)}`);
    this.after(pid);
    return this.view(pid, j);
  }
  // The same capture once more as a new one; the old one and its readings stay as they are.
  restart(pid, id, patch) {
    const j = this.find(pid, id);
    if (!ENDED.has(j.state)) throw new Error('This capture is still active.');
    const spec = Object.assign({ name: j.name, source: j.source, mode: j.mode === 'recurring' ? 'recurring' : 'now', timezone: j.timezone, start: null, intervalMin: j.intervalMin, end: j.end, plan: j.plan, subpaths: j.subpaths, options: j.options }, patch || {});
    if (spec.end && spec.end.kind === 'until') spec.end = { kind: 'duration', minutes: Math.max(0, Math.round((j.end.at - j.start) / MIN)) };
    return this.create(pid, spec, { restartOf: id });
  }
  // Takes an ended capture off the list. Its readings and history stay in the project.
  remove(pid, id) {
    const b = this.book(pid), j = this.find(pid, id);
    if (!ENDED.has(j.state)) throw new Error('Stop the capture before removing it from the list.');
    b.jobs = b.jobs.filter(x => x !== j); b.removed.push(Object.assign({}, j, { removedAt: this.now() }));
    this.save(pid); this.P.log(pid, `[${id}] Removed from the list; its readings are kept.`); this.changed(pid);
    return true;
  }
  after(pid) { try { this.sync(this.P.load(pid), this.book(pid).jobs); } catch (e) { this.P.log(pid, `The daily schedule of earlier versions could not be updated: ${e.message}`); } this.tick(); this.changed(pid); }

  // ------------------------------------------------------------------ clock
  nextOf(pid, j) {
    const rt = this.rt(pid, j.id), after = Math.max(j.cursor || 0, 0);
    if (rt.next === undefined || rt.nextFor !== after) { rt.next = CJ.nextSlot(j, after); rt.nextFor = after; }
    return rt.next;
  }
  tick(why) {
    if (this.closed) return;
    if (this.timer) { this.clearTimer(this.timer); this.timer = null; }
    const now = this.now(), slept = now - this.lastTick > TICK + 20000;
    let soonest = Infinity;
    for (const [pid, b] of this.books) for (const j of b.jobs) {
      if (j.state !== 'active' || this.rt(pid, j.id).held) continue;
      try {
        let nx = this.nextOf(pid, j);
        if (nx && nx.t <= now) { this.due(pid, j, now, why || (slept ? 'The computer was asleep' : 'Argus was busy')); nx = this.nextOf(pid, j); }
        if (nx) soonest = Math.min(soonest, nx.t); else this.finish(pid, j);
      } catch (e) { this.fail(pid, j, e.message); }
    }
    this.lastTick = now;
    for (const pid of this.stuck.keys()) this.look(pid);
    if (soonest < Infinity || this.live.size || this.stuck.size) this.timer = this.setTimer(() => this.tick(), Math.max(5, Math.min(TICK, soonest - this.now())));
    this.pump('mapbox'); this.pump('tiles');
  }
  // Rounds whose time has come: the latest one is taken if it is not too late, earlier ones were missed.
  due(pid, j, now, why) {
    let list;
    do {
      list = CJ.slots(j, j.cursor + 1, now);
      if (!list.length) break;
      const last = list[list.length - 1], take = now - last.t <= FIRE_TOLERANCE || (j.immediate === last.t && now - last.t <= 5 * MIN);
      const missed = take ? list.slice(0, -1) : list;
      if (missed.length) this.pass(pid, j, missed, 'missed', why);
      j.cursor = last.t;
      if (take) j.waiting = (j.waiting || []).concat({ t: last.t, key: last.key });
      this.save(pid);
      if (take) this.queue[j.source].push({ pid, id: j.id, t: last.t, key: last.key });
    } while (list.length >= 100000);
  }
  // Records rounds that were not collected, one line per session.
  pass(pid, j, list, st, why) {
    const by = new Map();
    for (const s of list) { if (!by.has(s.key)) by.set(s.key, []); by.get(s.key).push(s.t); }
    for (const [key, ts] of by) this.record(pid, { job: j.id, t: ts[0], to: ts[ts.length - 1], key, st, n: ts.length, why });
    j.counts = Object.assign(zero(), j.counts); j.counts[st] += list.length;
    if (st === 'missed') this.rt(pid, j.id).missed = why;
    this.P.log(pid, `[${j.id}] ${plural(list.length, 'round')} ${st} (${CJ.fmtAt(list[0].t, j.timezone)}${list.length > 1 ? ` to ${CJ.fmtAt(list[list.length - 1].t, j.timezone)}` : ''}): ${why}.`);
  }
  passOver(pid, j, now, st, why) { for (;;) { const l = CJ.slots(j, j.cursor + 1, now); if (l.length) { this.pass(pid, j, l, st, why); j.cursor = l[l.length - 1].t; } if (l.length < 100000) break; } j.cursor = Math.max(j.cursor, now); }

  // ------------------------------------------------------------------ rounds
  async pump(source) {
    if (this.current[source] || this.closed) return;
    const task = this.queue[source].shift();
    if (!task) return;
    this.current[source] = task;
    try { if (task.run) await task.run(); else await this.round(task); } catch (e) { this.P.log(task.pid, `[${task.id || source}] ${e.message}`); } finally { this.current[source] = null; }
    if (!this.closed) { this.tick(); this.changed(task.pid); }
  }
  // One extra collection outside the schedule ("Capture now"): waits for its turn, resolves with the result.
  takeNow(pid, source, fn) {
    if (this.current[source] || this.queue[source].length) return Promise.reject(new Error('A capture is already running. Try again when it has finished.'));
    return new Promise((res, rej) => { this.queue[source].push({ pid, id: null, run: () => fn(this.room(source)).then(res, rej) }); this.pump(source); });
  }
  /* How long a round that begins now may take (ms) without another one of this source beginning too late: those that wait for
     their turn, and the next one of every active capture. own: the capture of this round; its next one should be on time.
     A source leaves out what is not essential beyond that (map tiles for display). */
  room(source, own = null) {
    const now = this.now(), latest = (j, t) => t + Math.max(FIRE_TOLERANCE, this.interval(j) / 2) - 5000 - now;
    let ms = Infinity, n = 1;   // n: rounds before the one looked at, this one included
    for (const x of this.queue[source]) {
      const b = this.books.get(x.pid), j = x.id && b ? b.jobs.find(y => y.id === x.id) : null;
      if (j && !x.retry) ms = Math.min(ms, latest(j, x.t) / n);
      n++;
    }
    for (const b of this.books.values()) for (const j of b.jobs) {
      if (j.source !== source || j.state !== 'active') continue;
      const next = CJ.nextSlot(j, now);
      if (next) ms = Math.min(ms, (j === own ? next.t - now : latest(j, next.t)) / n);
    }
    return Math.max(0, ms);
  }
  // The project of a round. A folder that does not answer (a network drive, a sync program) is asked again for up to 7.5 s.
  async reach(pid) {
    const s = this.stuck.get(pid), waits = s && this.now() - s.since > 10000 ? [] : [500, 1000, 2000, 4000], dir = this.P.dir(pid), until = this.now() + 10000;
    for (;;) {
      const p = (await this.probe(dir)) ? this.P.load(pid) : null;
      if (p || this.closed || !waits.length || this.now() > until) return p;
      const ms = waits.shift();
      await new Promise(r => this.setTimer(r, ms));
    }
  }
  async round(task) {
    const { pid, id, t, key } = task;
    const b = this.books.get(pid), j = b && b.jobs.find(x => x.id === id), rt = this.rt(pid, id);
    if (!j) return;
    const step = this.interval(j), served = () => { j.waiting = (j.waiting || []).filter(x => x.t !== t); };
    const over = (st, why) => { served(); if (!task.retry) this.pass(pid, j, [{ t, key }], st, why); this.save(pid); };
    const idle = () => j.state !== 'active' && (over('skipped', j.state === 'paused' ? 'Paused' : 'Stopped'), true);
    if (idle()) return;
    if (!task.retry && j.immediate !== t && this.now() - t > Math.max(FIRE_TOLERANCE, step / 2)) { over('missed', 'An earlier round was still running'); return; }
    const project = await this.reach(pid), pdir = this.P.dir(pid);
    if (this.closed || this.books.get(pid) !== b || idle()) return; // Argus is closing, or project or capture changed meanwhile
    if (!project) {
      if (this.gone(pid)) { this.lost(pid); return; }
      this.hold(pid, Object.assign(new Error('The project cannot be read'), { code: fs.existsSync(path.join(pdir, 'project.json')) ? 'UNREADABLE' : 'ENOENT' }));
      this.tell(pid);
      over('missed', this.stuck.get(pid).why);
      return;
    }
    const at = this.now(), other = otherProcess(pdir, j.source, Math.max(2 * step, 0) + 5 * MIN);
    if (other) {
      j.warning = { at, message: `Skipped: ${other} is capturing this project.` };
      over('skipped', `${other[0].toUpperCase()}${other.slice(1)} is capturing this project`);
      this.tellOnce(pid, j, other, j.warning.message);
      return;
    }
    j.counts = Object.assign(zero(), j.counts);
    const first = !j.startedAt;
    if (first) j.startedAt = at;
    j.current = { t, key, at }; served();
    const bad = this.store(pid);
    // Nothing is requested that could not be stored.
    if (bad) { j.current = null; if (first) j.startedAt = null; this.tell(pid); over('missed', whyOf(bad)); return; }
    holdLock(pdir, j.source);
    rt.busy = true; rt.preparing = first; rt.abort = new AbortController(); rt.progress = null; rt.retryAt = null;
    this.changed(pid);
    let r, unstored = false;
    try {
      r = await this.exec[j.source]({ project, job: j, slot: t, key, started: at, retry: task.retry ? 1 : 0, only: task.only || null, room: this.room(j.source, j), signal: rt.abort.signal, used: j.counts.requests,
        onProgress: p => { rt.preparing = false; rt.progress = p; this.changed(pid, { progress: true }); } });
    } catch (e) {
      const stopped = e.name === 'AbortError';
      unstored = isStorage(e);
      r = Object.assign({ ok: 0, failed: 0, requests: 0 }, e.tally, { error: stopped ? 'Stopped' : unstored ? `${whyOf(e)}: not every ${j.source === 'mapbox' ? 'reading' : 'snapshot'} of this round could be stored` : e.message, aborted: stopped, retry: e.transient ? [] : null, fatal: e.fatal ? e.message : null, code: e.code });
      // Once may be a file that another program holds for a moment. Twice in a row, readings are paid for in vain.
      if (unstored && rt.unstored) r.fatal = `${whyOf(e)}. The readings of two rounds in a row could not be stored.`;
    }
    rt.unstored = unstored; rt.busy = false; rt.preparing = false; rt.progress = null; rt.abort = null;
    j.current = null;
    if (this.books.get(pid) !== b) return; // the project was removed meanwhile
    // A retry replaces the outcome of the first try of the same round.
    const was = task.prev || { ok: 0, failed: 0, st: null }, end = this.now(), c = j.counts;
    const ok = was.ok + r.ok, failed = task.retry ? (r.aborted ? was.failed : r.failed) : r.failed, st = ok ? (failed || r.fatal || r.aborted || unstored ? 'partial' : 'ok') : 'failed';
    if (was.st) { if (was.st === 'failed') c.failedRounds--; else { c.rounds--; if (was.st === 'partial') c.partial--; } c.failed -= was.failed; }
    if (st === 'failed') c.failedRounds++; else { c.rounds++; if (st === 'partial') c.partial++; }
    c.ok += r.ok; c.failed += failed; c.requests += r.requests || 0;
    if (r.ok) { j.lastOk = end; rt.told = null; }
    this.record(pid, Object.assign({ job: id, t, key, st, at, end, n: ok + failed, ok, failed, req: (was.req || 0) + (r.requests || 0) }, r.error ? { err: r.error } : {}, task.retry ? { retry: 1 } : {}));
    j.warning = r.error && !r.fatal ? { at: end, message: r.error } : st === 'ok' ? null : j.warning;
    if (r.log) this.P.log(pid, `[${id}] ${r.log}`);
    if (r.error) this.P.log(pid, `[${id}] Round ${CJ.fmtAt(t, j.timezone)}: ${r.error}`);
    if (/LOWSPACE|ENOSPC|EDQUOT/.test(r.code || '') && !r.fatal) this.tellOnce(pid, j, 'space', `${r.error.replace(/\.$/, '')}. The capture goes on when there is space.`);
    if (r.fatal) this.fail(pid, j, r.fatal);
    else if (r.retry && !task.retry && j.state === 'active' && !r.aborted) {
      const nx = CJ.nextSlot(j, j.cursor);
      if (!nx || nx.t - end > RETRY_GAP) {
        this.P.log(pid, `[${id}] ${r.retry.length ? plural(r.retry.length, 'failed reading') : 'This round'} will be tried once more in ${Math.round(this.retryMs / 1000)} s.`);
        rt.retryAt = end + this.retryMs;
        rt.retryTimer = this.setTimer(() => { rt.retryTimer = null; rt.retryAt = null; this.queue[j.source].push({ pid, id, t, key, retry: true, only: r.retry.length ? r.retry : null, prev: { ok, failed, st, req: r.requests || 0 } }); this.pump(j.source); }, this.retryMs);
      }
    }
    this.save(pid);
    this.emit('round', { projectId: pid, job: id, source: j.source, t, st, ok, failed });
  }
  interval(j) { return (j.mode === 'recurring' ? Math.min(...j.plan.windows.filter(w => w.enabled).map(w => w.intervalMin), 1440) : j.intervalMin) * MIN; }
  dropRetry(pid, id) { const rt = this.rt(pid, id); if (rt.retryTimer) this.clearTimer(rt.retryTimer); rt.retryTimer = null; rt.retryAt = null; }

  // ------------------------------------------------------------------ end of a capture
  tally(j) { const c = Object.assign(zero(), j.counts); return `${plural(c.rounds, 'round')} collected, ${plural(c.ok, j.source === 'mapbox' ? 'reading' : 'snapshot')}${c.failed ? `, ${c.failed.toLocaleString('en-IN')} failed` : ''}${c.missed ? `, ${plural(c.missed, 'round')} missed` : ''}.`; }
  end(pid, j, state, message) {
    this.dropRetry(pid, j.id); this.rt(pid, j.id).held = false;
    j.state = state; j.endedAt = this.now(); j.error = message ? { at: j.endedAt, message } : j.error;
    if (j.warning) j.warning = { at: j.warning.at, message: past(j.warning) };
    // Rounds that were waiting for their turn are recorded too.
    j.waiting = [];
    const own = this.queue[j.source].filter(x => x.pid === pid && x.id === j.id);
    if (own.length) { this.queue[j.source] = this.queue[j.source].filter(x => !own.includes(x)); const r = own.filter(x => !x.retry); if (r.length) this.pass(pid, j, r, 'skipped', state === 'failed' ? 'Stopped by an error' : 'Stopped'); }
    if (!this.book(pid).jobs.some(o => o !== j && o.source === j.source && (o.state === 'active' || o.state === 'paused'))) releaseLock(this.P.dir(pid), j.source);
    this.save(pid);
  }
  finish(pid, j) {
    const rt = this.rt(pid, j.id), c = Object.assign(zero(), j.counts);
    if (rt.busy || rt.retryTimer || this.waiting(pid, j)) return; // the last round is still being taken
    const none = !c.ok && c.failedRounds + c.missed > 0, why = c.failedRounds ? past(j.warning) : `${c.skipped ? 'its rounds were missed or skipped' : 'every round was missed'}${rt.missed ? ` (${rt.missed})` : ''}`;
    this.end(pid, j, none ? 'failed' : 'completed', none ? `No ${j.source === 'mapbox' ? 'reading' : 'snapshot'} could be collected${why ? `: ${why.replace(/\.$/, '')}` : ''}.` : null);
    this.P.log(pid, `[${j.id}] Capture ${none ? 'failed' : 'completed'}. ${this.tally(j)}`);
    this.emit('ended', { projectId: pid, job: j.id, name: j.name, state: j.state, message: none ? j.error.message : this.tally(j) });
    try { this.sync(this.P.load(pid), this.book(pid).jobs); } catch { /* reported at the next change */ }
    this.changed(pid);
  }
  fail(pid, j, message) {
    this.end(pid, j, 'failed', message);
    this.P.log(pid, `[${j.id}] Capture stopped by an error: ${message} ${this.tally(j)}`);
    this.emit('ended', { projectId: pid, job: j.id, name: j.name, state: 'failed', message });
    try { this.sync(this.P.load(pid), this.book(pid).jobs); } catch { /* reported at the next change */ }
    this.changed(pid);
  }
}

module.exports = { CaptureRunner, otherProcess, holdLock, releaseLock, lockFile, FIRE_TOLERANCE, TICK };
