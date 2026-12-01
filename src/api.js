'use strict';
// Klijent za Client API centralnog VPN panela.
const brand = require('./brand');
const BASE = brand.panelUrl + '/api/client.php';

class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const FRIENDLY = {
  'invalid credentials': 'Wrong username or password.',
  'account suspended': 'Your VPN service is suspended. Please check your invoices in the client area.',
  'device limit reached': 'Device limit reached. Remove an old device in the client area and try again.',
  'server not available': 'This location is not available right now.',
  'server is offline, try another location': 'This location is offline. Please choose another one.',
  unauthorized: 'Your session has expired. Please sign in again.',
  'stealth not available on this server': 'Stealth mode is not available on this location yet. Choose another location or turn stealth mode off.',
  'traffic limit reached': 'You have used your monthly data limit. Upgrade your plan in the client area or wait until next month.',
};

async function call(action, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`${BASE}?action=${encodeURIComponent(action)}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new ApiError('Cannot reach the VPN service. Check your internet connection.', 0, 'network');
  }

  let json = null;
  try { json = await res.json(); } catch (e) { /* not json */ }

  if (!res.ok || !json || !json.ok) {
    const code = (json && json.error) || `HTTP ${res.status}`;
    throw new ApiError(FRIENDLY[code] || `Service error: ${code}`, res.status, code);
  }
  return json;
}

module.exports = {
  ApiError,
  login: (username, password) => call('login', { method: 'POST', body: { username, password } }),
  logout: (token) => call('logout', { method: 'POST', token }),
  servers: (token) => call('servers', { token }),
  registerDevice: (token, publicKey, name) => call('device_register', { method: 'POST', token, body: { public_key: publicKey, name } }),
  removeDevice: (token, deviceId) => call('device_remove', { method: 'POST', token, body: { device_id: deviceId } }),
  connect: (token, deviceId, serverId, stealth = false) => call('connect', { method: 'POST', token, body: { device_id: deviceId, server_id: serverId, stealth } }),
};
