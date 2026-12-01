'use strict';
const { app, BrowserWindow, ipcMain, Tray, Menu, shell, nativeImage } = require('electron');
const os = require('os');
const path = require('path');

const api = require('./api');
const tunnel = require('./tunnel');
const store = require('./store');
const { pingHost } = require('./ping');
const { generateKeyPair } = require('./keys');
const stealth = require('./stealth');
const brand = require('./brand');

const PORTAL_URL = brand.portalUrl;
const HANDSHAKE_OK = 180; // sekundi
const IS_MAC = process.platform === 'darwin';

if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

let win = null;
let tray = null;
let quitting = false;
let quitCleanupDone = false;
let servers = [];
let pollTimer = null;
let busy = false;

const state = {
  status: 'disconnected', // disconnected | connecting | connected | disconnecting
  serverId: 0,
  server: null,
  address: '',
  since: 0,
  rx: 0,
  tx: 0,
  error: '',
  stealth: false,
};

/* ------------------------------------------------------------------ helpers */

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function setState(patch) {
  Object.assign(state, patch);
  send('vpn:status', { ...state });
  updateTray();
}

function asset(name) {
  return path.join(__dirname, '..', 'assets', name);
}

function trayImage(name) {
  const img = nativeImage.createFromPath(asset(name));
  return IS_MAC ? img.resize({ width: 18, height: 18 }) : img;
}

function friendly(e) {
  return (e && e.message) || 'Unknown error';
}

async function withAuth(fn) {
  try {
    return await fn(store.get('token'));
  } catch (e) {
    if (e instanceof api.ApiError && e.status === 401) {
      store.set({ token: '' });
      send('vpn:loggedOut', { message: friendly(e) });
    }
    throw e;
  }
}

async function ensureDevice(force = false) {
  let { deviceId, publicKey, privateKey } = store.load();
  if (!publicKey || !privateKey || force) {
    if (!publicKey || !privateKey) {
      const kp = generateKeyPair();
      publicKey = kp.publicKey;
      privateKey = kp.privateKey;
    }
    const name = (os.hostname() || 'Windows PC').slice(0, 90);
    const r = await withAuth((t) => api.registerDevice(t, publicKey, name));
    deviceId = r.device_id;
    store.set({ deviceId, publicKey, privateKey });
  }
  return { deviceId, privateKey };
}

/* ------------------------------------------------------------------ VPN */

async function connect(serverId) {
  if (busy) return;
  busy = true;
  const server = servers.find((s) => s.id === serverId) || null;
  const useStealth = !!store.get('stealth') && stealth.available();
  setState({ status: 'connecting', serverId, server, error: '', stealth: useStealth });
  try {
    if (useStealth && !stealth.available()) throw new Error('Stealth mode is not included in this app build.');
    let dev = await ensureDevice();
    let res;
    try {
      res = await withAuth((t) => api.connect(t, dev.deviceId, serverId, useStealth));
    } catch (e) {
      // uredjaj obrisan u portalu -> registruj ponovo istim kljucem
      if (e instanceof api.ApiError && e.code === 'device not found') {
        dev = await ensureDevice(true);
        res = await withAuth((t) => api.connect(t, dev.deviceId, serverId, useStealth));
      } else {
        throw e;
      }
    }

    // stealth: pokreni lokalni wstunnel pre tunela
    stealth.stop(store.get('stealthPid'));
    store.set({ stealthPid: 0, stealthSession: null });
    let st = null;
    if (res.config.stealth) {
      const ip = await stealth.resolveIPv4(res.config.stealth.host);
      const w = await stealth.start({ ...res.config.stealth, ip });
      st = { serverIp: ip, localPort: w.localPort };
      store.set({ stealthPid: w.pid, stealthSession: { ...res.config.stealth, ip, localPort: w.localPort } });
    }
    try {
      await tunnel.up(res.config, dev.privateKey, st);
    } catch (e) {
      stopStealth();
      throw e;
    }

    // cekaj handshake sa serverom
    let ok = false;
    for (let i = 0; i < 30; i++) {
      const st = await tunnel.stats();
      if (st && st.handshake && Date.now() / 1000 - st.handshake < HANDSHAKE_OK) { ok = true; break; }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!ok) {
      await tunnel.down();
      stopStealth();
      throw new Error(st
        ? 'The server did not respond in stealth mode. Please try another location.'
        : 'The server did not respond. Please try another location.');
    }
    store.set({ lastServerId: serverId });
    setState({ status: 'connected', address: res.config.address, since: Date.now(), rx: 0, tx: 0 });
    startPolling();
  } catch (e) {
    setState({ status: 'disconnected', error: friendly(e), since: 0 });
  } finally {
    busy = false;
  }
}

