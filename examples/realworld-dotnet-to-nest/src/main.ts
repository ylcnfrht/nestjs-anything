// ported from: Program.cs
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { AppModule } from './app.module';
import { freshDatabaseUrl } from './db/prisma.service';
import { ApiErrorFilter } from './common/api-error.filter';
import { cors, normalizeUrl, rawBody, routeMatch } from './common/http';

// Usage: PORT=3000 node dist/main.js   (DATABASE_URL, default: a fresh copy of prisma/legacy-empty.db)
// NEST_VARIANT=wrong: a deliberate mistake for the demo in scripts/try-realworld-dotnet.mjs.
async function bootstrap() {
  process.env.DATABASE_URL ??= freshDatabaseUrl();
  const server = express();
  server.disable('x-powered-by');
  server.set('etag', false);
  server.use(normalizeUrl, cors, routeMatch, rawBody);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(server), { bodyParser: false, logger: ['error', 'warn'] });
  app.useGlobalFilters(new ApiErrorFilter());
  await app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
}
bootstrap();
