#!/usr/bin/env node
// End-to-end proof: a real NestJS port (examples/express-to-nest) passes the gate against traffic recorded
// from the real Express app (examples/express).
// install + build -> start Express -> record through the proxy -> lock -> calibrate -> stop Express
// -> start Nest (fresh seed) -> gate with the cheat scan -> demonstration: replay again, the gate must fail.
// Usage: node scripts/try-port.mjs [--skip-setup]
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record } from '../src/record.mjs';
import { calibrate } from '../src/calibrate.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { recordTraps } from '../src/probe.mjs';

const examples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const legacyDir = path.join(examples, 'express');
const nestDir = path.join(examples, 'express-to-nest');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-port-'));
const log = path.join(tmp, 'apps.log');

// Unknown paths (GET /nope) are left out on purpose: see the comment in examples/express-to-nest/src/app.module.ts.
const REQUESTS = [
  ['GET', '/health'],
  ['GET', '/api/users'],
  ['GET', '/api/users/1'],
  ['GET', '/api/users/99'], // 404 { error: 'not found' }
  ['GET', '/api/users/abc'], // 404 too: Number('abc') is NaN
  ['POST', '/api/users', { name: 'Grace' }], // 201, id = count + 1
  ['GET', '/api/users/3'],
  ['GET', '/api/users'], // after the create: proves writes replay in order
];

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
async function start(cwd, script) {
  const port = await freePort();
  const out = fs.openSync(log, 'a');
  const child = spawn(process.execPath, [script], { cwd, env: { ...process.env, PORT: String(port) }, detached: true, stdio: ['ignore', out, out] });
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

  step('record the real Express app');
  const express = await start(legacyDir, 'app.js');
  const rec = path.join(tmp, 'recordings.jsonl');
  const proxyPort = await freePort();
  const recorder = await record({ target: express.url, port: proxyPort, out: rec, legacy: legacyDir });
  for (const [method, p, body] of REQUESTS) {
    const res = await fetch(`http://127.0.0.1:${proxyPort}${p}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    console.log(`  ${res.status} ${method} ${p}  ${await res.text()}`);
  }
  const locked = await recorder.stop();
  if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
  console.log(`  locked ${locked.lock.lines} cases`);
  // Calibrate replays GETs twice and compares the replays with each other, so the current state is fine.
  const cal = await calibrate({ recording: rec, target: express.url });
  console.log(`  calibrated ${cal.checked} safe cases: ${cal.noisy} noisy`);
  // Traps: requests nobody recorded by hand (Unicode, big ids, __proto__, repeated params), answered by Express.
  const traps = await recordTraps({ recording: rec, target: express.url });
  console.log(`  ${traps.kept} trap cases added (${traps.unstable} unstable dropped), locked ${traps.locked.lock?.lines} cases`);
  // Express keeps running: held-out sends fresh requests to it and to Nest during the gate.

  step('gate the NestJS port (fresh process = same seed as the recording)');
  const nest = await start(nestDir, 'dist/main.js');
  const result = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: express.url, heldOut: 40 });
  printGate(result);
  ok = result.ok;

  // Demonstration, not part of the proof: replaying again against the same Nest process must fail, because
  // the POST already ran and the next user gets id 4, not 3. A gate that passed this would prove nothing.
  step('demonstration: replay again without restarting Nest (state moved on) - the gate must FAIL');
  const again = await gate({ recording: rec, target: nest.url, nest: nestDir });
  console.log(`  ${again.passed}/${again.total} cases match; first difference: ${again.failures[0] ? `${again.failures[0].method} ${again.failures[0].url} at ${again.failures[0].diff.at}: expected ${JSON.stringify(again.failures[0].diff.expected)}, got ${JSON.stringify(again.failures[0].diff.got)}` : 'none'}`);
  if (again.ok) {
    console.log('  unexpected: the gate passed a replay against changed state');
    ok = false;
  } else console.log('  failed as expected');
} catch (err) {
  console.error(`error: ${err.message}`);
  ok = false;
} finally {
  for (const c of children) await stop(c);
}
console.log(ok ? '\nPASS: the NestJS port matches every case recorded from the Express app.' : `\nFAIL (app logs: ${log})`);
process.exitCode = ok ? 0 : 1;
