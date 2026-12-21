import { allDiffs, graphqlClass, headerDiffs, keptHeaders, tryParse } from './compare.mjs';
import { graphqlOf } from './graphql.mjs';
import { decodeBody, forward } from './lib.mjs';
import { readEvents } from './sse.mjs';
import { answerPath, frameOf, isKeepAlive, pairMessages } from './subscriptions.mjs';
import { connect } from './ws.mjs';

// How long to wait for a message or event the recording says comes next.
const waitMs = () => Number(process.env.NESTJS_ANYTHING_STREAM_WAIT_MS) || 2000;
const mediaType = (ct) => (ct ?? '').split(';')[0].trim().toLowerCase();

// Text that is usually JSON: compared like a body (key order, numbers, null vs missing), else as text.
export function textDiffs(expected, got, at) {
  const [e, g] = [tryParse(expected), tryParse(got)];
  if (e.ok && g.ok) return allDiffs(e.value, g.value, at);
  return expected === got ? [] : [{ at, class: 'text', expected: expected.slice(0, 200), got: got.slice(0, 200) }];
}

const bytesOf = (m) => `<${Buffer.from(m.base64, 'base64').length} bytes>`;
const graceMs = () => Number(process.env.NESTJS_ANYTHING_STREAM_GRACE_MS) || 100;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// One recorded WebSocket on the port. advance(n): do what the client had done once n of the overlapping cases had
// been sent; finish(): the rest, then every difference. Client messages go out in order, each after the server
// messages that preceded it.
class WsSession {
  constructor(target, c, { headers, bindings }) {
    Object.assign(this, { target, c, headers, bindings, next: 0, want: 0, late: false });
    this.graphql = !!graphqlOf(c);
    this.counts = this.graphql ? (m) => !isKeepAlive(m) : () => true;
    this.expected = c.messages.filter((m) => m.dir === 'in' && this.counts(m));
  }
  async open() {
    this.conn = await connect(this.target, this.bindings.substUrl(this.c.url), this.headers());
    // A server ping waits for its pong; the recorded pongs are not replayed.
    if (this.graphql && !this.conn.refused) this.conn.onMessage = (m) => frameOf(m)?.type === 'ping' && this.conn.send({ text: '{"type":"pong"}' });
  }
  // Once a message did not come, later ones are not waited for as long.
  async arrived() {
    await this.conn.waitFor(this.want, this.late ? graceMs() : waitMs(), this.counts);
    this.late ||= this.conn.messages.filter(this.counts).length < this.want;
  }
  pairs() {
    const got = this.conn.messages.filter(this.counts);
    if (this.graphql) return pairMessages(this.c, this.expected, got);
    return Array.from({ length: Math.max(this.expected.length, got.length) }, (_, i) => ({ at: `ws[${i}]`, e: this.expected[i], g: got[i] }));
  }
  async advance(n) {
    if (!this.conn) await this.open();
    if (this.conn.refused) return;
    let sent = false;
    for (; this.next < this.c.messages.length && (this.c.messages[this.next].seen ?? 0) <= n; this.next++) {
      const m = this.c.messages[this.next];
      if (!this.counts(m)) continue;
      if (m.dir === 'in') {
        this.want++;
        sent = false;
        continue;
      }
      await this.arrived();
      if (this.conn.closed) return;
      this.conn.send(m.text != null ? { text: this.bindings.substBody(m.text) } : m);
      sent = true;
    }
    await this.arrived();
    for (const { e, g } of this.pairs()) if (e?.text != null && g?.text != null) this.bindings.learn(e.text, g.text);
    // A subscription is not acknowledged: give the port a moment before the request whose event it must hear.
    if (sent && n !== Infinity) await sleep(graceMs());
  }
  async finish() {
    const { c } = this;
    await this.advance(Infinity);
    const { conn } = this;
    if (c.response.status !== 101 || conn.refused) {
      if (conn.status !== c.response.status) return [{ class: 'handshake', at: 'ws handshake', expected: c.response.status, got: conn.status }];
      if (conn.refused) return textDiffs(c.response.body ?? '', conn.body ?? '', 'ws handshake body');
    }
    const closes = c.close?.by === 'server';
    if (closes) await conn.waitFor(Infinity, waitMs());
    // Time for a message the legacy app did not send to show up.
    else await sleep(graceMs());
    const out = headerDiffs(c.response.headers ?? {}, keptHeaders(conn.headers));
    for (const { at, e, g } of this.pairs()) {
      if (!e) out.push({ class: 'extra-message', at, expected: undefined, got: g.text ?? bytesOf(g) });
      else if (!g) out.push({ class: 'missing-message', at, expected: e.text ?? bytesOf(e), got: conn.closed ? `closed (${conn.closed.code})` : 'nothing' });
      else if (e.base64 != null || g.base64 != null) {
        if ((e.base64 ?? '') !== (g.base64 ?? '')) out.push({ class: 'bytes', at, expected: e.text ?? '<binary>', got: g.text ?? '<binary>' });
      } else {
        this.bindings.learn(e.text, g.text);
        for (const d of textDiffs(e.text, g.text, at)) out.push({ ...d, class: (this.graphql && graphqlClass(answerPath(d.at, e), d.class)) || d.class });
      }
    }
    if (closes && conn.closed?.code !== c.close.code) out.push({ class: 'close-code', at: 'ws close', expected: c.close.code, got: conn.closed?.code ?? 'still open' });
    return out;
  }
  close() {
    this.conn?.close?.();
  }
}

