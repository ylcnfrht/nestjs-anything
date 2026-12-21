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

[Try it](#try-it-in-one-command) · [Proof](#proof) · [How it works](#how-it-works) · [Install](#install) · [Your stack](#your-stack) · [The Nest app you get](#the-nest-app-you-get) · [What a pass means](#what-a-pass-means) · [Agents](#use-it-from-an-agent) · [CI](#ci) · [Limits](#limits)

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

### Catch a mistake in your own port

The legacy app checks whether an email contains `@`. The first NestJS port uses `startsWith`. It compiles, and it rejects `"plain"` correctly, but it misses `"ada@example.com"`:

```text
$ nestjs-anything gate --recording rec.jsonl --target http://127.0.0.1:3001 --route "GET /users/check"
comparison: exact

checks
  pass  recording      2 cases locked (sha bd412953)

1/2 cases match
1 distinct difference(s):
- [907493] body/value at $.valid  (1 case, e.g. GET /users/check?email=ada@example.com)
    expected true, got false
```

Change `startsWith` to `includes`, replay the **same recording**, and it passes: `2/2 cases match`, `Gate passed.`

## Proof

**The RealWorld (Conduit) API, from four backends.** The same Medium-like API (users, profiles, articles, comments, tags; 19 routes) in four open-source implementations, each ported to NestJS 12 and checked by the gate with captured ids and tokens (`--capture id,token`), the cheat scan, held-out requests against the running legacy app and `fuzz`. Inputs come from the official RealWorld Postman collection plus framework-specific variety; each script also starts a "fixed" port that changes one answer clients see, and the gate must refuse it.

| Legacy | NestJS | Cases | Held-out | Fuzz | Mutants | Routes | Script |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Spring Boot + MyBatis, SQLite | Prisma, class-validator | 401/401 | 40/40 | 7,965 requests, 0 differences | 7/10 caught | 19/19 | [`try-realworld-spring.mjs`](scripts/try-realworld-spring.mjs) |
| The same Spring app, REST and its GraphQL API (Netflix DGS) together | `@nestjs/graphql` + Apollo, schema-first | 679/679 | 40/40 | 18,721 requests, 0 differences | 5/8 caught | 19/19 + 18/18 GraphQL | [`try-realworld-spring-graphql.mjs`](scripts/try-realworld-spring-graphql.mjs) |
| ASP.NET Core 10 + EF Core, FluentValidation, SQLite | Prisma | 680/680 | 40/40 | 11,893 requests, 0 differences | – | 19/19 | [`try-realworld-dotnet.mjs`](scripts/try-realworld-dotnet.mjs) |
| FastAPI + asyncpg/aiosql, PostgreSQL | Drizzle, n-layered kept (`--arch preserve`) | 583/583 | 40/40 | 15,830 requests, 0 differences | 10/12 caught | 19/19 | [`try-realworld-fastapi.mjs`](scripts/try-realworld-fastapi.mjs) |
| Rust Rocket 0.5 + Diesel, PostgreSQL | TypeORM, modules | 682/682 | 40/40 | 28,740 requests, 0 differences | 8/9 caught | 19/19 | [`try-realworld-rust.mjs`](scripts/try-realworld-rust.mjs) |

The ports are in [`examples/realworld-spring-to-nest`](examples/realworld-spring-to-nest), [`examples/realworld-dotnet-to-nest`](examples/realworld-dotnet-to-nest) and [`examples/realworld-fastapi-to-nest`](examples/realworld-fastapi-to-nest). The "fixed" variants: anonymous readers get the real `favoritesCount` (Spring), an empty bio stays `""` instead of `null` (ASP.NET Core), an empty bio clears the old one (FastAPI). Legacy bugs that answer with an error are kept in each port's `src/common/known-bugs.ts`, one comment each.

**A real open-source project: typicode/json-server.** [json-server](https://github.com/typicode/json-server) (75k stars, MIT), at commit `89a34a4`, ported to NestJS 12 in [`examples/json-server-to-nest`](examples/json-server-to-nest) (idiomatic Nest, no upstream code). [`scripts/try-json-server.mjs`](scripts/try-json-server.mjs) records 336 inputs and 300 traps from the real json-server, checks that json-server replays its own recording, then gates the port:

```text
comparison loosened: generated values bound by name and type (--capture id)

checks
  pass  recording      636 cases locked (sha 6c870bfc)
  pass  source         legacy source unchanged since recording
  pass  cheat-scan     no copied answers or calls to the legacy app in 10 files
  pass  coverage       every one of 9 legacy routes has a recorded case
  pass  held-out       40/40 fresh requests match legacy (seed 587756830)

636/636 cases match
```

`mutate` caught 9/9 planted mistakes; a port with Nest's default body parser fails 558/636. The port had to match tinyhttp's HEAD (runs the POST handler: 400), `//` paths that skip CORS and the body parser, every body parsed as JSON with V8's error message as a 500, `/__proto__` answering `{}`, raw string resources and static files with byte ranges. After the gate passed, `fuzz` sent 32,589 fresh requests in 20 seconds and found one more: `OPTIONS //` answered 204 by json-server and 404 by the port. Fixed, recorded, and the next 102,406 fuzz requests in 60 seconds found nothing.

**Go's standard library: the `path` package.** Go's own `path` code behind a 66-line `net/http` service that only calls `path.Clean`, `Join`, `Split`, `Base`, `Dir`, `Ext`, `IsAbs` and `Match` ([`examples/go-path-legacy`](examples/go-path-legacy)), ported to NestJS as a TypeScript reimplementation ([`examples/go-path-to-nest`](examples/go-path-to-nest)). [`scripts/try-go-path.mjs`](scripts/try-go-path.mjs) records 5,382 cases: Go's own test tables read with `go/ast` (152 rows, 1,093 cross-applied), 3,759 generated inputs, 78 HTTP-level cases and 300 traps. Result: 5,382/5,382 with an exact comparison (nothing loosened), held-out 40/40, mutate 10/10, `fuzz` 171,338 requests with no difference, confidence `checked`. The port had to match Go byte for byte: strings as bytes, `url.ParseQuery` (`+` is a space, pairs with a bad `%` or `;` dropped, more than 10,000 params gives an empty query), `encoding/json` escaping `<` `>` `&` and U+2028/2029 and writing each invalid UTF-8 byte as U+FFFD, the trailing newline, and ServeMux cleaning the request path with a 307. `fuzz` found the last one (`GET //`); `mutate` found two gaps at UTF-8 boundaries that 600 more inputs closed.

**A real NestJS app, ported from a real Express app.** [`examples/express-to-nest`](examples/express-to-nest) is a NestJS 12 app (controller, service, module, the generated exception filter) ported from [`examples/express`](examples/express). [`scripts/try-port.mjs`](scripts/try-port.mjs) records eight requests to the running Express app, adds trap requests, starts the NestJS app from the same seed and gates it while Express keeps answering fresh requests:

```text
  locked 8 cases
  calibrated 7 safe cases: 0 noisy
  19 trap cases added (0 unstable dropped), locked 27 cases

== gate the NestJS port (fresh process = same seed as the recording)
comparison: exact

checks
  pass  recording      27 cases locked (sha 4f008092)
  pass  source         legacy source unchanged since recording
  pass  cheat-scan     no copied answers or calls to the legacy app in 6 files
  pass  held-out       40/40 fresh requests match legacy (seed 578746284)

27/27 cases match

== demonstration: replay again without restarting Nest (state moved on) - the gate must FAIL
  24/27 cases match; first difference: GET /api/users at $.length: expected 2, got 3
```

The recorded cases include a 404 in the legacy error format, a `POST` that creates a user and a later `GET` that must list it. The traps add ids like `9007199254740993`, `-0`, `1e21`, `İstanbul` and `👍🏽`.

**Is the recording strong enough?** `mutate` makes small wrong edits to a private copy of the port and checks the recording catches each one. On the same NestJS port:

```text
$ nestjs-anything mutate --nest examples/express-to-nest --recording rec.jsonl --start "npx tsc -p . && node dist/main.js"
baseline: the unchanged port must pass
5 mutation sites, trying 5
  detected  src/api-error.filter.ts:14  const raw = typeof response !== 'string' ? response : ...
  detected  src/users/users.controller.ts:17  if (!user) throw new NotFoundException('mutated');
  invalid   src/users/users.controller.ts:17  if (user) throw new NotFoundException('not found');
  detected  src/users/users.service.ts:19  return this.users.find((u) => u.id !== id);
  detected  src/users/users.service.ts:24  const user = { id: this.users.length - 1, ...u };

4/4 mutants detected, 1 did not start (ignored), 5 sites in total
```

**WebSocket and server-sent events, ported for real.** [`examples/realtime-to-nest`](examples/realtime-to-nest) is a NestJS 12 gateway (`WsAdapter`) and `@Sse()` route ported from an Express + `ws` chat with an event ticker ([`examples/express-realtime`](examples/express-realtime)). [`scripts/try-realtime.mjs`](scripts/try-realtime.mjs) records a chat session and five events, then gates the NestJS app:

```text
== record the real Express + ws app
  200 GET /health  {"ok":true,"service":"chat"}
  101 WS /chat?room=lobby  6 server messages:
      {"type":"welcome","room":"lobby","users":1}
      {"type":"message","id":1,"text":"hello","len":5}
      {"type":"message","id":2,"text":"İstanbul 👍🏽","len":13}
      {"type":"error","error":"empty message"}
      {"type":"error","error":"unknown type"}
      {"type":"message","id":3,"text":"bye","len":3}
  200 GET /events  read 5 events, first: "event: tick\nid: 1\ndata: {\"n\":1,\"even\":false}"

== gate the NestJS port
3/3 cases match

== demonstration: a port that counts code points and flips one event field - the gate must FAIL
  - WS /chat?room=lobby at ws[2].len: expected 13, got 11
  - GET /events at sse[0].data.even: expected false, got true
```

The first run failed on a real difference: Nest's `@Sse()` answers with its own `Cache-Control: private, no-cache, no-store, …` (plus `Pragma`, `Expires`, `X-Accel-Buffering`) where the Express app sent `Cache-Control: no-cache`. The port now writes the legacy head.

**GraphQL subscriptions, ported for real.** [`examples/graphql-chat-to-nest`](examples/graphql-chat-to-nest) is [gqlgen](https://github.com/99designs/gqlgen)'s own chat example (Go, v0.17.98, [`examples/graphql-chat-legacy`](examples/graphql-chat-legacy)) in NestJS 12. One mutation sent over HTTP must reach every client that was already connected, over both GraphQL WebSocket protocols and server-sent events. [`scripts/try-graphql-subscriptions.mjs`](scripts/try-graphql-subscriptions.mjs) records four subscribed clients (one with an `@user` filter, one with several operations on one socket) and gates the NestJS app:

```text
  pass  QUERY room                   14/14 cases
  pass  MUTATION post                8/8 cases
  pass  SUBSCRIPTION messageAdded    47/47 cases

310/310 cases match   held-out 40/40   fuzz 6,280 requests, 0 differences   5/7 mutants caught

== demonstration: a port that ignores the @user filter - the gate must FAIL
  309/310 cases match; first: WS subscription messageAdded value at messageAdded[1].payload.data.messageAdded.text:
  expected "for this client", got "not for this client"
```

The wrong port answers every HTTP request correctly; only a subscriber hears something it should not.

**socket.io, ported for real.** [`examples/socketio-to-nest`](examples/socketio-to-nest) is a NestJS 12 gateway on `@nestjs/platform-socket.io` ported from an Express + socket.io 4 chat ([`examples/express-socketio`](examples/express-socketio)). [`scripts/try-socketio.mjs`](scripts/try-socketio.mjs) drives the legacy app with the real `socket.io-client`: one session that starts on long-polling and upgrades to WebSocket with `/` and `/chat` on one connection (acks, Unicode, an empty message, an error ack), one WebSocket-only session and one rejected token (`connect_error`). Then it gates the NestJS app:

```text
4/4 cases match

== demonstration: Nest with NEST_VARIANT=wrong (len in code points) - the gate must FAIL
  3/4 cases match
  - SOCKET.IO /socket.io/ at sio[7][1].len: expected 13, got 11
```

**Every supported framework, run for real.** [`scripts/try-examples.mjs`](scripts/try-examples.mjs) builds and starts a small app per framework, records it through the proxy, restarts it, calibrates, gates it against the fresh process and checks that `analyze` found a route for every request. Last run: **24/24 passed**.

| Language | Frameworks run | Toolchain |
| --- | --- | --- |
| JS/TS | Express, Fastify, Koa, Hono, Elysia, Oak, node:http, Deno.serve | Node 24, Bun 1.3, Deno 2.9 |
| Java | Spring Boot 3.5 | JDK 23, Maven |
| C# | ASP.NET Core (controllers and minimal APIs) | .NET 10 |
| Go | net/http, Gin, Echo, chi, Fiber | Go 1.27 |
| Rust | Axum 0.8, Actix Web 4, Rocket 0.5 | Rust 1.100 |
| Python | FastAPI, Flask, Django + DRF | Python 3.13 |
| PHP | Laravel | PHP 8.4 in Docker |
| Ruby | Rails 8, Sinatra 4 | Ruby 4.0 |

These are the repository's own example apps; the third-party ports are json-server, Go's `path` and the RealWorld API above. Have another candidate? [Send one](https://github.com/ylcnfrht/nestjs-anything/issues/new?template=framework_request.yml) if you have a candidate.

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
4. **`port`** writes a task for one route: the original handler (and the function it calls), recorded examples, translation notes for the source language, NestJS specifics and your [rules](#use-it-from-an-agent). `--agent claude` (or `codex`, or any command) runs it; with `--target` the result is gated and the differences go back to the agent until it passes.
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

# 2. Record: point traffic at :4000. Ctrl+C locks the file; --calibrate learns noisy fields.
nestjs-anything record --target http://localhost:3000 --port 4000 --out recordings.jsonl \
  --legacy ./legacy --calibrate

# 2a. Or let the project's own docs and tests drive the recording (no Ctrl+C needed)
nestjs-anything inputs --from-docs ./legacy --out docs.jsonl          # curl commands, "GET /path" lines
nestjs-anything inputs --from-tests "npm test" --cwd ./legacy --out tests.jsonl
nestjs-anything record --target http://localhost:3000 --inputs docs.jsonl,tests.jsonl --legacy ./legacy

# 2b. Inputs nobody records by hand, answered by the old app
nestjs-anything traps --recording recordings.jsonl --target http://localhost:3000

# 3. Port one route: yourself, or an agent that retries until the gate passes
nestjs-anything port "GET /api/users/:id" --legacy ./legacy --nest ./nest-app \
  --recording recordings.jsonl --agent claude --target http://localhost:3001 \
  --start "PORT=3001 npm run start" --rounds 3

# 4. Gate it (fresh requests go to both apps); --mark makes it live in the front door
nestjs-anything gate --recording recordings.jsonl --target http://localhost:3001 \
  --legacy-url http://localhost:3000 --route "GET /api/users/:id" --nest ./nest-app --html gate.html --mark

# Keep hunting for differences outside the recording; --keep adds what it finds as cases
nestjs-anything fuzz --recording recordings.jsonl --target http://localhost:3001 --legacy-url http://localhost:3000 --time 60

# After the migration: the recording as a test that stays in the Nest project
nestjs-anything export-tests --recording recordings.jsonl --nest ./nest-app

# Would the recording notice a wrong port?
nestjs-anything mutate --nest ./nest-app --recording recordings.jsonl --start "npx tsc -p . && node dist/main.js"

# Once: an exception filter that answers in the old app's error format
nestjs-anything filter --recording recordings.jsonl --nest ./nest-app

# 5. One front door for clients; fallbacks become new cases, safe ones are shadowed to NestJS
nestjs-anything serve --nest http://localhost:3001 --legacy http://localhost:3000 --port 4100 \
  --journal fallbacks.jsonl --shadow

# Before cutover: what is still missing?
nestjs-anything confidence --recording recordings.jsonl --nest ./nest-app
```

`serve` prints how many requests NestJS answered and how many fell back when you stop it, and serves the same numbers at `/__nestjs-anything/stats`.

## Watch it live

```sh
nestjs-anything ui --recording recordings.jsonl
```

opens a local dashboard (127.0.0.1 only, with a token in the URL) that updates as you work:

- **Routes** from the legacy source and the recording, each `no-case`, `recorded`, `failing`, `passing`, `ported` or `waived`.
- **Live recording**: every case as `record` writes it, HTTP, GraphQL, WebSocket, socket.io, server-sent events and traps; click one to see the messages, packets or body.
- **Gate**: the last result from any terminal, or run it from the page; grouped differences with expected and got side by side and *copy curl*.
- **Agent runs**: each `port --agent` run round by round (writing, gating, `21/27`, `27/27`).
- **Front door**: the share of traffic NestJS answers and shadow mismatches, while `serve` runs.
- **Confidence**: blocked, incomplete, review or checked, and the next step.
- **Progress**: a ring with the migrated share, step tiles and an activity feed.
- **Stack**: the legacy stack next to the NestJS one, layer by layer (language, framework, package manager, database, data access, validation, auth, architecture, error format, API docs, tests) plus the mapped libraries, each marked installed or not yet. What the Nest app really has (installed packages, folder layout) wins over the plan.
- **Project**: both file trees, each file done (green), in progress (amber) or not started (grey); hovering a file highlights its counterparts on the other side, clicking opens a code viewer with the old and new files side by side. A file counts as done when the last passing gate came after its last edit.
- **Inventory**: how many controllers, services, repositories, entities, DTOs, interfaces, modules, middleware, errors, validators, mappers and config files each side has, and how many of the legacy ones are ported (tests left out: the gate and the recorded e2e test replace them).

It reads the files the other commands write (`recordings.jsonl`, `.nestjs-anything/`), so it works next to the CLI, CI or an agent; no extra setup, no dependencies.

## Where should I start?

| Your question | First step |
| --- | --- |
| Does the checking actually work? | `npx nestjs-anything selftest` |
| Which route should I move first? | `nestjs-anything analyze ./legacy` |
| I have no NestJS code yet. | `record` against the old app; the recording is your spec. |
| Both servers return 200. Is the body the same? | `gate` compares status, headers and the whole JSON body, key order and number format included. |
| I don't want to click through the app to record it. | `inputs --from-docs` / `--from-tests "npm test"`, then `record --inputs`. |
| Will the legacy behavior stay checked after the migration? | `export-tests` writes the recording as a Jest/Vitest test into the Nest project. |
| My recording only has the happy path. | `traps` adds Unicode, huge ids and odd query strings; `gate --legacy-url` adds fresh requests every run. |
| Would the recording even notice a wrong port? | `mutate` plants small mistakes in a copy of the port and counts how many the recording catches. |
| Our error format is different from Nest's. | `filter` generates a matching exception filter. |
| How much traffic still hits the old app? | `serve`, then stop it or read `/__nestjs-anything/stats`. |
| My API returns generated ids (uuids, auto-increment). | `gate --capture id` binds them by name and type, so create-then-read flows replay. |
| The JSON is right, but did the write hit the database correctly? | `record --db-dump "<cmd>"` and `gate --db-dump "<cmd>"` compare the state after every write. |
| Are we done? | `confidence` says blocked, incomplete, review or checked, and the one next step. |
| We have a WebSocket chat, a socket.io app or an SSE feed. | `record` saves the messages, packets and events; `gate` replays them against your Nest gateway or `@Sse()` route. |

## Your stack

The first run asks up to seven questions, in this order: source, framework, runtime, package manager, ORM, architecture, fidelity (the last three when you run `port`). Each answer narrows the next, a single choice is taken without asking, and Enter picks the default (listed first).

| 1. `--source` | 2. `--from` (old framework) |
| --- | --- |
| `node` | `express`, `fastify`, `koa`, `hono`, `native` (node:http) |
| `bun` | `elysia`, `hono`, `express`, `native` (Bun.serve) |
| `deno` | `oak`, `hono`, `express`, `native` (Deno.serve) |
| `java` | `spring` (Spring Boot, Java or Kotlin) |
| `dotnet` | `aspnet` (ASP.NET Core controllers and minimal APIs) |
| `go` | `nethttp` (1.22 patterns), `gin`, `echo`, `chi`, `fiber` |
| `rust` | `axum`, `actix`, `rocket` |
| `python` | `fastapi`, `flask`, `django` (with DRF routers) |
| `php` | `laravel` |
| `ruby` | `rails`, `sinatra` |

3. `--runtime`: where the NestJS app runs: `node`, `bun` or `deno`. JS sources keep their runtime (the tool changes the framework, not the runtime), so this is asked only for other languages.
4. `--pm`: `npm`, `pnpm`, `yarn` on Node; `bun`, `npm`, `pnpm`, `yarn` on Bun; `deno`, `npm`, `pnpm` on Deno.
5. `--orm`: `prisma`, `typeorm`, `mikroorm`, `drizzle`, `mongoose` or `none`; the default follows the legacy data access (see [below](#the-nest-app-you-get)).
6. `--arch`: `preserve` (default when the legacy architecture is recognised), `mirror`, `modules`, `n-layered`, `onion`, `hexagonal`, `clean`, `vertical-slice`, `screaming`, `modular-monolith`, `ddd`, `cqrs`, `event-sourcing`.
7. `--fidelity`: `exact` (default) or `pragmatic`.

For other languages the task carries **translation notes**: what usually changes the JSON when a handler moves to TypeScript, such as Jackson writing `null` fields, Go encoding a nil slice as `null`, serde renames, Flask's HTTP-date timestamps, Laravel's microsecond dates and integers above 2^53. Deno does not emit decorator metadata, which Nest's dependency injection needs, so with `--runtime deno` the task compiles with `tsc` first.

Answers are saved in `.nestjs-anything/config.json`. Flags skip the questions; without a terminal (CI, agents) the defaults are used: `node`, `express`, `npm`, the suggested ORM and architecture, `exact`.

<details>
<summary><b>What <code>analyze</code> finds in each framework</b></summary>

Paths are normalized to one syntax (`{id}`, `<int:id>`, `{id:int}` → `:id`; `{*rest}`, `{path...}`, `<path:p>` → `*rest`). When a route points to a handler defined elsewhere (Go, Rust, Python views, Laravel and Rails controllers), that function's source goes into the task too.

| Framework | Routes | Prefixes |
| --- | --- | --- |
| Express | `app.get('/x', …)`, `router.post(…)` | `app.use('/api', router)` |
| Fastify | `fastify.get('/x', …)`, `fastify.route({ method, url })` | `register(plugin, { prefix })` |
| Koa, Oak | `router.get('/x', …)` | `new Router({ prefix })` |
| Hono | `app.get('/x', …)` | `app.route('/api', sub)` |
| Elysia | `.get('/x', …)`, chained | `new Elysia({ prefix })` |
| native JS | `if (req.method === 'GET' && pathname === '/x') { … }`, or a path check alone (any method) | none |
| Spring Boot | `@GetMapping`, `@PostMapping`, …, `@RequestMapping(method = …)` | class-level `@RequestMapping` |
| ASP.NET Core | `[HttpGet("x")]`, `app.MapGet("/x", …)` | `[Route("api/[controller]")]`, `MapGroup` |
| Go | `r.GET`, `r.Get`, `app.Get`, `mux.HandleFunc("GET /x", …)` | `Group("/p")`, `r.Route("/p", func…)` |
| Axum, Actix, Rocket | `.route("/x", get(h))`, `#[get("/x")]`, `web::get().to(h)` | `.nest("/p", mod::router())`, `mount("/p", routes![…])` |
| FastAPI, Flask | `@router.get`, `@app.route(methods=…)`, `@bp.post` | `APIRouter(prefix)`, `include_router`, `register_blueprint(url_prefix)` |
| Django | `path("x/", view)` (any method) | `include("app.urls")`, DRF `router.register` |
| Laravel | `Route::get`, `Route::match`, `Route::apiResource`/`resource` | `routes/api.php` → `/api`, `Route::prefix()->group`, `Route::group(['prefix'])` |
| Rails, Sinatra | `get`, `post`, `resources`/`resource` (only/except), `member`/`collection`, `root`; Sinatra `get '/x' do` | `namespace`, `scope`, nested `resources` |

</details>

## The Nest app you get

The gate checks behavior, not layout, so the port can be ordinary, idiomatic NestJS. The answers below go into every port task.

**HTTP adapter (`--adapter`).** NestJS runs on Express (`express`, the default), Fastify (`fastify`, the default when the legacy app is Fastify) or directly on `node:http` (`node`, `@nestjs/platform-node`, the fastest). The port task names the adapter, its bootstrap line and where it answers differently by default (content type, `ETag`, its own 404 and 400 bodies, query parsing), and the gate decides whether the result matches. `bench` shows what the choice is worth on your routes.

One route on all three, on three runtimes, for real: [`examples/health-to-nest`](examples/health-to-nest) is `GET /health` of the Express example, and [`scripts/try-adapters.mjs`](scripts/try-adapters.mjs) gates the same NestJS app on each adapter under Node.js, Bun and Deno (the same compiled files; Deno needs `"type": "commonjs"` in `package.json` to read them). The first run failed on Fastify and `node:http` for two reasons Express hides: they send no `ETag`, and Fastify answers `/health/` with 404. With an interceptor that adds Express's ETag and `ignoreTrailingSlash`, all nine pass (6/6 cases, held-out included).

Throughput with autocannon (100 connections, 8 s, two runs, one machine, requests/s in thousands; plain Express 4 on Node: 34–36):

| NestJS on | Express | Fastify | node:http |
| --- | --- | --- | --- |
| Node.js 24 | 31–34 | 32–39 | 38 |
| Bun 1.3 | 41–42 | 38–39 | 42–44 |
| Deno 2.9 | 25–31 | 27–40 | 39–40 |

The runs vary by up to a third, so read it as: `node:http` is the steadiest and never the slowest, Bun is ahead on every adapter, and on Node the adapter is worth about 10–15% on an endpoint this small. `bench` itself cannot show this, because one client process is slower than any of them.

The same route from Bun's fastest framework: `node scripts/try-adapters.mjs --from elysia` records [`examples/elysia-health`](examples/elysia-health) (Elysia 1.4 on Bun) instead, and the same NestJS app keeps Elysia's answers (no `ETag`) on all nine combinations. Here the port costs speed, and the numbers say how much (same autocannon setup, three runs, thousands of requests/s): Elysia on Bun 87–105; NestJS on Bun 46 (Express), 44–50 (Fastify), 49–57 (`node:http`); NestJS on Node 36–37, 38–45, 48–49. On a route that does nothing, NestJS on its fastest setup handles about half of what Elysia does; what that costs a real route depends on how much of its time is the framework.

**ORM (`--orm`).** The default follows how the legacy app reaches its data: entity ORMs (JPA/Hibernate, EF Core, Django ORM, SQLAlchemy, ActiveRecord, Eloquent, GORM, Sequelize…) → TypeORM; hand-written SQL (MyBatis, Spring JDBC, Dapper, aiosql, asyncpg, sqlx, Knex…) → Drizzle; MongoDB → Mongoose; any other SQL database → Prisma. The port shares the legacy database: it reads the connection from `DATABASE_URL`, introspects the schema (`prisma db pull`, `drizzle-kit pull`, TypeORM entities with `synchronize: false`) and never creates, alters or migrates tables, because both apps run side by side behind the front door.

**Architecture (`--arch`).** The legacy architecture is detected from its folders (for example "core/ at the center with application/ and infrastructure/ around it" → onion, "feature folders with one file per action" → vertical slice, "routes/, services/ and repositories/ layers" → n-layered). `preserve` keeps it, `mirror` keeps the legacy folder tree file for file (`Controllers/ArticlesController.cs` → `src/controllers/articles.controller.ts`), `modules` is plain Nest feature modules, and the other ten choices lay the port out in that style.

**Library map.** Legacy libraries are mapped to the package most NestJS projects use for the same job, and the task tells the agent to use it first. A library is only detected in the project's own language (a Java app is not matched against Python names).

| Job | Legacy (examples) | NestJS |
| --- | --- | --- |
| Email validation | Bean Validation `@Email`, FluentValidation, pydantic `EmailStr`, Laravel rules, validator.js | `class-validator` `@IsEmail()` |
| Password hashing | jBCrypt, BCrypt.Net, ASP.NET Identity, passlib, Django hashers, Argon2 | `bcrypt` (stored hashes must keep verifying) |
| JWT | jjwt, JwtBearer, PyJWT, jsonwebtoken, php-jwt, golang-jwt | `@nestjs/jwt` |
| Slugs | slugify (Java), python-slugify, Slugify.NET | `slugify` |
| Object mapping | MapStruct, ModelMapper, AutoMapper, Jackson, marshmallow, DRF serializers | `class-transformer` |
| Configuration | application.yml, appsettings.json, pydantic-settings, Laravel config, dotenv | `@nestjs/config` |
| Logging | Logback, Serilog, loguru, winston/pino, Monolog | `nestjs-pino` |
| HTTP client | RestTemplate, OpenFeign, Refit, requests/httpx, Guzzle, axios | `@nestjs/axios` |
| Caching · scheduled jobs · queues | Spring Cache, IMemoryCache, Quartz, Hangfire, Celery, Sidekiq | `@nestjs/cache-manager` · `@nestjs/schedule` · `@nestjs/bullmq` |
| Rate limiting · API docs · health · events | Bucket4j, Swashbuckle, springdoc, Actuator, MediatR | `@nestjs/throttler` · `@nestjs/swagger` · `@nestjs/terminus` · `@nestjs/event-emitter` |

**Fidelity (`--fidelity`).** When a standard package answers differently from the legacy library (email rules, slug transliteration, date formats):

- `exact` (default): use the package, and only where the gate proves a difference on recorded cases and the package cannot be configured to match, write a small compatibility function in `src/compat/<task>.ts` that names the package, why it is not enough and the recorded cases that need it.
- `pragmatic`: use the package as it is. The agent stops and lists the differing cases; a person decides with `nestjs-anything accept <id> --reason "..."` (the 6-character id the gate prints for a difference group). Accepted differences do not fail the gate but are named in every verdict line (`comparison loosened: … accepted difference(s): [id] reason`), never hidden.

**What every port task asks for.** Request DTOs validated with class-validator decorators, a global `ValidationPipe` whose `exceptionFactory` returns the legacy error body, guards for authentication and ownership, a global exception filter (`ApiErrorFilter`) for the legacy error shapes, and class-transformer for response shaping. Legacy bugs the recording proves are kept, but in one clearly named place with a comment each (`src/common/known-bugs.ts` in the RealWorld ports). Code is named after the API, not the legacy framework (`ApiErrorFilter`, not `SpringExceptionFilter`). Every file starts with `// ported from: <legacy files>`, which the dashboard uses to link the two sides.

## What a pass means

Every verdict starts with `comparison: exact`, or with `comparison loosened:` followed by everything that made it weaker (ignored fields, calibrated noise, `--normalize`, cases replayed without redacted headers, cases recorded without headers, an allowed stale recording). `gate` passes only when every selected case matches **and** no check fails:

| Check | Fails when |
| --- | --- |
| `replay` | status, media type, a header or the body differs. JSON is parsed keeping what clients can see: **key order**, **int vs float** (`1.0` vs `1`), **integers above 2^53**, `null` vs a missing field. Headers are compared except volatile ones (`Date`, `Server`, framing); `ETag`/`Last-Modified` must be present; an extra header counts. Binary bodies are compared byte for byte. Each difference is labelled (`key-order`, `number-format`, `null-vs-missing`, `extra-header`, `letter-case`, `unicode`, …) with a hint, and failures from one bug are grouped into one line. `--normalize key-order,numbers` relaxes the first two, and the verdict says so. |
| `held-out` | with `--legacy-url`: fresh requests derived from recorded ones with a seeded random change (nearby ids, a flipped character, a dropped parameter), never saved, answered differently by the port and the old app. The seed is printed so a failure can be reproduced. |
| `recording` | a locked case was edited. Appending later is fine. |
| `source` | the old app's source changed since recording, so the recording may be stale (`--allow-stale` makes it a warning). |
| `literals` | 3 or more values that appear in a single recorded response, in no request and not in the old app's code, are hard-coded in the port. |
| `legacy-call`, `spawn`, `recording-read` | the port calls the old app's address, proxies requests, imports `child_process` or mentions the recording file. |
| `coverage` *(warning)* | lists routes the old app serves that no recorded case exercises. |

**Noise.** `calibrate` replays safe requests (GET, HEAD, OPTIONS) to the old app twice. Fields that differ between those two replays, such as timestamps and random ids, are skipped for that case only; headers that differ (request ids, `X-Runtime`) are skipped for every case. Replays are compared with each other, never with the recording, so a value that changed because the app's state moved on is still a difference.

**Where cases come from.** Besides traffic through the proxy: `inputs --from-docs` collects the requests a project documents (curl commands, `GET /path` lines in code blocks, `.http` files; route templates like `/posts/:id` are skipped), and `inputs --from-tests "<cmd>"` runs the legacy test suite with a preload that captures every request a Node test sends to its servers, supertest included, keeping one request per shape and sampling the rest over the whole run (keeping the first N would take them all from one test file). Both write an inputs file; `record --inputs` sends it to the running legacy app, so every answer comes from one consistent state. `traps` adds the inputs nobody writes, held-out varies them on every gate, and `fuzz --time 60` keeps varying them for as long as you like: on json-server, 32,589 requests in 20 seconds found `OPTIONS //` answered 204 by json-server and 404 by the NestJS port, which 634 recorded cases and held-out had not covered. `fuzz --keep` turns findings into recorded cases.

**Speed.** `bench --recording f --target <nest url> --legacy-url <legacy url>` times the recorded safe requests (GET, HEAD, OPTIONS and GraphQL queries; writes would change data) against both apps: requests per second, p50, p95 and p99, and a line per route with the routes where NestJS is clearly slower marked. Both apps get the same requests in short alternating slices, and an answer whose status differs from the recording is not timed, so a fast wrong answer does not count as fast. Run it after `gate` passed, with both apps in the state the recording ended in. It compares two apps on one machine with `--concurrency` clients (default 4); it is not a load test.

**After the migration.** `export-tests` writes `test/recorded.e2e-spec.ts` and a copy of the recording into the NestJS project: it starts the built app, replays the HTTP cases in order with `fetch` and compares status, media type and body (calibrated noise removed, `--capture` ids bound). No test-library imports, so it runs under Jest or Vitest. On the json-server port it runs 634 tests, all passing.

**Generated values.** `--capture id,orderId` (or `auto` for keys like `id`, `userId`, `uuid`) binds a value the app generated to the one the port generated, by field name and JSON type, never by value: an integer id never binds to a uuid. Later path segments, query values, captured body fields and `Location` headers use the port's value. The verdict names it.

**Database state.** `record --db-dump "sqlite3 app.db .dump"` (any command that prints the state; JSON is compared like a body, other text line by line) saves the state after every write. `gate --db-dump "<same for the Nest database>"` compares it at the same point, after `--db-reset "<cmd>"` restored the starting state. A port that answers right but writes the wrong row fails with kind `db`.

**Your own address.** Responses that contain the server's own host and port (redirect pages, self links) are compared as if the NestJS app ran at the recorded address.

**GraphQL.** `analyze` reads the SDL (`*.graphqls`, `*.graphql`, `typeDefs` strings) and resolver code (Netflix DGS, Spring for GraphQL, graphql-java, Apollo, Strawberry, Graphene, gqlgen, async-graphql, Hot Chocolate, graphql-ruby) and lists every root field as its own route: `QUERY article`, `MUTATION createArticle`. Recorded requests are tagged with the operation type, root fields and `operationName`; a request that touches several root fields counts for each, so `gate --route "QUERY article"`, coverage, `confidence` and the front door work per field. Answers are compared like any JSON, key order included, and differences are named in GraphQL terms (`errors` vs `data`, message, path, locations, `extensions.classification`). `traps` derives variables from the schema's types (missing or null required ones, wrong scalars, `Int` above 2^31, values outside an enum, missing input fields) and sends invalid documents, aliases, fragments, batches, GET and introspection, recording whatever the old app does. The `port` task carries the SDL the field reaches and its resolvers, and asks for `@nestjs/graphql` schema-first with the legacy SDL copied as-is. `nestjs-anything port "QUERY article" --nest ../my-nest-app`.

**GraphQL subscriptions.** A subscription is a route too: `SUBSCRIPTION messageAdded`. `record` understands `graphql-transport-ws` (the `graphql-ws` library), the older `graphql-ws` protocol (`subscriptions-transport-ws`) and GraphQL over server-sent events. Events usually come from other requests, so each case remembers which requests were sent while the client was connected, and `gate` keeps the connection open on the NestJS side while it replays them. Every operation on a socket is compared on its own (events of two subscriptions may interleave), in order, with missing and extra events counting as differences; ping, pong and keep-alive messages are ignored. `gate --route "SUBSCRIPTION messageAdded"` replays the mutations sent while a client listened; add `--replay-writes` when the events depend on earlier writes. `traps` sends subscribe messages the schema refuses. `serve` cannot see which operation a socket will carry, so it sends sockets to NestJS only after `gate --route "WS /graphql" --mark`: do that when all subscriptions and the mutations that cause their events are ported, because an event published in one app does not reach subscribers of the other.

**WebSocket.** `record` passes WebSocket connections through and saves each one as a case: the handshake, every message in both directions in order, and how it closed. `gate` opens the same connection to NestJS, sends the client's messages in order (each after the server messages that came before it) and compares every server message with the same strict rules as a body: key order, numbers, missing or extra messages, close codes. A route is `"WS /chat"` (`gate --route "WS /chat" --mark`; `serve` then sends the upgrade to NestJS). The `port` task explains Nest gateways with `WsAdapter` from `@nestjs/platform-ws`.

**socket.io.** Clients usually start on HTTP long-polling and upgrade to WebSocket; `record` joins both into one session per client and keeps only what the app does: connecting to a namespace, events, acks, connect errors. Session ids, pings and the upgrade itself are transport details and are left out. `gate` connects to NestJS over WebSocket, sends the client's packets in order and compares every server packet: type, namespace, ack id, event name and each argument with the strict rules; the random `sid` in the connect answer is ignored. Port and gate a socket.io endpoint as `"WS /socket.io/"`; `serve` keeps a session's polling requests and its WebSocket on the same side. The `port` task explains Nest gateways on `@nestjs/platform-socket.io` and acks.

**Server-sent events.** An event stream may never end, so `record` streams it to the client as it comes and saves the events. `gate` reads the NestJS stream until it has as many events as the legacy app sent and compares event name, id, retry and data. The `port` task explains `@Sse()`.

**Live traffic.** `serve --journal fallbacks.jsonl` saves every request that fell back to the old app in recording format, so you can gate it against NestJS. `serve --shadow` (`--sample 0.1`) also sends safe fallbacks to NestJS after the client got the old app's answer and writes mismatches to `.nestjs-anything/shadow-mismatches.jsonl`; writes are never shadowed. `NESTJS_ANYTHING_FORCE_LEGACY=1`, or `"disabled": true` on a route in `ported.json`, sends traffic back to the old app without a restart.

**Confidence.** Every `gate` and `mutate` run is appended to `.nestjs-anything/audit.jsonl` with fingerprints of the recording and the NestJS source. `confidence` reads it and answers `blocked` (the current gate fails), `incomplete` (a legacy route has no successful recorded case and no waiver, or no current gate), `review` (no traps, no held-out, a loosened comparison, mutate not run or mutants surviving) or `checked`, with one next step. `waive "GET /x" --reason "..."` records a person's decision that a route needs no case; the MCP server has no waive tool on purpose.

**Reports.** `--json` prints the result, `--junit file.xml` feeds CI, `--html file.html` writes a self-contained report with a *Copy as curl* button per failure.

**NestJS specifics.** `port` adds notes from the route and its traffic: the Express 5 path syntax Nest 11+ uses (`*splat`, `{/:id}`), `@HttpCode` when the recorded success status differs from Nest's default (Nest answers POST with 201), `query parser: extended` when recorded URLs use `a[b]=1`, and the exception filter when the route has recorded errors.

A pass means the NestJS route matches **the recorded cases** (and, with `--legacy-url`, the held-out requests of that run), nothing more. Inputs nobody recorded can still differ: run `traps`, record the edge cases you care about (errors, empty lists, auth failures) and use `mutate` to find what the recording cannot tell apart.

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

- `analyze` reads source with patterns, not a parser: literal paths only, one mount prefix per file. Not found: dynamic paths, regex or `switch` routing without a framework, Bun's `routes: {}` object, Elysia `.group()`, `@fastify/autoload` folder prefixes, Django `re_path`, Actix `web::scope`, chi `Mount`, Laravel `Route::controller()->group`, Rails `concerns` and constraints. The `coverage` check and the request log show what it missed.
- Routes that change data replay in order, so start the NestJS app from the same seed data the recording began with (`--db-reset` helps).
- `--capture` binds values by field name; a generated value that appears only inside free text is not substituted.
- WebSocket: plain WebSocket (`ws`, `WebSocket` in browsers, Nest's `WsAdapter`) and socket.io v3/v4 (engine.io protocol 4). socket.io v2, binary attachments and multiple namespaces multiplexed on one connection in an order that depends on timing are not compared reliably. Compression (`permessage-deflate`) is turned off on the recorded connection. Messages are compared in order; a server that pushes on a timer can arrive out of step. Held-out and `fuzz` do not vary streams, `traps` only GraphQL subscriptions; `calibrate --fresh` covers streams except socket.io.
- Server-sent events: compared up to the number of events recorded; events that come later are not read.
- GraphQL: the parsers read what schemas and operations normally contain, not the whole spec. Subscriptions: an event caused by a message on another WebSocket (not by an HTTP request) is replayed in the order the sockets opened, which can differ from the recording; events on a timer can arrive out of step; held-out and `fuzz` do not vary subscriptions; `multipart/mixed` subscriptions are not read. Persisted queries without a `query` and multipart uploads are recorded as ordinary HTTP cases. Code-first schemas are found by library patterns, without argument types.
- `calibrate` replays only safe methods; noisy body fields in write responses need `--ignore`, which the verdict then names.
- `traps` and held-out send only safe requests unless `--unsafe`; writes change the old app's state.
- Held-out needs the old app running in the same state as the NestJS app, e.g. both started from the same seed.
- `mutate` edits TypeScript with patterns (no parser) and restarts the app per mutant; it is slow on big apps, so use `--limit` and `--route`.
- The cheat checks are pattern-based. They catch the common shortcuts (copied answers, calls to the old app, shelling out, reading the recording); a determined agent hiding them deliberately is out of scope.
- The `filter` exception filter catches every error, including NestJS's own "route not found". Unknown routes are the old app's business in production, because `serve` sends unported paths there.

## Commands

<details>
<summary>Show the command reference</summary>

| Command | What it does |
| --- | --- |
| `selftest` (or `demo`) | Plant wrong ports next to a tiny app; prove the gate refuses each one |
| `analyze [dir]` | Routes in porting order (`--recording` adds how often each was recorded, `--json`) |
| `record --target URL` | Proxy in front of the old app; save and lock the traffic (`--inputs`, `--legacy`, `--traps`, `--calibrate`, `--redact`, `--keep-secrets`) |
| `bench --recording f --target URL --legacy-url URL` | Time the recorded safe requests against both apps; mark the routes where NestJS is slower (`--time`, `--concurrency`, `--route`, `--json`) |
| `traps --recording f --target URL` | Add trap requests answered by the old app (`--max`, `--unsafe`, `--unknown-route`) |
| `calibrate --recording f --target URL` | Learn noisy fields and headers from two replays against the old app |
| `port "METHOD /path" --nest DIR` | Write the agent task for one route; `--agent claude\|codex\|"<cmd>"` runs it, `--target` + `--start` gate and retry (`--rounds`, `--model`) |
| `accept <id> --reason "..."` | A person's decision that a difference group is fine (`--fidelity pragmatic`); named in every verdict |
| `rules [--add "text"]` | Corrections every later port task includes |
| `gate --recording f --target URL` | Replay against NestJS + integrity checks (`--legacy-url`, `--held-out`, `--seed`, `--normalize`, `--capture`, `--db-dump`, `--db-reset`, `--route`, `--nest`, `--ignore`, `--header`, `--mark`, `--json`, `--junit`, `--html`) |
| `mutate --nest DIR --recording f --start "<cmd>"` | Plant small mistakes in a copy of the port; count how many the recording catches (`--limit`, `--route`) |
| `ui [--recording f]` | Live dashboard: routes, recording feed, gate (with a Run button), agent rounds, front door, confidence, stack, both file trees and an inventory (`--port`, `--no-open`, `--watch DIR`) |
| `inputs --from-docs DIR \| --from-tests "<cmd>"` | Write an inputs file from the docs or the legacy test suite (`--out`, `--max`, `--cwd`) |
| `fuzz --recording f --target URL --legacy-url URL` | Fresh variants to both apps for `--time` seconds; `--keep` records findings |
| `export-tests --recording f --nest DIR` | The recording as a Jest/Vitest test in the Nest project (`--start`, `--capture`) |
| `confidence --recording f` | Blocked, incomplete, review or checked, with the evidence and one next step (`--nest`, `--json`) |
| `waive "METHOD /path" --reason "..."` | A person's decision that a route needs no recorded case |
| `filter --recording f --nest DIR` | Generate an exception filter in the old app's error format |
| `serve --nest URL --legacy URL` | Front door: marked routes to NestJS, the rest to the old app (`--journal`, `--shadow`, `--sample`) |
| `mcp` | MCP server over stdio |

Stack flags (any command that asks): `--source`, `--from`, `--runtime`, `--pm`, `--adapter`, `--orm`, `--arch`, `--fidelity`.

Global: `--timeout SECONDS` (upstream requests, default 30), `--version`, `--help`.

</details>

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
