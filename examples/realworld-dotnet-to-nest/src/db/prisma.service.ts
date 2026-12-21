// ported from: Infrastructure/ConduitContext.cs, Infrastructure/SqliteConduitContext.cs
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Without DATABASE_URL: a fresh copy of the API's empty database (its own schema, made by its migrations; never
// altered here), so every start begins from the state the recording began from.
export function freshDatabaseUrl() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'realworld-dotnet-nest-'));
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
}
