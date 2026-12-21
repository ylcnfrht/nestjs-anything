import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Without DATABASE_URL: a fresh copy of the legacy app's empty database (its own schema, made by its Flyway
// migration), so every start begins from the state the recording began from.
export function freshDatabaseUrl() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'realworld-nest-'));
  fs.copyFileSync(path.join(__dirname, '..', '..', 'prisma', 'legacy-empty.db'), path.join(dir, 'app.db'));
  return `file:${path.join(dir, 'app.db')}`;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
  // Creation times, strictly increasing: lists sort by created_at, and this process can create two articles within
  // one millisecond, which the slower legacy app never did in the recording (equal times would sort either way).
  private last = 0;
  now() {
    this.last = Math.max(Date.now(), this.last + 1);
    return new Date(this.last);
  }
}
