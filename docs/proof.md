# Proof

Every result below comes from a script in this repository that you can run yourself.

**The RealWorld (Conduit) API, from four backends.** The same Medium-like API (users, profiles, articles, comments, tags; 19 routes) in four open-source implementations, each ported to NestJS 12 and checked by the gate with captured ids and tokens (`--capture id,token`), the cheat scan, held-out requests against the running legacy app and `fuzz`. Inputs come from the official RealWorld Postman collection plus framework-specific variety; each script also starts a "fixed" port that changes one answer clients see, and the gate must refuse it.

| Legacy | NestJS | Cases | Held-out | Fuzz | Mutants | Routes | Script |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Spring Boot + MyBatis, SQLite | Prisma, class-validator | 401/401 | 40/40 | 7,965 requests, 0 differences | 7/10 caught | 19/19 | [`try-realworld-spring.mjs`](../scripts/try-realworld-spring.mjs) |
| The same Spring app, REST and its GraphQL API (Netflix DGS) together | `@nestjs/graphql` + Apollo, schema-first | 679/679 | 40/40 | 18,721 requests, 0 differences | 5/8 caught | 19/19 + 18/18 GraphQL | [`try-realworld-spring-graphql.mjs`](../scripts/try-realworld-spring-graphql.mjs) |
| ASP.NET Core 10 + EF Core, FluentValidation, SQLite | Prisma | 680/680 | 40/40 | 11,893 requests, 0 differences | – | 19/19 | [`try-realworld-dotnet.mjs`](../scripts/try-realworld-dotnet.mjs) |
| FastAPI + asyncpg/aiosql, PostgreSQL | Drizzle, n-layered kept (`--arch preserve`) | 583/583 | 40/40 | 15,830 requests, 0 differences | 10/12 caught | 19/19 | [`try-realworld-fastapi.mjs`](../scripts/try-realworld-fastapi.mjs) |
| Rust Rocket 0.5 + Diesel, PostgreSQL | TypeORM, modules | 682/682 | 40/40 | 28,740 requests, 0 differences | 8/9 caught | 19/19 | [`try-realworld-rust.mjs`](../scripts/try-realworld-rust.mjs) |

The ports are in [`examples/realworld-spring-to-nest`](../examples/realworld-spring-to-nest), [`examples/realworld-dotnet-to-nest`](../examples/realworld-dotnet-to-nest) and [`examples/realworld-fastapi-to-nest`](../examples/realworld-fastapi-to-nest). The "fixed" variants: anonymous readers get the real `favoritesCount` (Spring), an empty bio stays `""` instead of `null` (ASP.NET Core), an empty bio clears the old one (FastAPI). Legacy bugs that answer with an error are kept in each port's `src/common/known-bugs.ts`, one comment each.

**A real open-source project: typicode/json-server.** [json-server](https://github.com/typicode/json-server) (75k stars, MIT), at commit `89a34a4`, ported to NestJS 12 in [`examples/json-server-to-nest`](../examples/json-server-to-nest) (idiomatic Nest, no upstream code). [`scripts/try-json-server.mjs`](../scripts/try-json-server.mjs) records 336 inputs and 300 traps from the real json-server, checks that json-server replays its own recording, then gates the port:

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

**Go's standard library: the `path` package.** Go's own `path` code behind a 66-line `net/http` service that only calls `path.Clean`, `Join`, `Split`, `Base`, `Dir`, `Ext`, `IsAbs` and `Match` ([`examples/go-path-legacy`](../examples/go-path-legacy)), ported to NestJS as a TypeScript reimplementation ([`examples/go-path-to-nest`](../examples/go-path-to-nest)). [`scripts/try-go-path.mjs`](../scripts/try-go-path.mjs) records 5,382 cases: Go's own test tables read with `go/ast` (152 rows, 1,093 cross-applied), 3,759 generated inputs, 78 HTTP-level cases and 300 traps. Result: 5,382/5,382 with an exact comparison (nothing loosened), held-out 40/40, mutate 10/10, `fuzz` 171,338 requests with no difference, confidence `checked`. The port had to match Go byte for byte: strings as bytes, `url.ParseQuery` (`+` is a space, pairs with a bad `%` or `;` dropped, more than 10,000 params gives an empty query), `encoding/json` escaping `<` `>` `&` and U+2028/2029 and writing each invalid UTF-8 byte as U+FFFD, the trailing newline, and ServeMux cleaning the request path with a 307. `fuzz` found the last one (`GET //`); `mutate` found two gaps at UTF-8 boundaries that 600 more inputs closed.

**A real NestJS app, ported from a real Express app.** [`examples/express-to-nest`](../examples/express-to-nest) is a NestJS 12 app (controller, service, module, the generated exception filter) ported from [`examples/express`](../examples/express). [`scripts/try-port.mjs`](../scripts/try-port.mjs) records eight requests to the running Express app, adds trap requests, starts the NestJS app from the same seed and gates it while Express keeps answering fresh requests:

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

**WebSocket and server-sent events, ported for real.** [`examples/realtime-to-nest`](../examples/realtime-to-nest) is a NestJS 12 gateway (`WsAdapter`) and `@Sse()` route ported from an Express + `ws` chat with an event ticker ([`examples/express-realtime`](../examples/express-realtime)). [`scripts/try-realtime.mjs`](../scripts/try-realtime.mjs) records a chat session and five events, then gates the NestJS app:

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

**GraphQL subscriptions, ported for real.** [`examples/graphql-chat-to-nest`](../examples/graphql-chat-to-nest) is [gqlgen](https://github.com/99designs/gqlgen)'s own chat example (Go, v0.17.98, [`examples/graphql-chat-legacy`](../examples/graphql-chat-legacy)) in NestJS 12. One mutation sent over HTTP must reach every client that was already connected, over both GraphQL WebSocket protocols and server-sent events. [`scripts/try-graphql-subscriptions.mjs`](../scripts/try-graphql-subscriptions.mjs) records four subscribed clients (one with an `@user` filter, one with several operations on one socket) and gates the NestJS app:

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

**socket.io, ported for real.** [`examples/socketio-to-nest`](../examples/socketio-to-nest) is a NestJS 12 gateway on `@nestjs/platform-socket.io` ported from an Express + socket.io 4 chat ([`examples/express-socketio`](../examples/express-socketio)). [`scripts/try-socketio.mjs`](../scripts/try-socketio.mjs) drives the legacy app with the real `socket.io-client`: one session that starts on long-polling and upgrades to WebSocket with `/` and `/chat` on one connection (acks, Unicode, an empty message, an error ack), one WebSocket-only session and one rejected token (`connect_error`). Then it gates the NestJS app:

```text
4/4 cases match

== demonstration: Nest with NEST_VARIANT=wrong (len in code points) - the gate must FAIL
  3/4 cases match
  - SOCKET.IO /socket.io/ at sio[7][1].len: expected 13, got 11
```

**Every supported framework, run for real.** [`scripts/try-examples.mjs`](../scripts/try-examples.mjs) builds and starts a small app per framework, records it through the proxy, restarts it, calibrates, gates it against the fresh process and checks that `analyze` found a route for every request. Last run: **24/24 passed**.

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

## Catch a mistake in your own port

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

[← Back to the README](../README.md)
