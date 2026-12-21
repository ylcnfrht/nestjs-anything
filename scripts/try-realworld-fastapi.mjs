#!/usr/bin/env node
// Real-world proof #5: nsidnev/fastapi-realworld-example-app (commit 029eb77, examples/realworld-fastapi-legacy,
// FastAPI 0.79 + pydantic 1.9 + asyncpg/aiosql raw SQL + alembic on PostgreSQL, the RealWorld "Conduit" API under
// /api) ported to NestJS + Drizzle (examples/realworld-fastapi-to-nest) and checked by the gate.
// A PostgreSQL container of its own (removed at the end); every app start gets a fresh database: the legacy app
// migrates it with alembic (run.sh), the port copies a template migrated the same way (start.sh).
// inputs (the official RealWorld Postman collection + FastAPI/pydantic-specific variety, scripts/realworld-fastapi-inputs.mjs)
// -> record a fresh legacy app (test-data Authorization headers kept, database dumped after every write) -> traps
// -> calibrate --fresh x3 (time fields, against freshly started legacy apps) -> gate a fresh Nest port with
// --capture id,token, --db-dump, the cheat scan and held-out against the recording app -> fuzz
// -> demonstration: NEST_VARIANT=wrong (an empty bio clears the bio instead of keeping the old one, a "fix" that
// changes what clients see) must FAIL.
// Usage: node scripts/try-realworld-fastapi.mjs [--skip-setup] [--mutate]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { record } from '../src/record.mjs';
import { calibrateFresh } from '../src/calibrate.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { recordTraps } from '../src/probe.mjs';
import { fuzz } from '../src/fuzz.mjs';
import { mutate } from '../src/mutate.mjs';
import { driveInputs, readInputs } from '../src/inputs.mjs';
import { freePort, stopApp } from './try-json-server.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const legacyDir = path.join(root, 'examples', 'realworld-fastapi-legacy');
const nestDir = path.join(root, 'examples', 'realworld-fastapi-to-nest');
const capture = ['id', 'token'];
const container = 'na-rw-fastapi-try-pg';

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-realworld-fastapi-'));
  const children = [];
  const step = (s) => console.log(`\n== ${s}`);
  const t0 = Date.now();
  const pgPort = await freePort();
  const pg = { PG_CONTAINER: container, PG_PORT: String(pgPort) };
  let n = 0;
  const dbName = (kind) => `${kind}_${process.pid}_${++n}`;
  const dump = (db) => `DUMP_DB=${db} PG_CONTAINER=${container} ${path.join(nestDir, 'db-dump.sh')}`;
  // Each start is a fresh database; returns the app's URL, process and database name.
  async function start(kind, env = {}) {
    const port = await freePort();
    const db = dbName(kind);
    const out = fs.openSync(path.join(tmp, 'apps.log'), 'a');
    const script = kind === 'legacy' ? path.join(legacyDir, 'run.sh') : path.join(nestDir, 'start.sh');
    const child = spawn(script, [], { env: { ...process.env, ...pg, PORT: String(port), DB_NAME: db, ...env }, detached: true, stdio: ['ignore', out, out] });
    children.push(child);
    const url = `http://127.0.0.1:${port}`;
    for (const until = Date.now() + 90_000; ; await new Promise((r) => setTimeout(r, 200))) {
      if (child.exitCode !== null) throw new Error(`${kind} exited with code ${child.exitCode} (log: ${tmp}/apps.log)`);
      if (await fetch(url + '/api/tags').then(() => true, () => false)) break;
      if (Date.now() > until) throw new Error(`${kind} did not start (log: ${tmp}/apps.log)`);
    }
    return { url, child, db };
  }
  let ok = false;
  try {
    if (!process.argv.includes('--skip-setup')) {
      step('set up the legacy app (Python 3.9 venv from poetry.lock with uv), install + build the Nest port');
      execSync('uv venv -q --python 3.9 .venv && uv pip install -q --python .venv/bin/python -r requirements.lock.txt', { cwd: legacyDir, stdio: 'inherit' });
      execSync('npm install --silent --no-audit --no-fund && npm run build --silent', { cwd: nestDir, stdio: 'inherit' });
    }
    if (!fs.existsSync(path.join(legacyDir, '.venv')) || !fs.existsSync(path.join(nestDir, 'dist', 'main.js'))) throw new Error('run without --skip-setup once');

    step(`PostgreSQL in Docker (${container}), template database migrated by the legacy alembic migrations`);
    execFileSync('docker', ['run', '-d', '--name', container, '-e', 'POSTGRES_PASSWORD=postgres', '-p', `127.0.0.1:${pgPort}:5432`, 'postgres:16-alpine'], { stdio: 'ignore' });
    for (const until = Date.now() + 60_000; ; await new Promise((r) => setTimeout(r, 500))) {
      try {
        execFileSync('docker', ['exec', container, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-c', 'select 1'], { stdio: 'ignore' });
        break;
      } catch {
        if (Date.now() > until) throw new Error('PostgreSQL did not start');
      }
    }
    execFileSync('docker', ['exec', container, 'createdb', '-U', 'postgres', 'rw_template']);
    execSync('.venv/bin/alembic upgrade head', { cwd: legacyDir, stdio: 'ignore', env: { ...process.env, DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${pgPort}/rw_template`, SECRET_KEY: 'x' } });

    step('inputs: the RealWorld Postman collection + FastAPI/pydantic-specific variety');
    const inputsFile = path.join(tmp, 'inputs.jsonl');
    fs.writeFileSync(inputsFile, execFileSync(process.execPath, [path.join(root, 'scripts', 'realworld-fastapi-inputs.mjs')], { encoding: 'utf8' }));

    step('record a fresh legacy app (synthetic users: Authorization headers are kept; database dumped after each write)');
    const legacy = await start('legacy');
    const rec = path.join(tmp, 'recordings.jsonl');
    const recorder = await record({ target: legacy.url, port: 0, out: rec, legacy: legacyDir, redact: [], dbDump: dump(legacy.db) });
    const sent = await driveInputs(`http://127.0.0.1:${recorder.server.address().port}`, readInputs(inputsFile));
    const locked = await recorder.stop();
    if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
    console.log(`  ${sent.length} inputs sent, locked ${locked.lock.lines} cases`);
    const traps = await recordTraps({ recording: rec, target: legacy.url });
    console.log(`  ${traps.kept} trap cases added (${traps.unstable} unstable dropped), locked ${traps.locked.lock?.lines} cases`);
    // createdAt/updatedAt and the tokens differ between two runs of the same app on the same requests: those
    // fields become noise, nothing else.
    for (let i = 1; i <= 3; i++) {
      const fresh = await start('legacy');
      const f = await calibrateFresh({ recording: rec, target: fresh.url, capture });
      console.log(`  calibrate --fresh ${i}: ${f.noisy} cases gained noisy fields${f.unstable.length ? `, ${f.unstable.length} answered with another status` : ''}`);
      if (f.unstable.length) throw new Error(`the legacy app answered differently on a fresh run: ${JSON.stringify(f.unstable[0])}`);
      await stopApp(fresh.child);
    }

    step('gate a fresh NestJS port (database compared after every write); fresh requests compared with the recording app live');
    const nest = await start('nest');
    const result = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: legacy.url, heldOut: 40, capture, framework: 'fastapi', dbDump: dump(nest.db) });
    printGate(result);
    ok = result.ok;

    step('fuzz: 20s of fresh variants against both');
    const f = await fuzz({ recording: rec, target: nest.url, legacy: legacy.url, seconds: 20 });
    console.log(`  ${f.tried} fresh requests (seed ${f.seed}): ${f.findings.length} kind(s) of difference`);
    for (const x of f.findings) console.log(`  - ${x.method} ${x.url} ${x.diff.kind}/${x.diff.class} at ${x.diff.at}`);
    ok &&= f.findings.length === 0;

    if (process.argv.includes('--mutate')) {
      step('mutate: would the recording notice a wrong port?');
      const m = await mutate({ nest: nestDir, recording: rec, start: `npm run build --silent && PG_CONTAINER=${container} PG_PORT=${pgPort} ./start.sh`, limit: 12, capture });
      console.log(`  ${m.detected}/${m.tried - m.invalid} mutants detected`);
    }

    // Demonstration, not part of the proof: the API keeps the old bio when an empty one is sent; a port that stores
    // the empty bio changes what clients see. The gate must refuse it.
    step('demonstration: NEST_VARIANT=wrong (an empty bio is stored instead of keeping the old one) - the gate must FAIL');
    const wrong = await start('nest', { NEST_VARIANT: 'wrong' });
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
    try {
      execFileSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
    } catch {}
  }
  console.log(`\n${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(ok ? 'PASS: the NestJS port matches every case recorded from the FastAPI RealWorld app.' : `FAIL (app logs in ${tmp})`);
  process.exitCode = ok ? 0 : 1;
}

await main();
