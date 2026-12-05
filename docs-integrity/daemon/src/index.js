'use strict';
/**
 * Entry point của Daemon Crypto Worker (W3.1).
 * Hỗ trợ chế độ daemon nền (node-cron + event listener + HTTP control API) và các lệnh CLI:
 * - node src/index.js                         (chạy daemon)
 * - node src/index.js scan-once <DIR-0001>    (quét 1 lần và ghi lên Fabric)
 * - node src/index.js capture-baseline <DIR-0001> [chunkSize]
 * - node src/index.js sync                    (đồng bộ lại các scan đang chờ)
 */

const { loadConfig } = require('./config');
const { DaemonStore } = require('./store');
const { DocsFabricClient } = require('./fabric-client');
const { ScannerService } = require('./scanner-service');
const { CronScheduler } = require('./scheduler');
const { createHttpServer } = require('./http-server');

async function main() {
  const config = loadConfig();
  const store = new DaemonStore(config.stateDir);
  const fabric = new DocsFabricClient(config);

  let scheduler = null;
  const service = new ScannerService({
    config,
    fabric,
    store,
    onDirectoriesUpdated: (dirs) => {
      if (scheduler) scheduler.reconcile(dirs);
    }
  });

  const args = process.argv.slice(2);
  const cmd = args[0] || 'daemon';

  if (cmd === 'scan-once') {
    const dirId = args[1];
    if (!dirId) {
      console.error('Cách dùng: node src/index.js scan-once <DIR-XXXX>');
      process.exit(1);
    }
    try {
      const res = await service.runScan(dirId, 'cli');
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.status === 'ERROR' || res.status === 'NOT_FOUND' ? 1 : 0);
    } finally {
      fabric.close();
    }
  }

  if (cmd === 'capture-baseline') {
    const dirId = args[1];
    const chunkSize = args[2] ? Number(args[2]) : undefined;
    if (!dirId) {
      console.error('Cách dùng: node src/index.js capture-baseline <DIR-XXXX> [chunkSize]');
      process.exit(1);
    }
    try {
      const res = await service.captureAndProposeBaseline(dirId, { chunkSize });
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    } finally {
      fabric.close();
    }
  }

  if (cmd === 'sync') {
    try {
      const dirs = await service.syncDirectories();
      const pending = await service.syncPendingScans();
      console.log(JSON.stringify({ dirs, pending }, null, 2));
      process.exit(0);
    } finally {
      fabric.close();
    }
  }

  // Chế độ daemon mặc định
  scheduler = new CronScheduler({
    service,
    timezone: config.cronTimezone
  });

  await service.syncDirectories();
  await service.syncPendingScans();
  await service.startEventListener();

  const timer = setInterval(async () => {
    await service.syncDirectories();
    if (store.getPendingSync().length > 0) {
      await service.syncPendingScans();
    }
  }, config.syncIntervalMs);
  timer.unref();

  let httpServer = null;
  if (config.httpPort > 0) {
    httpServer = createHttpServer({ service, scheduler, store, fabric });
    await new Promise((resolve) => httpServer.listen(config.httpPort, config.httpHost, resolve));
    console.log(`[daemon] HTTP API lắng nghe tại http://${config.httpHost}:${config.httpPort}`);
  }

  console.log(
    `[daemon] Khởi động thành công (${scheduler.listJobs().length} job cron đang chạy, channel=${config.channelName})`
  );

  const shutdown = () => {
    console.log('[daemon] Đang dừng...');
    clearInterval(timer);
    scheduler.stopAll();
    service.stopEventListener();
    if (httpServer) httpServer.close();
    fabric.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[daemon] Lỗi nghiêm trọng:', err);
    process.exit(1);
  });
}

module.exports = { main };

