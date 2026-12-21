#!/usr/bin/env node
// Real-world proof #6: TatriX/realworld-rust-rocket (commit 3e33934, examples/realworld-rust-legacy, Rocket
// 0.5.0-rc.1 + Diesel 1.4 + scrypt + jsonwebtoken 7 on PostgreSQL, the RealWorld "Conduit" API under /api) ported to
// NestJS + TypeORM (examples/realworld-rust-to-nest) and checked by the gate.
// A PostgreSQL container of its own (removed at the end); every app start gets a fresh database: the legacy app
// applies its Diesel migrations (run.sh), the port copies a template migrated the same way (start.sh).
// inputs (the official RealWorld Postman collection + Rocket/serde/Diesel-specific variety, scripts/realworld-rust-inputs.mjs)
// -> record a fresh legacy app (test-data Authorization headers kept, database dumped after every write) -> traps
// -> calibrate --fresh x3 (time fields and hash-set header orders, against freshly started legacy apps) -> gate a
// fresh Nest port with --capture id,token, --db-dump, the cheat scan and held-out against the recording app -> fuzz
// -> demonstration: NEST_VARIANT=wrong (GET /api/articles?author=..&tag=.. keeps articles matching both instead of
// either, a "fix" of the legacy's or_filter that changes what clients see) must FAIL.
// Setup builds the legacy app with the nightly toolchain its rust-toolchain file asks for (cargo + rustup needed,
// libpq from `pg_config --libdir`); later runs can pass --skip-setup.
// Usage: node scripts/try-realworld-rust.mjs [--skip-setup] [--mutate]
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
const legacyDir = path.join(root, 'examples', 'realworld-rust-legacy');
const nestDir = path.join(root, 'examples', 'realworld-rust-to-nest');
const capture = ['id', 'token'];
const container = 'na-rw-rust-try-pg';

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-realworld-rust-'));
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
      step('build the legacy app (cargo, nightly from rust-toolchain, upstream Cargo.lock, no random slug suffix), install + build the Nest port');
      const libpq = execSync('pg_config --libdir', { encoding: 'utf8' }).trim();
      execSync('cargo build --release --locked --no-default-features --quiet', { cwd: legacyDir, stdio: 'inherit', env: { ...process.env, PQ_LIB_DIR: libpq } });
      execSync('npm install --silent --no-audit --no-fund && npm run build --silent', { cwd: nestDir, stdio: 'inherit' });
    }
    if (!fs.existsSync(path.join(legacyDir, 'target', 'release', 'realworld')) || !fs.existsSync(path.join(nestDir, 'dist', 'main.js'))) throw new Error('run without --skip-setup once');

    step(`PostgreSQL in Docker (${container}), template database migrated by the legacy Diesel migrations`);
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
    for (const m of fs.readdirSync(path.join(legacyDir, 'migrations')).sort().filter((d) => fs.existsSync(path.join(legacyDir, 'migrations', d, 'up.sql'))))
      execFileSync('docker', ['exec', '-i', container, 'psql', '-q', '-U', 'postgres', '-d', 'rw_template', '-v', 'ON_ERROR_STOP=1'], { input: fs.readFileSync(path.join(legacyDir, 'migrations', m, 'up.sql')), stdio: ['pipe', 'ignore', 'inherit'] });

    step('inputs: the RealWorld Postman collection + Rocket/serde/Diesel-specific variety');
    const inputsFile = path.join(tmp, 'inputs.jsonl');
    fs.writeFileSync(inputsFile, execFileSync(process.execPath, [path.join(root, 'scripts', 'realworld-rust-inputs.mjs')], { encoding: 'utf8' }));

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
    // createdAt/updatedAt differ between two runs of the same app on the same requests (and rocket_cors lists methods
    // from a hash set): those become noise; ids and tokens are bound by --capture.
    for (let i = 1; i <= 3; i++) {
      const fresh = await start('legacy');
      const f = await calibrateFresh({ recording: rec, target: fresh.url, capture });
      console.log(`  calibrate --fresh ${i}: ${f.noisy} cases gained noisy fields${f.unstable.length ? `, ${f.unstable.length} answered with another status` : ''}`);
      if (f.unstable.length) throw new Error(`the legacy app answered differently on a fresh run: ${JSON.stringify(f.unstable[0])}`);
      await stopApp(fresh.child);
    }

    step('gate a fresh NestJS port (database compared after every write); fresh requests compared with the recording app live');
    const nest = await start('nest');
    const result = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: legacy.url, heldOut: 40, capture, framework: 'rocket', dbDump: dump(nest.db) });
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

    // Demonstration, not part of the proof: the API ORs the tag filter with the author filter; a port that ANDs them
    // (what the RealWorld spec means) changes what clients see. The gate must refuse it.
    step('demonstration: NEST_VARIANT=wrong (author AND tag instead of the legacy author OR tag) - the gate must FAIL');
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
  console.log(ok ? 'PASS: the NestJS port matches every case recorded from the Rust (Rocket) RealWorld app.' : `FAIL (app logs in ${tmp})`);
  process.exitCode = ok ? 0 : 1;
}

await main();
