import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { driveInputs, inputsFromDocs, inputsFromTests, parseCurl, readInputs, sampleInputs } from '../src/inputs.mjs';

test('curl examples: methods, headers, JSON and form bodies, -G, line continuations; uploads skipped', () => {
  assert.deepEqual(parseCurl(`curl -X PATCH http://localhost:3000/posts/1 -H 'Content-Type: application/json' -d '{"title":"İstanbul"}'`), {
    method: 'PATCH', path: '/posts/1', headers: { 'Content-Type': 'application/json' }, body: '{"title":"İstanbul"}',
  });
  assert.deepEqual(parseCurl('$ curl "localhost:3000/posts?_sort=-views"'), { method: 'GET', path: '/posts?_sort=-views', headers: {} });
  assert.equal(parseCurl('curl -G localhost/x -d a=1 -d b=2').path, '/x?a=1&b=2');
  assert.equal(parseCurl('curl --json \'{"a":1}\' localhost/x').method, 'POST');
  assert.equal(parseCurl('curl -d name=ada localhost/x').headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(parseCurl('curl -F file=@a.png localhost/upload'), null);
  assert.equal(parseCurl('curl --version'), null);
});

test('inputs from docs: curl lines in Markdown with continuations, with where they came from', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-docs-'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'README.md'), '# API\n\n```sh\ncurl http://localhost:3000/posts\ncurl -X POST localhost:3000/posts \\\n  -H "Content-Type: application/json" \\\n  -d \'{"title":"a"}\'\n```\n');
  fs.writeFileSync(path.join(dir, 'docs', 'upload.md'), 'curl -F f=@x localhost/up\n');
  const { inputs, skipped } = inputsFromDocs(dir);
  assert.deepEqual(inputs.map((i) => `${i.method} ${i.path} ${i.body ?? ''}`.trim()), ['GET /posts', 'POST /posts {"title":"a"}']);
  assert.equal(inputs[1].name, 'README.md:5');
  assert.deepEqual(skipped, [path.join('docs', 'upload.md') + ':1']);
  fs.writeFileSync(path.join(dir, 'in.jsonl'), '{"path":"/a"}\n# comment\n{"method":"put","path":"/b","json":{"x":1}}\n');
  assert.deepEqual(readInputs(path.join(dir, 'in.jsonl')).map((i) => [i.method, i.headers['content-type'] ?? null]), [['GET', null], ['PUT', 'application/json']]);
});

test('sampling a test run keeps one of every request shape, then spreads the rest over the whole run', () => {
  const run = [...Array(300)].map((_, i) => ({ method: 'GET', url: `/users/${i}` })).concat([{ method: 'POST', url: '/users' }, { method: 'DELETE', url: '/users/7' }]);
  const picked = sampleInputs(run, { max: 20 });
  assert.equal(picked.length, 20);
  assert.ok(picked.some((c) => c.method === 'POST') && picked.some((c) => c.method === 'DELETE'));
  assert.ok(picked.some((c) => Number(c.url.split('/')[2]) > 150), 'not only the first requests');
});

test('inputs from tests: requests a Node test run sends to its own server (supertest-style) are captured', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-tests-'));
  fs.writeFileSync(path.join(dir, 'app.test.js'), `
    const http = require('http');
    const s = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => res.end(b || 'ok')); });
    s.listen(0, async () => {
      const u = 'http://127.0.0.1:' + s.address().port;
      await (await fetch(u + '/health')).text();
      await (await fetch(u + '/users', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Ada"}' })).text();
      s.close();
    });`);
  const r = await inputsFromTests({ command: 'node app.test.js', cwd: dir });
  assert.equal(r.exitCode, 0);
  assert.deepEqual(r.inputs.map((i) => `${i.method} ${i.path} ${i.body ?? ''}`.trim()), ['GET /health', 'POST /users {"name":"Ada"}']);
  assert.equal(r.inputs[1].headers.host, undefined);
});

test('inputs from docs: request lines in code blocks and .http files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-docs2-'));
  fs.writeFileSync(path.join(dir, 'README.md'), 'Not a request: GET /outside\n\n```\nGET /posts?views:gt=100\nDELETE /posts/1\n```\n');
  fs.writeFileSync(path.join(dir, 'api.http'), 'GET http://localhost:3000/health HTTP/1.1\n');
  assert.deepEqual(inputsFromDocs(dir).inputs.map((i) => `${i.method} ${i.path}`).sort(), ['DELETE /posts/1', 'GET /health', 'GET /posts?views:gt=100']);
});

test('driving inputs: a path starting with // reaches the server as a path, not a host', async () => {
  const seen = [];
  const server = http.createServer((req, res) => (seen.push(req.url), res.end('ok')));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const res = await driveInputs(`http://127.0.0.1:${server.address().port}`, [{ method: 'GET', path: '//clean?p=a' }]);
  server.close();
  assert.equal(res[0].status, 200);
  assert.deepEqual(seen, ['//clean?p=a']);
});

test('driving inputs: "save" keeps a value from a JSON answer and {{name}} uses it in later paths, headers and bodies', async () => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    seen.push(`${req.method} ${req.url} ${req.headers.authorization ?? '-'} ${body}`);
    res.setHeader('content-type', 'application/json');
    res.end(req.url === '/login' ? '{"user":{"token":"jwt.abc","id":7}}' : '{}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const inputs = readInputsFrom([
    { method: 'POST', path: '/login', json: {}, save: { token: 'user.token', uid: 'user.id', none: 'user.missing' } },
    { method: 'POST', path: '/users/{{uid}}', headers: { authorization: 'Token {{token}}' }, json: { id: '{{uid}}', other: '{{none}}' } },
  ]);
  const res = await driveInputs(`http://127.0.0.1:${server.address().port}`, inputs);
  server.close();
  assert.deepEqual(res.map((r) => r.status), [200, 200]);
  assert.equal(seen[1], 'POST /users/7 Token jwt.abc {"id":"7","other":"{{none}}"}');
  assert.equal(res[1].path, '/users/7');
});

function readInputsFrom(list) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'na-save-')), 'inputs.jsonl');
  fs.writeFileSync(f, list.map((l) => JSON.stringify(l)).join('\n'));
  return readInputs(f);
}
