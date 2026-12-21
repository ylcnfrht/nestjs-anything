import fs from 'node:fs';
import path from 'node:path';

// The target architecture of the Nest app, and the legacy app's own, read from its folder and file names.
// The gate checks behavior only, so any architecture can be verified; this decides how the port is laid out.
export const ARCHS = {
  preserve: 'Keep the legacy app\'s architecture',
  mirror: 'Mirror: the same folder tree and file names as the legacy app, file for file',
  modules: 'NestJS feature modules (controller + service + module per resource)',
  'n-layered': 'N-layered: api → business → data-access, one layer down at a time',
  onion: 'Onion: domain at the center, outer rings depend inwards',
  hexagonal: 'Hexagonal: ports & adapters around a framework-free core',
  clean: 'Clean: entities, use cases, interface adapters, frameworks; dependencies point inwards',
  'vertical-slice': 'Vertical slice: one folder per feature, request to response',
  screaming: 'Screaming: top-level folders named after the business, not the framework',
  'modular-monolith': 'Modular monolith: independent modules with explicit public APIs',
  ddd: 'DDD: aggregates, value objects, domain events, repositories per aggregate',
  cqrs: 'CQRS: commands and queries handled separately (@nestjs/cqrs)',
  'event-sourcing': 'Event sourcing: state rebuilt from stored domain events',
};

// Where the files go and which way dependencies may point, per architecture.
const LAYOUT = {
  mirror: 'one TypeScript file per legacy source file at the same relative path under src/, after dropping the language root (src/main/java/<package>/, app/, src/<Project>/) and renaming to kebab-case .ts (Controllers/ArticlesController.cs → src/controllers/articles.controller.ts, app/services/user_service.py → src/services/user-service.ts); legacy files with no runtime role (build files, migrations, Program.cs/main boilerplate) map to main.ts and app.module.ts. Do not merge, split or move code between files; Nest-only additions (modules, DTO classes, filters) sit next to the file they serve.',
  modules: 'src/<resource>/{<resource>.controller.ts, <resource>.service.ts, <resource>.module.ts, dto/}; shared code in src/common.',
  'n-layered': 'src/api (controllers, DTOs) → src/business (services, rules) → src/data-access (repositories, Prisma); each layer only imports the one below.',
  onion: 'src/domain (entities, domain services, repository interfaces) ← src/application (use cases) ← src/infrastructure (Prisma repositories) and src/presentation (controllers); nothing in domain imports outward.',
  hexagonal: 'src/<context>/domain (framework-free model and logic), src/<context>/ports (in: use-case interfaces, out: repository/notifier interfaces), src/<context>/adapters (in: HTTP controllers, out: Prisma); the core imports no Nest or Prisma code.',
  clean: 'src/domain (entities), src/application (use cases + ports), src/interface-adapters (controllers, presenters, gateways), src/infrastructure (Prisma, framework config); dependencies point inwards only.',
  'vertical-slice': 'src/features/<feature>/<action>/ (controller, handler, DTO, query) — one folder per endpoint or use case; a slice may not import another slice.',
  screaming: 'top-level folders named after the business capabilities (src/articles, src/profiles, src/comments), each with its own inner layers; no top-level "controllers" or "services" folders.',
  'modular-monolith': 'src/modules/<module> with an index.ts public API per module; modules talk only through those APIs (or events), never through each other\'s internals or tables.',
  ddd: 'src/<bounded-context>/{domain (aggregates, value objects, domain events), application (commands/queries services), infrastructure (repositories per aggregate), presentation}; invariants live in aggregates.',
  cqrs: '@nestjs/cqrs: controllers dispatch commands and queries through CommandBus/QueryBus; one handler class per command or query (src/<feature>/commands, src/<feature>/queries).',
  'event-sourcing': 'aggregates emit events, an event store persists them, read models are projections; keep the legacy database as the read model the API answers from.',
};

const dirsOf = (root) => {
  const out = new Set();
  const skip = new Set(['node_modules', '.git', 'target', 'build', 'dist', 'bin', 'obj', 'vendor', '.venv', '__pycache__', 'test', 'tests']);
  const go = (d, depth) => {
    if (depth > 7) return;
    let ents = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (!e.isDirectory() || skip.has(e.name)) continue;
      out.add(e.name.toLowerCase());
      go(path.join(d, e.name), depth + 1);
    }
  };
  go(root, 0);
  return out;
};
const textOf = (root, re) => {
  let hit = '';
  const go = (d, depth) => {
    if (depth > 4 || hit) return;
    let ents = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (['node_modules', '.git', 'target', 'bin', 'obj'].includes(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) go(p, depth + 1);
      else if (re.test(e.name)) {
        try {
          hit += fs.readFileSync(p, 'utf8').slice(0, 100_000);
        } catch {}
      }
    }
  };
  go(root, 0);
  return hit;
};

