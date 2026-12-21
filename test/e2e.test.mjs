import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.mjs';
import { record } from '../src/record.mjs';
import { gate } from '../src/gate.mjs';
import { serve } from '../src/serve.mjs';
import { addPorted, readJsonl } from '../src/lib.mjs';
import { port } from '../src/port.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const example = path.join(here, '../examples/express');

function app(handler) {
  return new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, () => resolve({ s, url: `http://localhost:${s.address().port}` }));
  });
}
const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };

// Legacy: hasAt-style bug bait. Good port uses includes, bad port uses startsWith.
const legacyHandler = (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/check') return json(res, 200, { ok: u.searchParams.get('q').includes('@'), at: Date.now() });
  if (u.pathname === '/other') return json(res, 200, { from: 'legacy' });
  json(res, 404, { error: 'not found' });
};

test('analyze finds mounted routes and orders by deps', () => {
  const routes = analyze(example).map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(routes.sort(), ['GET /api/users', 'GET /api/users/:id', 'GET /health', 'POST /api/users'].sort());
});

test('record -> gate catches a wrong port, passes a right one, serve routes ported only', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nestjs-anything-'));
  const rec = path.join(tmp, 'rec.jsonl');
  const legacy = await app(legacyHandler);
  const { server: proxy, stop } = await record({ target: legacy.url, port: 0, out: rec });
  const proxyUrl = `http://localhost:${proxy.address().port}`;
  for (const q of ['plain', 'a@b']) await (await fetch(`${proxyUrl}/check?q=${q}`)).text();
  assert.equal((await stop()).ok, true);
  assert.equal(fs.readFileSync(rec, 'utf8').trim().split('\n').length, 2);

  const bad = await app((req, res) => json(res, 200, { ok: new URL(req.url, 'http://x').searchParams.get('q').startsWith('@'), at: 1 }));
  const good = await app((req, res) => json(res, 200, { ok: new URL(req.url, 'http://x').searchParams.get('q').includes('@'), at: 1 }));
  const route = { method: 'GET', path: '/check' };
  t.after(() => [legacy, bad, good].forEach((a) => a.s.close()));

  const badRes = await gate({ recording: rec, target: bad.url, route, ignore: ['at'] });
  assert.equal(badRes.passed, 1);
  assert.equal(badRes.failures[0].diff.at, '$.ok');
  assert.equal((await gate({ recording: rec, target: good.url, route, ignore: ['at'] })).failures.length, 0);
  // Without ignoring the volatile field, the timestamp must fail.
  assert.equal((await gate({ recording: rec, target: good.url, route })).failures.length, 2);

  addPorted(route, tmp);
  const { server: door, stats } = await serve({ nest: good.url, legacy: legacy.url, port: 0, cwd: tmp });
  const doorUrl = `http://localhost:${door.address().port}`;
  assert.deepEqual(await (await fetch(`${doorUrl}/other`)).json(), { from: 'legacy' });
  assert.equal((await (await fetch(`${doorUrl}/check?q=a@b`)).json()).at, 1); // came from Nest
  assert.deepEqual(stats, { nest: 1, fallback: 1, shadow: { matched: 0, mismatched: 0, errors: 0 } });
  door.close();

  // Journal + shadow: fallbacks are saved as a recording; safe ones are also compared with Nest.
  const journal = path.join(tmp, 'fallbacks.jsonl');
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'door-')); // nothing ported: everything falls back
  const { server: door2, stats: s2 } = await serve({ nest: good.url, legacy: legacy.url, port: 0, cwd: fresh, journal, shadow: true });
  await (await fetch(`http://localhost:${door2.address().port}/check?q=a@b`)).text();
  for (let i = 0; i < 50 && s2.shadow.matched + s2.shadow.mismatched + s2.shadow.errors === 0; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(readJsonl(journal)[0].url, '/check?q=a@b');
  assert.equal(s2.shadow.mismatched, 1, 'the timestamp differs between legacy and Nest');
  assert.equal(readJsonl(path.join(fresh, '.nestjs-anything/shadow-mismatches.jsonl'))[0].diff.at, '$.at');
  door2.close();
});

