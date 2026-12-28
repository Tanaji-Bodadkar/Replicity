'use strict';
// Ask Argus: questions about a project, answered by a language model from the figures of the project (needs an API key).
const P = require('../../core/lib/projects');
const ai = require('./lib/ai');

function register(ctx) {
  ctx.setting('aiModel', { fallback: () => 'claude-opus-5-5' });
  ctx.handle('ai:ask', async payload => {
    const key = ctx.getKey('anthropic'), id = payload && payload.projectId;
    let travel = null;
    if (id) await P.warm(id);
    if (id && key) {
      try { travel = await ctx.service('traveltimes').selection(id, {}); } catch (e) { travel = { error: e.message }; ctx.logger.warn(`Travel times for Ask Argus of ${id}: ${e.message}`); }
    }
    return ai.ask(key, ctx.settings().aiModel, payload, travel);
  });
}
module.exports = { register };
