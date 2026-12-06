'use strict';

/** Hub Server-Sent Events: phát cảnh báo thời gian thực tới các trình duyệt đã đăng nhập. */
class SseHub {
  constructor({ heartbeatMs = 15000 } = {}) {
    this.clients = new Set();
    this.seq = 0;
    this.timer = setInterval(() => this.broadcast('heartbeat', { t: Date.now() }, { silentLog: true }), heartbeatMs);
    this.timer.unref();
  }

  add(req, res, user) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(': connected\n\n');
    const client = { res, user };
    this.clients.add(client);
    req.on('close', () => this.clients.delete(client));
    return client;
  }

  broadcast(event, data) {
    this.seq += 1;
    const frame = `id: ${this.seq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of this.clients) {
      try {
        c.res.write(frame);
      } catch {
        this.clients.delete(c);
      }
    }
  }

  size() {
    return this.clients.size;
  }

  close() {
    clearInterval(this.timer);
    for (const c of this.clients) {
      try {
        c.res.end();
      } catch {
        // bỏ qua
      }
    }
    this.clients.clear();
  }
}

module.exports = { SseHub };
