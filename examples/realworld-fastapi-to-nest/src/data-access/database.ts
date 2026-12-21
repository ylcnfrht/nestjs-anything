// ported from: app/db/events.py, app/api/dependencies/database.py, app/db/repositories/base.py, app/core/settings/app.py
// One pool on DATABASE_URL, the legacy app's own PostgreSQL database; Drizzle on top of node-postgres.
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, types } from 'pg';
import * as schema from './schema/schema';

// timestamptz as PostgreSQL's text (microseconds, UTC session): asyncpg kept microseconds, a JS Date would not
types.setTypeParser(types.builtins.TIMESTAMPTZ, (v) => v);
// count(*) is bigint
types.setTypeParser(types.builtins.INT8, (v) => Number(v));

export type Db = NodePgDatabase<typeof schema>;

@Injectable()
export class Database implements OnModuleDestroy {
  readonly pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, options: '-c TimeZone=UTC' });
  readonly db: Db = drizzle(this.pool, { schema });

  // asyncpg's connection.transaction(): every statement inside commits or none does
  transaction<T>(work: (tx: Db) => Promise<T>): Promise<T> {
    return this.db.transaction(work as never) as Promise<T>;
  }

  onModuleDestroy() {
    return this.pool.end();
  }
}
