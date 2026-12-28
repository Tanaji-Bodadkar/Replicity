'use strict';
/* One round of a Mapbox capture: requests every selected subpath (mapbox.js) and stores each answer as it arrives
   (ttstore.js). Passed to the capture runner as exec.mapbox. */
const MB = require('./mapbox');
const ST = require('./ttstore');
const SPS = require('../../subpaths/lib/subpaths');
const platform = require('../../../core/lib/platform');

const MB_FREE = 50;   // free space below which nothing is requested: a round of 1,000 subpaths takes about 1 MB

// o: { projects: { dir(id) }, getToken(), fetch, base (another server address, for tests), now }
function mapboxRound(o) {
  const limiters = new Map();   // one per token: captures of all projects share its request limit
  const limiter = (token, rate) => { let l = limiters.get(token); if (!l) { l = new MB.RateLimiter(rate); limiters.set(token, l); } l.setRate(rate); return l; };
  return async function round({ project, job, slot, started, retry, only, signal, used, onProgress }) {
    const stop = m => Object.assign(new Error(m), { fatal: true });
    const token = o.getToken();
    if (!token) throw stop('No Mapbox access token is set. Add it in Settings, then resume the capture.');
    const pdir = o.projects.dir(project.id), opts = MB.cleanOptions(job.options);
    opts.base = o.base || MB.API;
    const want = only || job.subpaths, items = SPS.load(pdir).items.filter(i => !want || want.includes(i.id));
    if (!items.length) { if (only) return { ok: 0, failed: 0, requests: 0 }; throw stop('None of the selected subpaths exists any more. Choose subpaths, then resume the capture.'); }
    // Checked before anything is requested: readings that cannot be stored would be paid for in vain.
    const free = platform.freeBytes(pdir);
    if (free != null && free < MB_FREE * 2 ** 20) throw Object.assign(new Error(`Not enough free disk space (${Math.floor(free / 2 ** 20)} MB free, ${MB_FREE} MB needed). Nothing was requested from Mapbox.`), { code: 'LOWSPACE' });
    let requests = 0, ok = 0, failed = 0, aborted = false, fatal = null, capped = false;
    const why = new Map(), again = [];
    const env = { token, fetch: o.fetch, limiter: limiter(token, opts.ratePerMin), opts, signal, now: o.now, waitFactor: o.waitFactor, budget: { take: () => (used + requests >= opts.requestLimit ? false : (requests++, true)) } };
    const w = new ST.RoundWriter(pdir, items, { slot, round: started, tz: project.timezone || 'UTC', job: job.id, src: opts.base === MB.API ? 'mapbox' : 'simulated', profile: opts.profile, late: retry });
    onProgress({ stage: retry ? 'Asking again for failed readings' : 'Collecting travel times', done: 0, total: items.length, failed: 0 });
    try {
      ({ fatal } = await MB.fetchRound(items, env, (def, r) => {
        w.add(def, r);
        if (r.capped) capped = true;
        if (r.status === 'OK') ok++; else { failed++; why.set(r.status, (why.get(r.status) || 0) + 1); if (MB.passing(r.status)) again.push(def.id); }
        onProgress({ stage: retry ? 'Asking again for failed readings' : 'Collecting travel times', done: ok + failed, total: items.length, failed });
      }));
      w.close();
    } catch (e) {
      try { w.close(); } catch { /* the first error counts */ }
      if (e.name !== 'AbortError') throw Object.assign(e, { tally: { requests, ok, failed } });
      aborted = true;
    }
    const list = [...why].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${MB.statusText(s)}${why.size > 1 ? ` (${n})` : ''}`).join('; ');
    const error = failed ? `${failed} of ${items.length} readings failed: ${list}` : aborted ? 'Stopped before every subpath was collected' : null;
    // Failed requests are repeated and count for the limit: then their reason belongs to the message, too.
    if (fatal && capped && [...why.keys()].some(s => s !== 'Request cap exhausted')) fatal += ` In this round ${error}.`;
    return { ok, failed, requests, aborted, fatal, error, retry: !fatal && !aborted && again.length ? again : null };
  };
}
// Readings of one scheduled time that are stored (after an interruption).
function storedRound(P) {
  return (project, job, slot) => {
    if (!project || job.source !== 'mapbox') return null;
    const r = ST.readings(P.dir(project.id), { from: slot, to: slot, job: job.id }).rows, ok = r.filter(x => x.status === 'OK').length;
    return { ok, failed: r.length - ok };
  };
}
module.exports = { mapboxRound, storedRound };
