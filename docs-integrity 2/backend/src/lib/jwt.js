'use strict';
const crypto = require('crypto');

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const sign = (data, secret) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

function signJwt(payload, secret, ttlSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds }));
  return `${head}.${body}.${sign(`${head}.${body}`, secret)}`;
}

/** Trả payload nếu hợp lệ, ngược lại ném Error('INVALID_TOKEN'|'EXPIRED'). */
function verifyJwt(token, secret) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) throw new Error('INVALID_TOKEN');
  const [h, p, s] = parts;
  let header;
  try {
    header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  } catch {
    throw new Error('INVALID_TOKEN');
  }
  if (header.alg !== 'HS256') throw new Error('INVALID_TOKEN'); // chặn alg=none
  const expected = Buffer.from(sign(`${h}.${p}`, secret));
  const actual = Buffer.from(s);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) throw new Error('INVALID_TOKEN');
  let payload;
  try {
    payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  } catch {
    throw new Error('INVALID_TOKEN');
  }
  if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) throw new Error('EXPIRED');
  return payload;
}

module.exports = { signJwt, verifyJwt };
