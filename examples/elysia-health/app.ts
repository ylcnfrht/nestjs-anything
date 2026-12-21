import { Elysia } from 'elysia';

new Elysia().get('/health', () => ({ ok: true })).listen({ port: Number(process.env.PORT) || 3000, hostname: '127.0.0.1' });
