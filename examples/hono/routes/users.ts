import { Hono } from 'hono';
import * as db from '../db.js';

const users = new Hono();
users.get('/', (c) => c.json(db.list()));
users.get('/:id', (c) => {
  const user = db.find(Number(c.req.param('id')));
  return user ? c.json(user) : c.json({ error: 'not found' }, 404);
});
users.post('/', async (c) => c.json(db.add(await c.req.json()), 201));

export default users;
