'use strict';
const { hashPassword, passwordPolicyError } = require('../lib/password');
const { bad, notFound, conflict } = require('../lib/errors');
const { created } = require('../app');
const v = require('../lib/validate');

module.exports = (ctx) => {
  const { db } = ctx;

  ctx.route('GET', '/users', { roles: ['ADMIN'] }, async () => ({ items: (await db.listUsers()).map(ctx.publicUser) }));

  ctx.route('POST', '/users', { roles: ['ADMIN'] }, async ({ body }) => {
    const username = v.str(body.username, 'username', { max: 50 }).toLowerCase();
    if (!v.USERNAME.test(username)) throw bad('username must be 3-50 characters: lowercase letters, digits, dot, dash or underscore');
    const fullName = v.str(body.fullName, 'fullName', { max: 100 });
    const role = v.enumOf(body.role, 'role', ['ADMIN', 'AUDITOR'], false);
    const policy = passwordPolicyError(body.password);
    if (policy) throw bad(policy);
    if (await db.getUserByUsername(username)) throw conflict('That username is already taken');
    const user = await db.createUser({ username, passwordHash: await hashPassword(body.password), fullName, role });
    return created(ctx.publicUser(user));
  });

  ctx.route('PATCH', '/users/:userId', { roles: ['ADMIN'] }, async ({ params, body, user: me }) => {
    const target = await db.getUserById(v.int(params.userId, 'userId', { min: 1 }));
    if (!target) throw notFound('User not found');
    const patch = {};
    if (body.role !== undefined) patch.role = v.enumOf(body.role, 'role', ['ADMIN', 'AUDITOR'], false);
    if (body.active !== undefined) {
      if (typeof body.active !== 'boolean') throw bad('active must be a boolean');
      patch.active = body.active;
    }
    if (body.fullName !== undefined) patch.fullName = v.str(body.fullName, 'fullName', { max: 100 });
    const losingAdmin = target.role === 'ADMIN' && target.active && ((patch.role && patch.role !== 'ADMIN') || patch.active === false);
    if (target.id === me.id && losingAdmin) throw conflict('You cannot disable or demote your own account');
    if (losingAdmin) {
      const admins = (await db.listUsers()).filter((u) => u.role === 'ADMIN' && u.active);
      if (admins.length <= 1) throw conflict('At least one active Admin account must remain');
    }
    return ctx.publicUser(await db.updateUser(target.id, patch));
  });

  ctx.route('POST', '/users/:userId/reset-password', { roles: ['ADMIN'] }, async ({ params, body }) => {
    const target = await db.getUserById(v.int(params.userId, 'userId', { min: 1 }));
    if (!target) throw notFound('User not found');
    const policy = passwordPolicyError(body.password);
    if (policy) throw bad(policy);
    await db.updateUser(target.id, { passwordHash: await hashPassword(body.password) });
    return { ok: true };
  });
};
