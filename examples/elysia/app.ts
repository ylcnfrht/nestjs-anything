import { Elysia } from 'elysia';
import * as db from './db.js';

new Elysia({ prefix: '/api/users' })
  .get('/', () => db.list())
  .get('/:id', ({ params, set }) => {
    const user = db.find(Number(params.id));
    if (!user) {
      set.status = 404;
      return { error: 'not found' };
    }
    return user;
  })
  .post('/', ({ body, set }) => {
    set.status = 201;
    return db.add(body);
  })
  .listen(Number(process.env.PORT) || 3000);
