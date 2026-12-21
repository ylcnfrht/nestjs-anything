// Where the legacy app comes from (language/runtime) decides the frameworks offered; the first is the default.
// JS sources keep their runtime for the NestJS app; other languages are asked which runtime NestJS should use.
export const SOURCES = {
  node: { label: 'Node.js', lang: 'js', frameworks: ['express', 'fastify', 'koa', 'hono', 'native'] },
  bun: { label: 'Bun', lang: 'js', frameworks: ['elysia', 'hono', 'express', 'native'] },
  deno: { label: 'Deno', lang: 'js', frameworks: ['oak', 'hono', 'express', 'native'] },
  java: { label: 'Java / Kotlin', lang: 'java', frameworks: ['spring'] },
  dotnet: { label: 'C# / .NET', lang: 'dotnet', frameworks: ['aspnet'] },
  go: { label: 'Go', lang: 'go', frameworks: ['nethttp', 'gin', 'echo', 'chi', 'fiber'] },
  rust: { label: 'Rust', lang: 'rust', frameworks: ['axum', 'actix', 'rocket'] },
  python: { label: 'Python', lang: 'python', frameworks: ['fastapi', 'flask', 'django'] },
  php: { label: 'PHP', lang: 'php', frameworks: ['laravel'] },
  ruby: { label: 'Ruby', lang: 'ruby', frameworks: ['rails', 'sinatra'] },
};
export const isJs = (source) => SOURCES[source]?.lang === 'js';

// Runtimes the NestJS app can run on, with their package managers (first = default).
export const RUNTIMES = {
  node: { label: 'Node.js', pms: ['npm', 'pnpm', 'yarn'] },
  bun: { label: 'Bun', pms: ['bun', 'npm', 'pnpm', 'yarn'] },
  deno: { label: 'Deno', pms: ['deno', 'npm', 'pnpm'] },
};

export const FRAMEWORK_LABEL = {
  express: 'Express', fastify: 'Fastify', koa: 'Koa', hono: 'Hono', elysia: 'Elysia', oak: 'Oak',
  spring: 'Spring Boot', aspnet: 'ASP.NET Core',
  nethttp: 'net/http', gin: 'Gin', echo: 'Echo', chi: 'chi', fiber: 'Fiber',
  axum: 'Axum', actix: 'Actix Web', rocket: 'Rocket',
  fastapi: 'FastAPI', flask: 'Flask', django: 'Django',
  laravel: 'Laravel', rails: 'Rails', sinatra: 'Sinatra',
};
const NATIVE_LABEL = { node: 'node:http (no framework)', bun: 'Bun.serve (no framework)', deno: 'Deno.serve (no framework)' };
export const frameworkLabel = (fw, source = 'node') => (fw === 'native' ? NATIVE_LABEL[source] ?? 'no framework' : FRAMEWORK_LABEL[fw]);

export const LANG_OF = {};
for (const s of Object.values(SOURCES)) for (const f of s.frameworks) LANG_OF[f] = s.lang;
export const ALL_FRAMEWORKS = Object.keys(LANG_OF);

export const EXTS_OF = {
  js: ['.js', '.mjs', '.cjs', '.ts'],
  java: ['.java', '.kt'],
  dotnet: ['.cs'],
  go: ['.go'],
  rust: ['.rs'],
  python: ['.py'],
  php: ['.php'],
  ruby: ['.rb'],
};
export const FENCE = { js: 'js', java: 'java', dotnet: 'csharp', go: 'go', rust: 'rust', python: 'python', php: 'php', ruby: 'ruby' };
export const LANG_LABEL = { java: 'Java/Kotlin', dotnet: 'C#', go: 'Go', rust: 'Rust', python: 'Python', php: 'PHP', ruby: 'Ruby' };

