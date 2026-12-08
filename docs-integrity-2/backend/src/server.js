'use strict';
const http = require('http');
const { createApp } = require('./app');
const { SseHub } = require('./lib/sse');
const { Projector } = require('./services/projector');
const { Notifier } = require('./services/notifier');
const { Jobs } = require('./services/jobs');

/** Wire every service together. Used by production start-up, the mock stack and the tests. */
function buildServer({ cfg, db, ledger, daemon, log = console, notifier = null, fetchImpl }) {
  const hub = new SseHub({ heartbeatMs: cfg.sseHeartbeatMs || 15000 });
  const note = notifier || new Notifier(cfg, { log, fetchImpl });
  const projector = new Projector({ db, ledger, hub, notifier: note, log });
  const jobs = new Jobs({ hub });
  const { handler } = createApp({ cfg, db, ledger, daemon, hub, projector, notifier: note, jobs, log });
  const server = http.createServer(handler);

  return {
    server, hub, projector, jobs, notifier: note,
    listen: (port = cfg.port, host = cfg.host) => new Promise((resolve) => server.listen(port, host, () => resolve(server.address()))),
    async close() {
      projector.stop();
      hub.close();
      await new Promise((r) => { server.close(r); server.closeAllConnections?.(); });
    }
  };
}

module.exports = { buildServer };
