# socketio-to-nest

`examples/express-socketio` (Express 4 + socket.io 4) ported to NestJS 12 on `@nestjs/platform-socket.io`
(Nest's default WebSocket adapter), proven equal by `nestjs-anything gate`. Run the proof from the repo root:

```
node scripts/try-socketio.mjs            # npm install + tsc, record, gate, demonstration
node scripts/try-socketio.mjs --skip-setup
```

| Legacy (Express + socket.io) | Nest |
|---|---|
| `GET /health` | `AppController.health` |
| `/` namespace: `hello` with an ack | `HelloGateway`, `@SubscribeMessage('hello')` returns the ack value |
| `/chat` middleware: `auth.token` must be `secret`, else `connect_error` "unauthorized" | `ChatGateway.afterInit` adds the same `nsp.use()` |
| `/chat` connection: join `lobby`, emit `welcome {room, users}` | `handleConnection` |
| `join` (ack `{ok, room}` or `{ok:false, error}`) | `@SubscribeMessage('join')` returns the ack value |
| `say` → room-wide `message {id, text, len}`, empty → `error_message` | `server.to(room).emit(...)`; returns `{ event: 'error_message', data }` |

The recording is made with the real `socket.io-client`: one session that starts on HTTP long-polling and upgrades
to WebSocket (both namespaces on one connection), one WebSocket-only session, and one rejected token.

`NEST_VARIANT=wrong` counts `len` in code points instead of UTF-16 units; the proof runs the gate against it once
to show it fails.
