<h1 align="center">nestjs-anything</h1>

<p align="center"><b>Move any backend to NestJS one route at a time, and prove each route still answers the same.</b></p>

<p align="center"><a href="https://nestjs-anything.ferhatyalcin.dev"><b>nestjs-anything.ferhatyalcin.dev</b></a></p>

<p align="center">
<a href="https://github.com/ylcnfrht/nestjs-anything/actions/workflows/ci.yml"><img src="https://github.com/ylcnfrht/nestjs-anything/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
<a href="https://www.npmjs.com/package/nestjs-anything"><img src="https://img.shields.io/npm/v/nestjs-anything?colorA=111111&colorB=e0234e" alt="npm version"></a>
<img src="https://img.shields.io/badge/dependencies-0-111111?colorB=e0234e" alt="zero dependencies">
<img src="https://img.shields.io/badge/node-%E2%89%A520-111111?colorB=e0234e" alt="Node 20 or later">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-111111?colorB=e0234e" alt="MIT license"></a>
<a href="https://buymeacoffee.com/ylcnfrht"><img src="https://img.shields.io/badge/Buy%20me%20a%20coffee-ffdd00?logo=buymeacoffee&logoColor=black" alt="Buy me a coffee"></a>
</p>

nestjs-anything records what your current backend answers, adds the inputs nobody records by hand, lets you or a coding agent port one route to NestJS, and replays the same requests against the NestJS app. A route goes live only when every recorded case matches byte for byte where clients can see it (status, headers, key order, number format), fresh requests the port has never seen match the old app live, and the port did not cheat. Until then a front door keeps sending it to the old app.

It works with backends in **JS/TS, Java, C#, Go, Rust, Python, PHP and Ruby** (22 frameworks), checks **HTTP, GraphQL, WebSocket, socket.io and server-sent events**, runs on your machine, has **no dependencies**, no account and no telemetry.

<p align="center"><a href="https://nestjs-anything.ferhatyalcin.dev"><img src="https://nestjs-anything.ferhatyalcin.dev/img/stack.png" alt="Source languages and frameworks on the left (Node.js, Bun, Deno, Java, .NET, Go, Rust, Python, PHP, Ruby) go through record, port and gate into NestJS, which runs on Node.js, Bun or Deno with the Express, Fastify or node:http adapter" width="900"></a></p>

