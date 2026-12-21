import fs from 'node:fs';
import path from 'node:path';

// Legacy library -> the package most NestJS projects use for the same job. The port task tells the agent to use
// these first; libraries not in the table are the agent's choice, written down with a reason.
// Each entry: task, legacy patterns (matched against manifests and source imports), the Nest package and how to
// use it, and the edge cases where the two are known to differ (what the gate may then report).
export const LIBMAP = [
  {
    task: 'Email validation',
    legacy: [['Bean Validation @Email', /javax\.validation|jakarta\.validation|hibernate-validator|spring-boot-starter-validation/], ['FluentValidation EmailAddress', /FluentValidation/], ['DataAnnotations [EmailAddress]', /\[EmailAddress\]/], ['pydantic EmailStr / email-validator', /email-validator|email_validator|EmailStr/], ['Django EmailValidator', /\bdjango\b/i], ['Laravel email rule', /laravel\/framework/], ['validator.js / Joi email', /"validator"|"joi"/], ['validator (Rust)', /^validator\s*=/m]],
    nest: { pkg: 'class-validator', how: '@IsEmail() on the DTO field' },
    differs: 'IDN/Unicode domains, quoted local parts, length limits (64/254) and normalisation differ between libraries',
  },
  {
    task: 'Password hashing',
    legacy: [['BCrypt (jBCrypt / Spring)', /jbcrypt|BCryptPasswordEncoder|spring-security-crypto/], ['BCrypt.Net', /BCrypt\.Net/], ['ASP.NET Identity PasswordHasher', /Microsoft\.AspNetCore\.Identity|PasswordHasher/], ['passlib / bcrypt (Python)', /passlib|\bbcrypt\b/], ['Django hashers', /\bdjango\b/i], ['Argon2', /argon2/i], ['scrypt (Rust)', /^scrypt\s*=/m], ['bcrypt (Rust)', /^bcrypt\s*=/m]],
    nest: { pkg: 'bcrypt', how: 'bcrypt.hash / bcrypt.compare (argon2 if the legacy used Argon2; existing hashes must keep verifying)' },
    differs: 'hash format and cost factor must stay compatible so stored passwords keep working (ASP.NET Identity v3 / Django PBKDF2 hashes need node:crypto pbkdf2, scrypt PHC strings ($scrypt$ln=15,r=8,p=1$salt$hash) need node:crypto scrypt, not bcrypt)',
  },
  {
    task: 'JWT',
    legacy: [['jjwt', /jjwt/], ['java-jwt', /java-jwt|com\.auth0/], ['Microsoft JwtBearer / System.IdentityModel', /JwtBearer|System\.IdentityModel\.Tokens\.Jwt/], ['PyJWT / python-jose', /pyjwt|python-jose|\bjwt\b/i], ['jsonwebtoken', /"jsonwebtoken"/], ['firebase/php-jwt', /php-jwt/], ['golang-jwt', /golang-jwt/], ['jsonwebtoken (Rust)', /jsonwebtoken\s*=/]],
    nest: { pkg: '@nestjs/jwt', how: 'JwtModule.register({ secret, signOptions }) and JwtService.signAsync / verifyAsync in a guard' },
    differs: 'claim names, algorithm (HS256 vs HS512), expiry handling and the token prefix (Bearer vs Token) must match what clients send',
  },
  {
    task: 'Slugs',
    legacy: [['github-slugify / slugify (Java)', /slugify/i], ['python-slugify', /python-slugify|slugify/], ['Slugify.NET', /Slugify/], ['slug / slugify (Rust)', /^(slug|slugify)\s*=/m]],
    nest: { pkg: 'slugify', how: "slugify(title, { lower: true, strict: true })" },
    differs: 'transliteration of non-ASCII letters (ç, ß, İ) and separator handling differ',
  },
  {
    task: 'Object mapping / serialization',
    legacy: [['MapStruct', /mapstruct/], ['ModelMapper', /modelmapper/], ['AutoMapper', /AutoMapper/], ['Jackson annotations', /jackson/], ['marshmallow', /marshmallow/], ['DRF serializers', /djangorestframework/], ['serde (Rust)', /^serde\s*=/m]],
    nest: { pkg: 'class-transformer', how: '@Expose / @Exclude / @Transform with ClassSerializerInterceptor or instanceToPlain' },
    differs: 'null handling, date formats and property order in the JSON',
  },
  {
    task: 'Configuration',
    legacy: [['Spring application.properties / yml', /spring-boot-starter/], ['appsettings.json / IOptions', /Microsoft\.Extensions\.(Configuration|Options)/], ['pydantic-settings / python-dotenv', /pydantic-settings|BaseSettings|python-dotenv|starlette/], ['Laravel config / .env', /laravel\/framework/], ['dotenv', /"dotenv"/], ['dotenv / dotenvy (Rust)', /^(dotenv|dotenvy)\s*=/m]],
    nest: { pkg: '@nestjs/config', how: 'ConfigModule.forRoot({ isGlobal: true }) and ConfigService, with the same environment variable names' },
    differs: 'default values must match the legacy defaults',
  },
  {
    task: 'Logging',
    legacy: [['Logback / SLF4J', /logback|slf4j/], ['Serilog', /Serilog/], ['loguru / logging', /loguru/], ['winston / pino', /"winston"|"pino"/], ['Monolog', /monolog/]],
    nest: { pkg: 'nestjs-pino', how: 'LoggerModule.forRoot() (structured JSON logs); Nest Logger for small apps' },
    differs: 'log lines are not part of the HTTP contract (not gated)',
  },
  {
    task: 'HTTP client',
    legacy: [['RestTemplate / WebClient', /spring-webflux|RestTemplate/], ['OpenFeign', /openfeign/], ['HttpClient / Refit', /Refit|IHttpClientFactory/], ['requests / httpx', /\brequests\b|httpx/], ['Guzzle', /guzzlehttp/], ['axios', /"axios"/]],
    nest: { pkg: '@nestjs/axios', how: 'HttpModule and HttpService (or fetch) in a provider' },
    differs: 'timeouts, retries and error mapping; record outbound calls with --db-dump-style checks if they matter',
  },
  {
    task: 'Caching',
    legacy: [['Spring Cache / Caffeine', /spring-boot-starter-cache|caffeine/], ['IMemoryCache / IDistributedCache', /Microsoft\.Extensions\.Caching/], ['redis-py / django cache', /\bredis\b/], ['Laravel cache', /illuminate\/cache/]],
    nest: { pkg: '@nestjs/cache-manager', how: 'CacheModule.register() (+ a Redis store if the legacy used Redis)' },
    differs: 'expiry and invalidation timing (time-dependent, usually outside a recording)',
  },
  {
    task: 'Scheduled jobs',
    legacy: [['Spring @Scheduled / Quartz', /quartz|@Scheduled|EnableScheduling/], ['Hangfire', /Hangfire/], ['Celery beat / APScheduler', /celery|apscheduler/], ['Laravel scheduler', /illuminate\/console/], ['node-cron', /"node-cron"/]],
    nest: { pkg: '@nestjs/schedule', how: '@Cron / @Interval on provider methods' },
    differs: 'not exercised by HTTP recordings; test separately',
  },
  {
    task: 'Background queues',
    legacy: [['Spring AMQP / Kafka', /spring-rabbit|spring-kafka/], ['Hangfire / MassTransit', /Hangfire|MassTransit/], ['Celery / RQ', /celery|\brq\b/], ['Sidekiq', /sidekiq/], ['Laravel queues', /illuminate\/queue/], ['Bull', /"bull"|"bullmq"/]],
    nest: { pkg: '@nestjs/bullmq', how: 'BullModule.registerQueue and @Processor workers (or @nestjs/microservices for RabbitMQ/Kafka)' },
    differs: 'side effects outside the HTTP response; check them with --db-dump or shadow mode',
  },
  {
    task: 'Rate limiting',
    legacy: [['Bucket4j / resilience4j', /bucket4j|resilience4j/], ['AspNetCoreRateLimit / RateLimiter', /RateLimit/], ['slowapi / django-ratelimit', /slowapi|ratelimit/], ['express-rate-limit', /express-rate-limit/]],
    nest: { pkg: '@nestjs/throttler', how: 'ThrottlerModule.forRoot([{ ttl, limit }]) and ThrottlerGuard' },
    differs: 'limits and the 429 body/headers must match',
  },
  {
    task: 'API docs',
    legacy: [['springdoc / springfox', /springdoc|springfox/], ['Swashbuckle / NSwag', /Swashbuckle|NSwag/], ['FastAPI OpenAPI', /\bfastapi\b/i], ['drf-spectacular / drf-yasg', /drf-spectacular|drf-yasg/], ['L5-Swagger', /l5-swagger/]],
    nest: { pkg: '@nestjs/swagger', how: 'SwaggerModule.setup at the same path (e.g. /swagger, /docs) with DocumentBuilder' },
    differs: 'the generated document differs in detail; gate the docs path only if clients depend on it',
  },
  {
    task: 'Health checks',
    legacy: [['Spring Actuator', /actuator/], ['AspNetCore HealthChecks', /HealthChecks/], ['django-health-check', /health_check/]],
    nest: { pkg: '@nestjs/terminus', how: 'TerminusModule with a /health controller (same path and body as the legacy)' },
    differs: 'body shape of the health endpoint',
  },
  {
    task: 'Domain events',
    legacy: [['Spring ApplicationEvents', /ApplicationEventPublisher|@EventListener/], ['MediatR notifications', /MediatR/], ['Django signals / blinker', /blinker|signals/]],
    nest: { pkg: '@nestjs/event-emitter', how: 'EventEmitter2 with @OnEvent handlers (@nestjs/cqrs EventBus in a CQRS architecture)' },
    differs: 'ordering and sync/async delivery of handlers',
  },
  {
    task: 'GraphQL',
    legacy: [
      ['Netflix DGS', /graphql-dgs|com\.netflix\.graphql/], ['Spring for GraphQL', /spring-boot-starter-graphql|spring-graphql/], ['graphql-java', /com\.graphql-java|import graphql\./],
      ['Hot Chocolate', /HotChocolate/], ['GraphQL.NET', /GraphQL\.Server|GraphQL\.SystemTextJson/], ['Strawberry', /strawberry-graphql|import strawberry/], ['Graphene', /graphene/], ['Ariadne', /ariadne/],
      ['async-graphql (Rust)', /async-graphql/], ['Juniper (Rust)', /^juniper\s*=/m], ['gqlgen', /99designs\/gqlgen/], ['graph-gophers graphql-go', /graph-gophers\/graphql-go|graphql-go\/graphql/],
      ['Apollo Server', /"@apollo\/server"|"apollo-server/], ['graphql-yoga', /"graphql-yoga"/], ['express-graphql / graphql-http', /"express-graphql"|"graphql-http"/], ['Mercurius', /"mercurius"/],
      ['graphql-ruby', /gem ['"]graphql['"]|graphql-ruby/], ['Lighthouse', /nuwave\/lighthouse/],
    ],
    nest: { pkg: '@nestjs/graphql', how: 'GraphQLModule.forRoot with @nestjs/apollo (Express adapter) or @nestjs/mercurius (Fastify adapter), schema-first: the legacy SDL copied as-is (typePaths), formatError in the legacy error shape, same path, GET, batching and introspection settings' },
    differs: 'syntax and validation error messages (graphql-java vs graphql-js wording), the order of errors and data, the HTTP status of invalid documents, GET and batching support, introspection defaults, the subscription protocols (graphql-ws serves graphql-transport-ws only)',
  },
];

const MANIFEST = /^(package\.json|pom\.xml|build\.gradle(\.kts)?|.*\.csproj|.*\.props|requirements.*\.txt|pyproject\.toml|Pipfile|setup\.py|composer\.json|Gemfile|go\.mod|Cargo\.toml)$/i;
const SOURCE = /\.(java|kt|cs|py|php|rb|go|rs|ts|js)$/;
// Manifests in full, plus the import lines of sources (what a project uses but does not declare).
function corpus(dir) {
  let text = '';
  let files = 0;
  const go = (d, depth) => {
    if (depth > 7 || files > 3000) return;
    let ents = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (['node_modules', '.git', 'target', 'build', 'dist', 'bin', 'obj', 'vendor', '.venv', 'venv', '__pycache__'].includes(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) go(p, depth + 1);
      else if (MANIFEST.test(e.name) || SOURCE.test(e.name)) {
        files++;
        try {
          const t = fs.readFileSync(p, 'utf8').slice(0, 200_000);
          text += '\n' + (MANIFEST.test(e.name) ? t : t.split('\n').filter((l) => /^\s*(import|using|from|require|use|#include)\b|\[[A-Z]\w+\]|@\w+/.test(l)).join('\n'));
        } catch {}
      }
    }
  };
  go(dir, 0);
  return text;
}

// The table rows that apply to this legacy app, with which legacy library matched.
// Which ecosystem a legacy entry belongs to, from its name: a pattern only applies to projects in that language
// ("bcrypt" or "jwt" appear in Java code too, but passlib and PyJWT are Python).
const LANG_BY_NAME = [
  ['java', /DGS|graphql-java|Spring|Bean Validation|jBCrypt|jjwt|java-jwt|\(Java\)|MapStruct|ModelMapper|Jackson|Logback|RestTemplate|OpenFeign|Caffeine|Quartz|AMQP|Bucket4j|springdoc|Actuator/],
  ['dotnet', /Hot Chocolate|GraphQL\.NET|FluentValidation|DataAnnotations|BCrypt\.Net|ASP\.NET|JwtBearer|Slugify\.NET|AutoMapper|appsettings|Serilog|HttpClient|IMemoryCache|Hangfire|MassTransit|AspNetCore|Swashbuckle|MediatR/],
  ['python', /Strawberry|Graphene|Ariadne|pydantic|Django|passlib|PyJWT|python-|marshmallow|DRF|loguru|requests|redis-py|Celery|slowapi|FastAPI|drf-|blinker/],
  ['php', /Lighthouse|Laravel|php-jwt|Monolog|Guzzle|L5-Swagger/],
  ['ruby', /Sidekiq|Devise|graphql-ruby/],
  ['go', /golang|gqlgen|gophers/],
  ['rust', /\(Rust\)/],
  ['js', /Apollo Server|graphql-yoga|express-graphql|Mercurius|validator\.js|^jsonwebtoken$|^dotenv$|winston|axios|node-cron|^Bull$|express-rate-limit/],
];
const langOfName = (name) => LANG_BY_NAME.find(([, re]) => re.test(name))?.[0] ?? 'any';

// Languages of the project, from its manifests.
function languages(dir) {
  const langs = new Set();
  const go = (d, depth) => {
    if (depth > 4) return;
    let ents = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (['node_modules', '.git', 'target', 'bin', 'obj', 'vendor', '.venv'].includes(e.name)) continue;
      if (e.isDirectory()) go(path.join(d, e.name), depth + 1);
      else if (/^(pom\.xml|build\.gradle(\.kts)?)$/.test(e.name)) langs.add('java');
      else if (/\.(csproj|sln|slnx)$/.test(e.name)) langs.add('dotnet');
      else if (/^(requirements.*\.txt|pyproject\.toml|Pipfile|setup\.py)$/.test(e.name)) langs.add('python');
      else if (e.name === 'composer.json') langs.add('php');
      else if (e.name === 'Gemfile') langs.add('ruby');
      else if (e.name === 'go.mod') langs.add('go');
      else if (e.name === 'Cargo.toml') langs.add('rust');
      else if (e.name === 'package.json') langs.add('js');
    }
  };
  go(dir, 0);
  return langs;
}

export function detectLibraries(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  const root = path.resolve(dir);
  const text = corpus(root);
  const langs = languages(root);
  const fits = (name) => !langs.size || langOfName(name) === 'any' || langs.has(langOfName(name));
  return LIBMAP.map((m) => ({ ...m, found: m.legacy.filter(([name, re]) => fits(name) && re.test(text)).map(([name]) => name) }))
    .filter((m) => m.found.length)
    .map(({ legacy, ...m }) => m);
}

export const FIDELITY = {
  exact: 'Exact: answers must match byte for byte; a library that differs on a recorded case gets a small compatibility layer',
  pragmatic: 'Pragmatic: use the standard library; differences it causes are accepted by a person and listed in every gate report',
};

// What the port task says about libraries, for the chosen fidelity.
export function libraryNotes(libs, fidelity = 'exact') {
  if (!libs.length) return [];
  const rows = libs.map((l) => `  - ${l.task}: legacy ${l.found.join(' / ')} → \`${l.nest.pkg}\` (${l.nest.how}). Known to differ: ${l.differs}.`);
  const policy =
    fidelity === 'pragmatic'
      ? 'Fidelity is pragmatic: use these packages as they are. When the gate reports a difference caused by one of them, do not write a replacement: stop and list the differing cases; the user decides whether to accept them (`nestjs-anything accept`). Accepted differences are shown in every gate verdict.'
      : 'Fidelity is exact: use these packages first. Only when the gate proves (with recorded cases) that a package answers differently and cannot be configured to match, write a compatibility function in src/compat/<task>.ts, with a comment naming the package, why it is not enough, and the recorded case lines that need it. Never re-implement a library just in case.';
  const other = 'For other libraries the legacy app uses, pick the package most NestJS projects use for that job and write the choice and the reason in DECISIONS.md at the project root.';
  return [`Libraries (use these, in this order of preference):\n${rows.join('\n')}`, policy, other];
}
