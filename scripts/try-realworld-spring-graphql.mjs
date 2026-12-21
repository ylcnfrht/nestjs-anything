#!/usr/bin/env node
// Real-world proof #3, part two: the GraphQL API of the Spring RealWorld app (Netflix DGS at /graphql,
// examples/realworld-spring-legacy) ported into the same NestJS app as its REST API (examples/realworld-spring-to-nest,
// @nestjs/graphql with Apollo, schema-first), and both checked by one gate on one recording.
// inputs: the REST inputs (scripts/realworld-inputs.mjs), then every GraphQL root field (scripts/realworld-graphql-inputs.mjs)
// -> record one fresh Spring app -> traps (documents and variables by the schema's types) -> calibrate
// -> calibrate --fresh x3 -> gate every GraphQL route alone (--route "QUERY article" with the other writes replayed)
// -> full gate (REST + GraphQL) with held-out against the recording Spring app -> fuzz
// -> demonstration: NEST_VARIANT=wrong (anonymous readers get the real favoritesCount) must FAIL.
// Usage: node scripts/try-realworld-spring-graphql.mjs [--skip-setup] [--mutate] [--fuzz SECONDS]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.mjs';
import { record } from '../src/record.mjs';
import { calibrate, calibrateFresh } from '../src/calibrate.mjs';
import { gate, printGate } from '../src/gate.mjs';
import { recordTraps } from '../src/probe.mjs';
import { fuzz } from '../src/fuzz.mjs';
import { mutate } from '../src/mutate.mjs';
import { driveInputs, readInputs } from '../src/inputs.mjs';
import { isGqlRoute } from '../src/graphql.mjs';
import { readJsonl } from '../src/lib.mjs';
import { freePort, stopApp } from './try-json-server.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const legacyDir = path.join(root, 'examples', 'realworld-spring-legacy');
const nestDir = path.join(root, 'examples', 'realworld-spring-to-nest');
const jar = path.join(legacyDir, 'target', 'spring-boot-realworld-example-app-0.0.1-SNAPSHOT.jar');
// Ids, tokens and paging cursors (times in ms) differ between the two apps: bound by name, also in later requests.
const capture = ['id', 'token', 'cursor', 'startCursor', 'endCursor', 'after', 'before'];
const fuzzSeconds = Number(process.argv[process.argv.indexOf('--fuzz') + 1]) || 20;

// Each start is a fresh database: run.sh gives Spring a new SQLite file, the port copies prisma/legacy-empty.db.
async function start(kind, { tmp, env = {} }) {
  const port = await freePort();
  const out = fs.openSync(path.join(tmp, 'apps.log'), 'a');
  const [cmd, args, cwd] = kind === 'legacy' ? [path.join(legacyDir, 'run.sh'), [], legacyDir] : [process.execPath, ['dist/main.js'], nestDir];
  const child = spawn(cmd, args, { cwd, env: { ...process.env, PORT: String(port), ...env }, detached: true, stdio: ['ignore', out, out] });
  const url = `http://127.0.0.1:${port}`;
  for (const until = Date.now() + 90_000; ; await new Promise((r) => setTimeout(r, 200))) {
    if (child.exitCode !== null) throw new Error(`${kind} exited with code ${child.exitCode} (log: ${tmp}/apps.log)`);
    if (await fetch(url + '/tags').then(() => true, () => false)) break;
    if (Date.now() > until) throw new Error(`${kind} did not start (log: ${tmp}/apps.log)`);
  }
  return { url, child };
}

