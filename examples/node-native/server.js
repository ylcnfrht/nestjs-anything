const http = require('node:http');
const db = require('./db');

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

http
  .createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && pathname === '/health') {
      return send(res, 200, { ok: true });
    }
    if (pathname === '/api/users' && req.method === 'GET') {
      return send(res, 200, db.list());
    }
    send(res, 404, { error: 'not found' });
  })
  .listen(process.env.PORT || 3000);
