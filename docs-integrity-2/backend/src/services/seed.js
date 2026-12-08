'use strict';
const { hashPassword, passwordPolicyError } = require('../lib/password');

/** Create the first Admin and Auditor accounts when the users table is empty. */
async function seedUsers(db, seed, log = console) {
  if ((await db.countUsers()) > 0) return false;
  const accounts = [
    { username: seed.adminUsername, password: seed.adminPassword, fullName: 'Security Administrator', role: 'ADMIN' },
    { username: seed.auditorUsername, password: seed.auditorPassword, fullName: 'Auditor', role: 'AUDITOR' }
  ];
  for (const a of accounts) {
    const err = passwordPolicyError(a.password);
    if (err) throw new Error(`Seed password for ${a.username}: ${err}`);
    await db.createUser({ username: a.username.toLowerCase(), passwordHash: await hashPassword(a.password), fullName: a.fullName, role: a.role });
  }
  log.info?.(`[seed] Created initial accounts: ${accounts.map((a) => `${a.username} (${a.role})`).join(', ')}`);
  return true;
}

module.exports = { seedUsers };
