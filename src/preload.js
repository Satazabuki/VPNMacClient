'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vpn', {
  init: () => ipcRenderer.invoke('vpn:init'),
  login: (username, password) => ipcRenderer.invoke('vpn:login', { username, password }),
  logout: () => ipcRenderer.invoke('vpn:logout'),
  servers: () => ipcRenderer.invoke('vpn:servers'),
  ping: (hosts) => ipcRenderer.invoke('vpn:ping', hosts),
  connect: (serverId) => ipcRenderer.invoke('vpn:connect', serverId),
  disconnect: () => ipcRenderer.invoke('vpn:disconnect'),
  saveSettings: (values) => ipcRenderer.invoke('vpn:settings', values),
  checkWireguard: () => ipcRenderer.invoke('vpn:checkWireguard'),
  installHelper: () => ipcRenderer.invoke('vpn:installHelper'),
  open: (url) => ipcRenderer.send('app:open', url),
  minimize: () => ipcRenderer.send('win:minimize'),
  close: () => ipcRenderer.send('win:close'),
  onStatus: (cb) => ipcRenderer.on('vpn:status', (_e, s) => cb(s)),
  onLoggedOut: (cb) => ipcRenderer.on('vpn:loggedOut', (_e, d) => cb(d)),
});
