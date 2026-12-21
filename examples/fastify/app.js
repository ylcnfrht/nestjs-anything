const fastify = require('fastify')();
const users = require('./routes/users');

fastify.get('/health', async () => ({ ok: true }));
fastify.register(users, { prefix: '/api/users' });
fastify.listen({ port: Number(process.env.PORT) || 3000 });
