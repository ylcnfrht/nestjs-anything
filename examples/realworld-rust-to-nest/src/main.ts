// ported from: src/main.rs, src/lib.rs, src/config.rs
// Usage: PORT=3000 DATABASE_URL=postgres://... SECRET_KEY=<base64> node dist/main.js
// NEST_VARIANT=wrong: a deliberate mistake for the demo in scripts/try-realworld-rust.mjs.
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import express, { type NextFunction, type Request, type Response } from 'express';
import { answerError } from './common/errors/api-error.filter';
import { cors, normalizePath, securityHeaders } from './common/http/edge.middleware';
import { AppModule } from './app.module';

async function bootstrap() {
  const server = express();
  server.disable('x-powered-by');
  server.set('etag', false);
  server.set('case sensitive routing', true);
  server.use(securityHeaders, cors, normalizePath);
  // bodies stay bytes until a route's JsonBodyPipe reads them (Rocket's json limit: 1 MiB)
  server.use(express.raw({ type: () => true, limit: '1mb' }));
  server.use((err: unknown, req: Request, res: Response, _next: NextFunction) => answerError(err, req, res));
  const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(server), { bodyParser: false, logger: ['error', 'warn'] });
  await app.listen(Number(process.env.PORT ?? 8000), '127.0.0.1');
}
bootstrap();
