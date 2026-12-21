// ported from: gqlgen transport.Websocket (websocket.go, websocket_graphql_transport_ws.go, websocket_graphqlws.go)
// Subscriptions over WebSocket in both protocols the legacy server speaks. They differ in message names only:
//   graphql-transport-ws: subscribe / next / complete, ping and pong
//   graphql-ws (older):   start / data / stop, a "ka" after the ack and every 10 seconds
// The graphql-ws package is not used: it serves the first protocol only, and the legacy server sends "complete" after
// an "error", which that package never does.
import type { WebSocket } from 'ws';
import { type Engine, type Params, goJson, numbersAsText, refused } from './engine';

const PROTOCOL_ERROR = 1002;
const KEEP_ALIVE_MS = 10_000;
const NAMES = {
  'graphql-transport-ws': { start: 'subscribe', stop: 'complete', data: 'next' },
  'graphql-ws': { start: 'start', stop: 'stop', data: 'data' },
};
export const PROTOCOLS = Object.keys(NAMES);

export function serveSocket(ws: WebSocket, engine: Engine) {
  const names = NAMES[(ws.protocol || 'graphql-ws') as keyof typeof NAMES];
  const older = names.start === 'start';
  const active = new Map<string, AbortController>();
  let ready = false;
  let keepAlive: NodeJS.Timeout | undefined;

  const send = (type: string, id?: string, payload?: unknown) => ws.readyState === ws.OPEN && ws.send(goJson({ payload, id: id || undefined, type }));
  const refuse = (message: string, reason: string) => {
    if (older) send('connection_error', undefined, { message });
    ws.close(PROTOCOL_ERROR, reason);
  };

  async function start(id: string, params: Params) {
    const op = Array.isArray(params) ? { errors: [{ message: 'invalid json' }] } : engine.prepare(params);
    if ('errors' in op) {
      send('error', id, op.errors);
      return send('complete', id);
    }
    const stop = new AbortController();
    active.set(id, stop);
    try {
      for await (const answer of engine.run(params, op, stop.signal)) if (!stop.signal.aborted) send(names.data, id, answer);
    } catch (err) {
      send(names.data, id, refused([{ message: (err as Error).message }]));
    }
    send('complete', id);
    active.delete(id);
  }

  ws.on('message', (raw) => {
    let m: { type?: string; id?: string; payload?: Params };
    try {
      m = JSON.parse(String(raw), numbersAsText);
    } catch {
      return refuse('invalid json', 'decoding error');
    }
    if (!ready) {
      if (m.type !== 'connection_init') return refuse(`unexpected message ${m.type}`, 'unexpected message');
      ready = true;
      send('connection_ack');
      if (!older) return;
      send('ka');
      keepAlive = setInterval(() => send('ka'), KEEP_ALIVE_MS);
    } else if (m.type === names.start) void start(m.id ?? '', m.payload ?? {});
    else if (m.type === names.stop) active.get(m.id ?? '')?.abort();
    else if (m.type === 'ping') send('pong', undefined, m.payload);
    else if (m.type === 'connection_terminate') ws.close(1000, 'terminated');
    else if (m.type !== 'pong') refuse(`unexpected message ${m.type}`, 'unexpected message');
  });
  ws.on('close', () => {
    clearInterval(keepAlive);
    for (const stop of active.values()) stop.abort();
  });
  ws.on('error', () => {});
}
