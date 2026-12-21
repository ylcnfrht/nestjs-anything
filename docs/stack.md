# Your stack and the Nest app you get

What the stack questions mean, what `analyze` finds in each framework, and how the NestJS side is chosen.

## The stack questions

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

## What `analyze` finds in each framework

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

## The Nest app you get

The gate checks behavior, not layout, so the port can be ordinary, idiomatic NestJS. The answers below go into every port task.

**HTTP adapter (`--adapter`).** NestJS runs on Express (`express`, the default), Fastify (`fastify`, the default when the legacy app is Fastify) or directly on `node:http` (`node`, `@nestjs/platform-node`, the fastest). The port task names the adapter, its bootstrap line and where it answers differently by default (content type, `ETag`, its own 404 and 400 bodies, query parsing), and the gate decides whether the result matches. `bench` shows what the choice is worth on your routes.

One route on all three, on three runtimes, for real: [`examples/health-to-nest`](../examples/health-to-nest) is `GET /health` of the Express example, and [`scripts/try-adapters.mjs`](../scripts/try-adapters.mjs) gates the same NestJS app on each adapter under Node.js, Bun and Deno (the same compiled files; Deno needs `"type": "commonjs"` in `package.json` to read them). The first run failed on Fastify and `node:http` for two reasons Express hides: they send no `ETag`, and Fastify answers `/health/` with 404. With an interceptor that adds Express's ETag and `ignoreTrailingSlash`, all nine pass (6/6 cases, held-out included).

Throughput with autocannon (100 connections, 8 s, two runs, one machine, requests/s in thousands; plain Express 4 on Node: 34–36):

| NestJS on | Express | Fastify | node:http |
| --- | --- | --- | --- |
| Node.js 24 | 31–34 | 32–39 | 38 |
| Bun 1.3 | 41–42 | 38–39 | 42–44 |
| Deno 2.9 | 25–31 | 27–40 | 39–40 |

The runs vary by up to a third, so read it as: `node:http` is the steadiest and never the slowest, Bun is ahead on every adapter, and on Node the adapter is worth about 10–15% on an endpoint this small. `bench` itself cannot show this, because one client process is slower than any of them.

The same route from Bun's fastest framework: `node scripts/try-adapters.mjs --from elysia` records [`examples/elysia-health`](../examples/elysia-health) (Elysia 1.4 on Bun) instead, and the same NestJS app keeps Elysia's answers (no `ETag`) on all nine combinations. Here the port costs speed, and the numbers say how much (same autocannon setup, three runs, thousands of requests/s): Elysia on Bun 87–105; NestJS on Bun 46 (Express), 44–50 (Fastify), 49–57 (`node:http`); NestJS on Node 36–37, 38–45, 48–49. On a route that does nothing, NestJS on its fastest setup handles about half of what Elysia does; what that costs a real route depends on how much of its time is the framework.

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

[← Back to the README](../README.md)
