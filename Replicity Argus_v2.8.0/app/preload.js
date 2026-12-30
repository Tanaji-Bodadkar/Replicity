'use strict';
/* The bridge between the window and the main process: window.argusHost with one function per command. The commands are listed
   in core/commands.json and in the module.json of each module. core/ui/bridge.js makes window.argus of it. */
const { contextBridge, ipcRenderer } = require('electron');

async function call(ch, args) {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
const { commands, events } = ipcRenderer.sendSync('app:bridge');
const host = { on: {} };
for (const [name, channel, n] of commands) {
  const [a, b] = name.split('.'), fn = (...args) => call(channel, args.slice(0, n));
  if (b) (host[a] = host[a] || {})[b] = fn; else host[a] = fn;
}
for (const [name, channel] of Object.entries(events)) {
  host.on[name] = fn => {
    const h = (_e, p) => fn(p);
    ipcRenderer.on(channel, h);
    if (channel === 'app:notice') call('app:listening', []).catch(() => {});   // messages from the start are kept until now
    return () => ipcRenderer.removeListener(channel, h);
  };
}
contextBridge.exposeInMainWorld('argusHost', host);
