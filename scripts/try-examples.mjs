#!/usr/bin/env node
// Runs each example app for real and checks nestjs-anything against it:
// setup -> start -> record through the proxy -> lock + calibrate -> gate against itself -> analyze covers every request.
// Usage: node scripts/try-examples.mjs [name-filter...] [--skip-setup]
// Each examples/<dir>/try.json: { framework, setup?: string[], start: string, stop?: string, ready?: path, env?: {}, timeout?: s,
//   requests: [[method, path, body?, "unrouted"?]] }
// ${PORT} in start/env is replaced by a free port.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record } from '../src/record.mjs';
import { calibrate } from '../src/calibrate.mjs';
import { gate } from '../src/gate.mjs';
import { analyze } from '../src/analyze.mjs';
import { routeMatches } from '../src/lib.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples');
const args = process.argv.slice(2);
const skipSetup = args.includes('--skip-setup');
const filters = args.filter((a) => !a.startsWith('--'));
const dirs = fs
  .readdirSync(root)
  .filter((d) => fs.existsSync(path.join(root, d, 'try.json')))
  .filter((d) => !filters.length || filters.some((f) => d.includes(f)));

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
async function waitForPort(port, ms, child) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`exited with code ${child.exitCode}`);
    const ok = await new Promise((r) => {
      const s = net.connect(port, '127.0.0.1', () => (s.end(), r(true)));
      s.on('error', () => r(false));
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`port ${port} not open after ${ms / 1000}s`);
}
const sub = (s, port) => s.replaceAll('${PORT}', String(port));

const results = [];
for (const dir of dirs) {
  const cwd = path.join(root, dir);
  const cfg = JSON.parse(fs.readFileSync(path.join(cwd, 'try.json'), 'utf8'));
  const row = { example: dir, framework: cfg.framework };
  const log = path.join(os.tmpdir(), `try-${dir}.log`);
  let child;
  try {
    if (!skipSetup) for (const cmd of cfg.setup ?? []) execSync(cmd, { cwd, stdio: ['ignore', fs.openSync(log, 'a'), fs.openSync(log, 'a')], timeout: 900_000 });
    const start = async () => {
      const port = await freePort();
      const env = { ...process.env, PORT: String(port), ...Object.fromEntries(Object.entries(cfg.env ?? {}).map(([k, v]) => [k, sub(v, port)])) };
      child = spawn('sh', ['-c', `exec ${sub(cfg.start, port)}`], { cwd, env, detached: true, stdio: ['ignore', fs.openSync(log, 'a'), fs.openSync(log, 'a')] });
      await waitForPort(port, (cfg.timeout ?? 60) * 1000, child);
      const url = `http://127.0.0.1:${port}`;
      // Port forwarders (docker) open the port before the app answers: wait for a real response.
      for (const until = Date.now() + (cfg.timeout ?? 60) * 1000; cfg.ready && Date.now() < until; await new Promise((r) => setTimeout(r, 500)))
        if (await fetch(url + cfg.ready).then((r) => r.status < 500, () => false)) break;
      await new Promise((r) => setTimeout(r, 500));
      if (child.exitCode !== null) throw new Error(`exited with code ${child.exitCode} after opening the port`);
      return url;
    };
    const kill = async () => {
      if (cfg.stop) execSync(cfg.stop, { cwd, stdio: 'ignore' });
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {}
      await new Promise((r) => (child.exitCode !== null || child.signalCode ? r() : child.once('exit', r)));
    };
    let target = await start();

    const rec = path.join(fs.mkdtempSync(path.join(os.tmpdir(), `try-${dir}-`)), 'rec.jsonl');
    const proxyPort = await freePort();
    const { stop } = await record({ target, port: proxyPort, out: rec, legacy: cwd });
    const statuses = [];
    for (const [method, p, body] of cfg.requests) {
      const res = await fetch(`http://127.0.0.1:${proxyPort}${p}`, {
        method,
        redirect: 'manual',
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      await res.arrayBuffer();
      statuses.push(res.status);
    }
    const locked = await stop();
    // Replay from the same starting state the recording began with.
    await kill();
    target = await start();
    const cal = await calibrate({ recording: rec, target });
    const g = await gate({ recording: rec, target });

    const routes = analyze(cwd, cfg.framework);
    const unmatched = cfg.requests
      .filter((r) => r[3] !== 'unrouted')
      .filter(([method, p]) => !routes.some((rt) => routeMatches(rt, method, p)))
      .map(([m, p]) => `${m} ${p}`);
    Object.assign(row, {
      statuses: statuses.join(' '),
      lock: locked.ok ? 'ok' : 'FAIL',
      noisy: cal.noisy,
      gate: g.ok ? `pass ${g.passed}/${g.total}` : `FAIL ${g.passed}/${g.total} ${g.failures.map((f) => `${f.method} ${f.url} ${f.diff.at}`).join('; ')}`,
      routes: routes.length,
      coverage: unmatched.length ? `MISSING ${unmatched.join(', ')}` : 'all requests routed',
    });
  } catch (err) {
    row.error = `${err.message.split('\n')[0]} (log: ${log})`;
  } finally {
    if (cfg.stop) execSync(cfg.stop, { cwd, stdio: 'ignore' });
    if (child?.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {}
    }
  }
  results.push(row);
  console.log(JSON.stringify(row));
}
const bad = results.filter((r) => r.error || r.lock !== 'ok' || !r.gate?.startsWith('pass') || r.coverage !== 'all requests routed');
console.log(`\n${results.length - bad.length}/${results.length} examples ok`);
process.exitCode = bad.length ? 1 : 0;
