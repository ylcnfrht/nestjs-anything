import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resourceOf, serveUi, snapshot } from '../src/ui.mjs';
import { appendAudit, appendEvent } from '../src/confidence.mjs';

test('ui: token required, state from the files, live change events when the recording grows', async (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'na-ui-'));
  const rec = path.join(cwd, 'rec.jsonl');
  const c = (url, extra = {}) => JSON.stringify({ method: 'GET', url, headers: {}, body: '', response: { status: 200, contentType: 'application/json', body: '{"a":1}' }, ...extra }) + '\n';
  fs.writeFileSync(rec, c('/users/1') + JSON.stringify({ type: 'ws', method: 'GET', url: '/chat', headers: {}, response: { status: 101 }, messages: [{ dir: 'in', text: '{}' }] }) + '\n');
  appendAudit({ cmd: 'gate', recordingPath: path.resolve(rec), route: null, ok: false, passed: 1, total: 2, checks: [], failures: [{ method: 'WS', url: '/chat', kind: 'ws', at: 'ws[0]' }] }, cwd);
  appendEvent({ run: 'r1', route: 'GET /users/:id', agent: 'claude', rounds: 3, type: 'gate', round: 1, ok: false, passed: 1, total: 2 }, cwd);

  const s = snapshot({ recording: rec, cwd });
  assert.deepEqual(s.recording.counts, { http: 1, ws: 1, socketio: 0, sse: 0, graphql: 0, trap: 0 });
  assert.equal(s.routes.find((r) => r.key === 'WS /chat').status, 'failing');
  assert.equal(s.runs[0].steps[0].passed, 1);

  const ui = await serveUi({ port: 0, recording: rec, cwd });
  t.after(() => (ui.close(), fs.rmSync(cwd, { recursive: true, force: true })));
  const base = `http://127.0.0.1:${ui.server.address().port}`;
  assert.equal((await fetch(`${base}/api/state`)).status, 403);
  assert.match(await (await fetch(base + '/')).text(), /nestjs-anything · live/);
  assert.equal((await (await fetch(`${base}/api/state`, { headers: { 'x-token': ui.token } })).json()).recording.cases, 2);

  const res = await fetch(`${base}/api/live?t=${ui.token}`);
  const reader = res.body.getReader();
  fs.appendFileSync(rec, c('/users/2'));
  let text = '';
  const until = Date.now() + 4000;
  while (!text.includes('event: change') && Date.now() < until) text += new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  assert.match(text, /event: change/);
});

test('ui: project tree lists both apps and links files about the same resource', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'na-tree-'));
  const put = (f, text) => (fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true }), fs.writeFileSync(path.join(cwd, f), text));
  put('legacy/src/main/java/app/UserController.java', '@RestController\nclass UserController {\n  @GetMapping("/users")\n  List<User> all() { return null; }\n}\n');
  put('legacy/target/Junk.java', 'class Junk {}');
  put('nest/src/users/users.controller.ts', 'export class UsersController {}\n');
  put('nest/package.json', '{}');
  put('nest/node_modules/x/index.js', '');
  fs.mkdirSync(path.join(cwd, '.nestjs-anything'));
  fs.writeFileSync(path.join(cwd, '.nestjs-anything', 'config.json'), JSON.stringify({ framework: 'spring', nest: 'nest', legacy: 'legacy' }));
  try {
    const t = snapshot({ cwd }).tree;
    assert.deepEqual(t.nest.map((f) => f.path).sort(), ['package.json', 'src/users/users.controller.ts']);
    assert.deepEqual(t.legacy.map((f) => f.path), ['src/main/java/app/UserController.java']);
    assert.equal(t.legacy[0].lines, 5);
    assert.equal(t.legacy[0].routes[0].path, '/users');
    assert.equal(t.legacy[0].status, 'untouched');
    assert.deepEqual(t.links, [{ legacy: 'src/main/java/app/UserController.java', nest: 'src/users/users.controller.ts' }]);
    for (const f of ['UsersController.cs', 'user.service.ts', 'users/views.py', 'user_routes.rs']) assert.equal(resourceOf(f), 'user', f);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('code viewer reads files inside the project only: no traversal, no dot-env, no symlinks, no binaries', async () => {
  const { readProjectFile } = await import('../src/ui.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'na-view-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(root, '.env'), 'SECRET=1');
  fs.writeFileSync(path.join(root, 'bin.dat'), Buffer.from([1, 0, 2]));
  fs.symlinkSync('/etc/hosts', path.join(root, 'link.txt'));
  assert.equal(readProjectFile(root, 'src/a.ts').content, 'export const a = 1;\n');
  assert.equal(readProjectFile(root, '../../etc/passwd').error, 'outside the project folder');
  assert.equal(readProjectFile(root, '.env').error, 'not shown');
  assert.equal(readProjectFile(root, 'bin.dat').error, 'binary file');
  assert.equal(readProjectFile(root, 'link.txt').error, 'not a file');
  assert.equal(readProjectFile(root, 'node_modules/x.js').error, 'not shown');
});

test('a "ported from:" comment links a Nest file to exactly those legacy files', async () => {
  const { snapshot } = await import('../src/ui.mjs');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'na-pf-'));
  const legacy = path.join(cwd, 'legacy', 'src');
  const nest = path.join(cwd, 'nest', 'src');
  fs.mkdirSync(legacy, { recursive: true });
  fs.mkdirSync(nest, { recursive: true });
  fs.writeFileSync(path.join(legacy, 'ArticleApi.java'), 'class ArticleApi {}\n');
  fs.writeFileSync(path.join(legacy, 'ArticleFavoriteApi.java'), 'class ArticleFavoriteApi {}\n');
  fs.writeFileSync(path.join(legacy, 'Article.java'), 'class Article {}\n');
  fs.writeFileSync(path.join(nest, 'articles.controller.ts'), '// ported from: ArticleApi.java, src/ArticleFavoriteApi.java\nexport class X {}\n');
  fs.mkdirSync(path.join(cwd, '.nestjs-anything'));
  fs.writeFileSync(path.join(cwd, '.nestjs-anything', 'config.json'), JSON.stringify({ source: 'java', framework: 'spring', legacy: 'legacy', nest: path.join(cwd, 'nest') }));
  const t = snapshot({ cwd }).tree;
  const of = t.links.filter((l) => l.nest === 'src/articles.controller.ts').map((l) => l.legacy).sort();
  assert.deepEqual(of, ['src/ArticleApi.java', 'src/ArticleFavoriteApi.java']);
  assert.ok(t.links.every((l) => l.nest !== 'src/articles.controller.ts' || l.declared));
});
