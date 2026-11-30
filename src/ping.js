'use strict';
// Merenje kasnjenja do VPN servera.
// Windows: ICMP ping preko ping.exe (TCP na zatvoren port Windows ponavlja ~2s, pa nije upotrebljiv).
// Ostali sistemi: TCP konekcija na port 80 (odbijena konekcija = tacno jedan krug).
const net = require('net');
const { execFile } = require('child_process');

function icmpPing(host, timeout = 1500) {
  return new Promise((resolve) => {
    execFile('ping.exe', ['-n', '1', '-w', String(timeout), host], { windowsHide: true, timeout: timeout + 3000 }, (err, stdout) => {
      const out = String(stdout || '');
      // "time=25ms", "time<1ms", "vreme=25ms", "Zeit=25ms", "время=25мс"...
      const m = out.match(/[=<]\s*(\d+)\s*(ms|мс)/i);
      if (m) return resolve(Math.max(1, Number(m[1])));
      resolve(null);
    });
  });
}

function tcpPing(host, port = 80, timeout = 2500) {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    const sock = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(ok ? Math.max(1, Math.round(Number(process.hrtime.bigint() - start) / 1e6)) : null);
    };
    sock.setTimeout(timeout);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', (e) => finish(e.code === 'ECONNREFUSED'));
    sock.connect(port, host);
  });
}

function pingHost(host) {
  return process.platform === 'win32' ? icmpPing(host) : tcpPing(host);
}

module.exports = { pingHost };
