import fs from 'node:fs';
import readline from 'node:readline';
import { analyze } from './analyze.mjs';
import { calibrate } from './calibrate.mjs';
import { generateFilter } from './filter.mjs';
import { gate } from './gate.mjs';
import { HINTS } from './compare.mjs';
import { recordTraps } from './probe.mjs';
import { mutate } from './mutate.mjs';
import { confidence } from './confidence.mjs';
import { parseRoute } from './lib.mjs';
import { port } from './port.mjs';
import { selftest } from './selftest.mjs';
import { ALL_FRAMEWORKS } from './stack.mjs';

// Minimal MCP server over stdio (newline-delimited JSON-RPC 2.0). No SDK, no dependencies.
// Descriptions also say what a result does NOT prove, so agents do not over-read a pass.

const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const TOOLS = [
  {
    name: 'analyze',
    description: 'List the routes of a legacy backend in a suggested porting order (fewest dependencies, smallest handler first). Pattern-based: dynamic paths and some routers are not found, so do not conclude the list is complete.',
    inputSchema: { type: 'object', properties: { dir: str('Legacy app directory'), framework: str('Legacy framework', { enum: ALL_FRAMEWORKS }) }, required: ['dir', 'framework'] },
    run: ({ dir, framework }) => analyze(dir, framework).map(({ source, ...r }) => r),
  },
  {
    name: 'port_task',
    description: 'Write the porting task for one route (original handler, recorded examples, translation and NestJS notes) into <nest>/.nestjs-anything/tasks/ and return it. Follow it, then run gate. Never copy recorded values into code.',
    inputSchema: {
      type: 'object',
      properties: {
        route: str('Route as "METHOD /path", exactly as analyze lists it'),
        legacy: str('Legacy app directory'),
        nest: str('NestJS app directory'),
        recording: str('Recording JSONL file'),
        framework: str('Legacy framework', { enum: ALL_FRAMEWORKS }),
        runtime: str('NestJS runtime', { enum: ['node', 'bun', 'deno'] }),
        packageManager: str('Package manager', { enum: ['npm', 'pnpm', 'yarn', 'bun', 'deno'] }),
      },
      required: ['route', 'legacy', 'nest', 'framework'],
    },
    run: (a) => {
      const route = parseRoute(a.route);
      port({ route, legacy: a.legacy, nest: a.nest, recording: a.recording, framework: a.framework, runtime: a.runtime ?? 'node', packageManager: a.packageManager ?? 'npm' });
      const file = `${a.nest}/.nestjs-anything/tasks/${route.method}-${route.path.replace(/[^\w]+/g, '_')}.md`;
      return { file, task: fs.readFileSync(file, 'utf8') };
    },
  },
  {
    name: 'calibrate',
    description: 'Replay safe recorded requests (GET/HEAD/OPTIONS) to the legacy app twice; fields that differ between the replays (timestamps, random ids) become per-case noise that gate skips. It never hides a field that changed for another reason.',
    inputSchema: { type: 'object', properties: { recording: str('Recording JSONL file'), target: str('Legacy app URL') }, required: ['recording', 'target'] },
    run: ({ recording, target }) => calibrate({ recording, target }),
  },
  {
    name: 'gate',
    description: 'Replay the recording against the NestJS app and run the integrity checks (recording lock, legacy staleness, cheat scan of the Nest source, route coverage). A pass covers the recorded cases only. If it fails, fix the Nest code: never edit, delete or read the recording, never call the legacy app, never hard-code recorded values, and do not add ignore fields to get green.',
    inputSchema: {
      type: 'object',
      properties: {
        recording: str('Recording JSONL file'),
        target: str('NestJS app URL'),
        route: str('Only cases of this route, "METHOD /path"'),
        nest: str('NestJS app directory, for the cheat scan'),
        framework: str('Legacy framework, for the coverage check', { enum: ALL_FRAMEWORKS }),
        headers: { type: 'object', additionalProperties: { type: 'string' }, description: 'Values for redacted headers, e.g. {"Authorization": "Bearer test"}' },
        legacyUrl: str('Running legacy app: also compare fresh, never-recorded requests (held-out) against it'),
      },
      required: ['recording', 'target'],
    },
    run: async (a) => {
      const r = await gate({ recording: a.recording, target: a.target, route: a.route ? parseRoute(a.route) : undefined, nest: a.nest, framework: a.framework, headers: a.headers ?? {}, legacy: a.legacyUrl });
      return {
        ok: r.ok, comparison: r.loosened.length ? `loosened: ${r.loosened.join('; ')}` : 'exact', passed: r.passed, total: r.total, checks: r.checks,
        differences: r.groups.slice(0, 10).map((g) => ({ kind: g.kind, class: g.class, at: g.at, cases: g.count, hint: HINTS[g.class], example: { method: g.example.method, url: g.example.url, expected: g.example.diff.expected, got: g.example.diff.got, curl: g.example.curl } })),
      };
    },
  },
  {
    name: 'traps',
    description: 'Derive trap requests (Unicode, huge numbers, repeated or dropped query params) from recorded safe requests, ask the legacy app twice, and append the stable answers to the recording (re-locked). Run it after recording, before porting.',
    inputSchema: { type: 'object', properties: { recording: str('Recording JSONL file'), target: str('Legacy app URL') }, required: ['recording', 'target'] },
    run: (a) => recordTraps({ recording: a.recording, target: a.target }),
  },
  {
    name: 'mutate',
    description: 'Make small wrong edits to a private copy of the Nest port (=== to !==, includes to startsWith, ...) and check that the recording catches each one. Surviving mutants mean the recording cannot tell that wrong port from yours: record more cases. Slow: restarts the app per mutant.',
    inputSchema: {
      type: 'object',
      properties: { nest: str('NestJS app directory'), recording: str('Recording JSONL file'), start: str('Command that builds and starts the app on $PORT, e.g. "npx tsc && node dist/main.js"'), limit: { type: 'number', description: 'Mutants to try (default 8)' } },
      required: ['nest', 'recording', 'start'],
    },
    run: (a) => mutate({ nest: a.nest, recording: a.recording, start: a.start, limit: a.limit ?? 8, log: () => {} }),
  },
  {
    name: 'confidence',
    description: 'Read-only summary: blocked / incomplete / review / checked, from the latest gate and mutate results (current or stale against the recording and the Nest source), traps, held-out and whether every legacy route has a successful recorded case or a waiver. Returns one next step. Never waive a route yourself: waivers are a person\'s decision (`nestjs-anything waive`).',
    inputSchema: { type: 'object', properties: { recording: str('Recording JSONL file'), nest: str('NestJS app directory'), framework: str('Legacy framework', { enum: ALL_FRAMEWORKS }) }, required: ['recording'] },
    run: (a) => confidence({ recording: a.recording, nest: a.nest, framework: a.framework }),
  },
  {
    name: 'filter',
    description: 'Generate src/api-error.filter.ts in the NestJS app from the most common recorded error body, so Nest errors answer in the legacy format. Register it in main.ts as the output says.',
    inputSchema: { type: 'object', properties: { recording: str('Recording JSONL file'), nest: str('NestJS app directory'), force: { type: 'boolean' } }, required: ['recording', 'nest'] },
    run: (a) => {
      const { file, shapes } = generateFilter(a);
      return { file, register: 'app.useGlobalFilters(new ApiErrorFilter(app.get(HttpAdapterHost)));', otherShapes: shapes.slice(1).map((s) => s.sample) };
    },
  },
  {
    name: 'selftest',
    description: 'Plant wrong ports next to a tiny app and check that gate refuses each one and passes the correct one. Use it to confirm the checks work on this machine.',
    inputSchema: { type: 'object', properties: {} },
    run: () => selftest({ log: () => {} }),
  },
];