// What usually changes the JSON when a handler moves to TypeScript. Checked by gate, so the agent must get them right.
export const TRANSLATION_NOTES = {
  java: [
    '`@PathVariable` / `@RequestParam` / `@RequestBody` → `@Param` / `@Query` / `@Body`; `ResponseEntity.status(x)` → `@HttpCode(x)` or an HttpException.',
    'Bean Validation (`@Valid`, `@NotNull`, `@Size`) → a DTO with class-validator or a Zod schema; keep the legacy error body (see `nestjs-anything filter`).',
    'Jackson writes `null` fields unless `@JsonInclude(NON_NULL)` is set, and dates as configured (ISO string or epoch number): match what the recording shows.',
    '`long` ids above 2^53 lose precision as JS numbers: keep them as strings or BigInt if the recording has such values.',
    'JPA entities/repositories → TypeORM or Prisma on the same tables; do not change the schema.',
  ],
  dotnet: [
    '`[FromRoute]` / `[FromQuery]` / `[FromBody]` → `@Param` / `@Query` / `@Body`; `NotFound()` / `BadRequest()` → Nest HttpExceptions.',
    'System.Text.Json writes camelCase property names and includes `null` values by default; enums are numbers unless JsonStringEnumConverter is used.',
    'Errors may be ProblemDetails (`application/problem+json`, with `type`, `title`, `status`, `traceId`): check the recording and generate the filter.',
    '`[Authorize]` → a Guard; EF Core → TypeORM or Prisma on the same tables. `decimal` values: keep the precision the recording shows.',
    'ASP.NET routes are case-insensitive; Nest routes are case-sensitive by default.',
  ],
  go: [
    'encoding/json uses the struct tags: `json:"name,omitempty"` sets the field name and drops zero values; untagged exported fields keep their Go name.',
    'A nil slice encodes as `null`, an empty slice as `[]`: the recording shows which one each field uses.',
    '`time.Time` encodes as RFC 3339 with nanoseconds; `int64` above 2^53 loses precision in JS.',
    '`http.Error` answers `text/plain; charset=utf-8` with a trailing newline; gin/echo/fiber helpers answer JSON.',
  ],
  rust: [
    'serde decides the JSON: `#[serde(rename_all = "camelCase")]`, `skip_serializing_if`, and `Option::None` → `null` unless skipped.',
    'serde_json `json!` / `Value` objects are BTreeMaps (keys sorted by byte order) unless the `preserve_order` feature is on: a struct wrapped in `json!({ "user": user })` loses its field order too. A struct serialized directly keeps declaration order.',
    'serde reading a body: a missing `Vec<T>` or `String` field is an error (only `Option<T>` and `#[serde(default)]` may be missing; `null` → `None`), duplicate keys are an error, numbers are not coerced to strings, and a struct may also be read from a JSON array in field order.',
    'Axum/Actix extractor rejections (bad path, query or JSON) answer plain-text 400/422 bodies: reproduce them if the recording has them.',
    'Rocket: errors without a registered catcher go to the default catcher (an HTML page, or pretty-printed `{"error": {"code", "reason", "description"}}` when Accept prefers JSON); `Json<T>` answers 400 on a syntax error and 422 on a serde data error; a `format = "json"` route does not match other content types (404); a path param that fails to parse (`<id>: i32`) forwards (404); an `Option<T>` query field that fails to parse is `None`; a handler panic answers 500; Shield adds `X-Frame-Options`, `X-Content-Type-Options` and `Permissions-Policy`.',
    '`i64`/`u64` above 2^53 lose precision in JS; chrono dates are RFC 3339 by default.',
  ],
  python: [
    'FastAPI: `response_model` filters the output fields; validation errors answer 422 with `{"detail": [...]}`.',
    'Flask `jsonify` encodes `datetime` as an HTTP date (`Wed, 21 Oct 2015 07:28:00 GMT`), not ISO; keys are sorted (order does not matter to gate).',
    'Django REST framework: ISO datetimes, `Decimal` as strings by default, and `APPEND_SLASH` redirects (301) for missing trailing slashes.',
    'Python `None` → `null`; `int` has no size limit, so very large ids need strings or BigInt in JS.',
  ],
  php: [
    'Laravel: Eloquent `toArray()` honours `$hidden`, `$casts` and `$appends`; dates are ISO 8601 with microseconds (`2024-01-01T00:00:00.000000Z`).',
    'Validation errors answer 422 with `{"message": ..., "errors": {"field": [...]}}`; `ModelNotFoundException` answers 404.',
    'Empty PHP arrays encode as `[]` even where an object is meant, and PDO may return numbers as strings: match the recording, not the types.',
  ],
  ruby: [
    'Rails: `render json:` uses `as_json` (all columns unless a serializer limits them); timestamps are ISO 8601 with milliseconds (`2024-01-01T00:00:00.000Z`).',
    'Status symbols: `:created` 201, `:no_content` 204, `:unprocessable_entity` 422; `ActiveRecord::RecordNotFound` answers 404.',
    'Sinatra answers `text/html` unless `content_type :json` is set.',
  ],
};

