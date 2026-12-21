import { connect } from './ws.mjs';
import { allDiffs, tryParse } from './compare.mjs';

// socket.io (v3/v4, engine.io protocol 4) on top of polling and WebSocket, reduced to what an app does:
// connect to a namespace, emit events, answer acks. Session ids, pings and the polling-to-WebSocket upgrade are
// transport details: they are not recorded and not compared.
export const isSocketIo = (url) => /[?&]EIO=4(&|$)/.test(url ?? '');
const TRANSPORT_PARAMS = new Set(['EIO', 'transport', 'sid', 't', 'j', 'b64']);
const TYPES = ['connect', 'disconnect', 'event', 'ack', 'connect_error', 'binary_event', 'binary_ack'];

// The app's own query (auth tokens, room names) without the transport's.
export function appUrl(url) {
  const u = new URL(url, 'http://x');
  for (const k of TRANSPORT_PARAMS) u.searchParams.delete(k);
  return u.pathname + (u.searchParams.size ? `?${u.searchParams}` : '');
}
const sidOf = (url) => new URL(url, 'http://x').searchParams.get('sid');

// "42/chat,7["say",{"text":"hi"}]" -> { type: 'event', nsp: '/chat', id: 7, data: ['say', { text: 'hi' }] }
export function decodePacket(str) {
  let i = 0;
  const type = TYPES[Number(str[i++])];
  if (!type) return null;
  if (type.startsWith('binary')) {
    while (str[i] !== '-' && i < str.length) i++;
    i++;
  }
  let nsp = '/';
  if (str[i] === '/') {
    const end = str.indexOf(',', i);
    nsp = end < 0 ? str.slice(i) : str.slice(i, end);
    i = end < 0 ? str.length : end + 1;
  }
  let id = '';
  while (/\d/.test(str[i] ?? '')) id += str[i++];
  const rest = str.slice(i);
  const p = { type, nsp };
  if (id) p.id = Number(id);
  if (rest) p.data = rest; // kept as text: compared with the order-preserving parser
  return p;
}

export function encodePacket(p) {
  return `${TYPES.indexOf(p.type)}${p.nsp && p.nsp !== '/' ? `${p.nsp},` : ''}${p.id ?? ''}${p.data ?? ''}`;
}

// engine.io payloads: polling bodies hold several packets separated by \x1e; a WebSocket frame holds one.
export function eioPackets(text) {
  return text.split('\x1e').filter(Boolean).map((s) => ({ type: Number(s[0]), data: s.slice(1) }));
}

// Collects socket.io sessions from the recording proxy, whichever transport the client used.
export class SocketIoRecorder {
  constructor(write) {
    this.write = write;
    this.sessions = new Map(); // sid -> session
  }
  session(sid, url, headers) {
    if (!this.sessions.has(sid)) this.sessions.set(sid, { type: 'socketio', method: 'GET', url: appUrl(url), headers, response: { status: 101, headers: {} }, packets: [] });
    return this.sessions.get(sid);
  }
  add(s, dir, eioText) {
    if (!s) return;
    for (const e of eioPackets(eioText)) {
      if (e.type === 1) s.closed = true; // engine.io close
      if (e.type !== 4) continue; // only messages: open, ping, pong, upgrade and noop are transport
      const p = decodePacket(e.data);
      if (!p) continue;
      if (p.type.startsWith('binary')) s.binary = true;
      s.packets.push({ dir, ...p });
    }
  }
  // A polling request: the handshake (no sid yet) opens the session; later GETs carry server packets, POSTs client packets.
  http(req, reqBody, status, resBody, headers) {
    let sid = sidOf(req.url);
    if (!sid && req.method === 'GET' && status === 200) {
      const open = eioPackets(resBody).find((e) => e.type === 0);
      sid = open && tryParse(open.data).ok ? JSON.parse(open.data).sid : null;
      if (sid) this.session(sid, req.url, headers);
      return;
    }
    const s = sid && this.sessions.get(sid);
    if (req.method === 'POST') this.add(s, 'out', reqBody);
    else if (status === 200) this.add(s, 'in', resBody);
    else if (s) s.error = status;
  }
  // A WebSocket: an upgrade of a polling session (sid in the URL) or a direct WebSocket session.
  ws(req, headers) {
    const sid = sidOf(req.url) ?? `ws-${Math.random().toString(36).slice(2)}`;
    const s = this.session(sid, req.url, headers);
    return {
      onMessage: (dir, m) => m.text != null && this.add(s, dir, m.text),
      onEnd: () => this.end(sid),
    };
  }
  end(sid) {
    const s = this.sessions.get(sid);
    if (!s) return;
    this.sessions.delete(sid);
    if (s.packets.length) this.write(s);
  }
  flush() {
    for (const sid of [...this.sessions.keys()]) this.end(sid);
  }
}

