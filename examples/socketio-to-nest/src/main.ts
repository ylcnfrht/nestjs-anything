import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

// No useWebSocketAdapter: @nestjs/platform-socket.io (IoAdapter) is Nest's default.
async function bootstrap() {
  const app = await NestFactory.create(AppModule, { logger: ['error', 'warn'] });
  await app.listen(Number(process.env.PORT ?? 3001), '127.0.0.1');
}
bootstrap();
