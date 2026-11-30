'use strict';
// Izbor implementacije tunela po operativnom sistemu. Obe imaju isti interfejs:
// isInstalled(), serviceState(), up(cfg, privateKey), down(), stats()
module.exports = process.platform === 'darwin' ? require('./tunnel-mac') : require('./tunnel-win');
