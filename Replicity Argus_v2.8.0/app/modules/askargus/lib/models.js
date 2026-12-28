'use strict';
/* The language models that Ask Argus can use, for the main process and the window. The first one of a provider is its default.
   A model belongs to the provider whose name its ID starts with, so one that is saved but no longer listed still works. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.ArgusModels = make(); })(typeof self !== 'undefined' ? self : this, () => {
  const PROVIDERS = [
    { id: 'anthropic', name: 'Claude', company: 'Anthropic', starts: 'claude-' },
    { id: 'gemini', name: 'Gemini', company: 'Google', starts: 'gemini-' },
  ];
  const LIST = [
    { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', about: 'Most thorough' },
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', about: 'Balanced' },
    { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', about: 'Fastest' },
    { id: 'gemini-helium', name: 'Gemini Helium', about: 'Balanced, also with a free key' },
    { id: 'gemini-4-carbon', name: 'Gemini Carbon', about: 'Most thorough, needs a key with billing' },
    { id: 'gemini-4-neon', name: 'Gemini Neon', about: 'Thorough and fast, needs a key with billing' },
    { id: 'gemini-4-hydrogen', name: 'Gemini Hydrogen', about: 'For everyday questions, also with a free key' },
    { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', about: 'Previous generation, also with a free key' },
    { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', about: 'Cheapest, also with a free key' },
  ];
  const provider = id => PROVIDERS.find(p => String(id || '').startsWith(p.starts)) || null;
  const valid = id => /^[a-z0-9][a-z0-9.-]{2,60}$/.test(String(id || '')) && !!provider(id);
  const of = p => LIST.filter(m => provider(m.id).id === p);
  const name = id => (LIST.find(m => m.id === id) || { name: String(id || '') }).name;
  // The model to ask: the chosen one if there is a key for it, else the default of the first provider with a key, else null.
  function pick(chosen, hasKey) {
    const p = provider(chosen), has = hasKey || {};
    if (p && has[p.id]) return chosen;
    const other = PROVIDERS.find(x => has[x.id]);
    return other ? of(other.id)[0].id : null;
  }
  return { PROVIDERS, LIST, DEFAULT: LIST[0].id, provider, valid, of, name, pick };
});
