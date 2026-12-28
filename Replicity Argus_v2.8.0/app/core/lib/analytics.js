'use strict';
// Main-process clients of the worker threads: the analytics worker (core/lib/analytics-worker.js) and the travel-time worker
// (modules/traveltimes/lib/ttworker.js). Each is one thread, started on first use; its requests are answered in order. A crashed worker is
// restarted on the next request; one with an idle time ends when it is not used (its memory is freed).
const path = require('path');
const { Worker } = require('worker_threads');
const J = require('./jsonfile');

function client(file, o = {}) {
  let worker = null, seq = 0, timer = null;
  const pending = new Map();
  const rest = () => { clearTimeout(timer); if (o.idleMs && worker && !pending.size) { timer = setTimeout(stop, o.idleMs); if (timer.unref) timer.unref(); } };
  function start() {
    const w = worker = new Worker(path.resolve(__dirname, file), { resourceLimits: { maxOldGenerationSizeMb: o.memoryMb || 1536 } });
    w.on('message', m => {
      if (m.broken) { if (J.onBroken) J.onBroken(m.broken); return; } // a file the worker could not read (jsonfile.js)
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p.resolve(m.data); else p.reject(new Error(m.error));
      rest();
    });
    const fail = e => {
      if (worker !== w) return;
      for (const p of pending.values()) p.reject(e);
      pending.clear();
      worker = null;
    };
    w.on('error', e => fail(e && e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new Error('This selection holds more data than Argus can keep in memory at once. Choose fewer days or a smaller part of the network.') : e));
    w.on('exit', code => fail(new Error(`${o.name || 'Analytics worker'} stopped (code ${code})`)));
  }
  // o.text: the answer comes as JSON text. Large tables pass from process to process much quicker in one piece.
  function call(op, args, o = {}) {
    if (!worker) start();
    clearTimeout(timer);
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, op, args, text: !!o.text });
    });
  }
  function stop() { clearTimeout(timer); if (worker) { const w = worker; worker = null; for (const p of pending.values()) p.reject(new Error('Argus is closing.')); pending.clear(); w.terminate(); } }
  return { call, stop };
}
module.exports = Object.assign(client('analytics-worker.js'), { client });
