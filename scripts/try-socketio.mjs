#!/usr/bin/env node
// End-to-end proof for socket.io: a real NestJS port (examples/socketio-to-nest, @nestjs/platform-socket.io)
// passes the gate against traffic recorded from the real Express + socket.io app (examples/express-socketio),
// driven by the real socket.io-client.
// install + build -> start Express -> record /health, a polling-then-WebSocket session (default transports),
// a WebSocket-only session and a rejected token -> lock -> stop -> start Nest (fresh process) -> gate with the
// cheat scan -> demonstration: a wrong Nest variant must fail.
// Usage: node scripts/try-socketio.mjs [--skip-setup]
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record } from '../src/record.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { readJsonl } from '../src/lib.mjs';

const examples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const legacyDir = path.join(examples, 'express-socketio');
const nestDir = path.join(examples, 'socketio-to-nest');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-socketio-'));
const log = path.join(tmp, 'apps.log');

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function waitForPort(port, child, ms = 30_000) {
  for (const until = Date.now() + ms; Date.now() < until; await new Promise((r) => setTimeout(r, 200))) {
    if (child.exitCode !== null) throw new Error(`app exited with code ${child.exitCode} (log: ${log})`);
    const ok = await new Promise((r) => {
      const s = net.connect(port, '127.0.0.1', () => (s.end(), r(true)));
      s.on('error', () => r(false));
    });
    if (ok) return;
  }
  throw new Error(`port ${port} not open after ${ms / 1000}s (log: ${log})`);
}

const children = [];
async function start(cwd, script, env = {}) {
  const port = await freePort();
  const out = fs.openSync(log, 'a');
  const child = spawn(process.execPath, [script], { cwd, env: { ...process.env, ...env, PORT: String(port) }, detached: true, stdio: ['ignore', out, out] });
  children.push(child);
  await waitForPort(port, child);
  return { url: `http://127.0.0.1:${port}`, child };
}
async function stop(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {}
  if (child.exitCode === null && !child.signalCode) await new Promise((r) => child.once('exit', r));
}