// A "features" folder whose feature subfolders hold one file per action: Features/Articles/Create.cs, Edit.cs, ...
function actionSlices(root) {
  let found = 0;
  const go = (d, depth) => {
    if (depth > 6 || found) return;
    let ents = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (!e.isDirectory() || ['node_modules', '.git', 'bin', 'obj', 'target'].includes(e.name)) continue;
      const p = path.join(d, e.name);
      if (/^(features|slices)$/i.test(e.name)) {
        for (const f of fs.readdirSync(p, { withFileTypes: true }).filter((x) => x.isDirectory())) {
          const files = fs.readdirSync(path.join(p, f.name));
          if (files.filter((x) => /^(Create|Edit|Update|Delete|Remove|Details|Get|List|Add)[A-Z.]/.test(x)).length >= 2) found++;
        }
      } else go(p, depth + 1);
    }
  };
  go(root, 0);
  return found >= 2;
}

// -> { style, evidence[] } with style one of ARCHS keys (never 'preserve'), or null when nothing stands out.
export function detectArchitecture(dir) {
  const d = dirsOf(path.resolve(dir));
  const has = (...names) => names.every((n) => d.has(n));
  const any = (...names) => names.some((n) => d.has(n));
  const manifests = textOf(path.resolve(dir), /^(pom\.xml|build\.gradle(\.kts)?|.*\.csproj|.*\.props|package\.json|pyproject\.toml|requirements.*\.txt|composer\.json|Gemfile|go\.mod|Cargo\.toml)$/i);
  const ev = [];
  const pick = (style, why) => (ev.push(why), { style, evidence: ev });
  if (/MediatR/.test(manifests) && any('features')) return pick('vertical-slice', 'Features/ folders with MediatR handlers');
  if (actionSlices(path.resolve(dir))) return pick('vertical-slice', 'feature folders with one file per action (Create, Edit, Delete, Details, List)');
  if (any('eventstore', 'events') && /axon|EventStore|Marten|eventsourcing/i.test(manifests)) return pick('event-sourcing', 'an event store library');
  if (has('ports', 'adapters')) return pick('hexagonal', 'ports/ and adapters/ folders');
  if (any('usecases', 'use_cases', 'use-cases') && has('domain')) return pick('clean', 'domain/ and use cases folders');
  if (has('domain', 'application', 'infrastructure') && any('presentation', 'web', 'api', 'webapi', 'webui', 'ui', 'host', 'interfaces', 'interface-adapters', 'controllers')) return pick('clean', 'domain/, application/, infrastructure/ and a presentation layer');
  if (any('aggregates', 'aggregate', 'valueobjects', 'value_objects', 'value-objects')) return pick('ddd', 'aggregates / value objects folders');
  if (has('core', 'infrastructure') && any('application', 'api')) return pick('onion', 'core/ at the center with application/ and infrastructure/ around it');
  if (has('commands', 'queries') || /MediatR|axon-spring|@nestjs\/cqrs/.test(manifests)) return pick('cqrs', 'separate commands/ and queries/ (or a CQRS library)');
  if (any('modules') && d.size > 12) return pick('modular-monolith', 'a modules/ folder of independent modules');
  if (any('controllers', 'controller') && any('services', 'service') && any('repositories', 'repository', 'dao', 'dal')) return pick('n-layered', 'controllers/, services/ and repositories/ layers');
  // FastAPI/Flask/Express apps name the presentation layer routes/ (or routers/, endpoints/) instead of controllers/
  if (any('routes', 'routers', 'endpoints') && any('services', 'service') && any('repositories', 'repository', 'dao', 'dal')) return pick('n-layered', 'routes/, services/ and repositories/ layers');
  if (any('api', 'presentation') && any('business', 'bll', 'business-logic') && any('data-access', 'dal', 'persistence')) return pick('n-layered', 'api/, business/ and data-access/ layers');
  return { style: null, evidence: [] };
}

export const defaultArch = (detected) => (detected.style ? 'preserve' : 'modules');
export const resolveArch = (arch, detected) => (arch === 'preserve' ? detected.style ?? 'modules' : arch ?? 'modules');

// What the port task says about structure.
// ormLabel: the chosen ORM's name for the layout text (the layouts say Prisma).
export function architectureNotes(arch, detected, ormLabel = 'Prisma') {
  const target = resolveArch(arch, detected);
  const notes = [];
  if (arch === 'preserve' && detected.style) notes.push(`Architecture: keep the legacy app's architecture (${ARCHS[detected.style].split(':')[0]}, from ${detected.evidence.join('; ')}) in the NestJS app.`);
  else notes.push(`Architecture: ${ARCHS[target]}.`);
  notes.push(`Layout: ${LAYOUT[target].replaceAll('Prisma', ormLabel)}`);
  if (target !== 'modules' && target !== 'mirror')
    notes.push(
      `If the \`nestjs-architectures\` Nest schematics are installed, scaffold with \`nest-arch new <app> --architecture ${target}\` and generate each resource with \`nest g resource <name>\`, and keep the architecture fitness test it adds green: the gate proves the behavior, the fitness test proves the boundaries.`,
    );
  notes.push('Every architecture still has to answer exactly like the legacy app: the structure changes, the HTTP contract does not.');
  return notes;
}
