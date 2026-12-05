'use strict';
/**
 * Bộ lập lịch node-cron động cho các thư mục đang giám sát (TC-12).
 * Tự động thêm/sửa/dừng job khi cấu hình thư mục hoặc baseline hiệu lực thay đổi.
 */

const cron = require('node-cron');

class CronScheduler {
  constructor({ service, cronImpl = cron, timezone = undefined, logger = console }) {
    this.service = service;
    this.cron = cronImpl;
    this.timezone = timezone;
    this.logger = logger;
    this.jobs = new Map(); // dirId -> { scanCron, task, lastRunAt, lastVerdict }
  }

  reconcile(directories = []) {
    const activeIds = new Set();

    for (const dir of directories) {
      const shouldRun = Boolean(dir && dir.enabled && dir.activeBaselineVersion !== null && dir.activeBaselineVersion !== undefined);
      if (!shouldRun) {
        this._stopJob(dir.dirId);
        continue;
      }

      if (!this.cron.validate(dir.scanCron)) {
        this.logger.warn?.(`[cron] Biểu thức cron không hợp lệ cho ${dir.dirId}: '${dir.scanCron}'`);
        this._stopJob(dir.dirId);
        continue;
      }

      activeIds.add(dir.dirId);
      const existing = this.jobs.get(dir.dirId);
      if (existing && existing.scanCron === dir.scanCron) {
        continue;
      }

      this._stopJob(dir.dirId);
      const opts = this.timezone ? { scheduled: true, timezone: this.timezone } : { scheduled: true };
      const task = this.cron.schedule(
        dir.scanCron,
        async () => {
          const entry = this.jobs.get(dir.dirId);
          if (entry) entry.lastRunAt = new Date().toISOString();
          try {
            const res = await this.service.runScan(dir.dirId, 'cron');
            if (entry) entry.lastVerdict = res.verdict || res.status;
          } catch (err) {
            this.logger.error?.(`[cron:${dir.dirId}] Lỗi khi quét theo lịch: ${err.message}`);
            if (entry) entry.lastVerdict = 'ERROR';
          }
        },
        opts
      );

      this.jobs.set(dir.dirId, {
        dirId: dir.dirId,
        name: dir.name,
        scanCron: dir.scanCron,
        task,
        lastRunAt: null,
        lastVerdict: null
      });
      this.logger.info?.(`[cron] Đã lên lịch ${dir.dirId} (${dir.scanCron})`);
    }

    for (const dirId of [...this.jobs.keys()]) {
      if (!activeIds.has(dirId)) {
        this._stopJob(dirId);
      }
    }
  }

  _stopJob(dirId) {
    const job = this.jobs.get(dirId);
    if (!job) return;
    try {
      job.task.stop();
      if (typeof job.task.destroy === 'function') job.task.destroy();
    } catch {
      // ignore
    }
    this.jobs.delete(dirId);
  }

  listJobs() {
    return [...this.jobs.values()].map(({ dirId, name, scanCron, lastRunAt, lastVerdict }) => ({
      dirId,
      name,
      scanCron,
      lastRunAt,
      lastVerdict
    }));
  }

  stopAll() {
    for (const dirId of [...this.jobs.keys()]) {
      this._stopJob(dirId);
    }
  }
}

module.exports = { CronScheduler };

