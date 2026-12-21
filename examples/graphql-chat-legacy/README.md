# GraphQL chat (legacy)

The chat example of [gqlgen](https://github.com/99designs/gqlgen) at v0.17.98 (commit `19830bc`, MIT, see LICENSE): a Go GraphQL server with a query, a mutation and a subscription over WebSocket and server-sent events.

Changed for this example: `server/server.go` listens on `127.0.0.1:$PORT` instead of `:8085`, and `go.mod` points at the released gqlgen instead of the parent folder. The React client is left out.

```bash
go build -o bin/chat ./server && PORT=8085 ./bin/chat
```

Ported to NestJS in [`../graphql-chat-to-nest`](../graphql-chat-to-nest); the proof is [`scripts/try-graphql-subscriptions.mjs`](../../scripts/try-graphql-subscriptions.mjs).
