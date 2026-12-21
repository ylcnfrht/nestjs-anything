#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { readLock } from './integrity.mjs';
import { analyze, printAnalysis } from './analyze.mjs';
import { ADAPTERS, RUNTIMES, SOURCES, PM_LABEL, defaultAdapter, frameworkLabel, isJs } from './stack.mjs';
import { record } from './record.mjs';
import { acceptDifference, gate, printGate } from './gate.mjs';
import { calibrate, calibrateFresh } from './calibrate.mjs';
import { generateFilter } from './filter.mjs';
import { toHtml, toJunit } from './report.mjs';
import { selftest } from './selftest.mjs';
import { serveMcp } from './mcp.mjs';
import { addRule, readRules } from './port.mjs';
import { portLoop } from './loop.mjs';
import { mutate } from './mutate.mjs';
import { serveUi } from './ui.mjs';
import { appendAudit, appendEvent, confidence, fingerprints, gateSummary, printConfidence, waive } from './confidence.mjs';
import { recordTraps } from './probe.mjs';
import { fuzz } from './fuzz.mjs';
import { bench, printBench } from './bench.mjs';
import { exportTests } from './export.mjs';
import { NEST_ORMS, defaultOrm, detectDatabase } from './database.mjs';
import { ARCHS, defaultArch, detectArchitecture } from './architecture.mjs';
import { FIDELITY } from './libmap.mjs';
import { driveInputs, inputsFromDocs, inputsFromTests, readInputs, writeInputs } from './inputs.mjs';
import { serve } from './serve.mjs';
import { caseLabel } from './graphql.mjs';
import { DEFAULT_REDACT, STATE_DIR, addPorted, parseHeaderArgs, parseRoute, readJsonl, caseMatches } from './lib.mjs';

