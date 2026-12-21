#!/usr/bin/env node
// One NestJS app on three HTTP adapters and three runtimes: GET /health of examples/express, ported to
// examples/health-to-nest, runs on Express, Fastify and node:http (ADAPTER=express|fastify|node) under Node.js, Bun and
// Deno (those installed). Each of the nine must pass the same recording; then bench times each against the Express
// app it replaces. bench is one client process: for throughput use a load tool (the README has autocannon numbers).
// record the legacy app (GET, HEAD, a query string, a conditional GET) -> for each runtime and adapter: gate, bench
// -> demonstration: NEST_VARIANT=wrong (no ETag, what Fastify and node:http do by default) must FAIL.
// --from elysia: the legacy app is Elysia on Bun instead (examples/elysia-health), the fastest framework there; the
// same NestJS app then keeps Elysia's answers (FROM=elysia: no ETag).
// Usage: node scripts/try-adapters.mjs [--from express|elysia] [--skip-setup] [--time SECONDS]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bench } from '../src/bench.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { record } from '../src/record.mjs';
import { freePort, stopApp } from './try-json-server.mjs';

const examples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : 'express';
const LEGACY = { express: { dir: 'express', script: 'app.js', label: 'Express 4 on Node', install: 'npm install --silent --no-audit --no-fund' }, elysia: { dir: 'elysia-health', script: 'app.ts', label: 'Elysia on Bun', install: 'bun install --silent', cmd: ['bun'] } }[from];
if (!LEGACY) throw new Error(`--from takes express or elysia, got "${from}"`);
const legacyDir = path.join(examples, LEGACY.dir);
const nestDir = path.join(examples, 'health-to-nest');
const seconds = Number(process.argv[process.argv.indexOf('--time') + 1]) || 8;
const ADAPTERS = ['express', 'fastify', 'node'];
// The same compiled files on each runtime (Deno reads them as CommonJS because package.json says so).
const RUNTIMES = { node: [process.execPath], bun: ['bun'], deno: ['deno', 'run', '-A'] };
const installed = (cmd) => cmd === process.execPath || spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0;