// Server packets that carry the transport's random ids: the connect answer's sid.
const normalize = (p) => {
  if (p.type !== 'connect' || !p.data) return p;
  const j = tryParse(p.data);
  if (!j.ok) return p;
  const v = JSON.parse(p.data);
  delete v.sid;
  return { ...p, data: JSON.stringify(v) };
};

// Connect to the port over WebSocket (no polling needed), replay the client packets in order and compare
// every server packet: type, namespace, ack id and the event name and arguments with the strict rules.
export async function replaySocketIo(target, c, { headers, skip, bindings }) {
  const u = new URL(bindings.substUrl(c.url), 'http://x');
  u.searchParams.set('EIO', '4');
  u.searchParams.set('transport', 'websocket');
  const conn = await connect(target, u.pathname + u.search, headers);
  if (conn.refused) return { kind: 'socketio', class: 'handshake', at: 'socket.io handshake', expected: 101, got: conn.status };
  const got = [];
  let read = 0;
  const pump = () => {
    for (; read < conn.messages.length; read++) {
      const text = conn.messages[read].text ?? '';
      for (const e of eioPackets(text)) {
        if (e.type === 2) conn.send({ text: '3' + e.data }); // answer pings
        if (e.type === 4) {
          const p = decodePacket(e.data);
          if (p) got.push(p);
        }
      }
    }
  };
  const waitMs = Number(process.env.NESTJS_ANYTHING_STREAM_WAIT_MS) || 2000;
  const waitIn = async (n) => {
    for (const until = Date.now() + waitMs; got.length < n && !conn.closed && Date.now() < until; ) {
      await conn.waitFor(conn.messages.length + 1, until - Date.now());
      pump();
    }
  };
  try {
    await conn.waitFor(1, waitMs); // engine.io open
    pump();
    const expected = c.packets.filter((p) => p.dir === 'in');
    let seen = 0;
    for (const p of c.packets) {
      if (p.dir === 'in') {
        seen++;
        continue;
      }
      await waitIn(seen);
      if (conn.closed) break;
      const { dir, ...packet } = p;
      conn.send({ text: '4' + encodePacket(packet.data ? { ...packet, data: bindings.substBody(packet.data) } : packet) });
    }
    await waitIn(expected.length);
    await new Promise((r) => setTimeout(r, Number(process.env.NESTJS_ANYTHING_STREAM_GRACE_MS) || 100));
    pump();
    for (let i = 0; i < Math.max(expected.length, got.length); i++) {
      const e = expected[i] && normalize(expected[i]);
      const g = got[i] && normalize(got[i]);
      const show = (p) => (p ? `${p.type}${p.nsp !== '/' ? ` ${p.nsp}` : ''}${p.id != null ? ` #${p.id}` : ''} ${p.data ?? ''}`.trim() : undefined);
      if (!g) return { kind: 'socketio', class: 'missing-message', at: `sio[${i}]`, expected: show(e), got: conn.closed ? `closed (${conn.closed.code})` : 'nothing' };
      if (!e) return { kind: 'socketio', class: 'extra-message', at: `sio[${i}]`, expected: undefined, got: show(g) };
      for (const f of ['type', 'nsp', 'id']) if (e[f] !== g[f]) return { kind: 'socketio', class: `packet-${f}`, at: `sio[${i}].${f}`, expected: e[f], got: g[f] };
      bindings.learn(e.data, g.data);
      const [ej, gj] = [tryParse(e.data ?? ''), tryParse(g.data ?? '')];
      if (ej.ok && gj.ok) {
        const d = allDiffs(ej.value, gj.value, `sio[${i}]`).find((d) => !skip(d));
        if (d) return { kind: 'socketio', ...d };
      } else if ((e.data ?? '') !== (g.data ?? '')) return { kind: 'socketio', class: 'text', at: `sio[${i}]`, expected: e.data, got: g.data };
    }
    return null;
  } finally {
    conn.close?.();
  }
}
