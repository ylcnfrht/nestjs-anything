import fs from 'node:fs';
import path from 'node:path';
import { analyze } from './analyze.mjs';
import { NEST_ORMS, databaseNotes, defaultOrm, detectDatabase } from './database.mjs';
import { architectureNotes, defaultArch, detectArchitecture } from './architecture.mjs';
import { detectLibraries, libraryNotes } from './libmap.mjs';
import { ADAPTERS, ADD, FENCE, LANG_LABEL, LANG_OF, PM_LABEL, RUNTIME_NOTE, TRANSLATION_NOTES, frameworkLabel } from './stack.mjs';
import { STATE_DIR, caseMatches, readJsonl } from './lib.mjs';
import { gqlRequests, graphqlNotes, graphqlOf, graphqlRoutes, isGqlRoute } from './graphql.mjs';
import { walk } from './analyze.mjs';

// Express 4 path syntax -> Express 5 / path-to-regexp v8, which Nest 11+ uses.
export function nestPath(p) {
  return p
    .split('/')
    .map((seg) => (seg === '*' ? '*splat' : /^:\w+\?$/.test(seg) ? `{/${seg.slice(0, -1)}}` : seg))
    .join('/')
    .replace(/\/\{\//g, '{/');
}

// Deterministic notes from the route and its recorded traffic.
export function nestSpecifics(route, forRoute, recorded, adapter = 'express') {
  if (isGqlRoute(route)) return [];
  // Express 5 and node:http route with path-to-regexp v8; Fastify with find-my-way.
  const notes = [adapter === 'fastify' ? `Path in Nest: \`${route.path}\` (Fastify: \`*\` for wildcards; an optional \`:param?\` only as the last segment, otherwise declare both paths).` : `Path in Nest: \`${nestPath(route.path)}\` (path-to-regexp v8 syntax: \`*splat\` for wildcards, \`{/:param}\` for optional segments).`];
  const ok = forRoute.map((c) => c.response.status).filter((s) => s >= 200 && s < 300);
  if (ok.length) {
    const status = ok.sort((a, b) => ok.filter((x) => x === b).length - ok.filter((x) => x === a).length)[0];
    const nestDefault = route.method === 'POST' ? 201 : 200;
    if (status !== nestDefault) notes.push(`Recorded success status is ${status}; Nest answers ${route.method} with ${nestDefault} by default, so add \`@HttpCode(${status})\`.`);
  }
  if (recorded.some((c) => /[?&][^=&]*(\[|%5B)/i.test(c.url)))
    notes.push({
      express: "Recorded URLs use bracket query strings (`a[b]=1`, `a[]=1`). Express 5 parses queries as `simple`; add `app.set('query parser', 'extended')` in main.ts.",
      fastify: 'Recorded URLs use bracket query strings (`a[b]=1`, `a[]=1`). Fastify does not parse brackets by default: pass `querystringParser: (s) => qs.parse(s)` to `new FastifyAdapter({ ... })`.',
      node: 'Recorded URLs use bracket query strings (`a[b]=1`, `a[]=1`): check how the node:http adapter parses them and turn on its extended (qs) parsing in main.ts if they arrive as flat keys.',
    }[adapter]);
  if (forRoute.some((c) => c.type === 'ws'))
    notes.push(
      'WebSocket: use a gateway (`@WebSocketGateway({ path })`) with `app.useWebSocketAdapter(new WsAdapter(app))` from `@nestjs/platform-ws` for plain WebSocket clients (socket.io needs the socket.io adapter and a socket.io legacy app). Messages are compared in order, as JSON (key order included): send exactly the frames the legacy app sends, including the greeting on connect. `@SubscribeMessage` expects `{"event": ..., "data": ...}`; if the legacy protocol is different, handle raw messages in `handleConnection` (`client.on(\'message\', ...)`).',
    );
  if (forRoute.some((c) => c.type === 'socketio'))
    notes.push(
      'socket.io: Nest\'s default WebSocket adapter is socket.io (`@nestjs/platform-socket.io`), so use `@WebSocketGateway({ namespace, path })` with the same path (default `/socket.io/`) and namespaces. `@SubscribeMessage(\'event\')` receives the first argument; a returned value is sent as the ack when the client asked for one (packet `ack #id`), otherwise emit with `client.emit(event, ...args)`. Compared: packet type, namespace, ack id, event name and every argument (JSON key order included), in order; the connect answer\'s random `sid` is ignored. Use the same socket.io major version as the legacy server.',
    );
  if (forRoute.some((c) => c.response?.events))
    notes.push(
      'Server-sent events: use `@Sse()` returning an Observable of `{ data, type, id, retry }` (`type` becomes the `event:` field). Events are compared by event name, id and data (JSON key order included); objects in `data` are serialized by Nest with JSON.stringify.',
    );
  if (forRoute.some((c) => c.response.status >= 400))
    notes.push('This route has recorded error responses. Throw Nest HttpExceptions with the legacy message and run `nestjs-anything filter` once, so a global filter answers in the legacy error format.');
  return notes;
}

// One recorded case as the agent should read it.
function describe(c) {
  const gq = graphqlOf(c) && gqlRequests(c);
  if (gq)
    return `- ${c.method} ${c.url.split('?')[0]}${c.headers?.authorization ? ' (with Authorization)' : ''}${gq.length > 1 ? ` batch of ${gq.length}` : ''}\n${gq.map((r) => `  query: ${r.query.slice(0, 800)}${r.variables !== undefined ? `\n  variables: ${JSON.stringify(r.variables).slice(0, 400)}` : ''}${r.operationName ? `\n  operationName: ${r.operationName}` : ''}`).join('\n')}\n  -> ${c.response.status} ${c.response.events ? `${c.response.contentType}, events:\n${c.response.events.slice(0, 8).map((e) => `  ${e.event ?? 'message'}: ${e.data.slice(0, 300)}`).join('\n')}` : c.response.body?.slice(0, 1500)}`;
  if (c.type === 'socketio')
    return `- socket.io ${c.url}\n${c.packets.slice(0, 12).map((p) => `  ${p.dir === 'out' ? 'client ->' : '<- server'} ${p.type}${p.nsp !== '/' ? ` ${p.nsp}` : ''}${p.id != null ? ` #${p.id}` : ''} ${(p.data ?? '').slice(0, 300)}`).join('\n')}`;
  if (c.type === 'ws')
    return `- WebSocket ${c.url} (handshake ${c.response.status})\n${c.messages.slice(0, 12).map((m) => `  ${m.dir === 'out' ? 'client ->' : '<- server'} ${m.text?.slice(0, 300) ?? `<${Buffer.from(m.base64, 'base64').length} bytes binary>`}`).join('\n')}${c.close ? `\n  closed by ${c.close.by} (${c.close.code})` : ''}`;
  if (c.response.events)
    return `- ${c.method} ${c.url}\n  -> ${c.response.status} ${c.response.contentType}, events:\n${c.response.events.slice(0, 8).map((e) => `  ${e.event ? `event: ${e.event} ` : ''}${e.id != null ? `id: ${e.id} ` : ''}data: ${e.data.slice(0, 300)}`).join('\n')}`;
  return `- ${c.method} ${c.url}${c.body ? ` body=${c.body.slice(0, 300)}` : ''}\n  -> ${c.response.status} ${c.response.body?.slice(0, 500) ?? `<${Buffer.from(c.response.bodyBase64, 'base64').length} bytes binary>`}`;
}

// Write an agent task for one route. The agent loop (loop.mjs) runs it.
export function port({ route, legacy, nest, recording, source, framework = 'express', runtime = 'node', packageManager = 'npm', adapter = 'express', orm, arch, fidelity = 'exact' }) {
  if (!ADAPTERS[adapter]) throw new Error(`unknown adapter "${adapter}" (use ${Object.keys(ADAPTERS).join(', ')})`);
  const lang = LANG_OF[framework];
  source ??= lang === 'js' ? runtime : lang;
  const recordedAll = recording && fs.existsSync(recording) ? readJsonl(recording) : [];
  // WebSocket endpoints ("WS /chat") are found in the recording; analyze knows HTTP routes only.
  const isWs = route.method === 'WS';
  const found = isWs
    ? { file: '(search the legacy app for its WebSocket server: "upgrade", "ws", "WebSocket")', line: '-', source: '// not located by analyze' }
    : analyze(legacy, framework).find((r) => r.method === route.method && r.path === route.path);
  if (!found) throw new Error(`route ${route.method} ${route.path} not found in ${legacy} (run analyze to see the list)`);
  if (isWs && !recordedAll.some((c) => (c.type === 'ws' || c.type === 'socketio') && caseMatches(route, c)))
    throw new Error(`no recorded WebSocket connection to ${route.path}; record one first`);

  const recorded = recordedAll;
  const forRoute = recorded.filter((c) => caseMatches(route, c));
  // GraphQL: successful answers first, then errors and traps, so the agent sees both.
  const examples = isGqlRoute(route) ? [...forRoute.filter((c) => !/"errors"/.test(c.response?.body ?? '')).slice(0, 4), ...forRoute.filter((c) => /"errors"/.test(c.response?.body ?? '')).slice(0, 4)] : forRoute.slice(0, 5);
  const db = detectDatabase(legacy);
  const style = detectArchitecture(legacy);
  const ormChoice = orm ?? defaultOrm(db);
  const archNotes = architectureNotes(arch ?? defaultArch(style), style, NEST_ORMS[ormChoice] ?? 'Prisma');
  const gql = isGqlRoute(route) ? graphqlRoutes(legacy, [], walk(path.resolve(legacy), ['.graphqls', '.graphql', '.gql', '.properties', '.yml', '.yaml'])) : null;
  const gqlNotes = gql ? graphqlNotes(route, forRoute, recorded, { schemaFiles: gql.files, endpoint: found.endpoint ?? gql.endpoint, legacyRoot: path.resolve(legacy) }) : [];
  const specifics = [...nestSpecifics(route, forRoute, recorded, adapter), ...gqlNotes, ...databaseNotes(db, ormChoice), ...libraryNotes(detectLibraries(legacy), fidelity)];
  const fence = '```';
  const rules = readRules();
  const task = `# Port ${route.method} ${route.path} to NestJS

Port this one ${frameworkLabel(framework, source)}${lang === 'js' ? '' : ` (${LANG_LABEL[lang]})`} ${isGqlRoute(route) ? `GraphQL root field (served at ${found.endpoint})` : 'route'} into the NestJS app in \`${path.resolve(nest)}\`.

${found.sdl ? `## Schema (the field and every type it reaches, from the legacy SDL)

${fence}graphql
${found.sdl}
${fence}

` : ''}## Original ${isGqlRoute(route) ? 'resolver' : 'handler'} (${found.file}:${found.line})

${fence}${FENCE[lang]}
${found.source}
${fence}

The file's imports and helpers are in \`${path.resolve(legacy, found.file)}\`; read them for behavior the handler depends on.

## Recorded behavior

${examples.length ? examples.map(describe).join('\n') : '_No recording given._'}

${lang === 'js' ? '' : `## Translation notes (${LANG_LABEL[lang]} → TypeScript)

${TRANSLATION_NOTES[lang].map((n) => `- ${n}`).join('\n')}

`}## NestJS specifics

${specifics.map((n) => `- ${n}`).join('\n')}

## Target environment

- Runtime: ${RUNTIME_NOTE[runtime](packageManager)}
- HTTP adapter: ${ADAPTERS[adapter].short} (\`${ADAPTERS[adapter].pkg}\`). ${ADAPTERS[adapter].notes.join(' ')}
- Package manager: ${PM_LABEL[packageManager]}. Add dependencies with \`${ADD[packageManager]}\`; do not create another lockfile.

## Rules

- Same path, method, status codes, headers, content type and response body as the original, byte for byte where clients can see it: field order, number format (\`1.0\` vs \`1\`), null vs missing fields and letter case all count. Keep quirks.
- Recorded cases include trap inputs (Unicode, huge ids, repeated query params): handle them the way the original does, by porting its logic, not by special-casing them.
${archNotes.map((n) => `- ${n}`).join('\n')}
- Write idiomatic NestJS, not hand-written checks: request DTOs validated with class-validator decorators (\`@IsNotEmpty()\`, \`@IsEmail()\`, custom constraints for checks like "already taken"), a global \`ValidationPipe\` whose \`exceptionFactory\` returns the legacy error body (same fields, messages and order), guards for authentication and ownership, a global exception filter for the legacy error shapes, and class-transformer (\`@Expose\`, \`@Exclude\`, \`@Transform\`) for response shaping where it fits. Keep HTTP status logic out of services.
- Start every NestJS file you write with one comment line naming the legacy files it was ported from, e.g. \`// ported from: src/api/ArticleApi.java, src/api/ArticlesApi.java\` (the dashboard links files with it).
- Name code after the API contract it implements, never after the legacy framework: \`ApiErrorFilter\`, \`HttpError\`, not \`SpringExceptionFilter\` or \`DjangoStatus\` (the legacy app goes away; the names would stay). Say where a behavior comes from in a one-line comment.
- Legacy bugs and quirks the recording proves (a 500 where a 422 would be right, a path that slips past a check) must be kept, but in one clearly named place with a comment each, not scattered through the code.
- Do not change other routes. Do not copy recorded values into the code. Do not edit the recording or its \`.lock.json\`/\`.noise.json\` files.
${rules.length ? `
## Project rules (corrections that apply to every route)

${rules.map((r) => `- ${r}`).join('\n')}
` : ''}
- When done, run: \`nestjs-anything gate --recording ${recording ?? '<file>'} --target <nest url> --route "${route.method} ${route.path}"\` and fix until it passes.
`;
  const dir = path.join(nest, STATE_DIR, 'tasks');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${route.method}-${route.path.replace(/[^\w]+/g, '_')}.md`);
  fs.writeFileSync(file, task);
  console.log(`task written: ${file}`);
  return { file, task };
}

// Corrections learned once and applied to every later route (`nestjs-anything rules --add "..."`).
export const RULES_FILE = path.join(STATE_DIR, 'RULES.md');
export function readRules(cwd = '.') {
  const f = path.join(cwd, RULES_FILE);
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim()) : [];
}
export function addRule(text, cwd = '.') {
  const f = path.join(cwd, RULES_FILE);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!fs.existsSync(f)) fs.writeFileSync(f, '# Port rules\n\nEvery port task includes these. One line per correction.\n\n');
  fs.appendFileSync(f, `- ${text.replace(/\s+/g, ' ').trim()}\n`);
  return readRules(cwd);
}
