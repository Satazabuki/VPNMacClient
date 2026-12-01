'use strict';
// macOS: tunnel through the bundled wireguard-go + wg and a root helper script (vpn-ctl).
// The helper folder is /Library/PrivilegedHelperTools/<brand.macHelper>, so several branded apps can be installed side by side.
// Helper se instalira jednom (macOS trazi lozinku), posle toga radi bez lozinke preko sudo pravila.
const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const brand = require('./brand');

const HELPER_VERSION = '3'; // 2 = stealth mode, 3 = branded helper folder
const HELPER_NAME = brand.macHelper;
const HELPER_DIR = '/Library/PrivilegedHelperTools/' + HELPER_NAME;
const CTL = HELPER_DIR + '/vpn-ctl';

function resourcesDir() {
  // u zapakovanoj aplikaciji: Contents/Resources/mac ; u razvoju: <projekat>/mac + vendor/mac
  return process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'mac'))
    ? path.join(process.resourcesPath, 'mac')
    : null;
}

function sourceFile(name) {
  const r = resourcesDir();
  if (r && fs.existsSync(path.join(r, name))) return path.join(r, name);
  const dev = [path.join(__dirname, '..', 'mac', name), path.join(__dirname, '..', 'vendor', 'mac', name)];
  return dev.find((p) => fs.existsSync(p)) || null;
}

function ctl(args, stdin = null, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/sudo', ['-n', CTL, ...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve(out.trim());
      const msg = (err.trim().split('\n').pop() || `helper exited with ${code}`).replace(/^ERROR:\s*/, '');
      reject(new Error(msg));
    });
    if (stdin) child.stdin.write(stdin + '\n');
    child.stdin.end();
  });
}

function isInstalled() {
  try {
    return fs.existsSync(CTL) && fs.readFileSync(HELPER_DIR + '/version', 'utf8').trim() === HELPER_VERSION;
  } catch (e) {
    return false;
  }
}

/** Instalira helper (jednom). macOS prikaze prozor za lozinku administratora. */
function installHelper() {
  return new Promise((resolve, reject) => {
    const files = ['vpn-ctl', 'wg', 'wireguard-go'].map((n) => [n, sourceFile(n)]); // wstunnel radi kao korisnik, ne treba root
    const missing = files.filter(([, p]) => !p).map(([n]) => n);
    if (missing.length) return reject(new Error('Missing app files: ' + missing.join(', ') + '. Please reinstall the app.'));

    const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), HELPER_NAME + '-'));
    const script = path.join(tmp, 'install.sh');
    fs.writeFileSync(script, [
      '#!/bin/sh',
      'set -e',
      `D=${q(HELPER_DIR)}`,
      'mkdir -p "$D"',
      ...files.map(([n, p]) => `cp ${q(p)} "$D/${n}"`),
      'chown -R root:wheel "$D"',
      'chmod 755 "$D" "$D/vpn-ctl" "$D/wg" "$D/wireguard-go"',
      'xattr -dr com.apple.quarantine "$D" 2>/dev/null || true',
      `echo ${q(HELPER_VERSION)} > "$D/version"`,
      'chmod 644 "$D/version"',
      `T=$(mktemp /tmp/${HELPER_NAME}-sudoers.XXXXXX)`,
      'echo "%staff ALL=(root) NOPASSWD: $D/vpn-ctl" > "$T"',
      'chmod 440 "$T"',
      'chown root:wheel "$T"',
      `if /usr/sbin/visudo -cf "$T" >/dev/null; then mv "$T" /etc/sudoers.d/${HELPER_NAME}; else rm -f "$T"; exit 3; fi`,
      '',
    ].join('\n'), { mode: 0o700 });

    const osa = `do shell script "/bin/sh " & quoted form of ${JSON.stringify(script)} with prompt "${brand.name} needs to install its secure tunnel component." with administrator privileges`;
    execFile('/usr/bin/osascript', ['-e', osa], { timeout: 120000 }, (err, _out, stderr) => {
      fs.rmSync(tmp, { recursive: true, force: true });
      if (err) {
        if (/User canceled|-128/.test(String(stderr))) return reject(new Error('Installation was cancelled.'));
        return reject(new Error('Installation failed: ' + String(stderr || err.message).trim()));
      }
      resolve(isInstalled());
    });
  });
}

async function serviceState() {
  try {
    const out = await ctl(['status'], null, 10000);
    return out.startsWith('running') ? 'RUNNING' : null;
  } catch (e) {
    return null;
  }
}

async function up(cfg, privateKey, st = null) {
  if (!isInstalled()) throw new Error('The VPN component is not installed.');
  if (st) {
    await ctl(['up', cfg.address, cfg.dns, '127.0.0.1', String(st.localPort), cfg.server_public_key, 'stealth', st.serverIp], privateKey, 45000);
    return;
  }
  const idx = String(cfg.endpoint).lastIndexOf(':');
  const host = cfg.endpoint.slice(0, idx);
  const port = cfg.endpoint.slice(idx + 1);
  await ctl(['up', cfg.address, cfg.dns, host, port, cfg.server_public_key], privateKey, 45000);
}

async function down() {
  try { await ctl(['down'], null, 30000); } catch (e) { /* ignore */ }
}

async function stats() {
  try {
    const [h, rx, tx] = (await ctl(['stats'], null, 10000)).split(/\s+/).map(Number);
    return { handshake: h || 0, rx: rx || 0, tx: tx || 0 };
  } catch (e) {
    return null;
  }
}

async function uninstallHelper() {
  await ctl(['uninstall'], null, 30000);
}

module.exports = { isInstalled, installHelper, uninstallHelper, serviceState, up, down, stats, NAME: HELPER_NAME };
