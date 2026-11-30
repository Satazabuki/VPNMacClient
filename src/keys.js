'use strict';
// WireGuard (Curve25519) kljucevi - generisu se lokalno, privatni kljuc nikad ne napusta racunar.
const crypto = require('crypto');

function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const pub = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
  const priv = Buffer.from(privateKey.export({ format: 'jwk' }).d, 'base64url').toString('base64');
  return { publicKey: pub, privateKey: priv };
}

module.exports = { generateKeyPair };
