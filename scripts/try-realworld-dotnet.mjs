#!/usr/bin/env node
// Real-world proof #4: realworld-apps/aspnetcore-realworld-example-app (commit 0b35992, examples/realworld-dotnet-legacy,
// ASP.NET Core 10 + Mediator feature folders + FluentValidation + EF Core/SQLite, the RealWorld "Conduit" API under /api)
// ported to NestJS + Prisma (examples/realworld-dotnet-to-nest) and checked by the gate.
// inputs (the official RealWorld Postman collection + ASP.NET-specific variety, scripts/realworld-dotnet-inputs.mjs)
// -> record a fresh ASP.NET app (test-data Authorization headers kept) -> traps -> calibrate -> calibrate --fresh x3
// (time fields, against freshly started ASP.NET apps) -> gate a fresh Nest port with --capture id,token, the cheat scan
// and held-out against the recording app -> fuzz
// -> demonstration: NEST_VARIANT=wrong (an empty bio is kept as "" instead of becoming null, a "fix" that changes
// what clients see) must FAIL.
// The legacy app's tokens live 5 minutes: held-out and fuzz send the recorded tokens to the recording app, so they
// run right after recording (a later run gets 401s from it where the port, holding fresh tokens, answers 200).
// Usage: node scripts/try-realworld-dotnet.mjs [--skip-setup] [--mutate]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record } from '../src/record.mjs';
import { calibrate, calibrateFresh } from '../src/calibrate.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { recordTraps } from '../src/probe.mjs';
import { fuzz } from '../src/fuzz.mjs';
import { mutate } from '../src/mutate.mjs';
import { driveInputs, readInputs } from '../src/inputs.mjs';
import { freePort, stopApp } from './try-json-server.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const legacyDir = path.join(root, 'examples', 'realworld-dotnet-legacy');
const nestDir = path.join(root, 'examples', 'realworld-dotnet-to-nest');
const dll = path.join(legacyDir, 'out', 'Conduit.dll');
const capture = ['id', 'token'];

// Each start is a fresh database: run.sh gives ASP.NET a new SQLite file, the port copies prisma/legacy-empty.db.
async function start(kind, { tmp, env = {} }) {
  const port = await freePort();
  const out = fs.openSync(path.join(tmp, 'apps.log'), 'a');
  const [cmd, args, cwd] = kind === 'legacy' ? [path.join(legacyDir, 'run.sh'), [], legacyDir] : [process.execPath, ['dist/main.js'], nestDir];
  const child = spawn(cmd, args, { cwd, env: { ...process.env, PORT: String(port), ...env }, detached: true, stdio: ['ignore', out, out] });
  const url = `http://127.0.0.1:${port}`;
  for (const until = Date.now() + 90_000; ; await new Promise((r) => setTimeout(r, 200))) {
    if (child.exitCode !== null) throw new Error(`${kind} exited with code ${child.exitCode} (log: ${tmp}/apps.log)`);
    if (await fetch(url + '/api/tags').then(() => true, () => false)) break;
    if (Date.now() > until) throw new Error(`${kind} did not start (log: ${tmp}/apps.log)`);
  }
  return { url, child };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-realworld-dotnet-'));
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
      step('build the ASP.NET app (dotnet), install + build the Nest port (Prisma client from prisma/schema.prisma)');
      execSync('dotnet build src/Conduit/Conduit.csproj -c Release -p:NuGetAudit=false -o out', { cwd: legacyDir, stdio: 'inherit' });
      execSync('npm install --silent --no-audit --no-fund', { cwd: nestDir, stdio: 'inherit' });
      execSync('npx prisma generate', { cwd: nestDir, stdio: 'inherit' });
      execSync('npx tsc -p .', { cwd: nestDir, stdio: 'inherit' });
    }
    if (!fs.existsSync(dll)) throw new Error(`no ${dll}: run without --skip-setup once`);

    step('inputs: the RealWorld Postman collection + ASP.NET-specific variety');
    const inputsFile = path.join(tmp, 'inputs.jsonl');
    fs.writeFileSync(inputsFile, execFileSync(process.execPath, [path.join(root, 'scripts', 'realworld-dotnet-inputs.mjs')], { encoding: 'utf8' }));

    step('record a fresh ASP.NET app (synthetic users: Authorization headers are kept)');
    const legacy = await run('legacy');
    const rec = path.join(tmp, 'recordings.jsonl');
    const recorder = await record({ target: legacy.url, port: 0, out: rec, legacy: legacyDir, redact: [] });
    const sent = await driveInputs(`http://127.0.0.1:${recorder.server.address().port}`, readInputs(inputsFile));
    const locked = await recorder.stop();
    if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
    console.log(`  ${sent.length} inputs sent, locked ${locked.lock.lines} cases`);
    const traps = await recordTraps({ recording: rec, target: legacy.url });
    console.log(`  ${traps.kept} trap cases added (${traps.unstable} unstable dropped), locked ${traps.locked.lock?.lines} cases`);
    const cal = await calibrate({ recording: rec, target: legacy.url });
    console.log(`  calibrated ${cal.checked} safe cases: ${cal.noisy} noisy`);
    // createdAt/updatedAt and the tokens differ between two runs of the same ASP.NET app on the same requests: those
    // fields become noise, nothing else.
    for (let i = 1; i <= 3; i++) {
      const fresh = await run('legacy');
      const f = await calibrateFresh({ recording: rec, target: fresh.url, capture });
      console.log(`  calibrate --fresh ${i}: ${f.noisy} cases gained noisy fields${f.unstable.length ? `, ${f.unstable.length} answered with another status` : ''}`);
      if (f.unstable.length) throw new Error(`ASP.NET answered differently on a fresh run: ${JSON.stringify(f.unstable[0])}`);
      await stopApp(fresh.child);
    }

    step('gate a fresh NestJS port; fresh requests compared with the recording ASP.NET app live');
    const nest = await run('nest');
    const result = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: legacy.url, heldOut: 40, capture, framework: 'aspnet' });
    printGate(result);
    ok = result.ok;

    step('fuzz: 20s of fresh variants against both');
    const f = await fuzz({ recording: rec, target: nest.url, legacy: legacy.url, seconds: 20 });
    console.log(`  ${f.tried} fresh requests (seed ${f.seed}): ${f.findings.length} kind(s) of difference`);
    for (const x of f.findings) console.log(`  - ${x.method} ${x.url} ${x.diff.kind}/${x.diff.class} at ${x.diff.at}`);
    ok &&= f.findings.length === 0;

    if (process.argv.includes('--mutate')) {
      step('mutate: would the recording notice a wrong port?');
      const m = await mutate({ nest: nestDir, recording: rec, start: 'npx tsc -p . && node dist/main.js', limit: 12, capture });
      console.log(`  ${m.detected}/${m.tried - m.invalid} mutants detected`);
    }

    // Demonstration, not part of the proof: the API turns an empty bio into null; a port that keeps "" changes what
    // clients see. The gate must refuse it.
    step('demonstration: NEST_VARIANT=wrong (an empty bio stays "") - the gate must FAIL');
    const wrong = await run('nest', { NEST_VARIANT: 'wrong' });
    const bad = await gate({ recording: rec, target: wrong.url, nest: nestDir, capture });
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
  console.log(ok ? 'PASS: the NestJS port matches every case recorded from the ASP.NET RealWorld app.' : `FAIL (app logs in ${tmp})`);
  process.exitCode = ok ? 0 : 1;
}

await main();
