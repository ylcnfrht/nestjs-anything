import * as db from './db.js';

Deno.serve({ port: Number(Deno.env.get('PORT') ?? 3000) }, (req) => {
  const url = new URL(req.url);
  if (url.pathname === '/health') {
    return Response.json({ ok: true });
  }
  if (req.method === 'GET' && url.pathname === '/api/users') {
    return Response.json(db.list());
  }
  return Response.json({ error: 'not found' }, { status: 404 });
});
