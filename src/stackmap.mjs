import fs from 'node:fs';
import path from 'node:path';
import { detectDatabase, defaultOrm, NEST_ORMS } from './database.mjs';
import { ARCHS, defaultArch, detectArchitecture, resolveArch } from './architecture.mjs';
import { ADAPTERS, SOURCES, frameworkLabel, PM_LABEL, RUNTIMES } from './stack.mjs';
import { detectLibraries } from './libmap.mjs';

// The legacy tech stack next to the NestJS one, layer by layer, for the dashboard's Stack section.
// Legacy: read from manifests. Nest: what the stack questions chose and what its package.json really has.
const MANIFEST = /^(package\.json|pom\.xml|build\.gradle(\.kts)?|.*\.csproj|.*\.props|requirements.*\.txt|pyproject\.toml|Pipfile|setup\.py|composer\.json|Gemfile|go\.mod|Cargo\.toml)$/i;
function manifests(dir) {
  let text = '';
  const go = (d, depth) => {
    if (depth > 5) return;
    let ents = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (['node_modules', '.git', 'target', 'build', 'dist', 'bin', 'obj', 'vendor', '.venv', 'venv'].includes(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) go(p, depth + 1);
      else if (MANIFEST.test(e.name)) {
        try {
          text += `\n${fs.readFileSync(p, 'utf8').slice(0, 200_000)}`;
        } catch {}
      }
    }
  };
  go(dir, 0);
  return text;
}
const first = (text, table) => table.filter(([, re]) => re.test(text)).map(([name]) => name);

