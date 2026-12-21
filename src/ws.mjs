import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';

// Just enough RFC 6455 to record, replay and proxy WebSocket traffic without dependencies.
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const acceptKey = (key) => crypto.createHash('sha1').update(key + GUID).digest('base64');
export const OP = { cont: 0, text: 1, binary: 2, close: 8, ping: 9, pong: 10 };

export function encodeFrame(opcode, payload = Buffer.alloc(0), { mask = false, fin = true } = {}) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const len = data.length;
  const head = [((fin ? 0x80 : 0) | opcode)];
  if (len < 126) head.push((mask ? 0x80 : 0) | len);
  else if (len < 65536) head.push((mask ? 0x80 : 0) | 126, len >> 8, len & 255);
  else {
    head.push((mask ? 0x80 : 0) | 127);
    const b = Buffer.alloc(8);
    b.writeBigUInt64BE(BigInt(len));
    head.push(...b);
  }
  if (!mask) return Buffer.concat([Buffer.from(head), data]);
  const key = crypto.randomBytes(4);
  const out = Buffer.from(data);
  for (let i = 0; i < out.length; i++) out[i] ^= key[i & 3];
  return Buffer.concat([Buffer.from(head), key, out]);
}

// Feed raw bytes, get whole messages back (fragments joined, masks removed, control frames reported).
export class FrameReader {
  constructor(onMessage) {
    this.buf = Buffer.alloc(0);
    this.parts = [];
    this.partOp = 0;
    this.onMessage = onMessage;
  }
  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      if (this.buf.length < 2) return;
      const fin = (this.buf[0] & 0x80) !== 0;
      const opcode = this.buf[0] & 0x0f;
      const masked = (this.buf[1] & 0x80) !== 0;
      let len = this.buf[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = Number(this.buf.readBigUInt64BE(2));
        off = 10;
      }
      const maskAt = off;
      if (masked) off += 4;
      if (this.buf.length < off + len) return;
      const payload = Buffer.from(this.buf.subarray(off, off + len));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= this.buf[maskAt + (i & 3)];
      this.buf = this.buf.subarray(off + len);
      if (opcode >= 8) this.onMessage({ opcode, payload });
      else {
        if (opcode !== OP.cont) this.partOp = opcode;
        this.parts.push(payload);
        if (fin) {
          this.onMessage({ opcode: this.partOp, payload: Buffer.concat(this.parts) });
          this.parts = [];
        }
      }
    }
  }
}

// A message as the recording stores it: text as text, anything else as base64.
export const asMessage = (opcode, payload) => (opcode === OP.text ? { text: payload.toString('utf8') } : { base64: payload.toString('base64') });
export const closeInfo = (payload) => (payload.length >= 2 ? { code: payload.readUInt16BE(0), reason: payload.subarray(2).toString('utf8') } : { code: 1005, reason: '' });