async function disconnect() {
  if (busy) return;
  busy = true;
  setState({ status: 'disconnecting', error: '' });
  try {
    await tunnel.down();
    stopStealth();
  } finally {
    stopPolling();
    setState({ status: 'disconnected', since: 0, rx: 0, tx: 0, address: '' });
    busy = false;
  }
}

function stopStealth() {
  stealth.stop(store.get('stealthPid'));
  store.set({ stealthPid: 0, stealthSession: null });
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(async () => {
    if (busy || state.status !== 'connected') return;
    const svc = await tunnel.serviceState();
    if (!svc) {
      stopPolling();
      setState({ status: 'disconnected', since: 0, error: 'The VPN connection was closed.' });
      return;
    }
    const st = await tunnel.stats();
    if (st) setState({ rx: st.rx, tx: st.tx });
  }, 2000);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

async function loadServers() {
  const r = await withAuth((t) => api.servers(t));
  servers = r.servers || [];
  if (state.serverId && !state.server) {
    state.server = servers.find((s) => s.id === state.serverId) || null;
  }
  return servers;
}

/** Ako je tunel vec aktivan (npr. aplikacija restartovana), preuzmi ga. */
async function detectRunningTunnel() {
  const svc = await tunnel.serviceState();
  if (svc === 'RUNNING') {
    const lastId = store.get('lastServerId');
    const sess = store.get('stealthSession');
    // tunel radi u stealth modu, a wstunnel je ugasen (npr. restart racunara) -> pokreni ga na istom portu
    if (sess && !stealth.isAlive(store.get('stealthPid'))) {
      try {
        const w = await stealth.start(sess, sess.localPort);
        store.set({ stealthPid: w.pid });
      } catch (e) { /* korisnik moze rucno da se poveze ponovo */ }
    }
    setState({ status: 'connected', serverId: lastId, server: servers.find((s) => s.id === lastId) || null, since: Date.now(), stealth: !!sess });
    startPolling();
  } else if (store.get('stealthPid')) {
    stopStealth();
  }
}

/* ------------------------------------------------------------------ window & tray */

function createWindow() {
  win = new BrowserWindow({
    width: 420,
    height: 700,
    resizable: false,
    maximizable: false,
    ...(IS_MAC
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 16 } }
      : { frame: false }),
    show: false,
    backgroundColor: brand.windowBackground || '#07080a',
    title: brand.name,
    icon: asset('icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // spoljni linkovi idu u browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.on('close', (e) => {
    if (!quitting && store.get('minimizeToTray')) {
      e.preventDefault();
      win.hide();
    }
  });
}

function updateTray() {
  if (!tray) return;
  const connected = state.status === 'connected';
  tray.setImage(trayImage(connected ? 'tray-on.png' : 'tray-off.png'));
  tray.setToolTip(connected
    ? `${brand.name} - connected${state.server ? ' (' + state.server.name + ')' : ''}`
    : `${brand.name} - disconnected`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open ' + brand.name, click: showWindow },
    { type: 'separator' },
    connected
      ? { label: 'Disconnect', click: () => disconnect() }
      : { label: 'Connect', enabled: !!store.get('token') && state.status === 'disconnected', click: () => quickConnect() },
    { type: 'separator' },
    { label: 'Quit', click: () => quitApp() },
  ]));
}

function showWindow() {
  if (!win) return;
  win.show();
  win.focus();
}

async function quickConnect() {
  try {
    if (!servers.length) await loadServers();
    const last = store.get('lastServerId');
    const target = servers.find((s) => s.id === last && s.online) || servers.find((s) => s.online);
    if (target) await connect(target.id);
  } catch (e) {
    setState({ error: friendly(e) });
  }
}

function quitApp() {
  quitting = true;
  app.quit(); // ciscenje radi before-quit (vazi i za Cmd+Q na Mac-u)
}

/* ------------------------------------------------------------------ IPC */

