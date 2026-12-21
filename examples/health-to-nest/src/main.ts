// ported from: app.js (examples/express), app.ts (examples/elysia-health)
// The same NestJS app on three HTTP adapters: ADAPTER=express (default), fastify or node (node:http).
// FROM names the legacy app whose answers it keeps: express (default; every JSON answer has an ETag) or elysia (none has).
import 'reflect-metadata';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { NodeAdapter } from '@nestjs/platform-node';
import { AppModule } from './app.module';
import { EtagInterceptor } from './etag.interceptor';

async function bootstrap() {
  const adapter = process.env.ADAPTER ?? 'express';
  // NEST_VARIANT=wrong (scripts/try-adapters.mjs only): the adapter's own defaults; the gate must refuse them.
  const wrong = process.env.NEST_VARIANT === 'wrong';
  const options = { logger: ['error', 'warn'] as ('error' | 'warn')[] };
  const app =
    // Express routes ignore a trailing slash; Fastify's do not unless told to.
    adapter === 'fastify' ? await NestFactory.create(AppModule, new FastifyAdapter(wrong ? {} : { routerOptions: { ignoreTrailingSlash: true } }), options)
    : adapter === 'node' ? await NestFactory.create(AppModule, new NodeAdapter(), options)
    : await NestFactory.create(AppModule, options);
  // Express sends an ETag itself; the other two need it added, and Express needs it turned off for a legacy app without one.
  const etag = (process.env.FROM ?? 'express') === 'express';
  if (etag && adapter !== 'express' && !wrong) app.useGlobalInterceptors(new EtagInterceptor(app.get(HttpAdapterHost)));
  if (!etag && adapter === 'express') (app as NestExpressApplication).set('etag', false);
  await app.listen(Number(process.env.PORT ?? 3001), '127.0.0.1');
}
bootstrap();