const HELP = `nestjs-anything: move a backend written in JS/TS, Java, C#, Go, Rust, Python, PHP or Ruby to NestJS route by route, checked against recorded traffic.

  Stack, asked once in this order and saved to .nestjs-anything/config.json (first = default):
    --source <s>     legacy language/runtime: node|bun|deno|java|dotnet|go|rust|python|php|ruby
    --from <fw>      node: express|fastify|koa|hono|native   bun: elysia|hono|express|native
                     deno: oak|hono|express|native   java: spring   dotnet: aspnet
                     go: nethttp|gin|echo|chi|fiber   rust: axum|actix|rocket
                     python: fastapi|flask|django   php: laravel   ruby: rails|sinatra
    --runtime <rt>   NestJS runtime: node|bun|deno (JS sources keep their own runtime)
    --pm <pm>        node: npm|pnpm|yarn   bun: bun|npm|pnpm|yarn   deno: deno|npm|pnpm
    --adapter <a>    express|fastify|node: what NestJS runs on (asked by port; a legacy Fastify app
                     defaults to fastify, everything else to express; node is @nestjs/platform-node)
    --orm <orm>      prisma|typeorm|mikroorm|drizzle|mongoose|none (asked by port; suggested from the
                     legacy app's database and ORM, which the Nest app then shares)
    --arch <a>       preserve|mirror|modules|n-layered|onion|hexagonal|clean|vertical-slice|screaming|
                     modular-monolith|ddd|cqrs|event-sourcing (asked by port; 'preserve' keeps the
                     legacy architecture, detected from its folders;
                     'mirror' keeps the legacy folder tree file for file)
    --fidelity <f>   exact|pragmatic (asked by port): exact matches the legacy byte for byte, with a small
                     compat layer where a standard library differs; pragmatic uses the standard library
                     and lists the differences a person accepted (nestjs-anything accept)

  selftest (or demo)                            plant wrong ports next to a tiny app; prove gate refuses each (no setup)
  analyze [dir] [--recording f]                 list routes in suggested porting order; GraphQL root fields are routes
                                                too ("QUERY article", "SUBSCRIPTION messageAdded")
  record --target URL [--port 4000] [--out recordings.jsonl] [--legacy DIR] [--calibrate] [--traps] [--inputs f.jsonl] [--db-dump "<cmd>"]
         [--redact h1,h2 | --keep-secrets]       secrets (Authorization, Cookie, API keys) are not saved by default
                                                proxy to the legacy app and record traffic; locks the file on Ctrl+C
                                                (--legacy fingerprints the source, --calibrate runs calibrate after)
  inputs --from-docs DIR | --from-tests "<cmd>" [--cwd DIR] [--max 500] [--out inputs.jsonl]
                                                requests to record: curl examples in the docs, or every request the
                                                legacy test suite sends (Node: captured in-process, sampled)
  export-tests --recording f --nest DIR [--start "node dist/main.js"] [--capture id]
                                                the recording as a Jest/Vitest test in the Nest project, so the
                                                legacy behavior stays checked after the migration
  fuzz --recording f --target NEST_URL --legacy-url URL [--time 30] [--keep]
                                                keep sending fresh variants of recorded safe requests to both apps;
                                                report each kind of difference; --keep adds them as recorded cases
  bench --recording f --target NEST_URL --legacy-url URL [--time 10] [--concurrency 4] [--route "GET /x"]
                                                time the recorded safe requests against both apps: requests/s, p50,
                                                p95, p99, and the routes where NestJS is clearly slower
  traps --recording f --target URL [--max 300] [--unsafe] [--unknown-route]
                                                derive trap requests (Unicode, big numbers, __proto__, dropped and
                                                repeated params; bodies with --unsafe; for GraphQL, variables by their
                                                declared types and invalid documents) from recorded ones, ask legacy
                                                twice, append the stable answers and re-lock
  calibrate --recording f --target URL [--runs 2] [--unsafe]
  calibrate --fresh --recording f --target URL [--capture id,token]
                                                target: the legacy app started fresh; the whole recording is
                                                replayed once and fields that differ from it (createdAt, error
                                                timestamps) become noise, writes included; merged, run it after
                                                replay safe requests to legacy; fields that change are noise
  port "GET /users/:id" | "QUERY article" --nest DIR [--legacy .] [--recording f]
       [--agent claude|codex|"<cmd>"] [--model M] [--target NEST_URL [--start "<cmd>"] [--rounds 3]
       [--legacy-url URL]]                      write an agent task; with --agent, run it; with --target, gate the
                                                result and feed the differences back until it passes (--start
                                                restarts Nest each round, e.g. "PORT=3001 npm run start")
  mutate --nest DIR --recording f --start "<cmd>" [--limit 8] [--route "GET /x"] [--legacy-url URL] [--capture id]
                                                make small wrong edits to a copy of the port (=== to !==, includes
                                                to startsWith, ...) and check the recording catches each one
  confidence --recording f [--nest DIR]          blocked / incomplete / review / checked from the latest gate and
                                                mutate results (current or stale), traps, held-out and every legacy
                                                route's recorded cases or waiver; prints one next step
  accept <id> --reason "..."                    a person's decision: a difference group (id as gate prints it) is fine
  waive "GET /x" --reason "..."                 a person's decision: this route needs no recorded case
  rules [--add "text"]                          corrections every later port task includes (.nestjs-anything/RULES.md)
  gate --recording f --target URL [--route "GET /x"] [--ignore a,b.c] [--nest DIR] [--mark]
       [--json] [--junit file.xml] [--html file.html] [--allow-stale] [--header "Name: value"]...
       [--legacy-url URL [--held-out 30] [--seed N]] [--normalize key-order,numbers] [--capture id,orderId|auto]
       [--db-reset "<cmd>"] [--db-dump "<cmd>"] [--replay-writes]
                                                replay against Nest (status, headers, body with key order and
                                                number format) + recording lock, source and cheat checks;
                                                --legacy-url also sends fresh, never-recorded requests to both apps;
                                                --db-dump compares the database after each write (state as text/JSON);
                                                --capture binds generated ids by name and type and uses the port's
                                                value in later requests and expected answers;
                                                --mark records a passed route as ported;
                                                --replay-writes (with --route) also sends the other routes'
                                                recorded writes in order, not compared, so state matches
  filter --recording f --nest DIR [--force]     generate a global exception filter in the legacy error format
  serve --nest URL --legacy URL [--port 4100] [--journal f.jsonl] [--shadow [--sample 0.1]]
                                                front door: ported routes -> Nest, rest -> legacy; --journal saves
                                                fallbacks as a recording, --shadow compares safe fallbacks with Nest
                                                (NESTJS_ANYTHING_FORCE_LEGACY=1 sends everything to legacy)

  ui [--recording f] [--port 4800] [--no-open] [--watch DIR]... live dashboard in the browser: routes and their status, recording feed
                                                (HTTP, GraphQL, WebSocket, socket.io, SSE), gate results and a Run button, agent
                                                rounds, front door traffic and shadow mismatches, confidence
  status [--recording f] [--live]               the dashboard's numbers in the terminal: progress, steps, routes, recent notes
  note "text"                                   a progress note for the live UI (what you or an agent is doing now)
  mcp                                           MCP server over stdio (tools: analyze, port_task, traps, calibrate, gate, mutate, confidence, filter, selftest)

  record and serve listen on 127.0.0.1; --host 0.0.0.0 opens them to the network.
  Global: --timeout SECONDS (upstream requests, default 30)  --version  --help
`;