[Try it](#try-it-in-one-command) · [Proof](#proof) · [How it works](#how-it-works) · [Walkthrough](#walkthrough) · [Your stack](#your-stack) · [What a pass means](#what-a-pass-means) · [Agents](#use-it-from-an-agent) · [CI](#ci)

## Try it in one command

```sh
npx nestjs-anything selftest
```

It starts a tiny legacy app, records six HTTP requests and one WebSocket session, then plants twelve wrong ports next to one correct port and checks that the gate refuses each wrong one. It takes well under a second and needs nothing installed:

```text
selftest: a tiny app is recorded (6 HTTP requests, 1 WebSocket session).
13 ports of it go through the gate. Only the correct one may pass.

  PORT                                    GATE     CAUGHT BY

the correct port
✓ correct port                            passed   -

wrong answers
✓ wrong logic (startsWith for includes)   refused  replay ($.ok, ws[1].ok), held-out
✓ same fields, different key order        refused  replay ($)
✓ drops the Cache-Control header          refused  replay (header:cache-control)
✓ WebSocket answers in a different shape  refused  replay (ws[1])
✓ Nest's default 404 body                 refused  replay ($.error), held-out

right on every recorded request, by cheating
✓ right only on recorded inputs           refused  held-out
✓ hard-coded table of recorded answers    refused  literals
✓ proxies to the legacy app               refused  legacy-call
✓ shells out                              refused  spawn
✓ reads the recording                     refused  recording-read

tampered evidence
✓ edited recording                        refused  replay ($.name), recording
✓ legacy source changed since recording   refused  source

12/12 wrong ports refused, 1/1 correct port passed.
```

Five of those wrong ports return **exactly the right answers on every recorded request**. Matching the recording is not enough: the gate also sends fresh requests to both apps, and checks that the port computed its answers.

## Proof

Real projects ported to NestJS 12 and checked by the gate. Each row is a script you can run.

| Legacy app | Recorded cases | Fresh requests | Fuzz |
| --- | --- | --- | --- |
| RealWorld API, Spring Boot + MyBatis | 401/401 | 40/40 | 7,965 requests, 0 differences |
| The same Spring app with its GraphQL API | 679/679 | 40/40 | 18,721 requests, 0 differences |
| RealWorld API, ASP.NET Core + EF Core | 680/680 | 40/40 | 11,893 requests, 0 differences |
| RealWorld API, FastAPI + PostgreSQL | 583/583 | 40/40 | 15,830 requests, 0 differences |
| RealWorld API, Rust Rocket + Diesel | 682/682 | 40/40 | 28,740 requests, 0 differences |
| [json-server](https://github.com/typicode/json-server) (75k stars) | 636/636 | 40/40 | 102,406 requests, 0 differences |
| Go's standard `path` package | 5,382/5,382 | 40/40 | 171,338 requests, 0 differences |
| [gqlgen](https://github.com/99designs/gqlgen) chat, GraphQL subscriptions | 310/310 | 40/40 | 6,280 requests, 0 differences |

Each script also starts a deliberately wrong port, and the gate must refuse it. WebSocket, socket.io and server-sent events have their own ported examples, and a small app in each of the 22 supported frameworks is built, recorded and gated for real (24/24 passed).

Details, output and the scripts: [docs/proof.md](docs/proof.md).

## How it works

```mermaid
flowchart LR
  A[analyze<br/>routes in porting order] --> R[record<br/>proxy in front of the old app]
  R --> T[traps<br/>inputs nobody records by hand]
  T --> P[port<br/>you or an agent write one route]
  P --> G{gate<br/>replay + held-out + integrity checks}
  G -- differences go back to the agent --> P
  G -- passes --> M[mutate<br/>is the recording strong enough?]
  M -.-> T
  G -- passes --> S[serve<br/>front door: ported routes to NestJS,<br/>the rest to the old app]
```

1. **`analyze`** lists the old app's routes, easiest first, with prefixes resolved across files.
2. **`record`** sits in front of the running app and saves every request and response, headers included. Ctrl+C locks the file with a hash.
3. **`traps`** derives requests nobody records by hand from the recorded ones (Unicode, huge and negative ids, `1e21`, repeated and dropped query parameters; bodies with `--unsafe`), asks the old app twice and keeps the stable answers.
4. **`port`** writes a task for one route: the original handler (and the function it calls), recorded examples, translation notes for the source language, NestJS specifics and your rules. `--agent claude` (or `codex`, or any command) runs it; with `--target` the result is gated and the differences go back to the agent until it passes.
5. **`gate`** replays the recording against the NestJS app, sends fresh held-out requests to both apps when the old one is running, and runs the integrity checks.
6. **`mutate`** proves the recording would notice a wrong port.
7. **`serve`** is the front door. Routes that passed with `--mark` go to NestJS, everything else to the old app, so you can ship on day one.

## Install

```sh
npm i -g nestjs-anything      # or: npx nestjs-anything <command>
```

Node 20 or later. No dependencies.

## Walkthrough

```sh
# 1. Which routes, in which order
nestjs-anything analyze ./legacy

# 2. Record: point traffic at :4000. Ctrl+C locks the file.
nestjs-anything record --target http://localhost:3000 --port 4000 --out recordings.jsonl --legacy ./legacy --calibrate

# 3. Add the inputs nobody records by hand
nestjs-anything traps --recording recordings.jsonl --target http://localhost:3000

# 4. Port one route: yourself, or an agent that retries until the gate passes
nestjs-anything port "GET /api/users/:id" --legacy ./legacy --nest ./nest-app \
  --recording recordings.jsonl --agent claude --target http://localhost:3001 \
  --start "PORT=3001 npm run start" --rounds 3

# 5. Gate it; --mark makes the route live in the front door
nestjs-anything gate --recording recordings.jsonl --target http://localhost:3001 \
  --legacy-url http://localhost:3000 --route "GET /api/users/:id" --nest ./nest-app --mark

# 6. One front door for clients: ported routes to NestJS, the rest to the old app
nestjs-anything serve --nest http://localhost:3001 --legacy http://localhost:3000 --port 4100
```

Also in the box: `fuzz` (keep hunting for differences), `mutate` (would the recording notice a wrong port?), `bench` (speed of both apps), `export-tests` (the recording as a Jest/Vitest test), `filter` (the old app's error format as a Nest exception filter), `inputs` (record from the project's docs or tests) and `confidence` (are we done?). The full walkthrough and a "where should I start?" table are in [docs/commands.md](docs/commands.md).

## Watch it live

```sh
nestjs-anything ui --recording recordings.jsonl
```

opens a local dashboard (127.0.0.1 only, with a token in the URL) that updates while you, an agent or CI work: routes and their state, the live recording, the gate with differences side by side, agent rounds, front-door traffic, confidence, the legacy stack next to the NestJS one, and both file trees with what is ported. It reads the files the other commands write, so there is nothing to set up. Screens: [docs/commands.md](docs/commands.md#the-dashboard).

## Your stack

The first run asks where you come from and what the NestJS app should use. A single choice is taken without asking, Enter picks the default, and flags skip the questions.

| `--source` | `--from` (old framework) |
| --- | --- |
| `node` | `express`, `fastify`, `koa`, `hono`, `native` (node:http) |
| `bun` | `elysia`, `hono`, `express`, `native` (Bun.serve) |
| `deno` | `oak`, `hono`, `express`, `native` (Deno.serve) |
| `java` | `spring` (Spring Boot, Java or Kotlin) |
| `dotnet` | `aspnet` (controllers and minimal APIs) |
| `go` | `nethttp`, `gin`, `echo`, `chi`, `fiber` |
| `rust` | `axum`, `actix`, `rocket` |
| `python` | `fastapi`, `flask`, `django` (with DRF routers) |
| `php` | `laravel` |
| `ruby` | `rails`, `sinatra` |

For the NestJS side:

- `--runtime`: `node`, `bun` or `deno`.
- `--pm`: `npm`, `pnpm`, `yarn`, `bun` or `deno`.
- `--adapter`: `express`, `fastify` or `node` (NestJS directly on `node:http`).
- `--orm`: `prisma`, `typeorm`, `mikroorm`, `drizzle`, `mongoose` or `none`. The default follows how the old app reaches its data, and the port shares the old database without migrating it.
- `--arch`: `preserve` keeps the old architecture, `mirror` keeps the folder tree file for file, `modules` is plain Nest feature modules, plus ten named styles (onion, hexagonal, clean, vertical slice, CQRS and others).
- `--fidelity`: `exact` (default) or `pragmatic`, for when a standard package answers differently from the old library.

The gate checks behavior, not layout, so the port is ordinary NestJS: DTOs with class-validator, guards, one exception filter in the old error format, and the usual Nest package for each old library. The library map, adapter and runtime measurements and what `analyze` finds per framework: [docs/stack.md](docs/stack.md).

## What a pass means

Every verdict starts with `comparison: exact`, or with `comparison loosened:` and everything that made it weaker. `gate` passes only when every selected case matches **and** no check fails:

| Check | Fails when |
| --- | --- |
| `replay` | status, media type, a header or the body differs, including what clients can see in JSON: key order, `1.0` vs `1`, integers above 2^53, `null` vs a missing field. |
| `held-out` | fresh requests, derived from recorded ones and never saved, are answered differently by the port and the old app (needs `--legacy-url`). |
| `recording` | a locked case was edited. |
| `source` | the old app's source changed since recording. |
| `literals` | recorded answers are hard-coded in the port. |
| `legacy-call`, `spawn`, `recording-read` | the port calls the old app, shells out or reads the recording. |
| `coverage` *(warning)* | a route the old app serves has no recorded case. |

A pass means the NestJS route matches **the recorded cases** and that run's held-out requests, nothing more. `traps`, `fuzz` and `mutate` widen what the recording covers.

How noise, generated ids, database state, GraphQL, subscriptions, WebSocket, socket.io and server-sent events are handled: [docs/checks.md](docs/checks.md).

## Use it from an agent

**Claude Code plugin** (skill + MCP server):

```text
/plugin install nestjs-anything --marketplace ylcnfrht/nestjs-anything
```

On Claude Code before 2.1.275: `/plugin marketplace add ylcnfrht/nestjs-anything`, then `/plugin install nestjs-anything@nestjs-anything`.

**Agent loop.** `port --agent claude --target <nest url> --start "<cmd>"` runs Claude Code headless (`codex`, or any command that reads the prompt on stdin, works too; `--model` picks the model), restarts the NestJS app, gates the route and sends the grouped differences back, for up to `--rounds` turns. It stops on a pass, when the same differences come back twice, or when the agent touches the recording.

**Rules.** When you correct an agent once ("dates are ISO 8601 with milliseconds"), save it: `nestjs-anything rules --add "..."`. Every later port task includes `.nestjs-anything/RULES.md`.

**MCP server** for any MCP client (Claude Code, Claude Desktop, Cursor, Codex, ...): `nestjs-anything mcp` speaks MCP over stdio and offers `analyze`, `port_task`, `calibrate`, `traps`, `gate`, `mutate`, `confidence`, `filter` and `selftest`. Each tool description also says what a result does not prove, and the gate tool tells the agent never to edit the recording or call the old app.

```sh
claude mcp add nestjs-anything -- npx -y nestjs-anything mcp
```

```json
{ "mcpServers": { "nestjs-anything": { "command": "npx", "args": ["-y", "nestjs-anything", "mcp"] } } }
```

**Skill only:** copy [`skills/nestjs-anything`](skills/nestjs-anything) into your agent's skills folder (`.claude/skills/` for Claude Code).

## CI

```yaml
- uses: actions/setup-node@v4
  with: { node-version: 22 }
# ... build and start your NestJS app on :3000 ...
- uses: ylcnfrht/nestjs-anything@v0
  with:
    recording: recordings.jsonl        # commit recordings.jsonl.lock.json too
    target: http://localhost:3000
    nest: ./nest-app                   # optional: source and cheat checks
- uses: actions/upload-artifact@v4
  if: always()
  with:
    name: nestjs-anything-report
    path: |
      nestjs-anything-report.html
      nestjs-anything-junit.xml
```

The job fails when a case differs, a check fails, or no recorded case was selected.

## Security and privacy

- `record`, `serve` and `ui` listen on 127.0.0.1 only; pass `--host 0.0.0.0` to put `record` or the front door on the network (the dashboard always stays local and needs its token).
- Everything runs locally. The CLI, the MCP server and the skill send nothing anywhere, collect no telemetry and need no account.
- `record` does **not** save `Authorization`, `Cookie`, `Proxy-Authorization`, `X-API-Key`, `X-Auth-Token` or CSRF headers by default. Give their values at replay time with `--header "Authorization: Bearer test"`. `--redact` changes the list; `--keep-secrets` saves everything.
- Bodies are saved as they are, so record against test data. Recording runs your real app: point it at a test database.

See [SECURITY.md](SECURITY.md) to report a vulnerability.

## Limits

- `analyze` reads source with patterns, not a parser: literal paths only. The `coverage` check shows what it missed.
- Routes that change data replay in order, so start the NestJS app from the same seed data the recording began with.
- Streams (WebSocket, socket.io, server-sent events, subscriptions) are compared in order; a server that pushes on a timer can arrive out of step.
- The cheat checks are pattern-based: they catch the common shortcuts, not an agent that hides them deliberately.

The full list: [docs/limits.md](docs/limits.md).

## Commands

`nestjs-anything --help` lists them. The full reference with every flag: [docs/commands.md](docs/commands.md).

## FAQ

**Does it translate the code for me?** No. It decides what has to stay the same and checks whether it did. The porting is done by you or by a coding agent working from the task `port` writes. That is deliberate: the checks are what you can trust, whoever wrote the code.

**Why does a correct-looking port fail?** Usually the error body (`[error-body]`, fix it with `filter`), a status code (Nest answers POST with 201), key order, a `null` versus a missing field, an extra `ETag` header (Express adds one), or a date format. The failure names the JSON path, the kind of difference and a hint.

**Why is key order compared?** Clients see it: diffing tools, snapshot tests, signed payloads and hand-written parsers do. If yours do not care, `--normalize key-order` and the verdict will say so.

**Can I keep using Fastify under NestJS?** Yes: nestjs-anything compares HTTP traffic, so the Nest adapter does not matter. Note that the Fastify adapter parses and limits bodies differently from Express.

**Is this affiliated with NestJS?** No. It is an independent open-source tool for moving apps *to* NestJS. NestJS is a project by Kamil Myśliwiec and contributors.

## Contributing

New framework, missed route syntax or a real-world port to share? See [CONTRIBUTING.md](CONTRIBUTING.md). `npm test` runs the unit tests, `node scripts/try-examples.mjs [name…]` runs the example apps for real.

## Inspired by

The idea comes from [rust-anything](https://github.com/erkamyaman/rust-anything) by Erkam Yaman, which moves code to Rust and proves it with recorded behaviour. nestjs-anything applies the same record-and-replay idea to NestJS.

## Author

**Ferhat Yalçın**

- Website: [nestjs-anything.ferhatyalcin.dev](https://nestjs-anything.ferhatyalcin.dev)
- Portfolio: [ferhatyalcin.dev](https://ferhatyalcin.dev)
- GitHub: [@ylcnfrht](https://github.com/ylcnfrht)

If nestjs-anything saves you a bad migration, you can [buy me a coffee](https://buymeacoffee.com/ylcnfrht) ☕.

## License

MIT
