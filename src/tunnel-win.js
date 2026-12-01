'use strict';
// Upravljanje WireGuard tunelom preko zvanicnog WireGuard za Windows (tunnel service).
// The tunnel (brand.tunnelName, e.g. "KoDDoSVPN") runs as the Windows service "WireGuardTunnel$<name>".
// Sa AllowedIPs 0.0.0.0/0, ::/0 WireGuard automatski ukljucuje kill switch.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const NAME = require('./brand').tunnelName;
const SERVICE = 'WireGuardTunnel$' + NAME;
const WG_DIR = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'WireGuard');
const WIREGUARD = path.join(WG_DIR, 'wireguard.exe');
const WG = path.join(WG_DIR, 'wg.exe');
const DATA_DIR = path.join(process.env.ProgramData || 'C:\\ProgramData', NAME);
const CONF = path.join(DATA_DIR, NAME + '.conf');
const ROUTE_FILE = path.join(DATA_DIR, 'stealth-route.txt');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(file, args, timeout = 30000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        return reject(err);
      }
      resolve(String(stdout));
    });
  });
}

function isInstalled() {
  return fs.existsSync(WIREGUARD) && fs.existsSync(WG);
}

/** Stanje servisa: 'RUNNING', 'START_PENDING', 'STOPPED'... ili null ako tunel ne postoji. */
async function serviceState() {
  try {
    const out = await run('sc.exe', ['query', SERVICE], 10000);
    const m = out.match(/STATE\s*:\s*\d+\s+(\w+)/);
    return m ? m[1] : 'UNKNOWN';
  } catch (e) {
    return null;
  }
}

async function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  // Konfiguracija sadrzi privatni kljuc: pristup samo SYSTEM i Administrators (SID-ovi, nezavisno od jezika Windows-a)
  try {
    await run('icacls.exe', [DATA_DIR, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'], 15000);
  } catch (e) { /* nije kriticno */ }
}

/** Podrazumevani gateway (za rutu do VPN servera u stealth modu). */
async function defaultGateway() {
  const out = await run('route.exe', ['print', '-4', '0.0.0.0'], 10000);
  let best = null;
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s+(\S+)\s+(\d+)/);
    if (m && (!best || Number(m[3]) < best.metric)) best = { gw: m[1], metric: Number(m[3]) };
  }
  if (!best) throw new Error('No internet connection (no default gateway).');
  return best.gw;
}

async function removeStealthRoute() {
  try {
    const ip = fs.readFileSync(ROUTE_FILE, 'utf8').trim();
    if (ip) await run('route.exe', ['delete', ip], 10000);
  } catch (e) { /* nema rute */ }
  try { fs.rmSync(ROUTE_FILE, { force: true }); } catch (e) { /* ignore */ }
}

function buildConfig(cfg, privateKey, st) {
  // Stealth: WireGuard ide na lokalni wstunnel. Bez "0.0.0.0/0" WireGuard ne pravi sopstveni kill switch,
  // jer bi blokirao i vezu wstunnel-a ka serveru.
  const endpoint = st ? `127.0.0.1:${st.localPort}` : cfg.endpoint;
  const allowed = st ? '0.0.0.0/1, 128.0.0.0/1, ::/1, 8000::/1' : cfg.allowed_ips;
  return [
    '[Interface]',
    `PrivateKey = ${privateKey}`,
    `Address = ${cfg.address}`,
    `DNS = ${cfg.dns}`,
    ...(st ? ['MTU = 1280'] : []),
    '',
    '[Peer]',
    `PublicKey = ${cfg.server_public_key}`,
    `Endpoint = ${endpoint}`,
    `AllowedIPs = ${allowed}`,
    `PersistentKeepalive = ${cfg.persistent_keepalive || 25}`,
    '',
  ].join('\r\n');
}

async function down() {
  await removeStealthRoute();
  if (!(await serviceState())) return;
  try {
    await run(WIREGUARD, ['/uninstalltunnelservice', NAME]);
  } catch (e) { /* proveravamo ispod */ }
  for (let i = 0; i < 40 && (await serviceState()); i++) await sleep(250);
  try { fs.rmSync(CONF, { force: true }); } catch (e) { /* ignore */ }
}

async function up(cfg, privateKey, st = null) {
  if (!isInstalled()) throw new Error('WireGuard is not installed.');
  await down();
  await ensureDataDir();
  if (st) {
    // ruta do VPN servera ide mimo tunela (preko rutera), da wstunnel moze da odrzi vezu
    const gw = await defaultGateway();
    await run('route.exe', ['add', st.serverIp, 'mask', '255.255.255.255', gw, 'metric', '1'], 10000);
    fs.writeFileSync(ROUTE_FILE, st.serverIp);
  }
  fs.writeFileSync(CONF, buildConfig(cfg, privateKey, st), { encoding: 'utf8' });
  try {
    await run(WIREGUARD, ['/installtunnelservice', CONF]);
  } catch (e) {
    try { fs.rmSync(CONF, { force: true }); } catch (x) { /* ignore */ }
    await removeStealthRoute();
    throw new Error('Could not start the VPN tunnel: ' + (e.stderr || e.message));
  }
}

/** Statistika tunela: { handshake (unix sec), rx, tx } ili null. */
async function stats() {
  try {
    const out = await run(WG, ['show', NAME, 'dump'], 10000);
    const lines = out.trim().split(/\r?\n/);
    if (lines.length < 2) return null;
    const p = lines[1].split('\t');
    return { handshake: Number(p[4]) || 0, rx: Number(p[5]) || 0, tx: Number(p[6]) || 0 };
  } catch (e) {
    return null;
  }
}

module.exports = { isInstalled, serviceState, up, down, stats, NAME };
