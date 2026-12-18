'use strict';
// Main-process client of the analytics worker (src/analytics-worker.js). One worker, started on first use;
// requests are answered in order. A crashed worker is restarted on the next request.
const path = require('path');
const { Worker } = require('worker_threads');

let worker = null, seq = 0;
const pending = new Map();

function start() {
  worker = new Worker(path.join(__dirname, 'analytics-worker.js'), { resourceLimits: { maxOldGenerationSizeMb: 1536 } });
  worker.on('message', m => {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m.data); else p.reject(new Error(m.error));
  });
  const fail = e => {
    for (const p of pending.values()) p.reject(e);
    pending.clear();
    worker = null;
  };
  worker.on('error', e => fail(e));
  worker.on('exit', code => { if (code) fail(new Error(`Analytics worker stopped (code ${code})`)); else worker = null; });
}
function call(op, args) {
  if (!worker) start();
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, op, args });
  });
}
function stop() { if (worker) { const w = worker; worker = null; w.terminate(); } }

module.exports = { call, stop };