// One recorded event stream on the port, read until it sent as many events as the legacy app did.
class SseSession {
  constructor(target, c, { headers, bindings }) {
    Object.assign(this, { target, c, headers, bindings, got: [], late: false, waiters: [] });
  }
  open() {
    const { c, bindings } = this;
    const body = c.bodyBase64 == null ? Buffer.from(bindings.substBody(c.body ?? ''), 'utf8') : decodeBody(c);
    this.started = forward(this.target, c.method, bindings.substUrl(c.url), this.headers(), body, { stream: true }).then((up) => {
      this.up = up;
      const wake = (e) => (e && this.got.push(e), this.waiters.splice(0).forEach((w) => w()));
      // Longer than any wait below: events() decides when to give up.
      this.read = readEvents(up.res, { want: c.response.events.length, idleMs: 2 ** 31 - 1, abort: up.abort, onEvent: wake }).then(() => ((this.ended = true), wake()));
    });
    this.started.catch(() => {}); // reported by finish()
  }
  // Until `n` events arrived, the stream ended, or none came for a while.
  async events(n) {
    while (this.got.length < n && !this.ended) {
      const before = this.got.length;
      let timer;
      await Promise.race([new Promise((r) => this.waiters.push(r)), new Promise((r) => (timer = setTimeout(r, this.late ? graceMs() : waitMs())))]);
      clearTimeout(timer);
      if (this.got.length === before) return void (this.late = !this.ended);
    }
  }
  learn() {
    this.got.forEach((g, i) => this.c.response.events[i] && this.bindings.learn(this.c.response.events[i].data, g.data));
  }
  async advance(n) {
    const first = !this.started;
    if (first) this.open();
    // Headers may come only with the first event, which the next request causes: do not wait for them for long.
    await Promise.race([this.started.catch(() => {}), sleep(waitMs())]);
    if (this.up) await this.events(this.c.response.events.filter((e) => (e.seen ?? 0) <= n).length);
    this.learn();
    if (first) await sleep(graceMs());
  }
  async finish() {
    const { c } = this;
    if (!this.started) this.open();
    await this.started;
    const { up } = this;
    if (up.status !== c.response.status) return [{ class: 'status', at: 'status', expected: c.response.status, got: up.status }];
    const [ect, gct] = [mediaType(c.response.contentType), mediaType(up.headers['content-type'])];
    if (ect !== gct) return [{ class: 'content-type', at: 'content-type', expected: ect, got: gct }];
    const expected = c.response.events;
    await this.events(expected.length);
    this.learn();
    const out = headerDiffs(c.response.headers ?? {}, keptHeaders(up.headers));
    for (const [i, e] of expected.entries()) {
      const g = this.got[i];
      if (!g) {
        out.push({ class: 'missing-event', at: `sse[${i}]`, expected: e.data, got: 'nothing' });
        break;
      }
      for (const f of ['event', 'id', 'retry']) if ((e[f] ?? null) !== (g[f] ?? null)) out.push({ class: `event-${f}`, at: `sse[${i}].${f}`, expected: e[f], got: g[f] });
      out.push(...textDiffs(e.data, g.data, `sse[${i}].data`));
    }
    return out;
  }
  close() {
    this.up?.abort();
  }
}