const [cmd, ...rest] = process.argv.slice(2);
const { values: o, positionals } = parseArgs({
  args: rest,
  allowPositionals: true,
  options: {
    target: { type: 'string' }, port: { type: 'string' }, out: { type: 'string' }, recording: { type: 'string' },
    nest: { type: 'string' }, legacy: { type: 'string' }, agent: { type: 'string' }, route: { type: 'string' },
    ignore: { type: 'string' }, from: { type: 'string' }, source: { type: 'string' }, runtime: { type: 'string' }, pm: { type: 'string' }, mark: { type: 'boolean' }, json: { type: 'boolean' },
    calibrate: { type: 'boolean' }, fresh: { type: 'boolean' }, runs: { type: 'string' }, unsafe: { type: 'boolean' }, 'allow-stale': { type: 'boolean' },
    junit: { type: 'string' }, html: { type: 'string' }, force: { type: 'boolean' },
    redact: { type: 'string' }, 'keep-secrets': { type: 'boolean' }, 'held-out': { type: 'string' }, 'legacy-url': { type: 'string' }, seed: { type: 'string' }, normalize: { type: 'string' }, max: { type: 'string' }, traps: { type: 'boolean' }, inputs: { type: 'string' }, orm: { type: 'string' }, adapter: { type: 'string' }, arch: { type: 'string' }, fidelity: { type: 'string' }, host: { type: 'string' }, watch: { type: 'string', multiple: true }, time: { type: 'string' }, keep: { type: 'boolean' }, pace: { type: 'string' }, 'from-docs': { type: 'string' }, 'from-tests': { type: 'string' }, cwd: { type: 'string' }, 'unknown-route': { type: 'boolean' }, limit: { type: 'string' }, capture: { type: 'string' }, 'db-reset': { type: 'string' }, 'db-dump': { type: 'string' }, 'replay-writes': { type: 'boolean' }, journal: { type: 'string' }, shadow: { type: 'boolean' }, sample: { type: 'string' }, model: { type: 'string' }, rounds: { type: 'string' }, start: { type: 'string' }, add: { type: 'string' }, reason: { type: 'string' }, 'no-open': { type: 'boolean' }, live: { type: 'boolean' }, concurrency: { type: 'string' }, header: { type: 'string', multiple: true }, timeout: { type: 'string' },
    version: { type: 'boolean', short: 'v' }, help: { type: 'boolean', short: 'h' },
  },
});
const need = (k) => {
  if (!o[k]) {
    console.error(`--${k} is required\n\n${HELP}`);
    process.exit(2);
  }
  return o[k];
};

const CONFIG = path.join(STATE_DIR, 'config.json');
const readConfig = () => (fs.existsSync(CONFIG) ? JSON.parse(fs.readFileSync(CONFIG, 'utf8')) : {});
// The legacy app's routes, when the recording knows its source folder and the framework was chosen.
function legacyRoutes(recording) {
  try {
    const dir = readLock(recording)?.legacy;
    return dir && readConfig().framework ? analyze(dir, readConfig().framework) : [];
  } catch {
    return [];
  }
}
function saveConfig(patch) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify({ ...readConfig(), ...patch }, null, 2) + '\n');
}

