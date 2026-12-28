'use strict';
/* window.argus: the commands of the main process as functions that return promises, for example argus.links.summary(id), and
   argus.on.<event>(fn) for messages from it. A command whose module is missing answers with a clear error instead of
   stopping the screen that asked. Which commands there are: core/commands.json and the module.json of each module. */
(function () {
  const host = window.argusHost || {};
  const error = name => new Error(`This function of Argus is not available (${name}). The part it belongs to is missing or not working.`);
  const missing = name => new Proxy(() => Promise.reject(error(name)), { get: (f, k) => (k in f || typeof k !== 'string' ? f[k] : missing(`${name}.${k}`)) });
  const group = (name, own) => new Proxy(own, { get: (_t, k) => (k in own || typeof k !== 'string' || k === 'then' ? own[k] : name === 'on' ? () => () => {} : missing(`${name}.${k}`)) });
  const all = {};
  for (const [k, v] of Object.entries(host)) all[k] = typeof v === 'function' ? v : group(k, Object.assign({}, v));
  if (!all.on) all.on = group('on', {});
  window.argus = new Proxy(all, { get: (_t, k) => (k in all || typeof k !== 'string' || k === 'then' ? all[k] : missing(k)) });
})();
