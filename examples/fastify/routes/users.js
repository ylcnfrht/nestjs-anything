const db = require('../db');

module.exports = async function users(fastify) {
  fastify.get('/', async () => db.list());
  fastify.route({
    method: 'GET',
    url: '/:id',
    handler: async (req, reply) => {
      const user = db.find(Number(req.params.id));
      if (!user) return reply.code(404).send({ error: 'not found' });
      return user;
    },
  });
  fastify.route({ method: ['POST', 'PUT'], url: '/', handler: async (req, reply) => reply.code(201).send(db.add(req.body)) });
};
