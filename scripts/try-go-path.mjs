#!/usr/bin/env node
// Real-world proof #2: Go's standard library `path` package (go1.27.4, served unchanged over net/http by
// examples/go-path-legacy) ported to NestJS (examples/go-path-to-nest) and checked by the gate.
// inputs (Go's own test tables + generated + HTTP-level, scripts/go-path-inputs.mjs) -> record the Go service
// -> traps -> calibrate -> gate the Nest port with the cheat scan and held-out against the live Go service
// -> fuzz -> demonstration: NEST_VARIANT=wrong (a Clean that does not collapse "..") must FAIL.
// Usage: node scripts/try-go-path.mjs [--skip-setup] [--mutate]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record } from '../src/record.mjs';
import { calibrate } from '../src/calibrate.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { recordTraps } from '../src/probe.mjs';
import { fuzz } from '../src/fuzz.mjs';
import { mutate } from '../src/mutate.mjs';
import { driveInputs, readInputs } from '../src/inputs.mjs';
import { freePort, stopApp } from './try-json-server.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const legacyDir = path.join(root, 'examples', 'go-path-legacy');
const nestDir = path.join(root, 'examples', 'go-path-to-nest');
const bin = path.join(legacyDir, 'go-path-legacy');

async function start(kind, { tmp, env = {} }) {
  const port = await freePort();
  const out = fs.openSync(path.join(tmp, 'apps.log'), 'a');
  const [cmd, args, cwd] = kind === 'legacy' ? [bin, [], legacyDir] : [process.execPath, ['dist/main.js'], nestDir];
  const child = spawn(cmd, args, { cwd, env: { ...process.env, PORT: String(port), ...env }, detached: true, stdio: ['ignore', out, out] });
  const url = `http://127.0.0.1:${port}`;
  for (const until = Date.now() + 30_000; ; await new Promise((r) => setTimeout(r, 100))) {
    if (child.exitCode !== null) throw new Error(`${kind} exited with code ${child.exitCode} (log: ${tmp}/apps.log)`);
    if (await fetch(url + '/isabs?p=/').then((r) => r.ok, () => false)) break;
    if (Date.now() > until) throw new Error(`${kind} did not start (log: ${tmp}/apps.log)`);
  }
  return { url, child };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-go-path-'));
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
      step('build the Go service, install + build the Nest port');
      execFileSync('go', ['build', '-o', 'go-path-legacy', '.'], { cwd: legacyDir, stdio: 'inherit' });
      execSync('npm install --silent --no-audit --no-fund', { cwd: nestDir, stdio: 'inherit' });
      execSync('npx tsc -p .', { cwd: nestDir, stdio: 'inherit' });
    }
    if (!fs.existsSync(bin)) throw new Error(`no ${bin}: run without --skip-setup once`);

    step('inputs from Go\'s own test tables + generated variety');
    const inputsFile = path.join(tmp, 'inputs.jsonl');
    fs.writeFileSync(inputsFile, execFileSync(process.execPath, [path.join(root, 'scripts', 'go-path-inputs.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));

    step('record the Go service');
    const legacy = await run('legacy');
    const rec = path.join(tmp, 'recordings.jsonl');
    const recorder = await record({ target: legacy.url, port: 0, out: rec, legacy: legacyDir });
    const sent = await driveInputs(`http://127.0.0.1:${recorder.server.address().port}`, readInputs(inputsFile));
    const locked = await recorder.stop();
    if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
    const failed = sent.filter((r) => typeof r.status !== 'number');
    if (failed.length) throw new Error(`${failed.length} inputs got no answer, e.g. ${failed[0].method} ${failed[0].path}: ${failed[0].status}`);
    console.log(`  ${sent.length} inputs sent, locked ${locked.lock.lines} cases`);
    const traps = await recordTraps({ recording: rec, target: legacy.url });
    console.log(`  ${traps.kept} trap cases added (${traps.unstable} unstable dropped), locked ${traps.locked.lock?.lines} cases`);
    const cal = await calibrate({ recording: rec, target: legacy.url });
    console.log(`  calibrated ${cal.checked} safe cases: ${cal.noisy} noisy`);

    step('gate the NestJS port, fresh requests compared with the Go service live');
    const nest = await run('nest');
    const result = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: legacy.url, heldOut: 40, framework: 'nethttp' });
    printGate(result);
    ok = result.ok;

    step('fuzz: 20s of fresh variants against both');
    const f = await fuzz({ recording: rec, target: nest.url, legacy: legacy.url, seconds: 20 });
    console.log(`  ${f.tried} fresh requests (seed ${f.seed}): ${f.findings.length} kind(s) of difference`);
    for (const x of f.findings) console.log(`  - ${x.method} ${x.url} ${x.diff.kind}/${x.diff.class} at ${x.diff.at}`);
    ok &&= f.findings.length === 0;

    if (process.argv.includes('--mutate')) {
      step('mutate: would the recording notice a wrong port?');
      const m = await mutate({ nest: nestDir, recording: rec, start: 'npx tsc -p . && node dist/main.js', limit: 12 });
      console.log(`  ${m.detected}/${m.tried - m.invalid} mutants detected`);
    }

    // Demonstration, not part of the proof: a Clean that treats ".." as a plain name. The gate must refuse it.
    step('demonstration: NEST_VARIANT=wrong (Clean does not collapse "..") - the gate must FAIL');
    const wrong = await run('nest', { NEST_VARIANT: 'wrong' });
    const bad = await gate({ recording: rec, target: wrong.url, nest: nestDir });
    const d = bad.failures[0];
    console.log(`  ${bad.passed}/${bad.total} cases match; first difference: ${d ? `${d.method} ${d.url} at ${d.diff.at}: expected ${JSON.stringify(d.diff.expected)}, got ${JSON.stringify(d.diff.got)}` : 'none'}`);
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
  console.log(ok ? 'PASS: the NestJS port matches every case recorded from Go\'s path package.' : `FAIL (app logs in ${tmp})`);
  process.exitCode = ok ? 0 : 1;
}

await main();
