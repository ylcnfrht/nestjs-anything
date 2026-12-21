import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { JsonServerExceptionFilter } from './http/json-server.filter';
import { cors, decodableParams, doubleSlash, jsonBody, publicFiles } from './http/middleware';

// Usage: node dist/main.js db.json   (PORT, default 3000)
// NEST_VARIANT=wrong keeps Nest's own JSON body parser: a deliberate mistake for the demo in
// scripts/try-json-server.mjs (malformed bodies then get Nest's 400 instead of json-server's 500).
async function bootstrap() {
  const wrong = process.env.NEST_VARIANT === 'wrong';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: wrong, logger: ['error', 'warn'] });
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(doubleSlash, publicFiles(), cors);
  if (!wrong) app.use(jsonBody);
  app.use(decodableParams);
  app.useGlobalFilters(new JsonServerExceptionFilter());
  await app.listen(Number(process.env.PORT ?? 3000), '127.0.0.1');
}
bootstrap();
