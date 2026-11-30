'use strict';
// Podesavanja i tajni podaci aplikacije. Token i privatni kljuc su sifrovani preko Windows DPAPI (safeStorage).
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const FILE = () => path.join(app.getPath('userData'), 'settings.json');

const DEFAULTS = {
  username: '',
  token: '',            // sifrovano
  deviceId: 0,
  publicKey: '',
  privateKey: '',       // sifrovano
  lastServerId: 0,
  autoConnect: false,
  disconnectOnExit: true,
  minimizeToTray: true,
  startWithWindows: false,
  stealth: false,
  stealthPid: 0,
  stealthSession: null, // {host, ip, path, port, wg_port, localPort} - za nastavak posle restarta aplikacije
};
const SECRET = ['token', 'privateKey'];

let data = null;

function enc(v) {
  if (!v) return '';
  return safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(v).toString('base64') : v;
}
function dec(v) {
  if (!v) return '';
  if (!v.startsWith('enc:')) return v;
  try { return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64')); } catch (e) { return ''; }
}

function load() {
  if (data) return data;
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(FILE(), 'utf8')); } catch (e) { /* first run */ }
  data = { ...DEFAULTS, ...raw };
  for (const k of SECRET) data[k] = dec(data[k]);
  return data;
}

function save() {
  const out = { ...data };
  for (const k of SECRET) out[k] = enc(out[k]);
  fs.mkdirSync(path.dirname(FILE()), { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(out, null, 2));
}

function get(key) { return load()[key]; }
function set(values) { Object.assign(load(), values); save(); }

module.exports = { get, set, load };
