'use strict';
const crypto = require('crypto');

/** Minimal in-memory registry for long-running work (baseline capture, manual scans). */
class Jobs {
  constructor({ hub, max = 200 } = {}) {
    this.hub = hub;
    this.max = max;
    this.items = new Map();
  }

  start(kind, meta, work) {
    const job = { jobId: 'JOB-' + crypto.randomBytes(4).toString('hex'), kind, meta, status: 'RUNNING', step: 'starting', startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null };
    this.items.set(job.jobId, job);
    if (this.items.size > this.max) this.items.delete(this.items.keys().next().value);
    const setStep = (s) => { job.step = s; this.hub && this.hub.broadcast('job.progress', { jobId: job.jobId, kind, step: s, ...meta }); };
    Promise.resolve()
      .then(() => work(setStep))
      .then((result) => { job.status = 'DONE'; job.result = result; })
      .catch((err) => { job.status = 'FAILED'; job.error = { code: err.code || 'ERROR', message: err.message, status: err.status || 500 }; })
      .finally(() => {
        job.finishedAt = new Date().toISOString();
        this.hub && this.hub.broadcast(job.status === 'DONE' ? 'job.done' : 'job.failed', { jobId: job.jobId, kind, ...meta, error: job.error });
      });
    return job;
  }

  get(id) {
    return this.items.get(id) || null;
  }
}

module.exports = { Jobs };
