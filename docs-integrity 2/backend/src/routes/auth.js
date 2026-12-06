'use strict';
const { signJwt } = require('../lib/jwt');
const { verifyPassword } = require('../lib/password');
const { AppError, unauthorized } = require('../lib/errors');
const v = require('../lib/validate');

const ORG = { ADMIN: 'Security Org', AUDITOR: 'Audit Org' };
const publicUser = (u) => ({ id: u.id, username: u.username, fullName: u.fullName, role: u.role, org: ORG[u.role], active: u.active, lastLoginAt: u.lastLoginAt });

module.exports = (ctx) => {
  const { db, cfg, loginThrottle } = ctx;

  ctx.publicUser = publicUser;

  ctx.route('POST', '/auth/login', { public: true }, async ({ req, body }) => {
    const username = v.str(body.username, 'username', { max: 50 });
    const password = v.str(body.password, 'password', { max: 128 });
    const key = `${req.socket.remoteAddress}|${username.toLowerCase()}`;
    loginThrottle.check(key);
    const user = await db.getUserByUsername(username.toLowerCase());
    // Always run a hash comparison so response time does not reveal whether the username exists
    const ok = await verifyPassword(password, user ? user.passwordHash : 'scrypt$16384$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    if (!user || !user.active || !ok) {
      loginThrottle.fail(key);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username or password');
    }
    loginThrottle.reset(key);
    await db.touchLogin(user.id);
    const token = signJwt({ sub: user.id, username: user.username, role: user.role }, cfg.jwtSecret, cfg.jwtTtl);
    return { token, expiresIn: cfg.jwtTtl, user: publicUser(user) };
  });

  ctx.route('GET', '/auth/me', {}, async ({ user }) => {
    if (!user) throw unauthorized();
    return publicUser(user);
  });
};
