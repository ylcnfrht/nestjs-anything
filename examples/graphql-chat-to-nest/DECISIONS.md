# Decisions

- **Schema-first, own driver.** Resolvers are plain `@nestjs/graphql` classes on the legacy SDL. `ChatDriver` replaces Apollo because the legacy server answers one operation over four transports on one path (POST, server-sent events, `graphql-transport-ws`, the older `graphql-ws`), with one error format in all of them.
- **No `graphql-ws` package.** It serves `graphql-transport-ws` only, and gqlgen sends `complete` after an `error`, which the package never does. `socket.ts` speaks both protocols.
- **Error texts.** graphql-js checks the documents; `legacy-errors.ts` reports its errors in the order, number and place gqlparser does.
- **Numbers pass as strings in variables.** gqlgen decodes JSON numbers as text, so `{"name": 5}` is accepted for a `String`. Kept.
- **Not ported:** the GraphQL playground page at `/` (a development tool).
- **Rooms are in memory**, as in the legacy app: one instance only. Several instances need a shared broker.