// A real token of this app with its signature changed (same length), on REST and GraphQL. Not a recorded case: tokens
// are bound by name, so a forged copy of the legacy app's token means nothing to the port.
async function forgedToken(url) {
  const call = async (p, token, body) => {
    const r = await fetch(url + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Token ${token}` } : {}) }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.text() };
  };
  const made = await call('/users', null, { user: { email: 'forged@example.test', username: 'forged_check', password: 'Synthetic-pass-9' } });
  const token = JSON.parse(made.body).user.token;
  const [head, claims, sig] = token.split('.');
  const forged = `${head}.${claims}.${sig[0] === 'A' ? 'B' : 'A'}${sig.slice(1)}`;
  const me = { query: '{ me { username } }' };
  return { real: (await call('/user', token)).status, forged: [await call('/user', forged), await call('/graphql', forged, me)] };
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'try-realworld-spring-graphql-'));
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
      step('build the Spring app (Maven), install + build the Nest port (npm, Prisma client, tsc)');
      execSync('mvn -q -Dmaven.test.skip=true package', { cwd: legacyDir, stdio: 'inherit' });
      execSync('npm install --silent --no-audit --no-fund', { cwd: nestDir, stdio: 'inherit' });
      execSync('npx prisma generate', { cwd: nestDir, stdio: 'inherit' });
      execSync('npx tsc -p .', { cwd: nestDir, stdio: 'inherit' });
    }
    if (!fs.existsSync(jar)) throw new Error(`no ${jar}: run without --skip-setup once`);

    step('inputs: the REST inputs, then every GraphQL root field');
    const inputsFile = path.join(tmp, 'inputs.jsonl');
    const gen = (s) => execFileSync(process.execPath, [path.join(root, 'scripts', s)], { encoding: 'utf8' });
    fs.writeFileSync(inputsFile, gen('realworld-inputs.mjs') + gen('realworld-graphql-inputs.mjs'));

    step('record one fresh Spring app, REST and GraphQL together (synthetic users: Authorization headers are kept)');
    const legacy = await run('legacy');
    const rec = path.join(tmp, 'recordings.jsonl');
    const recorder = await record({ target: legacy.url, port: 0, out: rec, legacy: legacyDir, redact: [] });
    const sent = await driveInputs(`http://127.0.0.1:${recorder.server.address().port}`, readInputs(inputsFile));
    const locked = await recorder.stop();
    if (!locked.ok) throw new Error(`recording not locked: ${locked.reason}`);
    const gqlCases = readJsonl(rec).filter((c) => c.type === 'graphql').length;
    console.log(`  ${sent.length} inputs sent, locked ${locked.lock.lines} cases (${gqlCases} GraphQL)`);
    const traps = await recordTraps({ recording: rec, target: legacy.url, max: 400 });
    console.log(`  ${traps.kept} trap cases added (${traps.unstable} unstable dropped), locked ${traps.locked.lock?.lines} cases, ${readJsonl(rec).filter((c) => c.type === 'graphql' && c.source === 'trap').length} of the traps are GraphQL`);
    const cal = await calibrate({ recording: rec, target: legacy.url });
    console.log(`  calibrated ${cal.checked} safe cases: ${cal.noisy} noisy`);
    // createdAt, cursors, error timestamps, the order of Bean Validation violations and of tags in a feed differ
    // between two runs of the same Spring app on the same requests: those fields become noise, nothing else. The last
    // run uses another JVM identity-hash mode: one Java error text prints a class loader's hash, which is otherwise
    // the same in every run on one machine.
    for (let i = 1; i <= 3; i++) {
      const fresh = await run('legacy', i === 3 ? { JAVA_TOOL_OPTIONS: '-XX:+UnlockExperimentalVMOptions -XX:hashCode=2' } : {});
      const f = await calibrateFresh({ recording: rec, target: fresh.url, capture });
      console.log(`  calibrate --fresh ${i}: ${f.noisy} cases gained noisy fields${f.unstable.length ? `, ${f.unstable.length} answered with another status` : ''}`);
      if (f.unstable.length) throw new Error(`Spring answered differently on a fresh run: ${JSON.stringify(f.unstable[0])}`);
      await stopApp(fresh.child);
    }

    step('gate each GraphQL route alone (the other recorded writes are replayed, not compared)');
    const gqlRoutes = analyze(legacyDir, 'spring').filter(isGqlRoute);
    ok = true;
    for (const r of gqlRoutes) {
      const nest = await run('nest');
      const one = await gate({ recording: rec, target: nest.url, nest: nestDir, route: r, capture, framework: 'spring', replayWrites: true });
      await stopApp(nest.child);
      console.log(`  ${one.ok ? 'pass' : 'FAIL'}  ${`${r.method} ${r.path}`.padEnd(28)} ${one.passed}/${one.total} cases`);
      if (!one.ok) {
        ok = false;
        printGate(one);
      }
    }

    step('full gate of a fresh NestJS app: REST and GraphQL, with fresh requests compared with the recording Spring app live');
    const nest = await run('nest');
    const result = await gate({ recording: rec, target: nest.url, nest: nestDir, legacy: legacy.url, heldOut: 40, capture, framework: 'spring' });
    printGate(result);
    ok &&= result.ok;

    step(`fuzz: ${fuzzSeconds}s of fresh variants (REST paths and GraphQL queries) against both`);
    const f = await fuzz({ recording: rec, target: nest.url, legacy: legacy.url, seconds: fuzzSeconds });
    console.log(`  ${f.tried} fresh requests (seed ${f.seed}${f.unstable ? `, ${f.unstable} skipped: Spring answered differently twice` : ''}): ${f.findings.length} kind(s) of difference`);
    for (const x of f.findings) console.log(`  - ${x.method} ${x.url}${x.graphql ? ` ${x.graphql.op} ${x.graphql.fields.join(',')}` : ''} ${x.diff.kind}/${x.diff.class} at ${x.diff.at}: expected ${JSON.stringify(x.diff.expected)}, got ${JSON.stringify(x.diff.got)}${x.graphql ? `\n    ${x.curl}` : ''}`);
    ok &&= f.findings.length === 0;

    step('forged token: a real token with a changed signature must be refused by both, with the same answer');
    const [fl, fn] = [await forgedToken(legacy.url), await forgedToken(nest.url)];
    const sameForged = fl.real === 200 && fn.real === 200 && fl.forged[0].status === 401 && JSON.stringify(fl.forged) === JSON.stringify(fn.forged);
    console.log(`  ${sameForged ? 'pass' : 'FAIL'}  real token ${fn.real}, forged: GET /user ${fn.forged[0].status}, QUERY me ${fn.forged[1].body.slice(0, 120)}`);
    if (!sameForged) console.log(`  legacy: ${JSON.stringify(fl)}\n  port:   ${JSON.stringify(fn)}`);
    ok &&= sameForged;

    if (process.argv.includes('--mutate')) {
      step('mutate: would the recording notice a wrong port?');
      const m = await mutate({ nest: nestDir, recording: rec, start: 'npx tsc -p . && node dist/main.js', limit: 12, capture });
      console.log(`  ${m.detected}/${m.tried - m.invalid} mutants detected`);
    }

    // Demonstration, not part of the proof: an anonymous reader of one article gets favoritesCount 0 from Spring,
    // over REST and over GraphQL. A port that "fixes" it changes what clients see; the gate must refuse it.
    step('demonstration: NEST_VARIANT=wrong (real favoritesCount for anonymous readers) - the gate must FAIL');
    const wrong = await run('nest', { NEST_VARIANT: 'wrong' });
    const bad = await gate({ recording: rec, target: wrong.url, nest: nestDir, capture });
    const gqlBad = bad.failures.filter((x) => x.graphql);
    const d = gqlBad[0] ?? bad.failures[0];
    console.log(`  ${bad.passed}/${bad.total} cases match, ${gqlBad.length} of the failures are GraphQL; first: ${d ? `${d.method} ${d.url}${d.graphql ? ` ${d.graphql.op} ${d.graphql.fields.join(',')}` : ''} at ${d.diff.at}: expected ${JSON.stringify(d.diff.expected)}, got ${JSON.stringify(d.diff.got)}` : 'none'}`);
    if (bad.ok || !gqlBad.length) {
      console.log('  unexpected: the gate did not refuse the wrong GraphQL answer');
      ok = false;
    } else console.log('  failed as expected');
  } catch (err) {
    console.error(`error: ${err.message}`);
    ok = false;
  } finally {
    for (const c of children) await stopApp(c);
  }
  console.log(`\n${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log(ok ? 'PASS: the NestJS app answers every recorded REST and GraphQL case like the Spring RealWorld app.' : `FAIL (recording and app logs in ${tmp})`);
  process.exitCode = ok ? 0 : 1;
}

await main();
