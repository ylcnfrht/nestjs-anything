#!/usr/bin/env node
// Real-world proof for GraphQL subscriptions: gqlgen's own chat example (99designs/gqlgen v0.17.98, Go;
// examples/graphql-chat-legacy) ported to NestJS (examples/graphql-chat-to-nest). A mutation sent over HTTP causes an
// event that other clients, connected before it, must hear: over WebSocket in both GraphQL protocols
// (graphql-transport-ws and the older graphql-ws) and over server-sent events.
// record a fresh Go app -> traps (HTTP and subscribe messages) -> calibrate --fresh x2 -> gate every root field alone
// -> full gate with held-out -> fuzz -> demonstration: NEST_VARIANT=wrong (the @user filter is ignored) must FAIL.
// Usage: node scripts/try-graphql-subscriptions.mjs [--skip-setup] [--mutate] [--fuzz SECONDS]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.mjs';
import { calibrateFresh } from '../src/calibrate.mjs';
import { fuzz } from '../src/fuzz.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { isGqlRoute } from '../src/graphql.mjs';
import { readJsonl } from '../src/lib.mjs';
import { mutate } from '../src/mutate.mjs';
import { recordTraps } from '../src/probe.mjs';
import { record } from '../src/record.mjs';
import { readEvents } from '../src/sse.mjs';
import { connect } from '../src/ws.mjs';
import { freePort, stopApp } from './try-json-server.mjs';

const examples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const legacyDir = path.join(examples, 'graphql-chat-legacy');
const nestDir = path.join(examples, 'graphql-chat-to-nest');
const capture = ['id'];
const fuzzSeconds = Number(process.argv[process.argv.indexOf('--fuzz') + 1]) || 10;
const J = { 'content-type': 'application/json' };
const MESSAGE = '{ id text createdBy createdAt }';

// What the clients do. Each step waits for the events it causes, as a person looking at the screen would.
async function drive(base) {
  const gql = async (query, variables) => (await fetch(`${base}/query`, { method: 'POST', headers: J, body: JSON.stringify({ query, ...(variables ? { variables } : {}) }) })).json();
  const post = (roomName, username, text) => gql(`mutation Post($text: String!, $username: String!, $roomName: String!) { post(text: $text, username: $username, roomName: $roomName) ${MESSAGE} }`, { text, username, roomName });
  const room = (name) => gql('query Room($name: String!) { room(name: $name) { name messages { text createdBy } } }', { name });

  async function client(protocol) {
    const old = protocol === 'graphql-ws';
    const ws = await connect(base, '/query', { 'sec-websocket-protocol': protocol });
    if (ws.status !== 101) throw new Error(`WebSocket refused: ${ws.status} ${ws.body}`);
    const frames = () => ws.messages.map((m) => JSON.parse(m.text));
    const until = async (what, done) => {
      for (const end = Date.now() + 5000; !done(frames()); await ws.waitFor(ws.messages.length + 1, 200)) if (Date.now() > end) throw new Error(`no ${what}: ${JSON.stringify(frames())}`);
    };
    ws.send({ text: JSON.stringify({ type: 'connection_init' }) });
    await until('ack', (f) => f.some((x) => x.type === 'connection_ack'));
    return {
      // Starts an operation and waits for its first answer (the greeting of a subscription).
      start: async (id, query, variables) => {
        ws.send({ text: JSON.stringify({ id, type: old ? 'start' : 'subscribe', payload: { query, ...(variables ? { variables } : {}) } }) });
        await until(`first answer of ${id}`, (f) => f.some((x) => x.id === id));
      },
      hears: (id, n) => until(`${n} events of ${id}`, (f) => f.filter((x) => x.id === id && ['next', 'data'].includes(x.type)).length >= n),
      stop: async (id) => {
        ws.send({ text: JSON.stringify({ id, type: old ? 'stop' : 'complete' }) });
        await until(`complete of ${id}`, (f) => f.some((x) => x.id === id && x.type === 'complete'));
      },
      close: () => ws.close(),
    };
  }
  const SUB = `subscription Added($room: String!) { messageAdded(roomName: $room) ${MESSAGE} }`;

  await room('#empty');
  await post('#quiet', 'ann', 'nobody listens');
  await room('#quiet');

  // One subscriber; after "complete" the server must be silent.
  const a = await client('graphql-transport-ws');
  await a.start('a1', SUB, { room: '#general' });
  await post('#general', 'ann', 'hello');
  await a.hears('a1', 2);
  await post('#general', 'bob', 'İstanbul 👍🏽 <b>');
  await a.hears('a1', 3);
  await post('#other', 'ann', 'another room');
  await a.stop('a1');
  await post('#general', 'ann', 'after complete');
  a.close();

  // @user: only the messages that user wrote.
  const b = await client('graphql-transport-ws');
  await b.start('b1', 'subscription @user(username: "ann") { messageAdded(roomName: "#team") { text createdBy } }');
  await post('#team', 'bob', 'not for this client');
  await post('#team', 'ann', 'for this client');
  await b.hears('b1', 2);

  // Two clients in one room, one of them with the older protocol and two operations on one socket.
  const c = await client('graphql-ws');
  await c.start('1', SUB, { room: '#team' });
  await c.start('2', 'subscription { hall: messageAdded(roomName: "#hall") { text } }');
  await post('#team', 'ann', 'both hear this');
  await Promise.all([b.hears('b1', 3), c.hears('1', 2)]);
  await post('#hall', 'bob', 'the hall only');
  await c.hears('2', 2);
  await c.start('3', 'mutation { post(text: "over the socket", username: "ann", roomName: "#team") { text } }');
  await Promise.all([b.hears('b1', 4), c.hears('1', 3)]);
  await c.start('4', 'query { room(name: "#hall") { messages { text } } }');
  await c.stop('1');
  await post('#team', 'ann', 'one listener left');
  await b.hears('b1', 5);
  c.close();
  b.close();

  // Server-sent events.
  const ctl = new AbortController();
  const sse = await fetch(`${base}/query`, { method: 'POST', headers: { ...J, accept: 'text/event-stream' }, signal: ctl.signal, body: JSON.stringify({ query: SUB, variables: { room: '#sse' } }) });
  let heard = 0;
  const reading = readEvents(sse, { want: 3, idleMs: 5000, onEvent: () => heard++ });
  const hears = async (n) => {
    for (const end = Date.now() + 5000; heard < n; await new Promise((r) => setTimeout(r, 5))) if (Date.now() > end) throw new Error(`SSE: ${heard} of ${n} events`);
  };
  await hears(1);
  await post('#sse', 'ann', 'first');
  await hears(2);
  await post('#sse', 'bob', 'second');
  await reading;
  ctl.abort();
  await fetch(`${base}/query`, { method: 'POST', headers: { ...J, accept: 'text/event-stream' }, body: JSON.stringify({ query: 'subscription { nope }' }) }).then((r) => r.text());
  await room('#team');
}

