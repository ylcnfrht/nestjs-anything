# Limits

What the tool does not find or cannot compare reliably.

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

[← Back to the README](../README.md)
