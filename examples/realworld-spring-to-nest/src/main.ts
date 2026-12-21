import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { useContainer } from 'class-validator';
import { AppModule } from './app.module';
import { freshDatabaseUrl } from './db/prisma.service';
import { ApiErrorFilter } from './common/api-error.filter';
import { container, rawBody, apiHeaders } from './common/http';
import { graphqlTransport } from './graphql/transport';

// Usage: PORT=3000 node dist/main.js   (DATABASE_URL, default: a fresh copy of prisma/legacy-empty.db)
// NEST_VARIANT=wrong: a deliberate mistake for the demo in scripts/try-realworld-spring.mjs.
async function bootstrap() {
  process.env.DATABASE_URL ??= freshDatabaseUrl();
  const server = express();
  server.set('case sensitive routing', true); // Spring matches paths case-sensitively: /USER is a 404
  const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(server), { bodyParser: false, logger: ['error', 'warn'] });
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(container, apiHeaders, rawBody);
  app.use('/graphql', graphqlTransport); // the legacy endpoint's HTTP handling, before Apollo
  app.useGlobalFilters(new ApiErrorFilter());
  useContainer(app.select(AppModule), { fallbackOnErrors: true }); // DB-backed validators get their repositories
  await app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
}
bootstrap();