// Asked in this order; each answer narrows the next. A single choice is taken without asking.
const SETTINGS = {
  source: {
    flag: 'source',
    question: () => 'Which language or runtime is the legacy app written in?',
    choices: () => Object.keys(SOURCES),
    label: (c) => SOURCES[c].label,
  },
  framework: {
    flag: 'from',
    question: (cfg) => `Which framework does it use? (${SOURCES[cfg.source].label})`,
    choices: (cfg) => SOURCES[cfg.source].frameworks,
    label: (c, cfg) => frameworkLabel(c, cfg.source),
  },
  runtime: {
    flag: 'runtime',
    question: () => 'Which runtime should the NestJS app run on?',
    // JS apps keep their runtime: this tool changes the framework, not the runtime.
    choices: (cfg) => (isJs(cfg.source) ? [cfg.source] : Object.keys(RUNTIMES)),
    label: (c) => RUNTIMES[c].label,
  },
  packageManager: {
    flag: 'pm',
    question: (cfg) => `Which package manager should the NestJS app use? (${RUNTIMES[cfg.runtime].label})`,
    choices: (cfg) => RUNTIMES[cfg.runtime].pms,
    label: (c) => PM_LABEL[c],
  },
  adapter: {
    flag: 'adapter',
    question: () => 'Which HTTP adapter should the NestJS app run on?',
    choices: (cfg) => {
      const first = defaultAdapter(cfg.framework);
      return [first, ...Object.keys(ADAPTERS).filter((k) => k !== first)];
    },
    label: (c) => ADAPTERS[c].label,
  },
  orm: {
    flag: 'orm',
    question: () => {
      const d = legacyDb();
      return `Which ORM should the NestJS app use?${d.databases.length ? ` (the legacy app uses ${d.databases.join(' / ')}${d.orms.length ? ` via ${d.orms.join(', ')}` : ''})` : ''}`;
    },
    // The suggestion for what the legacy app uses comes first, so Enter (or no terminal) takes it.
    choices: () => {
      const first = defaultOrm(legacyDb());
      return [first, ...Object.keys(NEST_ORMS).filter((k) => k !== first)];
    },
    label: (c) => NEST_ORMS[c],
  },
  arch: {
    flag: 'arch',
    question: () => {
      const d = legacyArch();
      return `Which architecture should the NestJS app have?${d.style ? ` (the legacy app looks ${d.style}: ${d.evidence.join('; ')})` : ''}`;
    },
    // Keep what the legacy app has when it has a recognisable architecture; plain Nest modules otherwise.
    choices: () => {
      const first = defaultArch(legacyArch());
      return [first, ...Object.keys(ARCHS).filter((k) => k !== first)];
    },
    label: (c) => (c === 'preserve' && legacyArch().style ? `${ARCHS.preserve} (${legacyArch().style})` : ARCHS[c]),
  },
  fidelity: {
    flag: 'fidelity',
    question: () => 'How strict should the port be when a standard NestJS library answers differently from the legacy one?',
    choices: () => Object.keys(FIDELITY),
    label: (c) => FIDELITY[c],
  },
};
const ORDER = ['source', 'framework', 'runtime', 'packageManager', 'adapter', 'orm', 'arch', 'fidelity'];
let legacyArchCache = null;
const legacyArch = () => (legacyArchCache ??= detectArchitecture(o.legacy ?? positionals[1] ?? '.'));
let legacyDbCache = null;
const legacyDb = () => (legacyDbCache ??= detectDatabase(o.legacy ?? positionals[1] ?? '.'));

// Flag > saved answer (if still offered) > question (TTY only) > first choice.
async function settings(keys) {
  const cfg = readConfig();
  const before = JSON.stringify(cfg);
  for (const key of ORDER.filter((k) => k === 'source' || keys.includes(k) || (k === 'runtime' && keys.includes('packageManager')))) {
    const { flag, question, choices: list, label } = SETTINGS[key];
    const choices = list(cfg);
    if (o[flag] && !choices.includes(o[flag])) throw new Error(`--${flag} "${o[flag]}" is not offered here (use ${choices.join(', ')})`);
    let v = o[flag] ?? (choices.includes(cfg[key]) ? cfg[key] : undefined);
    if (!v && choices.length > 1 && process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const menu = choices.map((c, i) => `  ${String(i + 1).padStart(2)}) ${label(c, cfg)}${i === 0 ? ' (default)' : ''}`).join('\n');
      const a = (await rl.question(`${question(cfg)}\n${menu}\n> `)).trim().toLowerCase();
      rl.close();
      v = choices[Number(a) - 1] ?? (choices.includes(a) ? a : a ? null : choices[0]);
      if (!v) throw new Error(`unknown choice "${a}"`);
    }
    cfg[key] = v ?? choices[0];
  }
  if (JSON.stringify(cfg) !== before) {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
  }
  return cfg;
}

if (o.timeout) process.env.NESTJS_ANYTHING_TIMEOUT_MS = String(Number(o.timeout) * 1000);
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

