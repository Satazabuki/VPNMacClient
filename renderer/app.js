'use strict';
/* VPN app - UI logic. Everything goes through window.vpn (preload). Brand texts come from vpn:init. */

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));

const ui = {
  status: { status: 'disconnected' },
  servers: [],
  pings: {},
  selectedId: 0,          // 0 = najbrza lokacija
  brand: {},
  timer: null,
};

/* ------------------------------------------------------------------ helpers */

/** Name, logo and tagline of the active brand (brand/brand.json). */
function applyBrand(b) {
  ui.brand = b;
  document.title = b.name || 'VPN';
  $$('[data-brand="name"]').forEach((el) => { el.textContent = b.name || ''; });
  if (b.logo) { const img = $('#brand-logo'); img.src = b.logo; img.alt = b.name || ''; img.hidden = false; }
  $('#brand-word').innerHTML = b.wordmark || '';   // from the brand file shipped with the app, not from the network
  if (b.tagline) $('#brand-tagline').textContent = b.tagline;
}


function show(view) {
  $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + view; });
  $('#tabbar').hidden = !['home', 'locations', 'settings'].includes(view);
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === view));
}

function bytes(n) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  n = Number(n) || 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i ? n.toFixed(1) : n) + ' ' + u[i];
}

function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (x) => String(x).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

function pingClass(ms) {
  if (ms == null) return '';
  return ms < 80 ? 'good' : ms < 180 ? 'mid' : 'bad';
}

function usable(s) {
  return s.online && (!ui.stealth || s.stealth);
}

function fastestServer() {
  const online = ui.servers.filter(usable);
  if (!online.length) return null;
  return online.slice().sort((a, b) => (ui.pings[a.hostname] ?? 9999) - (ui.pings[b.hostname] ?? 9999))[0];
}

function targetServer() {
  return ui.selectedId ? ui.servers.find((s) => s.id === ui.selectedId) : fastestServer();
}

function setError(el, msg) {
  el.textContent = msg || '';
  el.hidden = !msg;
}

/* ------------------------------------------------------------------ render */

function renderStatus() {
  const s = ui.status;
  const pill = $('#status-pill');
  const ring = $('#power-ring');
  pill.className = 'status-pill ' + (s.status === 'connected' ? 'connected' : s.status === 'disconnected' ? '' : 'connecting');
  ring.className = 'power-ring ' + (s.status === 'connected' ? 'connected' : s.status === 'disconnected' ? '' : 'connecting');

  const server = s.server || targetServer();
  const texts = {
    disconnected: ['Not protected', 'You are not protected', 'Tap the button to connect'],
    connecting: ['Connecting', 'Connecting…', server ? `Establishing a secure tunnel to ${server.name}` : 'Establishing a secure tunnel'],
    disconnecting: ['Disconnecting', 'Disconnecting…', 'Closing the secure tunnel'],
    connected: ['Protected', 'Your connection is secure', (server ? `Connected to ${server.name}` : 'Connected') + (s.stealth ? ' · Stealth' : '')],
  }[s.status] || ['', '', ''];
  $('#status-text').textContent = texts[0];
  $('#home-title').textContent = texts[1];
  $('#home-sub').textContent = texts[2];
  $('#btn-power').setAttribute('aria-label', s.status === 'connected' ? 'Disconnect' : 'Connect');
  $('#btn-power').disabled = s.status === 'connecting' || s.status === 'disconnecting';

  setError($('#home-error'), s.error);

  $('#stats').hidden = s.status !== 'connected';
  if (s.status === 'connected') {
    $('#st-ip').textContent = (s.address || '-').replace('/32', '');
    $('#st-rx').textContent = bytes(s.rx);
    $('#st-tx').textContent = bytes(s.tx);
    if (!ui.timer) ui.timer = setInterval(tick, 1000);
    tick();
  } else if (ui.timer) {
    clearInterval(ui.timer);
    ui.timer = null;
  }
  renderLocationCard();
  renderLocations();
}

function tick() {
  if (ui.status.status === 'connected' && ui.status.since) {
    $('#st-time').textContent = duration(Date.now() - ui.status.since);
  }
}

function renderLocationCard() {
  const connected = ui.status.status === 'connected' && ui.status.server;
  const server = connected ? ui.status.server : targetServer();
  const isFastest = !connected && !ui.selectedId;
  $('#loc-cc').textContent = isFastest ? '⚡' : (server ? server.country_code : '--');
  $('#loc-name').textContent = isFastest
    ? (server ? `Fastest location · ${server.name}` : 'Fastest location')
    : (server ? server.name : 'Choose a location');
  const ms = server ? ui.pings[server.hostname] : null;
  const p = $('#loc-ping');
  p.textContent = ms != null ? ms + ' ms' : '';
  p.className = 'ping mono ' + pingClass(ms);
}