// Small promise helpers over socket.io-client sockets.
const once = (emitter, event, ms = 3000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for "${event}"`)), ms);
    emitter.once(event, (...a) => (clearTimeout(t), resolve(a.length > 1 ? a : a[0])));
  });
const ack = (socket, ...args) => socket.timeout(3000).emitWithAck(...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const step = (s) => console.log(`\n== ${s}`);
let ok = false;
try {
  if (!process.argv.includes('--skip-setup')) {
    step('install + build');
    for (const dir of [legacyDir, nestDir]) execSync('npm install --silent --no-audit --no-fund', { cwd: dir, stdio: 'inherit' });
    execSync('npx tsc', { cwd: nestDir, stdio: 'inherit' });
  }
  const req = createRequire(path.join(legacyDir, 'package.json'));
  const { io, Manager } = req('socket.io-client');
  const { NodeXHR, NodeWebSocket } = req(req.resolve('engine.io-client', { paths: [req.resolve('socket.io-client')] }));

  step('record the real Express + socket.io app (driven by socket.io-client)');
  const express = await start(legacyDir, 'app.js');
  const rec = path.join(tmp, 'recordings.jsonl');
  const proxyPort = await freePort();
  const recorder = await record({ target: express.url, port: proxyPort, out: rec, legacy: legacyDir });
  const proxy = `http://127.0.0.1:${proxyPort}`;

  const health = await fetch(`${proxy}/health`);
  console.log(`  ${health.status} GET /health  ${await health.text()}`);

  // Session 1: polling first, then the upgrade to WebSocket (the default transport order), "/" and "/chat"
  // multiplexed on one engine.io connection. On localhost the upgrade would finish before the first emit, so the
  // WebSocket transport opens 500 ms late (like a slow network): the first packets really travel over polling.
  class SlowWebSocket extends NodeWebSocket {
    doOpen() {
      setTimeout(() => super.doOpen(), 500);
    }
  }
  const manager = new Manager(proxy, { reconnection: false, transports: [NodeXHR, SlowWebSocket] });
  const root = manager.socket('/');
  const chat = manager.socket('/chat', { auth: { token: 'secret' } });
  const welcome = once(chat, 'welcome');
  await Promise.all([once(root, 'connect'), once(chat, 'connect')]);
  const got = [];
  chat.on('message', (m) => got.push(['message', m]));
  chat.on('error_message', (m) => got.push(['error_message', m]));
  const say = async (text) => {
    const n = got.length;
    chat.emit('say', { text });
    while (got.length === n) await sleep(10);
  };
  got.push(['welcome', await welcome]);
  got.push(['ack hello', await ack(root, 'hello', 'polling')]);
  got.push(['ack join', await ack(chat, 'join', 'general')]);
  await say('hello');
  const before = manager.engine.transport.name;
  if (before !== 'websocket') await once(manager.engine, 'upgrade');
  console.log(`  transport: ${before} -> ${manager.engine.transport.name}`);
  got.push(['ack hello', await ack(root, 'hello', 'İstanbul 👍🏽')]);
  for (const text of ['  İstanbul 👍🏽  ', '', 'bye']) await say(text);
  got.push(['ack join', await ack(chat, 'join', 42)]);
  chat.disconnect();
  root.disconnect();
  console.log('  session 1 (polling -> websocket) client saw:');
  for (const [what, v] of got) console.log(`      ${what} ${JSON.stringify(v)}`);
  await sleep(200);

  // Session 2: WebSocket only.
  const ws = io(`${proxy}/chat`, { transports: ['websocket'], auth: { token: 'secret' }, reconnection: false, forceNew: true });
  const w2 = await once(ws, 'welcome');
  const m2 = once(ws, 'message');
  ws.emit('say', { text: 'ws only' });
  console.log(`  session 2 (websocket only) client saw: welcome ${JSON.stringify(w2)}, message ${JSON.stringify(await m2)}`);
  ws.disconnect();
  await sleep(200);

  // Session 3: a bad token, rejected by the namespace middleware.
  const bad = io(`${proxy}/chat`, { transports: ['websocket'], auth: { token: 'nope' }, reconnection: false, forceNew: true });
  console.log(`  session 3 (bad token) client saw: connect_error ${(await once(bad, 'connect_error')).message}`);
  bad.close();
  await sleep(200);

  const locked = await recorder.stop();
  if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
  console.log(`  locked ${locked.lock.lines} cases:`);
  for (const c of readJsonl(rec)) {
    if (c.type !== 'socketio') console.log(`    ${c.method} ${c.url} -> ${c.response.status}`);
    else {
      console.log(`    socketio ${c.url}: ${c.packets.length} packets`);
      for (const p of c.packets) console.log(`      ${p.dir === 'out' ? '->' : '<-'} ${p.type.padEnd(13)} ${p.nsp.padEnd(5)} ${p.id ?? ''} ${p.data ?? ''}`);
    }
  }
  await stop(express.child);

  step('gate the NestJS port (fresh process = same starting state as the recording)');
  const nest = await start(nestDir, 'dist/main.js');
  const result = await gate({ recording: rec, target: nest.url, nest: nestDir });
  printGate(result);
  ok = result.ok && result.cases.filter((c) => c.method === 'SOCKET.IO').length === 3;
  await stop(nest.child);

  // Demonstration, not part of the proof: the same port with a deliberate slip (NEST_VARIANT=wrong: `len` counts
  // code points) must fail. A gate that passed would prove nothing.
  step('demonstration: Nest with NEST_VARIANT=wrong (len in code points) - the gate must FAIL');
  const wrong = await start(nestDir, 'dist/main.js', { NEST_VARIANT: 'wrong' });
  const badGate = await gate({ recording: rec, target: wrong.url, nest: nestDir });
  console.log(`  ${badGate.passed}/${badGate.total} cases match`);
  for (const f of badGate.failures) console.log(`  - ${f.method} ${f.url} at ${f.diff.at}: expected ${JSON.stringify(f.diff.expected)}, got ${JSON.stringify(f.diff.got)}`);
  if (badGate.ok || !badGate.failures.some((f) => f.method === 'SOCKET.IO')) {
    console.log('  unexpected: the gate passed a port that sends different events');
    ok = false;
  } else console.log('  failed as expected');
} catch (err) {
  console.error(`error: ${err.stack}`);
  ok = false;
} finally {
  for (const c of children) await stop(c);
}
console.log(ok ? '\nPASS: the NestJS port matches the HTTP and socket.io cases recorded from the Express app.' : `\nFAIL (app logs: ${log})`);
process.exitCode = ok ? 0 : 1;