try {
  if (cmd === '--version' || cmd === '-v' || cmd === 'version' || o.version) {
    console.log(VERSION);
    process.exit(0);
  }
  if (o.help) {
    console.log(HELP);
    process.exit(0);
  }
  switch (cmd) {
    case 'analyze': {
      const { source, framework } = await settings(['framework']);
      const routes = analyze(positionals[0] ?? '.', framework);
      if (o.json) {
        console.log(JSON.stringify(routes, null, 2));
        break;
      }
      const hits = {};
      if (o.recording) {
        const cases = readJsonl(o.recording);
        for (const r of routes) hits[`${r.method} ${r.path}`] = cases.filter((c) => caseMatches(r, c)).length;
      }
      printAnalysis(routes, framework, source, hits);
      break;
    }
    case 'record': {
      const out = o.out ?? 'recordings.jsonl';
      // With --inputs the proxy sends the list itself and stops: no port to share, no Ctrl+C.
      const inputs = o.inputs ? o.inputs.split(',').flatMap((f) => readInputs(f.trim())) : null;
      const p = Number(o.port ?? (inputs ? 0 : 4000));
      const redact = o['keep-secrets'] ? [] : o.redact ? o.redact.toLowerCase().split(',').map((h) => h.trim()) : DEFAULT_REDACT;
      const { server, count, stop } = await record({ target: need('target'), port: p, out, legacy: o.legacy, redact, dbDump: o['db-dump'], host: o.host });
      console.log(inputs ? `recording ${o.target} -> ${out}: sending ${inputs.length} inputs` : `recording ${o.target} on http://${o.host ?? '127.0.0.1'}:${p} -> ${out} (Ctrl+C to stop)`);
      console.log(
        redact.length
          ? `Not saved: ${redact.join(', ')} (replay them with --header). Bodies are saved as-is: use synthetic data.`
          : 'Saving every header and body as-is (--keep-secrets): use synthetic data only.',
      );
      const finish = async () => {
        console.log(`\n${count()} exchanges recorded`);
        const locked = await stop();
        console.log(locked.ok ? (locked.lock ? `locked ${locked.lock.lines} cases (${out}.lock.json)` : 'nothing recorded') : `not locked: ${locked.reason}`);
        if (locked.redacted?.length) console.log(`redacted headers seen: ${locked.redacted.join(', ')}; pass them to calibrate/gate with --header "Name: value"`);
        if (o.traps && locked.lock) {
          const t = await recordTraps({ recording: out, target: o.target, unsafe: o.unsafe, max: Number(o.max ?? 300), headers: parseHeaderArgs(o.header) });
          console.log(`${t.kept} trap cases added (${t.unstable} unstable dropped)`);
        }
        if (o.calibrate && locked.lock) {
          const r = await calibrate({ recording: out, target: o.target, runs: Number(o.runs ?? 2), unsafe: o.unsafe, headers: parseHeaderArgs(o.header) });
          console.log(`calibrated ${r.checked} safe cases: ${r.noisy} have noisy fields (${out}.noise.json)`);
        }
        process.exit(locked.ok ? 0 : 1);
      };
      if (inputs) {
        const res = await driveInputs(`http://127.0.0.1:${server.address().port}`, inputs, { pace: Number(o.pace ?? 0) });
        const failed = res.filter((r) => typeof r.status !== 'number');
        const byStatus = {};
        for (const r of res) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
        console.log(`answers: ${Object.entries(byStatus).map(([k, n]) => `${k} x${n}`).join(', ')}`);
        if (failed.length) console.log(`${failed.length} input(s) got no answer, e.g. ${failed[0].method} ${failed[0].path}: ${failed[0].status}`);
        await finish();
      } else process.once('SIGINT', finish);
      break;
    }
    case 'export-tests': {
      const r = exportTests({ recording: need('recording'), nest: o.nest ?? readConfig().nest ?? need('nest'), start: o.start ?? 'node dist/main.js', capture: o.capture?.split(',').map((x) => x.trim()) ?? [], out: o.out });
      console.log(`wrote ${r.file} with ${r.cases} recorded case(s)${r.skipped ? ` (${r.skipped} WebSocket/socket.io/event-stream/binary cases left to gate)` : ''} and test/recorded/`);
      console.log('Run it with your test runner (Jest or Vitest) after building; RECORDED_START overrides the start command. It starts the app fresh, so begin from the recording\'s seed data.');
      break;
    }
    case 'fuzz': {
      const r = await fuzz({
        recording: need('recording'), target: need('target'), legacy: o['legacy-url'] ?? need('legacy-url'), seconds: Number(o.time ?? 30), keep: o.keep,
        headers: parseHeaderArgs(o.header), seed: o.seed != null ? Number(o.seed) : undefined, log: (l) => console.log(`  ${l}`),
      });
      console.log(`${r.tried} fresh requests in ${o.time ?? 30}s (seed ${r.seed}${r.unstable ? `, ${r.unstable} skipped: legacy answered differently twice` : ''}): ${r.findings.length} kind(s) of difference`);
      for (const f of r.findings.slice(0, 15)) console.log(`- ${f.graphql ? caseLabel(f) : `${f.method} ${f.url}`}  ${f.diff.kind}/${f.diff.class} at ${f.diff.at}: expected ${JSON.stringify(f.diff.expected)}, got ${JSON.stringify(f.diff.got)} (${f.count}x)${f.graphql ? `\n    ${f.curl}` : ''}`);
      if (r.kept) console.log(r.locked?.ok ? `kept ${r.kept} as recorded cases (legacy answers), locked ${r.locked.lock.lines} cases` : `not locked: ${r.locked?.reason}`);
      else if (r.findings.length) console.log('Run again with --keep to add them to the recording (with the legacy answers), so gate checks them from now on.');
      process.exitCode = r.findings.length ? 1 : 0;
      break;
    }
    case 'bench': {
      const r = await bench({
        recording: need('recording'), target: need('target'), legacy: o['legacy-url'] ?? need('legacy-url'), seconds: Number(o.time ?? 10), concurrency: Number(o.concurrency ?? 4),
        route: o.route ? parseRoute(o.route) : undefined, headers: parseHeaderArgs(o.header), routes: legacyRoutes(o.recording),
      });
      appendAudit({ cmd: 'bench', recordingPath: path.resolve(o.recording), legacy: r.legacy, nest: r.nest, slower: r.slower.map((x) => ({ route: x.route, ratio: x.ratio })) });
      if (o.json) console.log(JSON.stringify(r, null, 2));
      else printBench(r);
      break;
    }
    case 'inputs': {
      let r;
      if (o['from-docs']) {
        r = inputsFromDocs(o['from-docs']);
        console.log(`${r.inputs.length} request(s) found in the docs (curl commands, request lines)${r.skipped.length ? `, ${r.skipped.length} skipped (route templates, file uploads, bodies from files): ${r.skipped.slice(0, 3).join(', ')}` : ''}`);
      } else if (o['from-tests']) {
        r = await inputsFromTests({ command: o['from-tests'], cwd: o.cwd ?? '.', max: Number(o.max ?? 500), seed: Number(o.seed ?? 1) });
        console.log(`the test run sent ${r.captured} request(s) of ${r.shapes} shape(s); kept ${r.inputs.length} (one per shape, the rest sampled over the whole run)${r.exitCode ? `; the tests exited with ${r.exitCode}` : ''}`);
        if (!r.captured) console.log('Nothing captured: the tests must run in Node and start the app in-process or on a port (node:http). For other languages, point the test suite at the recording proxy instead.');
      } else throw new Error('inputs needs --from-docs <dir> or --from-tests "<test command>"');
      const outFile = o.out ?? 'inputs.jsonl';
      writeInputs(outFile, r.inputs);
      console.log(`wrote ${outFile}. Review it (remove anything that touches real systems), then: nestjs-anything record --target <legacy url> --inputs ${outFile}`);
      break;
    }
    case 'port': {
      const route = parseRoute(positionals[0] ?? need('route'));
      const stack = await settings(['framework', 'packageManager', 'adapter', 'orm', 'arch', 'fidelity']);
      saveConfig({ nest: path.resolve(need('nest')) });
      const r = await portLoop({
        route, legacy: o.legacy ?? '.', nest: need('nest'), recording: o.recording, agent: o.agent, model: o.model, rounds: Number(o.rounds ?? 3),
        target: o.target, start: o.start, legacyUrl: o['legacy-url'], heldOut: o['held-out'] != null ? Number(o['held-out']) : undefined, ...stack,
      });
      if (o.agent && r.status !== 'unchecked') {
        const why = { passed: `passed in round ${r.round}`, 'no-progress': `stopped in round ${r.round}: the same differences twice in a row`, 'out-of-rounds': `still failing after ${r.round} round(s)`, tampered: `stopped: ${r.reason}` };
        console.log(`\n${why[r.status]}`);
        if (!r.ok && r.status !== 'tampered') console.log('Correct the agent once with `nestjs-anything rules --add "..."` if it keeps making the same mistake; every later task includes the rule.');
      }
      process.exitCode = r.ok ? 0 : 1;
      break;
    }
    case 'gate': {
      const route = o.route ? parseRoute(o.route) : undefined;
      const recording = need('recording');
      const target = need('target');
      const nest = o.nest ?? readConfig().nest;
      const normalize = o.normalize?.split(',').map((x) => x.trim()) ?? [];
      for (const n of normalize) if (!['key-order', 'numbers'].includes(n)) throw new Error(`--normalize takes key-order,numbers; got "${n}"`);
      const result = await gate({
        recording, target, route, ignore: o.ignore?.split(',') ?? [], nest, allowStale: o['allow-stale'], headers: parseHeaderArgs(o.header), framework: readConfig().framework,
        normalize, legacy: o['legacy-url'], heldOut: o['held-out'] != null ? Number(o['held-out']) : undefined, seed: o.seed != null ? Number(o.seed) : undefined, capture: o.capture?.split(',').map((x) => x.trim()) ?? [], dbReset: o['db-reset'], dbDump: o['db-dump'], replayWrites: o['replay-writes'],
      });
      appendAudit({ cmd: 'gate', recordingPath: path.resolve(recording), route: o.route ?? null, ...gateSummary(result), fingerprints: fingerprints({ recording, nest }) });
      if (o.junit) fs.writeFileSync(o.junit, toJunit(result));
      if (o.html) fs.writeFileSync(o.html, toHtml(result, { target, recording }));
      if (o.json) console.log(JSON.stringify(result, null, 2));
      else {
        printGate(result);
        if (!result.total) console.log('No recorded cases for this selection: nothing was checked.');
        if (o.html) console.log(`report: ${o.html}`);
      }
      process.exitCode = result.ok ? 0 : 1;
      if (result.ok) {
        if (!o.json) console.log('Gate passed.');
        if (o.mark) {
          if (!route) throw new Error('--mark needs --route');
          addPorted(route);
          if (!o.json) console.log(`marked ${route.method} ${route.path} as ported (.nestjs-anything/ported.json)`);
          if (!o.json && route.method === 'SUBSCRIPTION') console.log('WebSocket subscriptions still go to legacy in `serve`: when every subscription and the mutations that cause its events are ported, run gate --route "WS <path>" --mark.');
        }
      }
      break;
    }
    case 'traps': {
      const r = await recordTraps({ recording: need('recording'), target: need('target'), unsafe: o.unsafe, max: Number(o.max ?? 300), unknownRoute: o['unknown-route'], headers: parseHeaderArgs(o.header) });
      console.log(`${r.kept} trap cases added to ${o.recording} (${r.candidates} generated, ${r.unstable} dropped: legacy answered them differently twice)`);
      console.log(r.locked.ok ? `locked ${r.locked.lock.lines} cases` : `not locked: ${r.locked.reason}`);
      process.exitCode = r.locked.ok ? 0 : 1;
      break;
    }
    case 'mutate': {
      const r = await mutate({
        nest: o.nest ?? readConfig().nest ?? need('nest'), recording: need('recording'), start: need('start'), route: o.route ? parseRoute(o.route) : undefined,
        limit: Number(o.limit ?? 8), legacyUrl: o['legacy-url'], heldOut: o['held-out'] != null ? Number(o['held-out']) : undefined, capture: o.capture?.split(',').map((x) => x.trim()) ?? [],
      });
      appendAudit({ cmd: 'mutate', recordingPath: path.resolve(o.recording), detected: r.detected, surviving: r.surviving, invalid: r.invalid, tried: r.tried, fingerprints: fingerprints({ recording: o.recording, nest: o.nest ?? readConfig().nest }) });
      console.log(`\n${r.detected}/${r.tried - r.invalid} mutants detected${r.invalid ? `, ${r.invalid} did not start (ignored)` : ''}, ${r.sites} sites in total`);
      if (r.surviving)
        console.log('Surviving mutants are wrong ports the recording cannot tell from yours: record a request whose answer depends on that line (or run traps), then run mutate again.');
      if (o.json) console.log(JSON.stringify(r, null, 2));
      process.exitCode = r.ok ? 0 : 1;
      break;
    }
    case 'ui': {
      const cfg = readConfig();
      const { url } = await serveUi({ port: Number(o.port ?? 4800), recording: o.recording, nest: o.nest ?? cfg.nest, framework: o.from ?? cfg.framework, watch: o.watch ?? [], ...(process.env.NESTJS_ANYTHING_UI_TOKEN ? { token: process.env.NESTJS_ANYTHING_UI_TOKEN } : {}) });
      console.log(`live UI: ${url}\n(local only; the token in the URL is required. Ctrl+C to stop.)`);
      if (!o.recording) console.log('Tip: pass --recording recordings.jsonl to see routes, cases and gate results.');
      if (process.stdout.isTTY && !o['no-open']) {
        const opener = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open';
        (await import('node:child_process')).exec(`${opener} "${url}"`);
      }
      break;
    }
    case 'status': {
      const cfg = readConfig();
      const { printStatus } = await import('./status.mjs');
      printStatus({ recording: o.recording ?? (fs.existsSync('recordings.jsonl') ? 'recordings.jsonl' : undefined), nest: o.nest ?? cfg.nest, framework: o.from ?? cfg.framework, watch: o.watch ?? [] }, { watch: Boolean(o.live) });
      break;
    }
    case 'note': {
      const text = positionals.join(' ').trim();
      if (!text) throw new Error('usage: nestjs-anything note "porting GET /posts"');
      appendEvent({ type: 'note', text });
      console.log('noted (shows in `nestjs-anything ui`)');
      break;
    }
    case 'confidence': {
      const r = confidence({ recording: need('recording'), nest: o.nest ?? readConfig().nest, framework: o.from ?? readConfig().framework });
      if (o.json) console.log(JSON.stringify(r, null, 2));
      else printConfidence(r);
      process.exitCode = r.verdict === 'checked' ? 0 : 1;
      break;
    }
    case 'accept': {
      const list = acceptDifference(positionals[0], o.reason);
      console.log(`accepted [${positionals[0]}] (.nestjs-anything/accepted.json, ${list.length} in total). Gate no longer fails on it and names it in every verdict. Commit the file: it is a decision for reviewers to see.`);
      break;
    }
    case 'waive': {
      const route = parseRoute(positionals[0] ?? need('route'));
      const list = waive(`${route.method} ${route.path}`, o.reason);
      console.log(`waived ${route.method} ${route.path} (.nestjs-anything/waivers.json, ${list.length} in total). Commit the file: it is a decision for reviewers to see.`);
      break;
    }
    case 'rules': {
      const list = o.add ? addRule(o.add) : readRules();
      if (o.add) console.log(`added to .nestjs-anything/RULES.md (${list.length} rule${list.length === 1 ? '' : 's'})`);
      else console.log(list.length ? list.map((r) => `- ${r}`).join('\n') : 'No rules yet. Add one with: nestjs-anything rules --add "Dates are ISO 8601 with milliseconds"');
      break;
    }
    case 'mcp': {
      serveMcp({ version: VERSION });
      break;
    }
    case 'selftest':
    case 'demo': {
      process.exitCode = (await selftest()).ok ? 0 : 1;
      break;
    }
    case 'calibrate': {
      if (o.fresh) {
        const r = await calibrateFresh({ recording: need('recording'), target: need('target'), capture: o.capture?.split(',').map((x) => x.trim()) ?? [], headers: parseHeaderArgs(o.header) });
        console.log(`replayed ${r.checked} cases to a fresh legacy app: ${r.noisy} gained noisy fields (${o.recording}.noise.json)`);
        for (const u of r.unstable) console.log(`  not the same twice: case ${u.line} ${u.method} ${u.url}: status ${u.expected} then ${u.got} (not hidden; is the target fresh?)`);
        process.exitCode = r.unstable.length ? 1 : 0;
        break;
      }
      const r = await calibrate({ recording: need('recording'), target: need('target'), runs: Number(o.runs ?? 2), unsafe: o.unsafe, headers: parseHeaderArgs(o.header) });
      console.log(`calibrated ${r.checked} cases: ${r.noisy} have noisy fields (${o.recording}.noise.json)`);
      for (const [line, paths] of Object.entries(r.noise).slice(0, 10)) console.log(`  case ${line}: ${paths.join(', ')}`);
      break;
    }
    case 'filter': {
      const { file, shapes } = generateFilter({ recording: need('recording'), nest: o.nest ?? readConfig().nest ?? need('nest'), force: o.force });
      console.log(`wrote ${file} (from ${shapes[0].count} recorded errors${shapes.length > 1 ? `, ${shapes.length - 1} other shapes noted in the file` : ''})`);
      console.log('Register it in main.ts:\n  app.useGlobalFilters(new ApiErrorFilter(app.get(HttpAdapterHost)));');
      break;
    }
    case 'serve': {
      const p = Number(o.port ?? 4100);
      const { stats } = await serve({ host: o.host, nest: need('nest'), legacy: need('legacy'), port: p, journal: o.journal, shadow: o.shadow, sample: o.sample ? Number(o.sample) : 1 });
      console.log(`front door on http://${o.host ?? '127.0.0.1'}:${p}  (stats: /__nestjs-anything/stats)`);
      if (o.journal) console.log(`fallbacks -> ${o.journal} (recording format: gate it against Nest to see what is left)`);
      if (o.shadow) console.log('shadow: safe fallbacks are also sent to Nest; mismatches -> .nestjs-anything/shadow-mismatches.jsonl');
      process.on('SIGINT', () => {
        const total = stats.nest + stats.fallback || 1;
        console.log(`\nNest only: ${stats.nest} (${((stats.nest / total) * 100).toFixed(1)}%)  fallback to legacy: ${stats.fallback}`);
        if (o.shadow) console.log(`shadow: ${stats.shadow.matched} matched, ${stats.shadow.mismatched} mismatched, ${stats.shadow.errors} errors`);
        process.exit(0);
      });
      break;
    }
    default:
      console.log(HELP);
      process.exitCode = cmd && cmd !== 'help' && cmd !== '--help' ? 2 : 0;
  }
} catch (err) {
  console.error(`error: ${err.message}`);
  process.exitCode = 1;
}
