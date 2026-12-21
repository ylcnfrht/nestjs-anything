import fs from 'node:fs';
import { execSync } from 'node:child_process';
import http from 'node:http';
import { DEFAULT_REDACT, encodeBody, forwardHeaders, forward, readBody, redactHeaders } from './lib.mjs';
import { lockRecording } from './integrity.mjs';
import { keptHeaders } from './compare.mjs';
import { isSse, readEvents } from './sse.mjs';
import { proxyUpgrade } from './ws.mjs';
import { SocketIoRecorder, isSocketIo } from './socketio.mjs';
import { tagCase } from './graphql.mjs';

const NOT_FORWARDED = ['content-length', 'content-encoding', 'transfer-encoding', 'connection', 'keep-alive'];
const responseHeaders = (h) => Object.fromEntries(Object.entries(h).filter(([k]) => !NOT_FORWARDED.includes(k)));
// One event back to the wire format.
export const rawEvent = (e) =>
  `${e.event ? `event: ${e.event}\n` : ''}${e.id != null ? `id: ${e.id}\n` : ''}${e.retry != null ? `retry: ${e.retry}\n` : ''}${e.data.split('\n').map((l) => `data: ${l}`).join('\n')}\n\n`;

// Proxy to the legacy app and append every exchange to a JSONL file.
// - HTTP: one case per request/response.
// - Server-sent events: streamed to the client as they come; the case holds the events (`response.events`).
// - WebSocket: one case per connection (`type: "ws"`) with every message in order, both directions.
// A WebSocket or event stream often carries what other requests cause (a mutation publishes, a subscriber hears it).
// Its case is written when it ends, after those requests; `overlap` says how many cases were written while it was
// open, and `seen` on a message or event how many of them had been sent by then. gate replays them in that order.
// dbDump: a shell command printing the legacy database state (e.g. `sqlite3 app.db .dump`, a psql query as JSON);
// it runs after every write, and gate compares the port's state at the same point.
// Listens on 127.0.0.1 unless host says otherwise: the proxy reaches the legacy app and its data.
export function record({ target, port, out, legacy, redact = DEFAULT_REDACT, dbDump, host = '127.0.0.1' }) {
  const redacted = new Set();
  const stream = fs.createWriteStream(out, { flags: 'a' });
  let count = 0;
  const live = new Set(); // open streams and sockets, closed on stop so their cases are written
  const pending = new Set();
  const track = (p) => (pending.add(p), p.finally(() => pending.delete(p)));
  const requestHeaders = (h) => {
    const { headers, hit } = redactHeaders(h, redact);
    hit.forEach((x) => redacted.add(x));
    return headers;
  };
  const write = (c) => {
    stream.write(JSON.stringify(c) + '\n');
    count++;
  };
  let inFlight = 0; // requests sent to the legacy app whose case is not written yet
  const position = () => count + inFlight;
  const writeLive = (c, opened, items) => {
    const overlap = count - opened;
    for (const m of items) {
      if (overlap <= 0 || !m.seen) delete m.seen;
      else m.seen = Math.min(m.seen, overlap);
    }
    write(tagCase({ ...c, ...(overlap > 0 ? { overlap } : {}) }));
  };
  // socket.io: polling requests and WebSocket frames of one session become one case.
  const sio = new SocketIoRecorder(write);

  const server = http.createServer((req, res) =>
    track(
      (async () => {
        const opened = position();
        inFlight++;
        let settle = () => ((settle = () => {}), inFlight--);
        try {
          const body = await readBody(req);
          // socket.io client packets are saved when they arrive, before any server packet they cause.
          if (isSocketIo(req.url) && req.method === 'POST') sio.http(req, body.toString('utf8'), 0, '', null);
          const up = await forward(target, req.method, req.url, req.headers, body, { stream: true });
          const head = { status: up.status, contentType: up.headers['content-type'] ?? null, headers: keptHeaders(up.headers) };
          const base = { method: req.method, url: req.url, headers: requestHeaders(req.headers), ...encodeBody(body) };
          if (isSse(head.contentType)) {
            res.writeHead(up.status, responseHeaders(up.headers));
            res.flushHeaders();
            const stop = () => up.abort();
            live.add(stop);
            res.on('close', stop);
            // No idle limit while recording: the stream lasts as long as the client keeps it open.
            settle();
            const events = await readEvents(up.res, { idleMs: 2 ** 31 - 1, onEvent: (e) => ((e.seen = position() - opened), res.write(rawEvent(e))) });
            live.delete(stop);
            res.end();
            return writeLive({ ...base, response: { ...head, events } }, opened, events);
          }
          const buf = Buffer.from(await up.res.arrayBuffer());
          res.writeHead(up.status, responseHeaders(up.headers));
          res.end(buf);
          if (isSocketIo(req.url)) return req.method === 'POST' ? undefined : sio.http(req, '', up.status, buf.toString('utf8'), base.headers);
          const db = dbDump && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? execSync(dbDump, { encoding: 'utf8', maxBuffer: 1 << 26 }) : undefined;
          // GraphQL requests are tagged (type "graphql", operation type, root fields, operationName).
          settle();
          write(tagCase({ ...base, response: { ...head, ...encodeBody(buf) }, ...(db === undefined ? {} : { db }) }));
        } catch (err) {
          if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
          res.end(`nestjs-anything record: upstream error: ${err.message}`);
        } finally {
          settle();
        }
      })(),
    ),
  );

  server.on('upgrade', (req, socket, head) => {
    if ((req.headers.upgrade ?? '').toLowerCase() !== 'websocket') return socket.destroy();
    let finish;
    track(new Promise((r) => (finish = r)));
    const kill = () => socket.destroy();
    live.add(kill);
    if (isSocketIo(req.url)) {
      const s = sio.ws(req, requestHeaders(forwardHeaders(req.headers)));
      return proxyUpgrade(target, req, socket, head, { onMessage: s.onMessage, onEnd: () => (live.delete(kill), s.onEnd(), finish()) });
    }
    const messages = [];
    const opened = position();
    proxyUpgrade(target, req, socket, head, {
      onMessage: (_, m) => messages.push({ ...m, seen: position() - opened }),
      onEnd: ({ status, headers, body, closed }) => {
        live.delete(kill);
        writeLive({
          type: 'ws',
          method: 'GET',
          url: req.url,
          headers: requestHeaders(forwardHeaders(req.headers)),
          response: { status, headers: keptHeaders(headers ?? {}), ...(status === 101 ? {} : { body }) },
          messages,
          ...(closed ? { close: closed } : {}),
        }, opened, messages);
        finish();
      },
    });
  });

  // Stop accepting, close open streams and sockets, flush the file, then lock what was recorded.
  const stop = async () => {
    server.close();
    for (const k of live) k();
    let timer;
    await Promise.race([Promise.allSettled([...pending]), new Promise((r) => (timer = setTimeout(r, 2000)))]);
    clearTimeout(timer);
    sio.flush(); // polling sessions that never upgraded or closed
    server.closeAllConnections?.();
    return new Promise((resolve) =>
      stream.end(() => resolve({ ...(fs.existsSync(out) ? lockRecording(out, { target, legacy }) : { ok: true, lock: null }), redacted: [...redacted] })),
    );
  };
  return new Promise((resolve) => server.listen(port, host, () => resolve({ server, count: () => count, stop })));
}
