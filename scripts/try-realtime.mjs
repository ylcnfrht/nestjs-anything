#!/usr/bin/env node
// End-to-end proof for WebSocket and server-sent events: a real NestJS port (examples/realtime-to-nest,
// @nestjs/platform-ws + @Sse) passes the gate against traffic recorded from the real Express + ws app
// (examples/express-realtime).
// install + build -> start Express -> record /health, a chat session and an event stream -> lock -> stop
// -> start Nest (fresh process) -> gate with the cheat scan -> demonstration: a wrong Nest variant must fail.
// Usage: node scripts/try-realtime.mjs [--skip-setup]
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record } from '../src/record.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { connect } from '../src/ws.mjs';

const examples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const legacyDir = path.join(examples, 'express-realtime');
const nestDir = path.join(examples, 'realtime-to-nest');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-realtime-'));
const log = path.join(tmp, 'apps.log');

// Client messages of the chat session; each one gets exactly one answer.
const SAYS = [
  { type: 'say', text: 'hello' },
  { type: 'say', text: '  İstanbul 👍🏽  ' }, // trimmed; len counts UTF-16 units
  { type: 'say', text: '' }, // { type: 'error', error: 'empty message' }
  { type: 'shout', text: 'hi' }, // { type: 'error', error: 'unknown type' }
  { type: 'say', text: 'bye' },
];
const SSE_EVENTS = 5;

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

const step = (s) => console.log(`\n== ${s}`);
let ok = false;
try {
  if (!process.argv.includes('--skip-setup')) {
    step('install + build');
    for (const dir of [legacyDir, nestDir]) execSync('npm install --silent --no-audit --no-fund', { cwd: dir, stdio: 'inherit' });
    execSync('npx tsc', { cwd: nestDir, stdio: 'inherit' });
  }

  step('record the real Express + ws app');
  const express = await start(legacyDir, 'app.js');
  const rec = path.join(tmp, 'recordings.jsonl');
  const proxyPort = await freePort();
  const recorder = await record({ target: express.url, port: proxyPort, out: rec, legacy: legacyDir });
  const proxy = `http://127.0.0.1:${proxyPort}`;

  const health = await fetch(`${proxy}/health`);
  console.log(`  ${health.status} GET /health  ${await health.text()}`);

  const ws = await connect(proxy, '/chat?room=lobby');
  if (ws.status !== 101) throw new Error(`WebSocket refused: ${ws.status} ${ws.body}`);
  await ws.waitFor(1, 2000);
  for (const [i, m] of SAYS.entries()) {
    ws.send({ text: JSON.stringify(m) });
    await ws.waitFor(i + 2, 2000);
  }
  ws.close();
  console.log(`  101 WS /chat?room=lobby  ${ws.messages.length} server messages:`);
  for (const m of ws.messages) console.log(`      ${m.text}`);
  if (ws.messages.length !== SAYS.length + 1) throw new Error(`expected ${SAYS.length + 1} server messages, got ${ws.messages.length}`);

  const sse = await fetch(`${proxy}/events`);
  const reader = sse.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  while ((text.match(/\n\n/g) ?? []).length < SSE_EVENTS) text += decoder.decode((await reader.read()).value, { stream: true });
  await reader.cancel();
  console.log(`  ${sse.status} GET /events  read ${SSE_EVENTS} events, first: ${JSON.stringify(text.split('\n\n')[0])}`);
  await new Promise((r) => setTimeout(r, 200)); // the proxy notices the client left and writes the case

  const locked = await recorder.stop();
  if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
  console.log(`  locked ${locked.lock.lines} cases`);
  await stop(express.child);

  step('gate the NestJS port (fresh process = same starting state as the recording)');
  const nest = await start(nestDir, 'dist/main.js');
  const result = await gate({ recording: rec, target: nest.url, nest: nestDir });
  printGate(result);
  ok = result.ok;
  await stop(nest.child);

  // Demonstration, not part of the proof: the same port with two deliberate slips (NEST_VARIANT=wrong: chat
  // `len` counts code points, SSE `even` is flipped) must fail on both. A gate that passed would prove nothing.
  step('demonstration: Nest with NEST_VARIANT=wrong (WS len in code points, SSE even flipped) - the gate must FAIL');
  const wrong = await start(nestDir, 'dist/main.js', { NEST_VARIANT: 'wrong' });
  const bad = await gate({ recording: rec, target: wrong.url, nest: nestDir });
  console.log(`  ${bad.passed}/${bad.total} cases match`);
  for (const f of bad.failures) console.log(`  - ${f.method} ${f.url} at ${f.diff.at}: expected ${JSON.stringify(f.diff.expected)}, got ${JSON.stringify(f.diff.got)}`);
  if (bad.ok || !['WS', 'GET'].every((m) => bad.failures.some((f) => f.method === m))) {
    console.log('  unexpected: the gate passed a port that sends different events');
    ok = false;
  } else console.log('  failed as expected');
} catch (err) {
  console.error(`error: ${err.message}`);
  ok = false;
} finally {
  for (const c of children) await stop(c);
}
console.log(ok ? '\nPASS: the NestJS port matches the HTTP, WebSocket and SSE cases recorded from the Express app.' : `\nFAIL (app logs: ${log})`);
process.exitCode = ok ? 0 : 1;