ipcMain.handle('vpn:init', async () => {
  const s = store.load();
  return {
    wireguard: tunnel.isInstalled(),
    platform: process.platform,
    loggedIn: !!s.token,
    username: s.username,
    settings: { autoConnect: s.autoConnect, disconnectOnExit: s.disconnectOnExit, minimizeToTray: s.minimizeToTray, startWithWindows: s.startWithWindows, stealth: !!s.stealth && stealth.available() },
    stealthAvailable: stealth.available(),
    status: { ...state },
    lastServerId: s.lastServerId,
    version: app.getVersion(),
    brand: { name: brand.name, company: brand.company, portalUrl: brand.portalUrl, website: brand.website,
             logo: '../brand/' + brand.logo, wordmark: brand.wordmark || '', tagline: brand.tagline || '' },
  };
});

ipcMain.handle('vpn:login', async (_e, { username, password }) => {
  try {
    const r = await api.login(String(username || '').trim(), String(password || ''));
    // novi nalog na istom racunaru -> novi uredjaj
    if (store.get('username') !== r.username) store.set({ deviceId: 0, publicKey: '', privateKey: '' });
    store.set({ token: r.token, username: r.username });
    await ensureDevice();
    return { ok: true, username: r.username };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
});

ipcMain.handle('vpn:logout', async () => {
  if (state.status !== 'disconnected') await disconnect();
  const { token, deviceId } = store.load();
  try { if (token && deviceId) await api.removeDevice(token, deviceId); } catch (e) { /* ignore */ }
  try { if (token) await api.logout(token); } catch (e) { /* ignore */ }
  store.set({ token: '', deviceId: 0, publicKey: '', privateKey: '', lastServerId: 0 });
  servers = [];
  updateTray();
  return { ok: true };
});

ipcMain.handle('vpn:servers', async () => {
  try {
    return { ok: true, servers: await loadServers() };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
});

ipcMain.handle('vpn:ping', async (_e, hosts) => {
  const list = Array.isArray(hosts) ? hosts.slice(0, 50) : [];
  const results = await Promise.all(list.map((h) => pingHost(String(h))));
  return Object.fromEntries(list.map((h, i) => [h, results[i]]));
});

ipcMain.handle('vpn:connect', async (_e, serverId) => { await connect(Number(serverId)); return { ...state }; });
ipcMain.handle('vpn:disconnect', async () => { await disconnect(); return { ...state }; });

ipcMain.handle('vpn:settings', async (_e, values) => {
  const allowed = ['autoConnect', 'disconnectOnExit', 'minimizeToTray', 'startWithWindows', 'stealth'];
  const clean = {};
  for (const k of allowed) if (k in values) clean[k] = !!values[k];
  store.set(clean);
  if ('startWithWindows' in clean) {
    app.setLoginItemSettings({ openAtLogin: clean.startWithWindows, args: ['--hidden'] });
  }
  return { ok: true };
});

ipcMain.handle('vpn:checkWireguard', () => tunnel.isInstalled());
ipcMain.handle('vpn:installHelper', async () => {
  if (!IS_MAC) return { ok: false, error: 'Not supported on this system.' };
  try {
    return { ok: await tunnel.installHelper() };
  } catch (e) {
    return { ok: false, error: friendly(e) };
  }
});
ipcMain.on('app:open', (_e, url) => {
  const allowed = [PORTAL_URL, 'https://www.wireguard.com/install/', brand.website].filter(Boolean);
  if (allowed.some((a) => String(url).startsWith(a))) shell.openExternal(String(url));
});
ipcMain.on('win:minimize', () => win && win.minimize());
ipcMain.on('win:close', () => win && win.close());

/* ------------------------------------------------------------------ app lifecycle */

app.on('second-instance', showWindow);
app.on('activate', showWindow); // klik na ikonicu u Dock-u (Mac)

app.whenReady().then(async () => {
  app.setAppUserModelId(brand.appId);
  createWindow();
  tray = new Tray(trayImage('tray-off.png'));
  tray.on('click', showWindow);
  updateTray();

  if (process.argv.includes('--hidden')) win.once('ready-to-show', () => win.hide());

  if (store.get('token') && tunnel.isInstalled()) {
    try { await loadServers(); } catch (e) { /* offline ili istekla sesija */ }
    await detectRunningTunnel();
    if (state.status === 'disconnected' && store.get('autoConnect')) quickConnect();
  }
});

app.on('before-quit', (e) => {
  quitting = true;
  if (quitCleanupDone) return;
  if (store.get('disconnectOnExit') && state.status !== 'disconnected') {
    e.preventDefault();
    stopPolling();
    tunnel.down().catch(() => {}).finally(() => {
      stopStealth();
      quitCleanupDone = true;
      app.quit();
    });
  }
});
app.on('window-all-closed', () => { /* ostaje u tray-u */ });
