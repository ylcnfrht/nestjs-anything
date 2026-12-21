import fs from 'node:fs';
import path from 'node:path';

// What the legacy app stores its data in and through which ORM, read from its manifests and config files.
// Best effort: the port task uses it to tell the agent to share that database, not to invent a new one.
const SKIP = new Set(['node_modules', '.git', 'target', 'build', 'dist', 'bin', 'obj', 'vendor', '.venv', 'venv', '__pycache__', '.gradle']);
const CONFIG = /^(application(-\w+)?\.(properties|ya?ml)|appsettings(\.\w+)?\.json|settings\.py|database\.ya?ml|\.env(\.\w+)?|config\.(ts|js|json|ya?ml|toml)|ormconfig\.\w+|knexfile\.\w+|docker-compose\.ya?ml|compose\.ya?ml)$/i;
const MANIFEST = /^(package\.json|pom\.xml|build\.gradle(\.kts)?|.*\.csproj|requirements.*\.txt|pyproject\.toml|Pipfile|composer\.json|Gemfile|go\.mod|Cargo\.toml)$/i;

function files(dir, out = [], depth = 0) {
  if (depth > 6) return out;
  let ents = [];
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of ents) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out, depth + 1);
    else if (CONFIG.test(e.name) || MANIFEST.test(e.name)) out.push(p);
  }
  return out;
}

const ORMS = [
  ['JPA / Hibernate', /spring-boot-starter-data-jpa|hibernate-core|jakarta\.persistence/],
  ['MyBatis', /mybatis/],
  ['Spring JDBC', /spring-boot-starter-jdbc|JdbcTemplate/],
  ['Entity Framework Core', /Microsoft\.EntityFrameworkCore/],
  ['Dapper', /\bDapper\b/],
  ['SQLAlchemy', /sqlalchemy/i],
  ['Django ORM', /\bdjango\b/i],
  ['Tortoise ORM', /tortoise-orm/],
  ['aiosql', /\baiosql\b/],
  ['asyncpg', /\basyncpg\b/],
  ['psycopg', /\bpsycopg2?\b/],
  ['Eloquent', /laravel\/framework|illuminate\/database/],
  ['Doctrine', /doctrine\/orm/],
  ['ActiveRecord', /\brails\b|activerecord/],
  ['GORM', /gorm\.io\/gorm/],
  ['sqlx', /\bsqlx\b/],
  ['Diesel', /\bdiesel\b/],
  ['SeaORM', /sea-orm/],
  ['Prisma', /"@?prisma\/client"|"prisma"/],
  ['TypeORM', /"typeorm"/],
  ['Sequelize', /"sequelize"/],
  ['Mongoose', /"mongoose"/],
  ['Knex', /"knex"/],
  ['Drizzle', /"drizzle-orm"/],
];
const DATABASES = [
  ['postgres', /postgres(ql)?:|jdbc:postgresql|Npgsql|psycopg|"pg"|\bpg\b.*=|postgres:\d|image:\s*postgres|postgresql/i],
  ['mysql', /mysql:|jdbc:mysql|jdbc:mariadb|MySql\.|pymysql|mysqlclient|"mysql2?"|image:\s*(mysql|mariadb)|go-sql-driver\/mysql/i],
  ['sqlite', /sqlite|\.db\b(?!2)|jdbc:sqlite/i],
  ['sqlserver', /sqlserver|jdbc:sqlserver|SqlServer|mssql/i],
  ['mongodb', /mongodb(\+srv)?:|"mongoose"|"mongodb"|pymongo|mongo-driver|image:\s*mongo/i],
];

export function detectDatabase(dir) {
  const found = { orms: [], databases: [], evidence: [] };
  for (const f of files(path.resolve(dir))) {
    let text;
    try {
      text = fs.readFileSync(f, 'utf8').slice(0, 200_000);
    } catch {
      continue;
    }
    const rel = path.relative(dir, f);
    for (const [name, re] of ORMS) if (re.test(text) && !found.orms.includes(name)) (found.orms.push(name), found.evidence.push(`${name}: ${rel}`));
    for (const [name, re] of DATABASES) if (re.test(text) && !found.databases.includes(name)) (found.databases.push(name), found.evidence.push(`${name}: ${rel}`));
  }
  return found;
}

export const NEST_ORMS = { prisma: 'Prisma', typeorm: 'TypeORM', mikroorm: 'MikroORM', drizzle: 'Drizzle', mongoose: 'Mongoose (MongoDB)', none: 'None (no database)' };
// The Nest ORM closest to how the legacy app reaches its data: entity ORMs -> TypeORM (decorator entities, the
// most common Nest ORM), hand-written SQL -> Drizzle (SQL-shaped, drizzle-kit pull reads the existing schema),
// MongoDB -> Mongoose; a SQL database reached some other way -> Prisma (db pull writes the models).
const ENTITY_ORMS = ['JPA / Hibernate', 'Entity Framework Core', 'Doctrine', 'Django ORM', 'SQLAlchemy', 'Tortoise ORM', 'ActiveRecord', 'Eloquent', 'GORM', 'SeaORM', 'Diesel', 'Sequelize', 'TypeORM'];
const SQL_FIRST = ['MyBatis', 'Spring JDBC', 'Dapper', 'aiosql', 'asyncpg', 'psycopg', 'sqlx', 'Knex', 'Drizzle'];
export function defaultOrm(db) {
  if (db.orms.includes('Mongoose') || (db.databases.length === 1 && db.databases[0] === 'mongodb')) return 'mongoose';
  if (!db.databases.length && !db.orms.length) return 'none';
  if (db.orms.includes('Prisma')) return 'prisma';
  // A library that writes SQL by hand wins over an ORM that is only present (SQLAlchemy core used for migrations).
  if (db.orms.some((o) => SQL_FIRST.includes(o))) return 'drizzle';
  if (db.orms.some((o) => ENTITY_ORMS.includes(o))) return 'typeorm';
  return 'prisma';
}

// What the port task says about data, for the chosen Nest ORM and the detected legacy database.
export function databaseNotes(db, orm) {
  if (orm === 'none' || (!db.databases.length && !db.orms.length)) return [];
  const engine = db.databases.join(' / ') || 'the legacy database';
  const how = {
    prisma: 'Prisma: generate the schema from the existing database with `prisma db pull` (do not write models by hand), use Prisma Client in repositories, and never run `prisma migrate` against it.',
    typeorm: 'TypeORM (`@nestjs/typeorm`): entities that map the existing tables and columns exactly, `synchronize: false`, no migrations against the legacy database.',
    mikroorm: 'MikroORM: entities generated from the existing schema (`mikro-orm generate-entities`), no schema updates.',
    drizzle: 'Drizzle: schema generated from the existing database (`drizzle-kit pull`), no pushes or migrations.',
    mongoose: 'Mongoose (`@nestjs/mongoose`): schemas that match the existing collections and field names (including `_id` and timestamps).',
  }[orm];
  return [
    `Data: the legacy app uses ${engine}${db.orms.length ? ` through ${db.orms.join(', ')}` : ''}. The NestJS app must use the same database (during the migration both apps run side by side behind the front door and must see the same data): read the connection from \`DATABASE_URL\`, and do not create, rename or alter tables.`,
    how,
    'Row order: where the legacy app queries without ORDER BY, it returns rows in the engine\'s order; keep the same engine and add no ORDER BY the legacy did not have (or use a raw query in that one place, with a comment). `nestjs-anything gate --db-dump` compares the database after every write.',
  ].filter(Boolean);
}