test('port writes a task with handler source and recorded examples', () => {
  const nest = fs.mkdtempSync(path.join(os.tmpdir(), 'nest-'));
  const rec = path.join(nest, 'rec.jsonl');
  fs.writeFileSync(rec, JSON.stringify({ method: 'GET', url: '/api/users/1', headers: {}, body: '', response: { status: 200, contentType: 'application/json', body: '{"id":1,"name":"Ada"}' } }) + '\n');
  port({ route: { method: 'GET', path: '/api/users/:id' }, legacy: example, nest, recording: rec });
  const task = fs.readFileSync(path.join(nest, '.nestjs-anything/tasks/GET-_api_users_id.md'), 'utf8');
  assert.match(task, /status\(404\)/);
  assert.match(task, /\{"id":1,"name":"Ada"\}/);
});

test('analyze fastify: shorthand, route() objects and register prefixes', () => {
  const routes = analyze(path.join(here, '../examples/fastify'), 'fastify').map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(routes.sort(), ['GET /api/users', 'GET /api/users/:id', 'GET /health', 'POST /api/users', 'PUT /api/users'].sort());
});

test('analyze native node: method/url checks in either order, block as source', () => {
  const routes = analyze(path.join(here, '../examples/node-native'), 'native');
  assert.deepEqual(routes.map((r) => `${r.method} ${r.path}`).sort(), ['GET /api/users', 'GET /health']);
  assert.match(routes.find((r) => r.path === '/health').source, /send\(res, 200, \{ ok: true \}\);\n\s*\}$/);
});

test('analyze rejects unknown frameworks', () => {
  assert.throws(() => analyze(example, 'cobol'), /unknown framework/);
});

test('port task carries runtime and package manager', () => {
  const nest = fs.mkdtempSync(path.join(os.tmpdir(), 'nest-'));
  port({ route: { method: 'GET', path: '/health' }, legacy: example, nest, runtime: 'deno', packageManager: 'pnpm' });
  const task = fs.readFileSync(path.join(nest, '.nestjs-anything/tasks/GET-_health.md'), 'utf8');
  assert.match(task, /Runtime: Deno 2\..*`pnpm build`.*`deno run -A dist\/main\.js`/);
  assert.match(task, /Package manager: pnpm\. Add dependencies with `pnpm add`/);
});

const list = (dir, fw) => analyze(path.join(here, '../examples', dir), fw).map((r) => `${r.method} ${r.path}`).sort();

test('analyze koa and oak: Router prefix applies to the file', () => {
  assert.deepEqual(list('koa', 'koa'), ['GET /api/users', 'GET /api/users/:id']);
  assert.deepEqual(list('oak', 'oak'), ['GET /api/users', 'GET /api/users/:id']);
});

test('analyze hono: app.route prefix across files', () => {
  assert.deepEqual(list('hono', 'hono'), ['GET /api/users', 'GET /api/users/:id', 'GET /health', 'POST /api/users']);
});

test('analyze elysia: chained calls and constructor prefix', () => {
  assert.deepEqual(list('elysia', 'elysia'), ['GET /api/users', 'GET /api/users/:id', 'POST /api/users']);
});

test('analyze Deno.serve: path-only checks count as any method', () => {
  assert.deepEqual(list('deno-native', 'native'), ['ALL /health', 'GET /api/users']);
});

test('forward sends an idempotent request once more when the server dropped the connection before answering', async () => {
  const { forward } = await import('../src/lib.mjs');
  const http = await import('node:http');
  let n = 0;
  const server = http.createServer((req, res) => {
    n++;
    if (n === 1) return req.socket.destroy(); // closed with no answer, like a dropped kept-alive socket
    res.end(`answer ${n}`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const got = await forward(base, 'GET', '/x', {}, Buffer.alloc(0));
    assert.equal(got.body.toString(), 'answer 2');
    n = 0;
    await assert.rejects(forward(base, 'POST', '/x', {}, Buffer.from('a'))); // a write is never sent twice
  } finally {
    server.close();
  }
});
