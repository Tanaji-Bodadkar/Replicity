'use strict';
/* Analytics worker thread: heavy reading and counting off the main process. An operation is "<module>/<name>" and is a
   function of modules/<module>/worker.js. The file is loaded with its first operation, so a fault in it stays there.
   Messages: { id, op, args, text } -> { id, ok, data | error }; with text, data is JSON text. */
const { parentPort } = require('worker_threads');
const path = require('path');
require('./jsonfile').onBroken = x => parentPort.postMessage({ broken: x });

const MODULES = path.join(__dirname, '..', '..', 'modules');
function operation(op) {
  const [id, name] = String(op).split('/');
  if (!/^[a-z][a-z0-9]*$/.test(id) || !name) throw new Error('Unknown analytics operation: ' + op);
  const fn = require(path.join(MODULES, id, 'worker.js'))[name];
  if (typeof fn !== 'function') throw new Error('Unknown analytics operation: ' + op);
  return fn;
}
parentPort.on('message', ({ id, op, args, text }) => {
  try {
    const data = operation(op)(args || {});
    parentPort.postMessage({ id, ok: true, data: text ? JSON.stringify(data === undefined ? null : data) : data });
  } catch (e) {
    parentPort.postMessage({ id, ok: false, error: e.message });
  }
});
