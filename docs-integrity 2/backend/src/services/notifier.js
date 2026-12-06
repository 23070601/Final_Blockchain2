'use strict';
/**
 * Out-of-band alerts. Telegram uses the built-in fetch; email uses nodemailer only if it is installed and SMTP is configured.
 * Failures never break the request path: they are logged and reported through status().
 */
class Notifier {
  constructor(cfg, { log = console, fetchImpl = globalThis.fetch } = {}) {
    this.cfg = cfg;
    this.log = log;
    this.fetch = fetchImpl;
    this.sent = { telegram: 0, email: 0, failed: 0 };
    this._mailer = null;
  }

  enabled() {
    return { telegram: !!(this.cfg.telegram.token && this.cfg.telegram.chatId), email: !!(this.cfg.smtp.host && this.cfg.smtp.to) };
  }

  format(eventName, p) {
    if (eventName === 'IncidentOpened') {
      return {
        subject: `[DocGuard] ${p.severity} incident on ${p.dirId}`,
        text: `Tamper alert\nIncident: ${p.incidentId}\nDirectory: ${p.dirId}\nSeverity: ${p.severity}\nFindings: ${p.findingCount}\nScan: ${p.scanId}\nTime: ${p.txTimestamp}`
      };
    }
    return {
      subject: `[DocGuard] Baseline v${p.version} of ${p.dirId} awaits approval`,
      text: `A new baseline was proposed and needs auditor approval.\nDirectory: ${p.dirId}\nVersion: ${p.version}\nFiles: ${p.fileCount}\nFTH: ${p.ftHash}`
    };
  }

  async notify(eventName, payload) {
    const msg = this.format(eventName, payload);
    const en = this.enabled();
    const jobs = [];
    if (en.telegram) jobs.push(this._telegram(msg).then(() => { this.sent.telegram += 1; }));
    if (en.email) jobs.push(this._email(msg).then(() => { this.sent.email += 1; }));
    const results = await Promise.allSettled(jobs);
    for (const r of results) {
      if (r.status === 'rejected') {
        this.sent.failed += 1;
        this.log.warn?.(`[notify] ${r.reason && r.reason.message}`);
      }
    }
    return { telegram: en.telegram, email: en.email };
  }

  async _telegram(msg) {
    const { token, chatId } = this.cfg.telegram;
    const res = await this.fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: `${msg.subject}\n\n${msg.text}` }), signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) throw new Error(`Telegram responded ${res.status}`);
  }

  async _email(msg) {
    if (!this._mailer) {
      let nodemailer;
      try { nodemailer = require('nodemailer'); } catch { throw new Error('nodemailer is not installed (npm i nodemailer)'); }
      const s = this.cfg.smtp;
      this._mailer = nodemailer.createTransport({ host: s.host, port: s.port, secure: s.port === 465, auth: s.user ? { user: s.user, pass: s.pass } : undefined });
    }
    await this._mailer.sendMail({ from: this.cfg.smtp.from, to: this.cfg.smtp.to, subject: msg.subject, text: msg.text });
  }

  status() {
    return { ...this.enabled(), sent: this.sent };
  }
}

module.exports = { Notifier };
