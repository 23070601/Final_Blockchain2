'use strict';
const fs = require('fs');
const path = require('path');
const { AppError } = require('./errors');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.map': 'application/json'
};

class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, opts, handler) {
    const keys = [];
    const re = new RegExp(
      '^' + pattern.replace(/\/:([A-Za-z0-9_]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }) + '/?$'
    );
    this.routes.push({ method, re, keys, ...opts, handler });
  }

  match(method, pathname) {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.re.exec(pathname);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
    return { route: null, pathMatched };
  }
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(new AppError(400, 'BAD_REQUEST', 'Body must be a JSON object'));
        }
        resolve(parsed);
      } catch {
        reject(new AppError(400, 'BAD_REQUEST', 'Body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(body);
}

function sendBuffer(res, status, buf, headers) {
  res.writeHead(status, { 'Content-Length': buf.length, ...headers });
  res.end(buf);
}

/** Serve static files (frontend dist) with SPA fallback to index.html. */
function serveStatic(staticDir, pathname, res) {
  if (!staticDir) return false;
  const rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
  const abs = path.resolve(staticDir, rel);
  if (!abs.startsWith(path.resolve(staticDir))) return false; // chặn path traversal
  let file = abs;
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(staticDir, 'index.html');
  if (!fs.existsSync(file)) return false;
  const ext = path.extname(file);
  const cache = /\.(js|css|woff2|svg|png)$/.test(ext) && /-[A-Za-z0-9_]{6,}\./.test(path.basename(file)) ? 'public, max-age=31536000, immutable' : 'no-cache';
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
  fs.createReadStream(file).pipe(res);
  return true;
}

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store'
  };
}

module.exports = { Router, readBody, sendJson, sendBuffer, serveStatic, securityHeaders };
