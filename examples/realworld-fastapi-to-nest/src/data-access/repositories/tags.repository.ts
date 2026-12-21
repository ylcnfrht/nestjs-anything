// ported from: app/db/repositories/tags.py, app/db/queries/sql/tags.sql
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Database, type Db } from '../database';
import { tags } from '../schema/schema';

@Injectable()
export class TagsRepository {
  constructor(private readonly database: Database) {}

  // get-all-tags: no ORDER BY, so the rows come in PostgreSQL's order; the same SQL keeps the same plan and order
  async all(): Promise<string[]> {
    const r = await this.database.db.execute<{ tag: string }>(sql`SELECT tag FROM tags`);
    return r.rows.map((row) => row.tag);
  }

  // create-new-tags*!: one INSERT ... ON CONFLICT DO NOTHING per tag, in order
  async createMissing(names: string[], db: Db = this.database.db) {
    for (const tag of names) await db.insert(tags).values({ tag }).onConflictDoNothing();
  }
}
