import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { calibrateFresh } from '../src/calibrate.mjs';
import { gate } from '../src/gate.mjs';
import { gqlSucceeded, graphqlOf, isGqlRoute } from '../src/graphql.mjs';
import { caseMatches, isStreamCase, readJsonl } from '../src/lib.mjs';
import { recordTraps } from '../src/probe.mjs';
import { record } from '../src/record.mjs';
import { readEvents } from '../src/sse.mjs';
import { snapshot } from '../src/ui.mjs';
import { pairMessages } from '../src/subscriptions.mjs';
import { FrameReader, OP, acceptUpgrade, connect } from '../src/ws.mjs';

process.env.NESTJS_ANYTHING_STREAM_WAIT_MS = '400'; // a message that never comes is waited for this long
const ADDED = { method: 'SUBSCRIPTION', path: 'added', endpoint: '/graphql' };
const msg = (dir, o) => ({ dir, text: JSON.stringify(o) });
const socket = (messages, extra = {}) => ({ type: 'ws', method: 'GET', url: '/subscriptions', headers: {}, response: { status: 101, headers: {} }, messages, ...extra });

test('a GraphQL socket counts for every operation it carried, in both protocols', () => {
  const c = socket([
    msg('out', { type: 'connection_init' }), msg('in', { type: 'connection_ack' }),
    msg('out', { id: '1', type: 'subscribe', payload: { query: 'subscription { a: added(room: "x") { text } }' } }),
    msg('out', { id: '2', type: 'subscribe', payload: { query: 'mutation { post(text: "x") { text } }' } }),
    msg('in', { id: '1', type: 'next', payload: { data: { a: { text: 'x' } } } }),
    msg('in', { id: '2', type: 'next', payload: { errors: [{ message: 'no' }], data: null } }),
  ]);
  assert.deepEqual(graphqlOf(c).ops, ['SUBSCRIPTION added', 'MUTATION post']);
  assert.equal(graphqlOf(c).op, 'subscription');
  assert.ok(caseMatches(ADDED, c), 'the subscription path may differ from the endpoint');
  assert.ok(caseMatches({ method: 'MUTATION', path: 'post' }, c) && caseMatches({ method: 'WS', path: '/subscriptions' }, c));
  assert.ok(!caseMatches({ method: 'SUBSCRIPTION', path: 'removed' }, c));
  assert.deepEqual([gqlSucceeded(c, 'added'), gqlSucceeded(c, 'post')], [true, false]);
  const old = socket([msg('out', { id: '1', type: 'start', payload: { query: 'subscription { added { text } }' } })]);
  assert.ok(isGqlRoute(ADDED) && caseMatches(ADDED, old));
  assert.equal(graphqlOf(socket([msg('out', { type: 'say', text: 'hi' })])), null, 'a chat is not GraphQL');
});

test('messages are paired per operation: interleaving does not matter, order within one does', () => {
  const sub = (id, f) => msg('out', { id, type: 'subscribe', payload: { query: `subscription { ${f} }` } });
  const c = socket([sub('1', 'a'), sub('2', 'b')]);
  const n = (id, v) => msg('in', { id, type: 'next', payload: { data: v } });
  const same = pairMessages(c, [n('1', 1), n('2', 2), n('1', 3)], [n('2', 2), n('1', 1), n('1', 3)]);
  assert.deepEqual(same.map((p) => [p.at, p.e.text === p.g.text]), [['a[0]', true], ['a[1]', true], ['b[0]', true]]);
  const bad = pairMessages(c, [n('1', 1), n('1', 3)], [n('1', 3)]);
  assert.deepEqual(bad.map((p) => [p.at, p.g?.text === p.e.text]), [['a[0]', false], ['a[1]', false]]);
});

// `added(room)` hears what `mutation { post }` posts over HTTP; a greeting first. `variant` breaks one thing.
function app(variant = {}) {
  const listeners = new Set();
  let n = 0;
  const post = (text) => {
    const added = { id: `${variant.ids ?? 'm'}${++n}`, text };
    if (!variant.silent) for (const l of [...listeners]) l(added);
    return added;
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const { query, variables } = JSON.parse(body);
    if (query.startsWith('subscription')) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (added) => res.write(`event: next\ndata: ${JSON.stringify({ data: { added } })}\n\n`);
      send({ id: 'hi', text: 'hi' });
      listeners.add(send);
      return req.socket.on('close', () => listeners.delete(send));
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: { post: post(variables?.text) } }));
  });
  server.on('upgrade', (req, sock) => {
    const ws = acceptUpgrade(req, sock, { 'Sec-WebSocket-Protocol': 'graphql-transport-ws' });
    const open = new Map();
    const send = (o) => ws.send(JSON.stringify(o));
    const reader = new FrameReader(({ opcode, payload }) => {
      if (opcode === OP.close) return ws.close(1000);
      const m = JSON.parse(payload.toString());
      if (m.type === 'connection_init') send({ type: 'connection_ack' }), send({ type: 'ping' });
      if (m.type === 'subscribe' && /nestjsAnything|^$/.test(m.payload.query)) return send({ id: m.id, type: 'error', payload: [{ message: variant.refusal ?? 'refused' }] });
      if (m.type === 'subscribe') {
        const l = (added) => send({ id: m.id, type: 'next', payload: { data: { added } } });
        l({ id: 'hi', text: 'hi' });
        open.set(m.id, l);
        listeners.add(l);
      }
      if (m.type === 'complete' && !variant.deaf) listeners.delete(open.get(m.id));
    });
    sock.on('data', (d) => reader.push(d));
    sock.on('close', () => open.forEach((l) => listeners.delete(l)));
    sock.on('error', () => {});
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

const gql = (base, query, variables, headers = {}, signal) => fetch(`${base}/graphql`, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ query, variables }) });
const POST = 'mutation Post($text: String!) { post(text: $text) { id text } }';
const SUB = 'subscription { added { id text } }';