async function start(kind, { tmp, env = {} }) {
  const port = await freePort();
  const out = fs.openSync(path.join(tmp, 'apps.log'), 'a');
  const [cmd, args, cwd] = kind === 'legacy' ? [path.join(legacyDir, 'bin', 'chat'), [], legacyDir] : [process.execPath, ['dist/main.js'], nestDir];
  const child = spawn(cmd, args, { cwd, env: { ...process.env, PORT: String(port), ...env }, detached: true, stdio: ['ignore', out, out] });
  const url = `http://127.0.0.1:${port}`;
  for (const until = Date.now() + 30_000; ; await new Promise((r) => setTimeout(r, 50))) {
    if (child.exitCode !== null) throw new Error(`${kind} exited with code ${child.exitCode} (log: ${tmp}/apps.log)`);
    if (await fetch(`${url}/query`).then(() => true, () => false)) break;
    if (Date.now() > until) throw new Error(`${kind} did not start (log: ${tmp}/apps.log)`);
  }
  return { url, child };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-graphql-subscriptions-'));
  const children = [];
  const run = async (kind, env) => {
    const app = await start(kind, { tmp, env });
    children.push(app.child);
    return app;
  };
  const step = (s) => console.log(`\n== ${s}`);
  const t0 = Date.now();
  let ok = false;
  try {
    if (!process.argv.includes('--skip-setup')) {
      step('build the Go app, install + build the Nest port');
      execSync('go build -o bin/chat ./server', { cwd: legacyDir, stdio: 'inherit' });
      execSync('npm install --silent --no-audit --no-fund', { cwd: nestDir, stdio: 'inherit' });
      execSync('npx tsc -p .', { cwd: nestDir, stdio: 'inherit' });
    }

    step('record one fresh Go app');
    const legacy = await run('legacy');
    const rec = path.join(tmp, 'recordings.jsonl');
    const recorder = await record({ target: legacy.url, port: 0, out: rec, legacy: legacyDir });
    await drive(`http://127.0.0.1:${recorder.server.address().port}`);
    await new Promise((r) => setTimeout(r, 300)); // the proxy writes a socket's case when it has closed
    const locked = await recorder.stop();
    if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
    const live = readJsonl(rec).filter((c) => c.graphql?.op === 'subscription');
    console.log(`  locked ${locked.lock.lines} cases, ${live.length} of them subscriptions:`);
    for (const c of live) console.log(`    ${c.type === 'ws' ? c.headers['sec-websocket-protocol'] : 'server-sent events'}: ${(c.messages ?? c.response.events).length} messages, ${c.overlap ?? 0} other requests while it was open`);
    const traps = await recordTraps({ recording: rec, target: legacy.url, max: 300 });
    console.log(`  ${traps.kept} trap cases added (${traps.unstable} unstable dropped), ${readJsonl(rec).filter((c) => c.source === 'trap' && c.type === 'ws').length} of them subscribe messages`);

    step('calibrate --fresh: what differs between two runs of the Go app itself is noise (createdAt)');
    for (let i = 1; i <= 2; i++) {
      const fresh = await run('legacy');
      const f = await calibrateFresh({ recording: rec, target: fresh.url, capture });
      console.log(`  run ${i}: ${f.checked} cases replayed, ${f.noisy} gained noisy fields`);
      if (f.unstable.length) throw new Error(`the Go app answered differently on a fresh run: ${JSON.stringify(f.unstable[0])}`);
      await stopApp(fresh.child);
    }

    step('gate each GraphQL field alone (the writes it depends on are replayed, not compared)');
    ok = true;
    for (const r of analyze(legacyDir, 'nethttp').filter(isGqlRoute)) {
      const nest = await run('nest');
      const one = await gate({ recording: rec, target: nest.url, nest: nestDir, route: r, capture, replayWrites: true });
      await stopApp(nest.child);
      console.log(`  ${one.ok ? 'pass' : 'FAIL'}  ${`${r.method} ${r.path}`.padEnd(28)} ${one.passed}/${one.total} cases`);
      if (!one.ok) {
        ok = false;
        printGate(one);
      }
    }

    step('full gate of a fresh NestJS app, with fresh requests compared with the Go app live');
    const nest = await run('nest');
    const result = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: legacy.url, heldOut: 40, capture });
    printGate(result);
    ok &&= result.ok;

    step(`fuzz: ${fuzzSeconds}s of fresh variants of the queries against both`);
    const f = await fuzz({ recording: rec, target: nest.url, legacy: legacy.url, seconds: fuzzSeconds });
    console.log(`  ${f.tried} fresh requests (seed ${f.seed}): ${f.findings.length} kind(s) of difference`);
    for (const x of f.findings) console.log(`  - ${x.diff.kind}/${x.diff.class} at ${x.diff.at}: expected ${JSON.stringify(x.diff.expected)}, got ${JSON.stringify(x.diff.got)}\n    ${x.curl}`);
    ok &&= f.findings.length === 0;

    if (process.argv.includes('--mutate')) {
      step('mutate: would the recording notice a wrong port?');
      const m = await mutate({ nest: nestDir, recording: rec, start: 'npx tsc -p . && node dist/main.js', limit: 12, capture });
      console.log(`  ${m.detected}/${m.tried - m.invalid} mutants detected`);
    }

    // Demonstration, not part of the proof: every HTTP answer of this port is right; only an event reaches a client
    // it is not meant for. A gate that replays requests one by one cannot see it.
    step('demonstration: NEST_VARIANT=wrong (the @user filter is ignored) - the gate must FAIL, on the subscription only');
    const wrong = await run('nest', { NEST_VARIANT: 'wrong' });
    const bad = await gate({ recording: rec, target: wrong.url, nest: nestDir, capture });
    const d = bad.failures[0];
    console.log(`  ${bad.passed}/${bad.total} cases match${d ? `; first: ${d.method} ${d.graphql?.op} ${d.graphql?.fields.join(',')} ${d.diff.class} at ${d.diff.at}: expected ${JSON.stringify(d.diff.expected)}, got ${JSON.stringify(d.diff.got)}` : ''}`);
    if (bad.ok || bad.failures.some((x) => x.graphql?.op !== 'subscription')) {
      console.log('  unexpected: the gate did not refuse exactly the subscription');
      ok = false;
    } else console.log('  failed as expected');
  } catch (err) {
    console.error(`error: ${err.stack}`);
    ok = false;
  } finally {
    for (const c of children) await stopApp(c);
  }
  console.log(`\n${((Date.now() - t0) / 1000).toFixed(1)}s (recording and app logs in ${tmp})`);
  console.log(ok ? 'PASS: the NestJS app answers every query and mutation and sends every subscription event like the gqlgen app.' : 'FAIL');
  process.exitCode = ok ? 0 : 1;
}

await main();