const isLive = (c) => c.type === 'ws' || (c.type !== 'socketio' && !!c.response?.events);

// The WebSockets and event streams of a recording, each open on the port while the cases that overlapped it are
// replayed. `cases` are in recorded order and carry their line. Before a case: await before(c). At the stream's own
// line: await diffs(c). close() ends what is still open.
export class LiveReplay {
  constructor(target, cases, { headers, bindings }) {
    const make = (c) => new (c.type === 'ws' ? WsSession : SseSession)(target, c, { headers: () => headers(c), bindings });
    this.sessions = new Map(cases.filter(isLive).map((c) => [c.line, { c, from: c.line - (c.overlap ?? 0), session: make(c) }]));
  }
  async before(c) {
    // First opened first; of two opened together, the one that stayed open longer.
    const open = [...this.sessions.values()].filter((s) => s.from <= c.line && c.line < s.c.line).sort((a, b) => a.from - b.from || b.c.line - a.c.line);
    for (const s of open) if (!s.error) await s.session.advance(c.line - s.from).catch((err) => (s.error ??= err));
  }
  async diffs(c) {
    const s = this.sessions.get(c.line);
    this.sessions.delete(c.line);
    const kind = c.type === 'ws' ? (graphqlOf(c) ? 'subscription' : 'ws') : 'sse';
    try {
      if (s.error) throw s.error;
      return (await s.session.finish()).map((d) => ({ kind, ...d }));
    } finally {
      s.session.close();
    }
  }
  close() {
    for (const s of this.sessions.values()) s.session.close();
    this.sessions.clear();
  }
}

// The unselected cases a stream needs: the writes sent while it was open cause its events.
export function triggersOf(selected, all) {
  const spans = selected.filter((c) => isLive(c) && c.overlap).map((c) => [c.line - c.overlap, c.line]);
  return all.filter((c) => spans.some(([a, b]) => a <= c.line && c.line < b));
}

// Play a client's messages of a GraphQL socket to `target` and return the whole connection as a recorded case: the
// answer to connection_init is awaited, then the answers to each operation until it ends.
export async function converse(target, c, headers) {
  const conn = await connect(target, c.url, headers);
  const { response: _r, close: _c, messages, ...rest } = c;
  const response = { status: conn.status, headers: keptHeaders(conn.headers), ...(conn.refused ? { body: conn.body } : {}) };
  if (conn.refused) return { ...rest, response, messages: [] };
  const log = [];
  const ended = new Set();
  conn.onMessage = (m) => {
    log.push({ dir: 'in', ...m });
    const f = frameOf(m);
    if (['complete', 'error'].includes(f?.type)) ended.add(String(f.id));
  };
  try {
    for (const m of messages) {
      const before = conn.messages.length;
      log.push({ dir: 'out', text: m.text });
      conn.send(m);
      const id = frameOf(m)?.id;
      const until = Date.now() + waitMs();
      const done = () => conn.closed || (id == null ? conn.messages.length > before : ended.has(String(id)));
      while (!done() && Date.now() < until) await conn.waitFor(conn.messages.length + 1, until - Date.now());
    }
    await sleep(graceMs()); // a "complete" after the "error", a close after both
    return { ...rest, response, messages: log.filter((m) => !isKeepAlive(m)), ...(conn.closed ? { close: conn.closed } : {}) };
  } finally {
    conn.close();
  }
}
