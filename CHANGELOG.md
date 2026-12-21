# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.3] – 2026-12-21

- Fixed on Windows: `mutate`, `port --agent` and the exported test now stop the app they started (they hung before).
- Fixed on Windows: paths in tasks and the legacy source hash use forward slashes, so a recording locked on one system checks on another.
- README: stack diagram.

## [0.1.2] – 2026-12-21

Shorter README; the details moved to `docs/`. No code change.

## [0.1.1] – 2026-12-21

README only: shorter credit and example descriptions. No code change.

## [0.1.0] – 2026-12-21

First public release.

### Added

- `analyze`: lists legacy routes in a suggested porting order, with mount prefixes and normalized path parameters, and pulls handlers defined elsewhere into the route source.
- Source stacks: Node, Bun and Deno (Express, Fastify, Koa, Hono, Elysia, Oak, native `node:http` / `Bun.serve` / `Deno.serve`), Java (Spring Boot), C# (ASP.NET Core controllers and minimal APIs), Go (net/http, Gin, Echo, chi, Fiber), Rust (Axum, Actix, Rocket), Python (FastAPI, Flask, Django/DRF), PHP (Laravel), Ruby (Rails, Sinatra).
- Stack questions asked once in this order and saved to `.nestjs-anything/config.json`: `--source`, `--from`, `--runtime`, `--pm`, `--adapter`, `--orm`, `--arch`, `--fidelity`; defaults are used without a terminal.
- `--adapter` (express, fastify, node): what NestJS runs on. A legacy Fastify app defaults to Fastify, everything else to Express; `node` is `@nestjs/platform-node` (Nest directly on `node:http`). The port task carries the adapter's bootstrap and default differences (proven on one route across all three adapters on Node.js, Bun and Deno, from Express and from Elysia: `scripts/try-adapters.mjs`); the dashboard's Stack section shows the installed and the planned adapter.
- `--orm` (prisma, typeorm, mikroorm, drizzle, mongoose, none): the legacy database and data access are detected; the default follows them (entity ORMs → TypeORM, hand-written SQL such as MyBatis, Dapper, aiosql, asyncpg, sqlx, Knex → Drizzle, MongoDB → Mongoose, otherwise Prisma). The port task says to share the legacy database through `DATABASE_URL`, introspect it and never migrate it.
- `--arch` (preserve, mirror, modules, n-layered, onion, hexagonal, clean, vertical-slice, screaming, modular-monolith, ddd, cqrs, event-sourcing): the legacy architecture is detected from its folders; `preserve` keeps it, `mirror` keeps the legacy folder tree file for file.
- Library map: legacy libraries (validation, password hashing, JWT, slugs, mapping, config, logging, HTTP client, cache, scheduled jobs, queues, rate limiting, API docs, health checks, domain events) mapped to the usual NestJS package, detected only in the project's own language.
- `--fidelity exact|pragmatic` and `accept <id> --reason`: exact adds a small `src/compat/` function only where the gate proves a byte difference; pragmatic stops and lists the difference for a person to accept. Accepted differences do not fail the gate and are named in every verdict.
- Port tasks ask for idiomatic NestJS: class-validator DTOs, a ValidationPipe whose `exceptionFactory` returns the legacy error body, guards, an exception filter, class-transformer; legacy quirks in one named place; names after the API, not the legacy framework; a `// ported from:` comment at the top of each file.
- `record`: proxy that records traffic to JSONL and locks the file on exit; `--legacy` fingerprints the legacy source, `--calibrate` runs calibration right after.
- `calibrate`: replays safe requests to the legacy app twice and marks fields that differ between the two replays as noise (replays are never compared with the recording, so state changes are not hidden).
- `port`: writes an agent task per route with the route source, recorded cases, NestJS specifics, runtime and package manager notes, and translation notes for non-JS sources; `--agent claude` runs it.
- `gate`: replays the recording against the Nest app and fails on any difference, on edited locked cases, on a changed legacy source (unless `--allow-stale`), on hard-coded recorded values or calls to the legacy app, and when no case was selected. Reports as text, `--json`, `--junit` and `--html`; `--mark` records a passed route as ported.
- Every gate verdict starts with `comparison: exact` or names each loosening; a `coverage` warning lists legacy routes with no recorded case; responses that echo the server's own address are compared as the recorded address; binary bodies are compared byte for byte.
- `record` does not save `Authorization`, `Cookie`, API-key or CSRF headers by default (`--redact`, `--keep-secrets`); `calibrate` and `gate` take `--header` for them. Upstream requests time out (`--timeout`, default 30 s).
- Strict comparison: JSON is parsed keeping key order, int vs float and integers above 2^53; `null` vs missing fields count; response headers are recorded and compared (volatile ones skipped, `ETag`/`Last-Modified` by presence, extra headers count). Differences are labelled with a hint and grouped into distinct differences. `--normalize key-order,numbers` relaxes them and the verdict says so.
- GraphQL: `analyze` lists every root field of an SDL or code-first schema as a route (`QUERY article`, `MUTATION createArticle`) with its endpoint and resolver; recorded cases are tagged `graphql` (operation type, root fields, `operationName`) and count for every root field they touch in `--route`, coverage, `confidence`, the per-route gate and `serve`; differences get GraphQL kinds and hints; `traps`, held-out and `fuzz` vary variables by their declared types and documents; the port task carries the SDL, the resolvers and notes for `@nestjs/graphql`; the library map and dashboard know GraphQL. Proven on the Spring RealWorld app's Netflix DGS API (`scripts/try-realworld-spring-graphql.mjs`).
- GraphQL subscriptions: `SUBSCRIPTION messageAdded` is a route like any other, over `graphql-transport-ws`, the older `graphql-ws` protocol and server-sent events. A WebSocket or event-stream case records how many other requests were sent while it was open (`overlap`, `seen`), and `gate` and `calibrate --fresh` replay them with the connection open, so events caused by a mutation are heard; this holds for plain WebSocket and SSE too. Messages are compared per operation, keep-alives ignored; `traps` adds refused subscribe messages. Proven on gqlgen's chat example (`scripts/try-graphql-subscriptions.mjs`).
- `bench`: times the recorded safe requests against the legacy app and the port in alternating slices (requests/s, p50, p95, p99, per route) and marks routes where NestJS is clearly slower; answers with another status than recorded are not timed.
- `calibrate --fresh` remembers lists that came back in another order (tags read through an index of random ids); they are compared as sets on every case and the verdict says so.
- The copied-answer check knows the libraries nested in a Spring Boot jar, so their error texts and constants do not count as memorized answers.
- `traps` (and `record --traps`): trap requests derived from recorded ones (Unicode, huge and negative ids, `1e21`, repeated and dropped query parameters; JSON body variants and malformed bodies with `--unsafe`; unknown routes with `--unknown-route`), asked twice, stable answers appended and re-locked.
- `gate --legacy-url`: held-out requests (seeded random changes to recorded ones, never saved) compared live between the legacy app and the port.
- Agent loop: `port --agent claude|codex|"<cmd>" --target --start --rounds --model` gates each attempt and feeds grouped differences back; stops on a pass, on repeated differences or when the recording changes. `rules --add` stores corrections every task includes.
- `mutate`: small wrong edits to a private copy of the port; reports detected, surviving and invalid mutants.
- `gate --capture`: generated values (ids, uuids) bound by field name and JSON type, substituted into later requests and expected answers.
- `record --db-dump` / `gate --db-dump --db-reset`: database state after every write, compared like a body.
- `serve --journal` (fallbacks in recording format) and `serve --shadow` (safe fallbacks compared with NestJS; mismatches saved); kill switch `NESTJS_ANYTHING_FORCE_LEGACY=1` and `"disabled": true` per route.
- WebSocket and server-sent events: `record` saves each WebSocket connection (handshake, messages in both directions, close) and each event stream (events); `gate` replays them against the port and compares messages and events with the strict rules; `gate --route "WS /path"`, `serve` passes upgrades and streams through; `port` explains Nest gateways (`WsAdapter`) and `@Sse()`. Zero dependencies (own RFC 6455 framing).
- socket.io v3/v4: `record` joins the polling requests and WebSocket frames of each client session into one case with the app's packets (connect, events, acks, connect errors); `gate` replays it over WebSocket and compares packet type, namespace, ack id and arguments, ignoring the random connect `sid`; `serve` keeps a session on one side.
- `ui`: a local live dashboard (no dependencies) showing routes and their status, the recording as it grows (HTTP, WebSocket, socket.io, SSE, traps), gate results with a Run button, agent rounds, front-door traffic and shadow mismatches, and the confidence verdict; the agent loop writes `.nestjs-anything/events.jsonl` and `serve` writes `door.json` for it.
- `ui` Stack section: legacy stack next to the NestJS one, layer by layer and per mapped library, installed or not yet. Project panel: both file trees (done / in progress / not started, hover shows counterparts, side-by-side code viewer) and an inventory of controllers, services, repositories, entities, DTOs, interfaces, modules, middleware, errors, validators, mappers and config files per side with how many legacy ones are ported; a file counts as done when the last passing gate came after its last edit.
- Input sources: `inputs --from-docs` (curl commands, request lines, `.http` files) and `inputs --from-tests "<cmd>"` (requests a Node test suite sends, captured in-process and sampled per shape); `record --inputs` sends them and locks.
- `fuzz`: fresh variants of recorded requests to both apps for a set time; one finding per kind of difference; `--keep` records them.
- `export-tests`: the recording as a dependency-free Jest/Vitest test in the NestJS project.
- Real-world proof: typicode/json-server ported to NestJS (`scripts/try-json-server.mjs`): 636/636, held-out 40/40, mutate 9/9; `fuzz` found one more difference (OPTIONS on slash-only paths), fixed, then 102,406 fuzz requests with none.
- Real-world proof: Go's standard library `path` package behind a thin net/http service, ported to NestJS (`scripts/try-go-path.mjs`): 5,382/5,382 exact, held-out 40/40, mutate 10/10, fuzz 171,338 requests with no difference. Fixes found on the way: trap generation on huge query strings, `//` paths in input files, `gate --bail` so a looping mutant does not hang `mutate`.
- Real-world proof: the RealWorld (Conduit) API, 19 routes, ported to NestJS from four backends: Spring Boot + MyBatis (`scripts/try-realworld-spring.mjs`): 401/401, held-out passed, fuzz 0 differences; ASP.NET Core 10 + EF Core (`scripts/try-realworld-dotnet.mjs`): 680/680, held-out 40/40, fuzz 11,893 requests with no difference; FastAPI + asyncpg/aiosql on PostgreSQL to Drizzle with the n-layered architecture kept (`scripts/try-realworld-fastapi.mjs`): 583/583, held-out 40/40, fuzz 15,830 requests with no difference, mutate 10/12; Rust Rocket + Diesel (`scripts/try-realworld-rust.mjs`): 682/682, held-out 40/40, fuzz 0 differences, mutate 8/9.
- `confidence` (blocked / incomplete / review / checked with one next step, from `.nestjs-anything/audit.jsonl` fingerprints, traps, held-out and per-route obligations) and `waive` (a person's decision, with a reason).
- `selftest` (alias `demo`): plants twelve wrong ports next to a tiny app (including one that is right only on recorded inputs, one with different key order, one that drops a header and one whose WebSocket answers differ) and checks that the gate refuses each one while the correct port passes.
- `mcp`: MCP server over stdio with `analyze`, `port_task`, `traps`, `calibrate`, `gate`, `mutate`, `confidence`, `filter` and `selftest`; `server.json` for the MCP registry.
- `filter`: generates a global NestJS exception filter that reproduces the legacy error body format.
- `serve`: front-door proxy that sends ported routes to Nest and the rest to the legacy app.
- Claude Code skill (`skills/nestjs-anything/SKILL.md`), Claude Code plugin and marketplace (skill + MCP server), and a composite GitHub Action for the gate.
- `examples/express-to-nest`: a real NestJS app ported from the Express example; `scripts/try-port.mjs` records the Express app, adds traps and gates the NestJS port (27/27, 40/40 held-out).
- 24 runnable example apps and `scripts/try-examples.mjs`, which checks the whole loop against each of them.

[0.1.3]: https://github.com/ylcnfrht/nestjs-anything/releases/tag/v0.1.3
[0.1.2]: https://github.com/ylcnfrht/nestjs-anything/releases/tag/v0.1.2
[0.1.1]: https://github.com/ylcnfrht/nestjs-anything/releases/tag/v0.1.1
[0.1.0]: https://github.com/ylcnfrht/nestjs-anything/releases/tag/v0.1.0
