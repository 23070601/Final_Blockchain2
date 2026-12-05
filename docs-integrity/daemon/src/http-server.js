'use strict';
/**
 * HTTP Control API nội bộ cho Daemon (dùng cho Backend W4.1 & kiểm thử):
 * - GET  /health
 * - GET  /status
 * - GET  /scans
 * - GET  /scans/:scanId
 * - POST /scans/:dirId/trigger
 * - POST /baselines/:dirId/propose
 * - POST /sync
 */

const http = require('http');

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error(`Invalid JSON body: ${err.message}`));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function createRequestHandler({ service, scheduler, store, fabric }) {
  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;
      const method = req.method;

      if (method === 'GET' && pathname === '/health') {
        const fabricHealth = await fabric.checkHealth();
        const pendingCount = store.getPendingSync().length;
        const status = fabricHealth.ok && pendingCount === 0 ? 'UP' : 'DEGRADED';
        return sendJson(res, 200, {
          status,
          daemon: 'UP',
          fabric: fabricHealth.status,
          activeJobs: scheduler.listJobs().length,
          pendingSyncCount: pendingCount,
          lastSyncAt: store.data.lastSyncAt
        });
      }

      if (method === 'GET' && pathname === '/status') {
        return sendJson(res, 200, {
          directories: store.listDirectories(),
          jobs: scheduler.listJobs(),
          pendingSync: store.getPendingSync().map((p) => p.scanId),
          recentScans: store.listScans(10).map((s) => ({
            scanId: s.scanId,
            dirId: s.dirId,
            verdict: s.verdict,
            fabricStatus: s.fabricStatus,
            filesScanned: s.filesScanned,
            durationMs: s.durationMs,
            startedAt: s.startedAt
          }))
        });
      }

      if (method === 'GET' && pathname === '/scans') {
        const dirId = url.searchParams.get('dirId') || null;
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)));
        return sendJson(res, 200, store.listScans(limit, dirId));
      }

      const scanGetMatch = method === 'GET' && pathname.match(/^\/scans\/([^/]+)$/);
      if (scanGetMatch) {
        const scan = store.getScan(decodeURIComponent(scanGetMatch[1]));
        if (!scan) return sendJson(res, 404, { code: 'NOT_FOUND', message: 'Không tìm thấy phiên quét' });
        return sendJson(res, 200, scan);
      }

      const triggerMatch = method === 'POST' && pathname.match(/^\/scans\/(DIR-[0-9]{4})\/trigger$/);
      if (triggerMatch) {
        const result = await service.runScan(triggerMatch[1], 'http');
        const status =
          result.status === 'NOT_FOUND'
            ? 404
            : result.status === 'NO_ACTIVE_BASELINE' || result.status === 'SKIPPED_IN_PROGRESS'
              ? 409
              : 200;
        return sendJson(res, status, result);
      }

      const proposeMatch = method === 'POST' && pathname.match(/^\/baselines\/(DIR-[0-9]{4})\/propose$/);
      if (proposeMatch) {
        const body = await readJsonBody(req);
        const result = await service.captureAndProposeBaseline(proposeMatch[1], {
          chunkSize: body.chunkSize,
          pathOverride: body.pathOverride
        });
        return sendJson(res, 201, result);
      }

      if (method === 'POST' && pathname === '/sync') {
        const dirs = await service.syncDirectories();
        const pending = await service.syncPendingScans();
        return sendJson(res, 200, { directories: dirs, pendingSync: pending });
      }

      return sendJson(res, 404, { code: 'NOT_FOUND', message: `Route not found: ${method} ${pathname}` });
    } catch (err) {
      const code = err.code || 'INTERNAL_ERROR';
      const status =
        code === 'NOT_FOUND'
          ? 404
          : code === 'FORBIDDEN_ROLE' || code === 'FORBIDDEN_SAME_ORG'
            ? 403
            : code === 'INVALID_STATE' || code === 'ALREADY_EXISTS' || code === 'HASH_MISMATCH'
              ? 409
              : code === 'INVALID_ARGUMENT' || code === 'READ_ERROR'
                ? 400
                : code === 'FABRIC_UNAVAILABLE'
                  ? 503
                  : 500;
      return sendJson(res, status, { code, message: err.message });
    }
  };
}

function createHttpServer(deps) {
  return http.createServer(createRequestHandler(deps));
}

module.exports = { createHttpServer, createRequestHandler };
