#!/usr/bin/env node
// Real-world proof: typicode/json-server (commit 89a34a4, examples/json-server-legacy) ported to NestJS
// (examples/json-server-to-nest) and checked by the gate.
// fresh legacy -> record examples/json-server-to-nest/inputs.jsonl through the proxy -> lock -> traps -> calibrate
// -> fresh legacy again, replay the recording to it (it must pass its own recording, and ends in the same state
// as the port will) -> fresh Nest -> gate with the cheat scan and held-out against that legacy
// -> demonstration: NEST_VARIANT=wrong (Nest's own JSON body parser) must FAIL.
// Usage: node scripts/try-json-server.mjs [--skip-setup] [--mutate]
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { record } from '../src/record.mjs';
import { calibrate } from '../src/calibrate.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { recordTraps } from '../src/probe.mjs';
import { mutate } from '../src/mutate.mjs';

const examples = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
export const legacyDir = path.join(examples, 'json-server-legacy');
export const nestDir = path.join(examples, 'json-server-to-nest');
const fixture = path.join(nestDir, 'fixtures', 'db.json');

// Sends inputs.jsonl in order. "save": "p1" keeps the id the server returned; "{{p1}}" uses it later.
// Writes wait longer: json-server reloads its file after each write (see the comment in README of the port).
export async function drive(base, file = path.join(nestDir, 'inputs.jsonl'), { pace = 20, log = () => {} } = {}) {
  const saved = {};
  const fill = (s) => s?.replace(/\{\{(\w+)\}\}/g, (_, k) => saved[k]);
  const inputs = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  for (const i of inputs) {
    const res = await fetch(base + fill(i.url), { method: i.method, headers: i.headers ?? {}, body: i.body == null ? undefined : fill(i.body) });
    const text = await res.text();
    if (i.save) saved[i.save] = JSON.parse(text).id;
    log(`  ${res.status} ${i.method} ${fill(i.url)}${i.body != null ? ` ${fill(i.body).slice(0, 40)}` : ''}`);
    await new Promise((r) => setTimeout(r, ['GET', 'HEAD', 'OPTIONS'].includes(i.method) ? pace : pace + 120));
  }
  return inputs.length;
}

export const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function waitForPort(port, child, log, ms = 30_000) {
  for (const until = Date.now() + ms; Date.now() < until; await new Promise((r) => setTimeout(r, 100))) {
    if (child.exitCode !== null) throw new Error(`app exited with code ${child.exitCode} (log: ${log})`);
    const ok = await new Promise((r) => {
      const s = net.connect(port, '127.0.0.1', () => (s.end(), r(true)));
      s.on('error', () => r(false));
    });
    if (ok) return;
  }
  throw new Error(`port ${port} not open after ${ms / 1000}s (log: ${log})`);
}

