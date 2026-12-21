# Decisions

Choices made while porting the Spring RealWorld app, with the reason for each.

## GraphQL driver: Apollo (`@nestjs/apollo`), not Mercurius

- The REST port runs on the Express adapter, and its answers (headers, error pages, OPTIONS) are matched there. `@nestjs/mercurius` needs the Fastify adapter, so choosing it would mean moving the whole app to Fastify and proving REST again.
- Apollo writes `errors` before `data`, the order the legacy engine (graphql-java under Netflix DGS) uses; key order is part of the contract.
- What does not match out of the box is configured: `formatError` and one plugin (`src/graphql/legacy-errors.ts`) return the legacy error shapes and wording and HTTP 200; a middleware in front (`src/graphql/transport.ts`) does what the legacy endpoint does with GET, empty bodies, batched arrays and `variables` that are not an object; Apollo's cache-control plugin is off, because Spring Security sets that header.

## Schema-first

`src/graphql/schema.graphqls` is the legacy SDL, byte for byte, loaded with `typePaths`. Field order, nullability and the `UserResult` union are what clients already know.

## Versions

- `graphql` 16 and `@apollo/server` 5, the versions `@nestjs/apollo` 14 declares as peers.
- `.npmrc` sets `legacy-peer-deps`: `@nestjs/graphql` lists TypeScript 5 or 6 as an optional peer for its code-first type generation, which this app does not use; it builds with TypeScript 7.

## Data access

The GraphQL resolvers use the same Prisma repositories and services as the REST controllers. Two cursor queries are raw SQL (`ArticlesRepository.idsWithCursor`, `feedWithCursor`), because the legacy feed limits article × tag rows, not articles.
