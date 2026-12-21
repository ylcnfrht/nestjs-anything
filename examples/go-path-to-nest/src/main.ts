import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { serveMux } from './go/http';

// Usage: node dist/main.js   (PORT, default 3001). NEST_VARIANT=wrong: see src/go/path.ts.
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false, logger: ['error', 'warn'] });
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(serveMux(['/clean', '/base', '/dir', '/ext', '/isabs', '/split', '/join', '/match']));
  await app.listen(Number(process.env.PORT ?? 3001), '127.0.0.1');
}
bootstrap();