// Each start gets its own copy of the fixture database: both apps write to it.
export async function startApp(kind, { tmp, env = {} }) {
  const port = await freePort();
  const db = path.join(fs.mkdtempSync(path.join(tmp, `${kind}-`)), 'db.json');
  fs.copyFileSync(fixture, db);
  const log = path.join(tmp, 'apps.log');
  const out = fs.openSync(log, 'a');
  // json-server serves ./public from its working directory, so it runs in its own folder; so does the port.
  const [cwd, args] = kind === 'legacy' ? [legacyDir, ['src/bin.ts', db, '--port', String(port)]] : [nestDir, ['dist/main.js', db]];
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, PORT: String(port), ...env }, detached: true, stdio: ['ignore', out, out] });
  await waitForPort(port, child, log);
  return { url: `http://127.0.0.1:${port}`, child, db };
}
export async function stopApp(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {}
  if (child.exitCode === null && !child.signalCode) await new Promise((r) => child.once('exit', r));
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-json-server-'));
  const children = [];
  const start = async (kind, env) => {
    const app = await startApp(kind, { tmp, env });
    children.push(app.child);
    return app;
  };
  const step = (s) => console.log(`\n== ${s}`);
  const t0 = Date.now();
  let ok = false;
  try {
    if (!process.argv.includes('--skip-setup')) {
      step('install + build');
      if (!fs.existsSync(path.join(legacyDir, 'node_modules'))) execSync('npx -y pnpm@10 install --frozen-lockfile --ignore-scripts', { cwd: legacyDir, stdio: 'inherit' });
      execSync('npm install --silent --no-audit --no-fund', { cwd: nestDir, stdio: 'inherit' });
      execSync('npx tsc -p .', { cwd: nestDir, stdio: 'inherit' });
    }

    step('record the real json-server');
    const legacy = await start('legacy');
    const rec = path.join(tmp, 'recordings.jsonl');
    const proxyPort = await freePort();
    const recorder = await record({ target: legacy.url, port: proxyPort, out: rec, legacy: legacyDir });
    const n = await drive(`http://127.0.0.1:${proxyPort}`);
    const locked = await recorder.stop();
    if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
    console.log(`  ${n} inputs sent, locked ${locked.lock.lines} cases`);
    const traps = await recordTraps({ recording: rec, target: legacy.url });
    console.log(`  ${traps.kept} trap cases added (${traps.unstable} unstable dropped), locked ${traps.locked.lock?.lines} cases`);
    const cal = await calibrate({ recording: rec, target: legacy.url });
    console.log(`  calibrated ${cal.checked} safe cases: ${cal.noisy} noisy`);
    await stopApp(legacy.child);

    // json-server gives every created item a random id: --capture id binds the port's id to the recorded one.
    step('fresh json-server replays its own recording (same requests, same answers; ends where the port will)');
    const legacy2 = await start('legacy');
    const self = await gate({ recording: rec, target: legacy2.url, capture: ['id'] });
    console.log(`  ${self.passed}/${self.total} cases match${self.ok ? '' : `; first difference: ${JSON.stringify(self.failures[0])}`}`);
    if (!self.ok) throw new Error('json-server does not answer its own recording the same way twice');

    step('gate the NestJS port (fresh database), fresh requests compared with json-server live');
    const nest = await start('nest');
    const result = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: legacy2.url, heldOut: 40, capture: ['id'], framework: 'express' });
    printGate(result);
    ok = result.ok;

    if (process.argv.includes('--mutate')) {
      step('mutate: would the recording notice a wrong port?');
      const m = await mutate({ nest: nestDir, recording: rec, start: 'cp fixtures/db.json db.run.json && node dist/main.js db.run.json', limit: 12, capture: ['id'] });
      console.log(`  ${m.detected}/${m.tried - m.invalid} mutants detected`);
      ok &&= m.ok;
    }

    // Demonstration, not part of the proof: a port that keeps Nest's default JSON body parser answers malformed
    // bodies with Nest's 400 instead of json-server's 500 and V8's message. The gate must refuse it.
    step('demonstration: NEST_VARIANT=wrong (Nest default body parser) - the gate must FAIL');
    const wrong = await start('nest', { NEST_VARIANT: 'wrong' });
    const bad = await gate({ recording: rec, target: wrong.url, nest: nestDir, capture: ['id'] });
    const f = bad.failures[0];
    console.log(`  ${bad.passed}/${bad.total} cases match; first difference: ${f ? `${f.method} ${f.url} at ${f.diff.at}: expected ${JSON.stringify(f.diff.expected)}, got ${JSON.stringify(f.diff.got)}` : 'none'}`);
    if (bad.ok) {
      console.log('  unexpected: the gate passed the wrong port');
      ok = false;
    } else console.log('  failed as expected');
  } catch (err) {
    console.error(`error: ${err.message}`);
    ok = false;
  } finally {
    for (const c of children) await stopApp(c);
  }
  console.log(`\n${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(ok ? 'PASS: the NestJS port matches every case recorded from json-server.' : `FAIL (app logs in ${tmp})`);
  process.exitCode = ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
