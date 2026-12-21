// ported from: app/main.py, app/core/events.py, app/core/config.py, app/core/logging.py, app/core/settings/app.py, app/core/settings/base.py, app/core/settings/production.py, app/core/settings/development.py, app/core/settings/test.py
// Usage: PORT=3000 DATABASE_URL=postgresql://... SECRET_KEY=... node dist/main.js
// NEST_VARIANT=wrong: a deliberate mistake for the demo in scripts/try-realworld-fastapi.mjs.
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ApiErrorFilter, answerError } from './api/errors/api-error.filter';
import { body, cors, routing } from './api/http/legacy-http.middleware';
import { AppModule } from './app.module';

async function bootstrap() {
  const server = express();
  server.disable('x-powered-by');
  server.set('etag', false);
  // the rewritten URL must reach the route the legacy router chose (/articles/FEED is an article slug, not the feed)
  server.set('case sensitive routing', true);
  server.set('strict routing', true);
  server.use(cors, routing, body);
  // errors raised before Nest (404/405, body decoding) get the same answers as the ones inside
  server.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => answerError(err, res));
  const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(server), { bodyParser: false, logger: ['error', 'warn'] });
  app.useGlobalFilters(new ApiErrorFilter());
  await app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
}
bootstrap();