// Server side of the handshake (for tests and the selftest's tiny apps).
export function acceptUpgrade(req, socket, extraHeaders = {}) {
  const lines = ['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${acceptKey(req.headers['sec-websocket-key'])}`];
  for (const [k, v] of Object.entries(extraHeaders)) lines.push(`${k}: ${v}`);
  socket.write(lines.join('\r\n') + '\r\n\r\n');
  return {
    send: (data) => socket.write(encodeFrame(typeof data === 'string' ? OP.text : OP.binary, data)),
    close: (code = 1000) => {
      const b = Buffer.alloc(2);
      b.writeUInt16BE(code);
      socket.end(encodeFrame(OP.close, b));
    },
  };
}

const HOP = new Set(['host', 'connection', 'upgrade', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'content-length']);

// Client: resolves to { status, headers, messages (received), send, close, closed } or the refusal's status.
// Extensions (permessage-deflate) are never offered, so frames stay readable.
export function connect(base, url, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url, base);
    const key = crypto.randomBytes(16).toString('base64');
    const h = { ...Object.fromEntries(Object.entries(headers).filter(([k]) => !HOP.has(k.toLowerCase()))), Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': key, 'Sec-WebSocket-Version': '13' };
    const req = (u.protocol === 'https:' || u.protocol === 'wss:' ? https : http).request({ host: u.hostname, port: u.port, path: u.pathname + u.search, headers: h });
    const timer = setTimeout(() => req.destroy(new Error('WebSocket handshake timed out')), Number(process.env.NESTJS_ANYTHING_TIMEOUT_MS) || 30_000);
    req.on('error', (e) => (clearTimeout(timer), reject(e)));
    req.on('response', async (res) => {
      clearTimeout(timer);
      const chunks = [];
      for await (const c of res) chunks.push(c);
      resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8'), messages: [], refused: true });
    });
    req.on('upgrade', (res, socket, head) => {
      clearTimeout(timer);
      const conn = { status: res.statusCode, headers: res.headers, messages: [], closed: null, waiters: [] };
      const reader = new FrameReader(({ opcode, payload }) => {
        if (opcode === OP.ping) return socket.write(encodeFrame(OP.pong, payload, { mask: true }));
        if (opcode === OP.pong) return;
        if (opcode === OP.close) {
          conn.closed = { by: 'server', ...closeInfo(payload) };
          socket.end(encodeFrame(OP.close, payload.subarray(0, 2), { mask: true }));
        } else {
          conn.messages.push(asMessage(opcode, payload));
          conn.onMessage?.(conn.messages.at(-1));
        }
        conn.waiters.splice(0).forEach((w) => w());
      });
      socket.on('data', (d) => reader.push(d));
      socket.on('close', () => {
        conn.closed ??= { by: 'server', code: 1006, reason: '' };
        conn.waiters.splice(0).forEach((w) => w());
      });
      socket.on('error', () => {});
      if (head?.length) reader.push(head);
      conn.send = (m) => socket.write(m.text != null ? encodeFrame(OP.text, m.text, { mask: true }) : encodeFrame(OP.binary, Buffer.from(m.base64, 'base64'), { mask: true }));
      conn.close = (code = 1000) => {
        const b = Buffer.alloc(2);
        b.writeUInt16BE(code);
        if (!socket.destroyed) socket.end(encodeFrame(OP.close, b, { mask: true }));
        setTimeout(() => socket.destroy(), 200).unref();
      };
      // Resolves when `n` messages (that `counts` accepts) arrived, the server closed, or `ms` passed.
      conn.waitFor = (n, ms, counts = () => true) =>
        new Promise((done) => {
          const t = setTimeout(done, ms);
          const check = () => (conn.messages.filter(counts).length >= n || conn.closed ? (clearTimeout(t), done()) : conn.waiters.push(check));
          check();
        });
      resolve(conn);
    });
    req.end();
  });
}

// Proxy one upgrade to `base`, calling onMessage(dir, message) for each data message and onEnd(summary) once.
export function proxyUpgrade(base, req, socket, head, { onMessage = () => {}, onEnd = () => {} } = {}) {
  const u = new URL(req.url, base);
  const headers = { ...req.headers, host: u.host };
  delete headers['sec-websocket-extensions']; // keep frames uncompressed so they can be read
  const upReq = http.request({ host: u.hostname, port: u.port, path: req.url, method: req.method, headers });
  const started = Date.now();
  let closed = null;
  let ended = false;
  const end = (status, resHeaders, body) => {
    if (ended) return;
    ended = true;
    onEnd({ status, headers: resHeaders, body, closed });
  };
  upReq.on('error', (e) => {
    socket.end(`HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain\r\n\r\nnestjs-anything: upstream error: ${e.message}`);
    end(502, {}, e.message);
  });
  upReq.on('response', async (res) => {
    const chunks = [];
    for await (const c of res) chunks.push(c);
    const body = Buffer.concat(chunks);
    socket.end(`HTTP/1.1 ${res.statusCode} ${res.statusMessage}\r\n${Object.entries(res.headers).filter(([k]) => k !== 'transfer-encoding').map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\ncontent-length: ${body.length}\r\n\r\n${body}`);
    end(res.statusCode, res.headers, body.toString('utf8'));
  });
  upReq.on('upgrade', (res, up, upHead) => {
    const raw = [`HTTP/1.1 ${res.statusCode} ${res.statusMessage}`, ...Object.entries(res.headers).flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => `${k}: ${x}`))];
    socket.write(raw.join('\r\n') + '\r\n\r\n');
    const t = () => Date.now() - started;
    const watch = (dir) =>
      new FrameReader(({ opcode, payload }) => {
        if (opcode === OP.close) closed ??= { by: dir === 'out' ? 'client' : 'server', ...closeInfo(payload) };
        else if (opcode === OP.text || opcode === OP.binary) onMessage(dir, { dir, t: t(), ...asMessage(opcode, payload) });
      });
    const fromClient = watch('out');
    const fromServer = watch('in');
    socket.on('data', (d) => (fromClient.push(d), up.write(d)));
    up.on('data', (d) => (fromServer.push(d), socket.write(d)));
    if (head?.length) (fromClient.push(head), up.write(head));
    if (upHead?.length) (fromServer.push(upHead), socket.write(upHead));
    const finish = () => {
      socket.destroy();
      up.destroy();
      end(res.statusCode, res.headers, '');
    };
    socket.on('close', finish);
    up.on('close', finish);
    socket.on('error', finish);
    up.on('error', finish);
  });
  upReq.end();
}