// What NestJS runs on. The gate decides whether an adapter can match the legacy answers; these notes say where each
// one answers differently by default.
export const ADAPTERS = {
  express: {
    label: 'Express (the default: widest middleware and package support)',
    short: 'Express',
    pkg: '@nestjs/platform-express',
    notes: [
      '`NestFactory.create<NestExpressApplication>(AppModule)`. Express adds `X-Powered-By` and an `ETag` to answers: `app.disable(\'x-powered-by\')` and `app.set(\'etag\', false)` when the legacy app sends neither.',
    ],
  },
  fastify: {
    label: 'Fastify (faster; Express middleware needs @fastify/* plugins)',
    short: 'Fastify',
    pkg: '@nestjs/platform-fastify',
    notes: [
      '`NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter())`, and `app.listen(port, \'0.0.0.0\')` in containers. `@Req()` / `@Res()` are `FastifyRequest` / `FastifyReply` (`reply.code(201).header(k, v).send(body)`); Express middleware does not run: use the `@fastify/*` plugin (`@fastify/cors`, `@fastify/cookie`, `@fastify/multipart`, `@fastify/static`).',
      'Fastify answers differently from Express by default, and the gate compares all of it: JSON is `application/json; charset=utf-8`, there is no `ETag` or `X-Powered-By`, a JSON request with an empty body is refused with 400, bodies above 1 MiB with 413, and its own 404 and 400 bodies have the keys `message`, `error`, `statusCode`, and `/users/` does not match the route `/users` (Express ignores the trailing slash: `new FastifyAdapter({ routerOptions: { ignoreTrailingSlash: true } })`). Set what the recording shows in one place (adapter options, `setNotFoundHandler`, the exception filter).',
    ],
  },
  node: {
    label: 'node:http (fastest: no framework underneath)',
    short: 'node:http',
    pkg: '@nestjs/platform-node',
    notes: [
      '`NestFactory.create(AppModule, new NodeAdapter())` from `@nestjs/platform-node`: Nest directly on `node:http` (https://docs.nestjs.com/http/performance#node-adapter). `@Req()` / `@Res()` are the adapter\'s own request and response on top of `IncomingMessage` / `ServerResponse`; Express and Fastify middleware and plugins do not run, so use what the adapter and Nest provide (CORS, cookies, uploads, static files) and read its documentation before relying on an Express habit.',
      'Check the defaults against the recording instead of assuming Express behaviour: content type of JSON answers, `ETag` (it sends none; Express adds one to every JSON answer), the body of its own 404 and 400 answers, body size limits, how repeated and bracketed query parameters are parsed.',
    ],
  },
};
// A legacy Fastify app parses and answers like Fastify: keep it. Everything else starts on Express.
export const defaultAdapter = (framework) => (framework === 'fastify' ? 'fastify' : 'express');

export const PM_LABEL = { npm: 'npm', pnpm: 'pnpm', yarn: 'Yarn', bun: 'bun', deno: 'deno' };
export const ADD = { npm: 'npm install', pnpm: 'pnpm add', yarn: 'yarn add', bun: 'bun add', deno: 'deno add npm:<package>' };
export const RUN = { npm: 'npm run', pnpm: 'pnpm', yarn: 'yarn', bun: 'bun run', deno: 'deno task' };

export const RUNTIME_NOTE = {
  node: (pm) => `Node.js. Start the app with \`${RUN[pm]} start:dev\`.`,
  bun: (pm) => `Bun. Start the app with \`${RUN[pm]} start:dev\` (or \`bun src/main.ts\`). Avoid native addons that Bun does not load.`,
  // Deno's TypeScript does not emit decorator metadata, which Nest's DI needs.
  deno: (pm) =>
    `Deno 2. Nest needs \`emitDecoratorMetadata\`, which Deno does not emit: compile with tsc (\`${RUN[pm]} build\`) and run \`deno run -A dist/main.js\`. Use \`node:\` imports for built-ins.`,
};