function renderLocations() {
  const list = $('#loc-list');
  const q = $('#loc-search').value.trim().toLowerCase();
  const activeId = ui.status.status === 'connected' ? ui.status.serverId : ui.selectedId;
  list.textContent = '';

  if (!q) {
    const f = fastestServer();
    list.appendChild(row({
      cc: '⚡', name: 'Fastest location', sub: f ? f.name : 'Automatic',
      ms: f ? ui.pings[f.hostname] : null, online: !!f, selected: !activeId && ui.status.status !== 'connected', id: 0,
    }));
  }

  const items = ui.servers.filter((s) => !q || s.name.toLowerCase().includes(q) || s.country_code.toLowerCase().includes(q));
  for (const s of items) {
    list.appendChild(row({
      cc: s.country_code, name: s.name,
      sub: !s.online ? 'Offline' : (ui.stealth && !s.stealth ? 'Stealth not available' : (ui.stealth ? 'Online · Stealth' : 'Online')),
      ms: ui.pings[s.hostname], online: usable(s), selected: activeId === s.id, id: s.id,
    }));
  }
  if (!items.length && q) {
    const e = document.createElement('div');
    e.className = 'empty';
    e.textContent = 'No locations found';
    list.appendChild(e);
  }
}

function row({ cc, name, sub, ms, online, selected, id }) {
  const b = document.createElement('button');
  b.className = 'loc-row' + (selected ? ' selected' : '') + (online ? '' : ' offline');
  b.disabled = !online;

  const ccEl = document.createElement('span');
  ccEl.className = 'cc';
  ccEl.textContent = cc;

  const txt = document.createElement('span');
  txt.className = 'grow';
  const n = document.createElement('span');
  n.className = 'name';
  n.textContent = name;
  const sb = document.createElement('span');
  sb.className = 'sub';
  sb.textContent = sub;
  txt.append(n, sb);

  const p = document.createElement('span');
  p.className = 'ping mono ' + pingClass(ms);
  p.textContent = ms != null ? ms + ' ms' : (online ? '…' : '');

  const dot = document.createElement('span');
  dot.className = 'online-dot';

  b.append(ccEl, txt, p, dot);
  b.addEventListener('click', () => chooseLocation(id));
  return b;
}

/* ------------------------------------------------------------------ actions */

async function loadServers() {
  const r = await window.vpn.servers();
  if (!r.ok) {
    setError($('#home-error'), r.error);
    return;
  }
  ui.servers = r.servers;
  renderStatus();
  refreshPings();
}

async function refreshPings() {
  const hosts = ui.servers.filter(usable).map((s) => s.hostname);
  if (!hosts.length) return;
  // dok je VPN aktivan ping ide kroz tunel - zadrzavamo poslednje izmerene vrednosti
  if (ui.status.status === 'connected' && Object.keys(ui.pings).length) return;
  ui.pings = { ...ui.pings, ...(await window.vpn.ping(hosts)) };
  renderLocationCard();
  renderLocations();
}

async function chooseLocation(id) {
  ui.selectedId = id;
  show('home');
  const target = targetServer();
  if (!target) return;
  if (ui.status.status === 'connected' && ui.status.serverId === target.id) return;
  await window.vpn.connect(target.id); // ako je vec povezan, main proces prebacuje tunel
}

async function togglePower() {
  if (ui.status.status === 'connected') {
    await window.vpn.disconnect();
    return;
  }
  if (!ui.servers.length) await loadServers();
  const target = targetServer();
  if (!target) {
    setError($('#home-error'), 'No VPN location is online right now. Please try again shortly.');
    return;
  }
  await window.vpn.connect(target.id);
}

async function enterApp(username, settings) {
  $('#set-user').textContent = username;
  if (settings) {
    $$('[data-setting]').forEach((cb) => { cb.checked = !!settings[cb.dataset.setting]; });
    ui.stealth = !!settings.stealth && !$('#row-stealth').hidden;
  }
  show('home');
  await loadServers();
}

/* ------------------------------------------------------------------ events */