test('events caused by other requests: recorded, replayed with the stream open, differences caught', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-sub-'));
  const apps = [];
  const run = async (v) => (apps.push(await app(v)), apps.at(-1).url);
  t.after(() => (apps.forEach((a) => (a.server.close(), a.server.closeAllConnections())), fs.rmSync(dir, { recursive: true, force: true })));
  const rec = path.join(dir, 'rec.jsonl');
  const legacy = await run();
  const { server, stop } = await record({ target: legacy, port: 0, out: rec });
  const proxy = `http://127.0.0.1:${server.address().port}`;
  const post = async (text) => (await gql(proxy, POST, { text })).json();

  await post('before');
  const ws = await connect(proxy, '/graphql', { 'sec-websocket-protocol': 'graphql-transport-ws' });
  ws.send({ text: JSON.stringify({ type: 'connection_init' }) });
  await ws.waitFor(2, 1000); // ack, ping
  ws.send({ text: JSON.stringify({ id: '1', type: 'subscribe', payload: { query: SUB } }) });
  await ws.waitFor(3, 1000);
  await post('one');
  await ws.waitFor(4, 1000);
  ws.send({ text: JSON.stringify({ id: '1', type: 'complete' }) });
  await new Promise((r) => setTimeout(r, 30));
  await post('after complete');
  ws.close();
  await new Promise((r) => setTimeout(r, 50));
  const ctl = new AbortController();
  const sse = await gql(proxy, SUB, undefined, { accept: 'text/event-stream' }, ctl.signal);
  const first = new Promise((r) => readEvents(sse, { want: 2, onEvent: r }));
  await first;
  await post('for sse');
  await new Promise((r) => setTimeout(r, 50));
  ctl.abort();
  await new Promise((r) => setTimeout(r, 50));
  await stop();

  fs.writeFileSync(path.join(dir, 'schema.graphql'), 'type Query { x: Int }\ntype Subscription { added: Int }\n');
  fs.mkdirSync(path.join(dir, '.nestjs-anything'));
  fs.writeFileSync(path.join(dir, '.nestjs-anything', 'config.json'), JSON.stringify({ framework: 'express', legacy: '.' }));
  const shown = snapshot({ recording: rec, cwd: dir }).routes;
  assert.deepEqual(shown.filter((r) => r.cases).map((r) => [r.key, r.cases, r.status]), [['SUBSCRIPTION added', 2, 'recorded']], 'one row per field, no extra WS row');

  const cases = readJsonl(rec);
  const live = cases.filter(isStreamCase);
  assert.deepEqual(live.map((c) => [c.type, c.graphql.op, c.overlap]), [['ws', 'subscription', 2], ['graphql', 'subscription', 1]]);
  assert.deepEqual(live[0].messages.filter((m) => m.dir === 'out').map((m) => [JSON.parse(m.text).type, m.seen ?? 0]), [['connection_init', 0], ['subscribe', 0], ['complete', 1]]);

  const diffs = async (variant, opts = {}) => (await gate({ recording: rec, target: await run(variant), ...opts })).failures.map((f) => [f.diff.kind, f.diff.class, f.diff.at]);
  assert.deepEqual(await diffs(), []);
  assert.deepEqual(await diffs({ silent: true }), [['subscription', 'missing-message', 'added[1]'], ['sse', 'missing-event', 'sse[1]']]);
  assert.deepEqual(await diffs({ deaf: true }), [['subscription', 'extra-message', 'added[2]']], 'still sending after complete');

  // One route alone: the mutations sent while a client listened still run, or nothing would be heard.
  const alone = await gate({ recording: rec, target: await run({ ids: 'p' }), route: ADDED, capture: ['id'] });
  assert.deepEqual([alone.ok, alone.total], [true, 2], JSON.stringify(alone.failures.map((f) => f.diff)));

  // Values that change between two runs of the legacy app are noise in events too.
  const cal = await calibrateFresh({ recording: rec, target: await run({ ids: 'q' }) });
  assert.deepEqual(cal.unstable, []);
  assert.deepEqual(cal.noise[live[0] && cases.indexOf(live[0]) + 1], ['added[1].payload.data.added.id']);

  const traps = await recordTraps({ recording: rec, target: legacy, max: 20 });
  const refusals = readJsonl(rec).filter((c) => c.source === 'trap' && c.type === 'ws');
  assert.ok(traps.locked.ok && refusals.length > 2);
  assert.ok(refusals.every((c) => !c.overlap && c.messages[0].dir === 'out' && caseMatches(ADDED, c) | /__/.test(c.messages.at(-2)?.text ?? '')));
  const worded = await diffs({ ids: 'r', refusal: 'other words' });
  assert.ok(worded.length && worded.every(([k, cls]) => k === 'subscription' && cls === 'gql-error-message'), JSON.stringify(worded));
});
