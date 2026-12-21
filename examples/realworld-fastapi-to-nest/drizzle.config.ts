// ported from: app/db/migrations/env.py, app/db/migrations/versions/fdf8821871d7_main_tables.py, alembic.ini
// `npm run db:pull` against the legacy app's migrated empty database; never push or migrate with it.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  out: './src/data-access/schema',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:55432/rw_template' },
  tablesFilter: ['!alembic_version'],
});