$('#btn-min').addEventListener('click', () => window.vpn.minimize());
$('#btn-close').addEventListener('click', () => window.vpn.close());
$$('[data-open]').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault();
  const t = a.dataset.open;
  window.vpn.open(t === 'portal' ? ui.brand.portalUrl : t === 'website' ? ui.brand.website : t);
}));
$$('.tab').forEach((t) => t.addEventListener('click', () => {
  show(t.dataset.tab);
  if (t.dataset.tab === 'locations') refreshPings();
}));

$('#btn-power').addEventListener('click', togglePower);
$('#btn-location').addEventListener('click', () => { show('locations'); refreshPings(); });
$('#loc-search').addEventListener('input', renderLocations);
$('#btn-refresh').addEventListener('click', async () => { ui.pings = {}; await loadServers(); });

$('#form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const btn = $('#btn-login');
  btn.disabled = true;
  btn.textContent = 'Signing in…';
  setError($('#login-error'), '');
  const r = await window.vpn.login(f.username.value, f.password.value);
  btn.disabled = false;
  btn.textContent = 'Sign in';
  if (!r.ok) {
    setError($('#login-error'), r.error);
    return;
  }
  f.password.value = '';
  const init = await window.vpn.init();
  await enterApp(r.username, init.settings);
});

$('#btn-logout').addEventListener('click', async () => {
  if (!confirm('Sign out? The VPN will be disconnected and this device removed from your account.')) return;
  await window.vpn.logout();
  ui.servers = [];
  ui.pings = {};
  ui.selectedId = 0;
  show('login');
});

$$('[data-setting]').forEach((cb) => cb.addEventListener('change', async () => {
  await window.vpn.saveSettings({ [cb.dataset.setting]: cb.checked });
  if (cb.dataset.setting === 'stealth') {
    ui.stealth = cb.checked;
    applyStealthUi();
    renderStatus();
    // promena vazi odmah: ako je VPN povezan, ponovo se povezi u novom modu
    if (ui.status.status === 'connected' && ui.status.serverId) {
      const cur = ui.servers.find((x) => x.id === ui.status.serverId);
      const target = cur && usable(cur) ? cur : fastestServer();
      if (target) await window.vpn.connect(target.id);
    }
  }
}));

function applyStealthUi() {
  const win = !ui.isMac;
  $('#ks-badge').textContent = ui.stealth && win ? 'OFF' : 'ON';
  $('#ks-badge').classList.toggle('off', ui.stealth && win);
  $('#ks-desc').textContent = ui.stealth && win
    ? 'Not available in stealth mode on Windows'
    : 'Always on: traffic is blocked if the tunnel drops';
}

$('#btn-wg-download').addEventListener('click', async () => {
  if (!ui.isMac) return window.vpn.open('https://www.wireguard.com/install/');
  const btn = $('#btn-wg-download');
  btn.disabled = true;
  btn.textContent = 'Installing…';
  setError($('#wg-error'), '');
  const r = await window.vpn.installHelper();
  btn.disabled = false;
  btn.textContent = 'Install';
  if (r.ok) boot();
  else setError($('#wg-error'), r.error || 'Installation failed.');
});
$('#btn-wg-check').addEventListener('click', async () => {
  if (await window.vpn.checkWireguard()) boot();
});

window.vpn.onStatus((s) => {
  ui.status = s;
  renderStatus();
});

window.vpn.onLoggedOut(({ message }) => {
  show('login');
  setError($('#login-error'), message);
});

/* ------------------------------------------------------------------ start */

async function boot() {
  const s = await window.vpn.init();
  applyBrand(s.brand || {});
  $('#app-version').textContent = 'v' + s.version;
  ui.isMac = s.platform === 'darwin';
  ui.stealth = !!(s.settings && s.settings.stealth);
  if (!s.stealthAvailable) {
    // no stealth in this build (Windows): hide the option
    $('#row-stealth').hidden = true;
    ui.stealth = false;
  }
  if (ui.isMac) {
    document.body.classList.add('mac');
    $('#lbl-autostart').textContent = 'Start at login';
    $('#wg-text').textContent = 'To create the secure tunnel, ' + (ui.brand.name || 'the app') + ' installs a small system component. macOS will ask for your password once.';
    $('#btn-wg-download').textContent = 'Install';
    $('#btn-wg-check').hidden = true;
  }
  ui.status = s.status;
  if (!s.wireguard) return show('wg');
  if (!s.loggedIn) return show('login');
  ui.selectedId = 0;
  await enterApp(s.username, s.settings);
  applyStealthUi();
  renderStatus();
}

setInterval(() => { if (ui.servers.length && ui.status.status !== 'connected') loadServers(); }, 60000);
boot();
