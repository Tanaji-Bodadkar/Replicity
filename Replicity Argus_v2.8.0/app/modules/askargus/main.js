'use strict';
// Ask Argus: questions about a project, answered by a language model from the figures of the project (needs an API key).
const P = require('../../core/lib/projects');
const ai = require('./lib/ai');
const M = require('./lib/models');

function register(ctx) {
  ctx.setting('aiModel', { fallback: () => M.DEFAULT, clean: (v, now) => (M.valid(v) ? v : now) });
  ctx.handle('ai:ask', async payload => {
    const chosen = ctx.settings().aiModel, model = M.pick(chosen, Object.fromEntries(M.PROVIDERS.map(p => [p.id, !!ctx.getKey(p.id)]))) || chosen;
    const key = ctx.getKey((M.provider(model) || M.PROVIDERS[0]).id), id = payload && payload.projectId;
    let travel = null;
    if (id) await P.warm(id);
    if (id && key) {
      try { travel = await ctx.service('traveltimes').selection(id, {}); } catch (e) { travel = { error: e.message }; ctx.logger.warn(`Travel times for Ask Argus of ${id}: ${e.message}`); }
    }
    return ai.ask(key, model, payload, travel);
  });
}
module.exports = { register };