export function serveMcp({ input = process.stdin, output = process.stdout, version }) {
  // stdout carries the protocol: anything printed by a tool goes to stderr.
  console.log = (...a) => process.stderr.write(a.join(' ') + '\n');
  const send = (msg) => output.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  const rl = readline.createInterface({ input });
  rl.on('line', async (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return send({ id: null, error: { code: -32700, message: 'Parse error' } });
    }
    const { id, method, params } = msg;
    if (id === undefined) return; // notifications (initialized, cancelled): nothing to answer
    try {
      if (method === 'initialize')
        return send({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'nestjs-anything', version } } });
      if (method === 'ping') return send({ id, result: {} });
      if (method === 'tools/list') return send({ id, result: { tools: TOOLS.map(({ run, ...t }) => t) } });
      if (method === 'tools/call') {
        const tool = TOOLS.find((t) => t.name === params?.name);
        if (!tool) return send({ id, error: { code: -32602, message: `unknown tool: ${params?.name}` } });
        try {
          const result = await tool.run(params.arguments ?? {});
          return send({ id, result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError: result?.ok === false } });
        } catch (err) {
          return send({ id, result: { content: [{ type: 'text', text: `error: ${err.message}` }], isError: true } });
        }
      }
      send({ id, error: { code: -32601, message: `method not found: ${method}` } });
    } catch (err) {
      send({ id, error: { code: -32603, message: err.message } });
    }
  });
  return rl;
}
