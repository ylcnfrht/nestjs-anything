// GraphQL over WebSocket, both protocols in use: graphql-transport-ws (the graphql-ws library: subscribe / next)
// and the older graphql-ws (subscriptions-transport-ws: start / data). One recorded connection can hold several
// operations; each is compared on its own, since the server may interleave them in any order.
import { describeOperation, graphqlTraps } from './graphql.mjs';

const START = new Set(['subscribe', 'start']);
// Keep-alives depend on the clock, not on the app.
const KEEPALIVE = new Set(['ping', 'pong', 'ka']);

export function frameOf(m) {
  try {
    const f = JSON.parse(m.text);
    return f && typeof f === 'object' && typeof f.type === 'string' ? f : null;
  } catch {
    return null;
  }
}
export const isKeepAlive = (m) => KEEPALIVE.has(frameOf(m)?.type);

// The operations a client started on the connection: [{ id, query, variables, operationName, op, fields }]
export function socketOperations(c) {
  const out = [];
  for (const m of c.messages ?? []) {
    const f = m.dir === 'out' ? frameOf(m) : null;
    if (!f || !START.has(f.type) || typeof f.payload?.query !== 'string') continue;
    const d = describeOperation(f.payload.query, f.payload.operationName);
    out.push({ id: String(f.id), ...f.payload, op: d?.op ?? null, fields: d?.fields ?? [] });
  }
  return out;
}

// The GraphQL tag of a WebSocket case, null for other sockets. `ops` names every root field by operation type,
// because one connection can carry queries and mutations next to its subscriptions.
export function describeSocket(c) {
  const opened = (c.messages ?? []).some((m) => m.dir === 'out' && frameOf(m)?.type === 'connection_init');
  const ops = socketOperations(c);
  if (!opened && !ops.length) return null;
  const main = ops.find((o) => o.op === 'subscription') ?? ops.find((o) => o.op);
  return {
    op: main?.op ?? null,
    fields: [...new Set(ops.filter((o) => o.op === main?.op).flatMap((o) => o.fields))],
    operationName: main?.operationName ?? null,
    ops: [...new Set(ops.flatMap((o) => (o.op ? o.fields.map((f) => `${o.op.toUpperCase()} ${f}`) : [])))],
    ...(ops.some((o) => !o.op) ? { invalid: true } : {}),
  };
}

// Server messages of the recording next to the port's, operation by operation: [{ at, e, g }]. A missing side is undefined.
export function pairMessages(c, expected, got) {
  const ops = new Map(socketOperations(c).map((o) => [o.id, o.fields.join('+') || 'operation']));
  const group = (list) => {
    const by = new Map();
    for (const m of list) {
      const id = frameOf(m)?.id;
      const key = id == null ? '' : String(id);
      by.set(key, [...(by.get(key) ?? []), m]);
    }
    return by;
  };
  const [e, g] = [group(expected), group(got)];
  // Two operations on the same field keep apart: messageAdded[0], messageAdded#2[0].
  const names = new Map();
  const used = new Map();
  for (const id of new Set([...ops.keys(), ...e.keys(), ...g.keys()])) {
    const base = id === '' ? 'connection' : ops.get(id) ?? 'operation';
    used.set(base, (used.get(base) ?? 0) + 1);
    names.set(id, used.get(base) > 1 ? `${base}#${used.get(base)}` : base);
  }
  return [...names].flatMap(([id, name]) => {
    const [a, b] = [e.get(id) ?? [], g.get(id) ?? []];
    return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({ at: `${name}[${i}]`, e: a[i], g: b[i] }));
  });
}

// "messageAdded[1].payload.data.messageAdded.text" as a path in a GraphQL answer ("$.data.messageAdded.text"), so a
// difference in an event is named like one in an HTTP answer. An "error" message's payload is the errors list.
export function answerPath(at, message) {
  const m = /^[^.[]+\[\d+\]\.payload(.*)$/.exec(at);
  return m ? (frameOf(message)?.type === 'error' ? `$.errors${m[1]}` : `$${m[1]}`) : at;
}

// The answers one operation type got for a root field: [{ data, errors }], from a WebSocket or an event stream.
export function streamedAnswers(c, field) {
  if (c.type === 'ws') {
    const ids = new Set(socketOperations(c).filter((o) => o.fields.includes(field)).map((o) => o.id));
    return (c.messages ?? []).filter((m) => m.dir === 'in').map(frameOf).filter((f) => f && ids.has(String(f.id)) && ['next', 'data'].includes(f.type)).map((f) => f.payload);
  }
  return (c.response?.events ?? []).flatMap((e) => {
    try {
      return [JSON.parse(e.data)];
    } catch {
      return [];
    }
  });
}

// Trap connections for the subscriptions of a recorded socket: the same handshake and connection_init, then a document
// or variables the schema refuses. Nothing is subscribed, so no event has to happen.
export function subscriptionTraps(c, { schema = null } = {}) {
  const init = (c.messages ?? []).find((m) => m.dir === 'out' && frameOf(m)?.type === 'connection_init');
  const out = [];
  for (const m of c.messages ?? []) {
    const f = m.dir === 'out' ? frameOf(m) : null;
    if (!f || !START.has(f.type)) continue;
    const asPost = { method: 'POST', url: c.url, headers: {}, body: JSON.stringify(f.payload ?? {}) };
    for (const t of graphqlTraps(asPost, { schema })) {
      if (t.method !== 'POST') continue;
      const { overlap: _o, close: _c, response: _r, line: _l, ...rest } = c;
      out.push({ ...rest, graphql: c.graphql ?? describeSocket(c), messages: [...(init ? [{ dir: 'out', text: init.text }] : []), { dir: 'out', text: JSON.stringify({ ...f, payload: JSON.parse(t.body) }) }] });
    }
  }
  return out;
}