const LEGACY = {
  validation: [['Bean Validation', /hibernate-validator|spring-boot-starter-validation|javax\.validation|jakarta\.validation/], ['FluentValidation', /FluentValidation/], ['DataAnnotations', /DataAnnotations/], ['pydantic', /\bpydantic\b/i], ['marshmallow', /marshmallow/], ['DRF serializers', /djangorestframework/], ['Laravel validation', /laravel\/framework/], ['zod', /"zod"/], ['Joi', /"joi"/], ['express-validator', /express-validator/], ['go-playground/validator', /go-playground\/validator/], ['validator (Rust)', /^\[dependencies\][^[]*^validator\s*=/m]],
  auth: [['Spring Security', /spring-boot-starter-security|spring-security/], ['ASP.NET Identity', /Identity/], ['JWT (jjwt)', /jjwt/], ['JWT bearer', /JwtBearer/], ['PyJWT / python-jose', /pyjwt|python-jose|\bjose\b/i], ['passport', /"passport/], ['jsonwebtoken', /"jsonwebtoken"/], ['Sanctum / Passport', /laravel\/(sanctum|passport)/], ['Devise', /devise/], ['golang-jwt', /golang-jwt/], ['jsonwebtoken (Rust)', /jsonwebtoken\s*=/]],
  tests: [['JUnit', /junit/i], ['xUnit', /xunit/i], ['NUnit', /nunit/i], ['pytest', /pytest/], ['Jest', /"jest"/], ['Vitest', /"vitest"/], ['Mocha', /"mocha"/], ['PHPUnit', /phpunit/], ['RSpec', /rspec/], ['Go testing', /^module /m]],
  docs: [['springdoc / Swagger', /springdoc|springfox|swagger/i], ['Swashbuckle', /Swashbuckle/], ['FastAPI OpenAPI', /\bfastapi\b/i], ['drf-spectacular', /drf-spectacular|drf-yasg/]],
};
const NEST = {
  orm: [['Prisma', /"@prisma\/client"/], ['Drizzle', /"drizzle-orm"/], ['TypeORM', /"typeorm"|"@nestjs\/typeorm"/], ['MikroORM', /"@mikro-orm\//], ['Mongoose', /"mongoose"|"@nestjs\/mongoose"/], ['Sequelize', /"sequelize"/], ['Kysely', /"kysely"/]],
  validation: [['class-validator', /"class-validator"/], ['class-transformer', /"class-transformer"/], ['zod', /"zod"|"nestjs-zod"/]],
  auth: [['@nestjs/jwt', /"@nestjs\/jwt"/], ['@nestjs/passport', /"@nestjs\/passport"/], ['jsonwebtoken', /"jsonwebtoken"/], ['jose', /"jose"/], ['bcrypt', /"bcryptjs?"/]],
  tests: [['Jest', /"jest"/], ['Vitest', /"vitest"/], ['supertest', /"supertest"/]],
  docs: [['@nestjs/swagger', /"@nestjs\/swagger"/]],
  realtime: [['@nestjs/websockets', /"@nestjs\/websockets"/], ['socket.io', /"@nestjs\/platform-socket\.io"/], ['ws', /"@nestjs\/platform-ws"/]],
  cqrs: [['@nestjs/cqrs', /"@nestjs\/cqrs"/]],
  adapter: [['Express', /"@nestjs\/platform-express"/], ['Fastify', /"@nestjs\/platform-fastify"/], ['node:http', /"@nestjs\/platform-node"/]],
};
const LANG = { node: 'JavaScript / TypeScript (Node)', bun: 'JavaScript / TypeScript (Bun)', deno: 'TypeScript (Deno)', java: 'Java / Kotlin (JVM)', dotnet: 'C# (.NET)', go: 'Go', rust: 'Rust', python: 'Python', php: 'PHP', ruby: 'Ruby' };
const LEGACY_PM = [['Maven', /<project[\s>]/], ['Gradle', /plugins\s*\{|apply plugin/], ['NuGet', /<PackageReference|PackageVersion/], ['pip / uv', /\[project\]|^[a-z0-9_.-]+[=<>~]=/im], ['Poetry', /\[tool\.poetry\]/], ['Composer', /"require"\s*:/], ['Bundler', /^gem /m], ['Go modules', /^module /m], ['Cargo', /\[dependencies\]/], ['npm', /"dependencies"\s*:/]];

function walkTs(dir, out = []) {
  let ents = [];
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkTs(p, out);
    else if (/\.ts$/.test(e.name) && out.length < 400) {
      try {
        out.push({ path: p, text: fs.readFileSync(p, 'utf8').slice(0, 50_000) });
      } catch {}
    }
  }
  return out;
}

export function stackMap({ cfg = {}, legacyDir, nestDir }) {
  const legacy = legacyDir && fs.existsSync(legacyDir) ? manifests(legacyDir) : '';
  let nestPkg = '';
  try {
    nestPkg = nestDir ? fs.readFileSync(path.join(nestDir, 'package.json'), 'utf8') : '';
  } catch {}
  const version = (name) => nestPkg.match(new RegExp(`"${name.replace('/', '\\/')}"\\s*:\\s*"[~^]?(\\d+)`))?.[1];
  const db = legacy ? detectDatabase(legacyDir) : { orms: [], databases: [] };
  const style = legacyDir && fs.existsSync(legacyDir) ? detectArchitecture(legacyDir) : { style: null, evidence: [] };
  const orm = cfg.orm ?? defaultOrm(db);
  const arch = resolveArch(cfg.arch ?? defaultArch(style), style);
  // What the Nest app really is, once it exists: its installed ORM and its folder layout win over the plan.
  const nestSrc = nestDir && fs.existsSync(path.join(nestDir, 'src'));
  const nestStyle = nestSrc ? detectArchitecture(path.join(nestDir, 'src')).style ?? 'modules' : null;
  const ormNow = first(nestPkg, NEST.orm)[0];
  // Auth is done when the app has guards, whatever library signs the tokens; tests when export-tests (or any spec) exists.
  const nestFiles = nestSrc ? walkTs(path.join(nestDir, 'src')) : [];
  const guards = nestFiles.filter((f) => /\bCanActivate\b/.test(f.text)).length;
  const jwtHow = first(nestPkg, NEST.auth).find((x) => /jwt|jose|passport/.test(x)) ?? (nestFiles.some((f) => /createHmac|createSign|node:crypto/.test(f.text) && /jwt|token/i.test(f.text)) ? 'custom JWT (node:crypto)' : null);
  const recordedSpec = nestDir && fs.existsSync(path.join(nestDir, 'test', 'recorded.e2e-spec.ts'));
  const have = (table) => first(nestPkg, table);
  const row = (layer, from, to, installed, note) => ({ layer, from: from || '—', to: to || '—', installed: installed ?? null, same: !!from && from === to, note: note ?? null });
  const nestVersion = version('@nestjs/core');
  const runtime = cfg.runtime ?? 'node';
  // Every job the legacy app does with a library, mapped to the package the port task asks for.
  const libs = legacyDir && fs.existsSync(legacyDir) ? detectLibraries(legacyDir) : [];
  // GraphQL gets its own row: the library plus the driver it needs (Apollo on Express, Mercurius on Fastify).
  const gql = libs.find((l) => l.task === 'GraphQL');
  // A port may bring its own driver (a class extending AbstractGraphQLDriver) when no packaged one fits the legacy transports.
  const driver = /"@nestjs\/apollo"/.test(nestPkg) ? 'Apollo' : /"@nestjs\/mercurius"/.test(nestPkg) ? 'Mercurius' : nestFiles.some((f) => /extends\s+AbstractGraphQLDriver\b/.test(f.text)) ? 'own driver' : null;
  const gqlRow = gql
    ? [row('GraphQL', gql.found.join(', '), `@nestjs/graphql + ${driver ?? (have(NEST.adapter).includes('Fastify') ? 'Mercurius' : 'Apollo')}`, nestPkg ? /"@nestjs\/graphql"/.test(nestPkg) && !!driver : null, driver ? 'schema-first, legacy SDL' : 'planned')]
    : [];
  const libRows = libs
    .filter((l) => l.task !== 'GraphQL')
    .map((l) => row(`· ${l.task}`, l.found.join(', '), l.nest.pkg, nestPkg ? nestPkg.includes(`"${l.nest.pkg}"`) : null, cfg.fidelity === 'pragmatic' ? 'pragmatic' : null));
  // The adapter installed, and the one chosen when it is another (or none yet).
  const planned = ADAPTERS[cfg.adapter]?.short;
  const adapterNote = [have(NEST.adapter).join(', '), planned && !have(NEST.adapter).includes(planned) ? `planned: ${planned}` : ''].filter(Boolean).join(' · ') || null;
  return [
    row('Language', LANG[cfg.source] ?? cfg.source, `TypeScript (${RUNTIMES[runtime]?.label ?? runtime})`, null),
    row('Framework', cfg.framework ? frameworkLabel(cfg.framework, cfg.source) : null, `NestJS${nestVersion ? ` ${nestVersion}` : ''}`, nestPkg ? !!nestVersion : null, adapterNote),
    row('Package manager', first(legacy, LEGACY_PM)[0], PM_LABEL[cfg.packageManager] ?? cfg.packageManager, null),
    row('Database', db.databases.join(' / '), db.databases.join(' / ') || (orm === 'none' ? null : 'same database'), null, db.databases.length ? 'shared during the migration' : null),
    row('Data access', db.orms.join(', '), ormNow ?? NEST_ORMS[orm] ?? orm, nestPkg ? !!ormNow || orm === 'none' : null, ormNow && ormNow !== (NEST_ORMS[orm] ?? orm) ? `planned: ${NEST_ORMS[orm] ?? orm}` : null),
    row('Validation', first(legacy, LEGACY.validation).join(', '), 'class-validator + class-transformer', nestPkg ? have(NEST.validation).length > 0 : null, have(NEST.validation).join(', ') || null),
    row('Auth', first(legacy, LEGACY.auth).join(', '), guards ? `guards (${guards})` : 'guards (+ @nestjs/jwt)', nestSrc && first(legacy, LEGACY.auth).length ? guards > 0 : null, guards ? jwtHow : null),
    row(
      'Architecture',
      style.style ? ARCHS[style.style].split(':')[0].replace(/ \(.*$/, '') : null,
      (nestStyle ? ARCHS[nestStyle] : ARCHS[arch]).split(':')[0].replace(/ \(.*$/, ''),
      null,
      nestStyle && nestStyle !== arch ? `planned: ${ARCHS[arch].split(':')[0].replace(/ \(.*$/, '')}` : nestStyle && nestStyle === style.style ? 'kept' : !nestStyle ? 'planned' : null,
    ),
    row('Error format', null, 'ApiErrorFilter (legacy shape)', null),
    row('API docs', first(legacy, LEGACY.docs).join(', '), first(legacy, LEGACY.docs).length ? '@nestjs/swagger' : null, nestPkg && first(legacy, LEGACY.docs).length ? have(NEST.docs).length > 0 : null),
    ...gqlRow,
    ...libRows,
    row('Tests', first(legacy, LEGACY.tests).join(', '), recordedSpec ? 'recorded.e2e-spec.ts (export-tests)' : 'Jest / Vitest (export-tests)', nestSrc ? !!recordedSpec : null, recordedSpec ? have(NEST.tests).join(', ') || 'runner not installed' : 'run nestjs-anything export-tests'),
  ];
}
