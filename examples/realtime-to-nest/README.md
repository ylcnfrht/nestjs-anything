# realtime-to-nest

`examples/express-realtime` (Express 4 + `ws` + server-sent events) ported to NestJS 12, proven equal by
`nestjs-anything gate`. Run the proof from the repo root:

```
node scripts/try-realtime.mjs            # npm install + tsc, record, gate, demonstration
node scripts/try-realtime.mjs --skip-setup
```

| Legacy (Express) | Nest |
|---|---|
| `GET /health` | `AppController.health` |
| `WS /chat?room=…` (`ws`, raw JSON `{type:"say",text}`) | `ChatGateway` on `@nestjs/platform-ws` (`WsAdapter`); the legacy protocol is not Nest's `{event,data}`, so messages are read with `client.on('message')` in `handleConnection` |
| `GET /events` (`event: tick`, `id`, `data` every 50 ms) | `@Sse('events')` returning an `Observable<MessageEvent>` |

What the gate made us fix: `@Sse` sends its own cache headers (`Cache-Control: private, no-cache, no-store, …`,
`Pragma`, `Expires`, `X-Accel-Buffering`) and lets nothing override them. The legacy app sent `Cache-Control:
no-cache` only, so `LegacySseHeaders` replaces the head Nest writes on that route.

`NEST_VARIANT=wrong` adds two deliberate slips (chat `len` in code points, SSE `even` flipped); the proof runs
the gate against it once to show it fails.
