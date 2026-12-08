'use strict';
const crypto = require('crypto');

const N = 16384;
function scrypt(password, salt, n = N) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, 32, { N: n, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key)))
  );
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [alg, n, saltB64, keyB64] = String(stored || '').split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(keyB64 || '', 'base64');
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), Number(n));
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

/** Password policy: at least 8 characters with letters and digits. */
function passwordPolicyError(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters';
  if (pw.length > 128) return 'Password must be at most 128 characters';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Password must contain both letters and digits';
  return null;
}

module.exports = { hashPassword, verifyPassword, passwordPolicyError };
