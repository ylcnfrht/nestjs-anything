// ported from: app/db/repositories/users.py, app/db/queries/sql/users.sql
import { Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Database, type Db } from '../database';
import { users } from '../schema/schema';
import type { UserRow } from './rows';

@Injectable()
export class UsersRepository {
  constructor(private readonly database: Database) {}

  // get-user-by-email^ / get-user-by-username^: one row or none
  async byEmail(email: string): Promise<UserRow | undefined> {
    return (await this.database.db.select().from(users).where(eq(users.email, email)).limit(1))[0];
  }

  async byUsername(username: string, db: Db = this.database.db): Promise<UserRow | undefined> {
    return (await db.select().from(users).where(eq(users.username, username)).limit(1))[0];
  }

  // create-new-user<! inside a transaction
  create(values: { username: string; email: string; salt: string; hashedPassword: string }) {
    return this.database.transaction(async (tx) => (await tx.insert(users).values(values).returning({ id: users.id, createdAt: users.createdAt, updatedAt: users.updatedAt }))[0]);
  }

  // update-user-by-username<!: every column is written, changed or not
  update(username: string, values: { username: string; email: string; salt: string; hashedPassword: string | null; bio: string; image: string | null }) {
    return this.database.transaction(async (tx) => (await tx.update(users).set(values).where(eq(users.username, username)).returning({ updatedAt: users.updatedAt }))[0]?.updatedAt);
  }
}
