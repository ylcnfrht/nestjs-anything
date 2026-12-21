const Koa = require('koa');
const Router = require('@koa/router');
const db = require('./db');

const router = new Router({ prefix: '/api/users' });
router.get('/', (ctx) => { ctx.body = db.list(); });
router.get('/:id', (ctx) => {
  const user = db.find(Number(ctx.params.id));
  if (!user) { ctx.status = 404; ctx.body = { error: 'not found' }; return; }
  ctx.body = user;
});

new Koa().use(router.routes()).listen(process.env.PORT || 3000);
