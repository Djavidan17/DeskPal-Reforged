const { contextBridge, ipcRenderer: r } = require('electron');
const IN = ['agent', 'pulse', 'cursor', 'dragpos', 'displays', 'cfg', 'tired', 'fade', 'teleport', 'pat', 'state', 'page'], OUT = ['ready', 'move', 'hit', 'drag', 'click', 'menu', 'faded', 'place'];
contextBridge.exposeInMainWorld('api', {
  init: () => r.invoke('pet:init'), hub: (a, v) => r.invoke('hub', a, v), maker: (a, v) => r.invoke('maker', a, v),
  send: (c, v) => { if (OUT.includes(c)) r.send('pet:' + c, v); }, on: (c, f) => { if (IN.includes(c)) r.on(c, (_, v) => f(v)); } });
