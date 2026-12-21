import { Application, Router } from 'jsr:@oak/oak';
import * as db from './db.js';

const router = new Router({ prefix: '/api/users' });
router.get('/', (ctx) => { ctx.response.body = db.list(); });
router.get('/:id', (ctx) => {
  const user = db.find(Number(ctx.params.id));
  if (!user) { ctx.response.status = 404; ctx.response.body = { error: 'not found' }; return; }
  ctx.response.body = user;
});

const app = new Application();
app.use(router.routes());
await app.listen({ port: Number(Deno.env.get('PORT') ?? 3000) });
