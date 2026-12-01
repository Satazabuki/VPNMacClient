'use strict';
// Active brand (name, panel and portal addresses, internal names). "npm run brand <name>" copies
// brands/<name>/ into brand/ - this file only reads brand/brand.json.
const brand = require('../brand/brand.json');

const SAFE = /^[A-Za-z0-9]{3,32}$/;
if (!SAFE.test(brand.tunnelName || '') || !/^[a-z0-9]{3,32}$/.test(brand.macHelper || '')) {
  throw new Error('brand.json: tunnelName (letters/digits) and macHelper (lowercase letters/digits) are required');
}

module.exports = Object.freeze({
  ...brand,
  panelUrl: String(brand.panelUrl).replace(/\/+$/, ''),
  portalUrl: String(brand.portalUrl).replace(/\/+$/, ''),
  website: String(brand.website || '').replace(/\/+$/, ''),
});