async function start(cwd, script, env, tmp, [cmd, ...args] = RUNTIMES.node) {
  const port = await freePort();
  const out = fs.openSync(path.join(tmp, 'apps.log'), 'a');
  const child = spawn(cmd, [...args, script], { cwd, env: { ...process.env, ...env, PORT: String(port) }, detached: true, stdio: ['ignore', out, out] });
  const url = `http://127.0.0.1:${port}`;
  for (const until = Date.now() + 30_000; ; await new Promise((r) => setTimeout(r, 50))) {
    if (child.exitCode !== null) throw new Error(`app exited with code ${child.exitCode} (log: ${tmp}/apps.log)`);
    if (await fetch(`${url}/health`).then(() => true, () => false)) break;
    if (Date.now() > until) throw new Error(`app did not start (log: ${tmp}/apps.log)`);
  }
  return { url, child };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-adapters-'));
const children = [];
const run = async (cwd, script, env, runtime) => {
  const app = await start(cwd, script, env, tmp, runtime);
  children.push(app.child);
  return app;
};
const step = (s) => console.log(`\n== ${s}`);
let ok = true;
try {
  if (!process.argv.includes('--skip-setup')) {
    step('install the Express app, install + build the Nest port');
    execSync(LEGACY.install, { cwd: legacyDir, stdio: 'inherit' });
    execSync('npm install --silent --no-audit --no-fund', { cwd: nestDir, stdio: 'inherit' });
    execSync('npx tsc -p .', { cwd: nestDir, stdio: 'inherit' });
  }

  step(`record GET /health of the legacy app (${LEGACY.label})`);
  const legacy = await run(legacyDir, LEGACY.script, {}, LEGACY.cmd);
  const rec = path.join(tmp, 'recordings.jsonl');
  const recorder = await record({ target: legacy.url, port: 0, out: rec, legacy: legacyDir });
  const proxy = `http://127.0.0.1:${recorder.server.address().port}`;
  const first = await fetch(`${proxy}/health`);
  const etag = first.headers.get('etag');
  for (const [method, p, headers] of [['HEAD', '/health'], ['GET', '/health?verbose=1'], ['GET', '/health/'], ['GET', '/health', { 'if-none-match': etag }], ['GET', '/health', { 'if-none-match': '"something-else"' }]]) {
    const r = await fetch(proxy + p, { method, headers });
    console.log(`  ${r.status} ${method} ${p}${headers ? ` (If-None-Match: ${headers['if-none-match']})` : ''}`);
  }
  const locked = await recorder.stop();
  if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
  console.log(`  locked ${locked.lock.lines} cases`);

  const rows = [];
  for (const [runtime, cmd] of Object.entries(RUNTIMES)) {
    if (!installed(cmd[0])) {
      console.log(`\n== ${runtime}: not installed, skipped`);
      continue;
    }
    step(`NestJS on ${runtime}: gate, then bench against the legacy app`);
    for (const adapter of ADAPTERS) {
      const nest = await run(nestDir, 'dist/main.js', { ADAPTER: adapter, FROM: from }, cmd);
      const g = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: legacy.url, heldOut: 20 });
      console.log(`  ${adapter.padEnd(8)} gate: ${g.ok ? 'pass' : 'FAIL'} ${g.passed}/${g.total} cases, held-out ${g.heldOut ? `${g.heldOut.compared - g.heldOut.failed}/${g.heldOut.compared}` : '-'}`);
      if (!g.ok) {
        ok = false;
        printGate(g);
      }
      const b = await bench({ recording: rec, target: nest.url, legacy: legacy.url, seconds });
      rows.push({ runtime, adapter, gate: g.ok, ...b.nest, legacy: b.legacy });
      await stopApp(nest.child);
    }
  }

  step(`bench (one client process, so the client is the limit on a route this small): 4 at a time, ${seconds}s each`);
  const line = (name, a, base) => `  ${name.padEnd(26)} ${String(a.rps).padStart(7)} ${String(a.p50).padStart(8)} ${String(a.p95).padStart(8)} ${String(a.p99).padStart(8)}   ${base ? `${(a.rps / base).toFixed(2)}x` : ''}${a.wrong ? `  (${a.wrong} wrong status)` : ''}`;
  console.log(`  ${'APP'.padEnd(26)} ${'REQ/S'.padStart(7)} ${'P50 ms'.padStart(8)} ${'P95 ms'.padStart(8)} ${'P99 ms'.padStart(8)}   vs legacy`);
  // The legacy app is timed once per adapter run; its median run stands for it.
  const legacyRuns = rows.map((r) => r.legacy).sort((a, b) => a.rps - b.rps);
  const base = legacyRuns[Math.floor(legacyRuns.length / 2)];
  console.log(line(`legacy: ${LEGACY.label}`, base));
  for (const r of rows) console.log(line(`NestJS ${r.runtime} + ${r.adapter}${r.gate ? '' : ' (FAILED)'}`, r, base.rps));

  // Demonstration, not part of the proof: Fastify sends no ETag and answers /health/ with 404 by default. The gate
  // must refuse a port that keeps those defaults.
  step('demonstration: ADAPTER=fastify NEST_VARIANT=wrong (the adapter\'s own defaults) - the gate must FAIL');
  const wrong = await run(nestDir, 'dist/main.js', { ADAPTER: 'fastify', NEST_VARIANT: 'wrong', FROM: from });
  const bad = await gate({ recording: rec, target: wrong.url, nest: nestDir });
  console.log(`  ${bad.passed}/${bad.total} cases match`);
  for (const x of bad.groups.slice(0, 4)) console.log(`  - ${x.kind}/${x.class} at ${x.at} (${x.count} case${x.count > 1 ? 's' : ''}): expected ${JSON.stringify(x.example.diff.expected)}, got ${JSON.stringify(x.example.diff.got)}`);
  if (bad.ok) {
    console.log('  unexpected: the gate passed');
    ok = false;
  } else console.log('  failed as expected');
} catch (err) {
  console.error(`error: ${err.stack}`);
  ok = false;
} finally {
  for (const c of children) await stopApp(c);
}
console.log(ok ? '\nPASS: the NestJS app answers GET /health like the legacy app on every runtime and adapter tried.' : `\nFAIL (recording and app logs in ${tmp})`);
process.exitCode = ok ? 0 : 1;
