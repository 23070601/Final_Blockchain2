'use strict';
const { Router, readBody, sendJson, serveStatic, securityHeaders } = require('./lib/http');
const { AppError, unauthorized, forbidden, notFound, fromLedgerError } = require('./lib/errors');
const { verifyJwt } = require('./lib/jwt');

const RAW = Symbol('raw'); // handler wrote the response itself

/**
 * Build the HTTP request handler. Every dependency is injected so tests can run the whole API in-process
 * with the mock ledger and an in-memory SQLite database.
 */
function createApp(deps) {
  const { cfg, db, hub, log = console } = deps;
  const router = new Router();
  const rateLimit = new Map(); // login throttling: key -> { n, until }

  const ctx = {
    ...deps,
    RAW,
    route(method, path, opts, handler) {
      router.add(method, '/api' + path, opts, handler);
    },
    /** Run a ledger call as the given Fabric role on behalf of an application user. */
    async submit(role, user, fn, args) {
      try {
        const out = await deps.ledger.submit(role, fn, args);
        deps.projector.appUsers.set(out.txId, user.username);
        db.setEventAppUser(out.txId, user.username).catch(() => {});
        return out;
      } catch (err) {
        throw fromLedgerError(err);
      }
    },
    async evaluate(role, fn, args) {
      try {
        return await deps.ledger.evaluate(role, fn, args);
      } catch (err) {
        throw fromLedgerError(err);
      }
    },
    loginThrottle: {
      check(key) {
        const e = rateLimit.get(key);
        if (e && e.n >= 5 && e.until > Date.now()) throw new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed sign-in attempts. Try again in a few minutes.');
      },
      fail(key) {
        const e = rateLimit.get(key);
        const now = Date.now();
        if (!e || e.until < now) rateLimit.set(key, { n: 1, until: now + 5 * 60 * 1000 });
        else e.n += 1;
      },
      reset(key) {
        rateLimit.delete(key);
      }
    }
  };

  for (const mod of ['auth', 'users', 'directories', 'baselines', 'scans', 'incidents', 'ledger', 'misc']) {
    require('./routes/' + mod)(ctx);
  }

  function applyCors(req, res) {
    const origin = req.headers.origin;
    if (origin && cfg.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
      res.setHeader('Access-Control-Max-Age', '600');
    }
  }

  async function authenticate(req, url, allowQueryToken) {
    let token = null;
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) token = h.slice(7);
    else if (allowQueryToken) token = url.searchParams.get('token');
    if (!token) throw unauthorized();
    let claims;
    try {
      claims = verifyJwt(token, cfg.jwtSecret);
    } catch (e) {
      throw unauthorized(e.message === 'EXPIRED' ? 'Your session has expired, please sign in again' : 'Invalid token');
    }
    const user = await db.getUserById(claims.sub);
    if (!user || !user.active) throw unauthorized('This account is disabled or no longer exists');
    return user; // always re-read: role changes and lock-outs apply immediately
  }

  async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    try {
      for (const [k, v] of Object.entries(securityHeaders())) res.setHeader(k, v);
      applyCors(req, res);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }
      if (!pathname.startsWith('/api/')) {
        if (req.method === 'GET' && serveStatic(cfg.staticDir, pathname, res)) return;
        throw notFound('Route not found');
      }
      const { route, params, pathMatched } = router.match(req.method, pathname);
      if (!route) {
        if (pathMatched) throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
        throw notFound('Route not found');
      }
      let user = null;
      if (!route.public) {
        user = await authenticate(req, url, !!route.queryToken);
        if (route.roles && !route.roles.includes(user.role)) {
          throw forbidden(`This action requires the ${route.roles.join(' or ')} role`);
        }
      }
      const body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : {};
      const query = Object.fromEntries(url.searchParams.entries());
      const out = await route.handler({ req, res, params, query, body, user, url });
      if (out === RAW || res.writableEnded) return;
      if (out && out.__status) return sendJson(res, out.__status, out.body);
      return sendJson(res, 200, out === undefined ? { ok: true } : out);
    } catch (err) {
      if (res.writableEnded || res.headersSent) return;
      const e = fromLedgerError(err);
      if (e instanceof AppError) {
        return sendJson(res, e.status, { code: e.code, message: e.message, details: e.details });
      }
      log.error?.(`[api] ${req.method} ${pathname}: ${err.stack || err.message}`);
      return sendJson(res, 500, { code: 'INTERNAL_ERROR', message: 'Unexpected server error' });
    }
  }

  return { handler, router };
}

const created = (body) => ({ __status: 201, body });
const accepted = (body) => ({ __status: 202, body });

module.exports = { createApp, RAW, created, accepted };
