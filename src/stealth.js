'use strict';
// Stealth mod: lokalni wstunnel klijent pakuje WireGuard (UDP) u WebSocket preko TLS-a na portu 443.
// WireGuard se povezuje na 127.0.0.1:<lokalni port>, a wstunnel salje saobracaj na server kao obican HTTPS.
const { spawn, execFile } = require('child_process');
const dgram = require('dgram');
const dns = require('dns').promises;
const fs = require('fs');
const path = require('path');

function binary() {
  const name = process.platform === 'win32' ? 'wstunnel.exe' : 'wstunnel';
  const sub = process.platform === 'darwin' ? 'mac' : 'vendor';
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, sub, name));
  candidates.push(path.join(__dirname, '..', 'vendor', process.platform === 'darwin' ? 'mac' : '', name));
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function available() {
  // Windows: not shipped - antivirus programs (Microsoft Defender: Trojan:Win32/Kepavll!rfn) flag wstunnel.exe
  if (process.platform === 'win32') return false;
  return !!binary();
}

function freeUdpPort() {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    s.once('error', reject);
    s.bind(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

async function resolveIPv4(host) {
  const r = await dns.lookup(host, { family: 4 });
  return r.address;
}

function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

/**
 * Pokrece wstunnel klijent. Proces je odvojen od aplikacije, pa VPN radi i kad se prozor zatvori.
 * @returns {Promise<{pid:number, localPort:number}>}
 */
async function start({ host, ip, path: secret, port, wg_port: wgPort }, localPort = 0) {
  const bin = binary();
  if (!bin) throw new Error('The stealth component is missing. Please reinstall the app.');
  const lp = localPort || (await freeUdpPort());
  const args = [
    'client',
    '-L', `udp://127.0.0.1:${lp}:127.0.0.1:${wgPort}?timeout_sec=0`,
    '--http-upgrade-path-prefix', String(secret),
    '--tls-sni-override', String(host),
    `wss://${ip}:${port}`,
  ];
  const child = spawn(bin, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  await new Promise((r) => setTimeout(r, 900));
  if (child.exitCode !== null || !isAlive(child.pid)) {
    throw new Error('Stealth mode could not start. Please try again or turn stealth mode off.');
  }
  return { pid: child.pid, localPort: lp };
}

function stop(pid) {
  if (!pid || !isAlive(pid)) return;
  try {
    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch (e) { /* vec ugasen */ }
}

module.exports = { available, start, stop, isAlive, resolveIPv4 };
