'use strict';
/* Mapbox travel times as a source of captures (modules/captures): one round asks for every selected subpath once.
   o: { P, getToken(), settings() → stored Mapbox settings, fetch, base (another server address, for tests) } */
const MB = require('./mapbox');
const SPS = require('../../subpaths/lib/subpaths');
const { mapboxRound, storedRound } = require('./ttcollect');

const DEFAULTS = { ratePerMin: MB.DEFAULTS.ratePerMin, workers: MB.DEFAULTS.workers, maxAttempts: MB.DEFAULTS.maxAttempts, timeoutMs: MB.DEFAULTS.timeoutMs, requestLimit: MB.DEFAULTS.requestLimit, congestion: true };

function mapboxSource(o) {
  const collect = mapboxRound({ projects: o.P, getToken: o.getToken, fetch: o.fetch, base: o.base });
  const options = job => MB.cleanOptions(Object.assign({}, DEFAULTS, o.settings(), job && job.options));
  return {
    key: 'mapbox', options, stored: storedRound(o.P),
    round: ctx => collect(Object.assign(ctx, { job: Object.assign({}, ctx.job, { options: options(ctx.job) }) })),
    context(project, job) {
      const ids = SPS.load(o.P.dir(project.id)).items.map(i => i.id), op = options(job);
      return { subpaths: job.subpaths ? ids.filter(i => job.subpaths.includes(i)).length : ids.length, subpathIds: ids, hasToken: !!o.getToken(), ratePerMin: op.ratePerMin, requestLimit: op.requestLimit, place: project.city };
    },
    checkToken: token => MB.checkToken(token || o.getToken(), { fetch: o.fetch, base: o.base }),
  };
}
module.exports = { mapboxSource, DEFAULTS };
