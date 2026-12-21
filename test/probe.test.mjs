import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rng, trapCases } from '../src/probe.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const c = (method, url, body) => ({ method, url, headers: {}, body, response: { status: 200 } });

test('traps vary data segments and query values, never resource names; writes only with unsafe', () => {
  const urls = trapCases([c('GET', '/api/users/1'), c('GET', '/api/users?q=ada'), c('POST', '/api/users', '{"name":"x"}')]).map((t) => t.url);
  assert.ok(urls.includes('/api/users/9007199254740993'));
  assert.ok(urls.includes('/api/users?q=%C4%B0stanbul'));
  assert.ok(urls.includes('/api/users')); // q dropped
  assert.ok(urls.includes('/api/users?q=ada&q=ada'));
  assert.ok(!urls.some((u) => u.startsWith('/api/%')), 'resource names are not replaced');
  assert.ok(!urls.includes('/__nestjs-anything-missing'), 'unknown routes are opt-in');
  const unsafe = trapCases([c('POST', '/api/users', '{"name":"x"}')].map((x) => ({ ...x, headers: { 'content-type': 'application/json' } })), { unsafe: true });
  assert.ok(unsafe.some((t) => t.body === '{"name":null}'));
  assert.ok(unsafe.some((t) => t.body === '{'));
});

test('held-out randomness is reproducible from the seed', () => {
  const a = rng(42);
  const b = rng(42);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
});

test('mutate finds deterministic edit sites in port files, not in main/module/specs', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { mutationSites } = await import('../src/mutate.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-mut-'));
  fs.writeFileSync(path.join(dir, 'users.service.ts'), "import { x } from 'y';\nexport const ok = (q: string) => q.includes('@') && q.length > 3;\n");
  fs.writeFileSync(path.join(dir, 'main.ts'), 'const a = 1 === 1;\n');
  fs.writeFileSync(path.join(dir, 'users.service.spec.ts'), 'expect(1 === 1);\n');
  const sites = mutationSites(dir).map((s) => s.to);
  assert.deepEqual(sites, ["export const ok = (q: string) => q.includes('@') && q.length >= 3;", "export const ok = (q: string) => q.includes('@') || q.length > 3;", "export const ok = (q: string) => q.startsWith('@') && q.length > 3;"]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('mutate --capture: a port that generates random ids passes its baseline when ids are bound', async () => {
  const { mutate } = await import('../src/mutate.mjs');
  const { record } = await import('../src/record.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-mutate-capture-'));
  // The same app serves as legacy and port: POST answers a new random id, GET reads it back.
  const appSrc = `const http = require('http'); const ids = new Set();
module.exports = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.method === 'POST') { const id = Math.random().toString(36).slice(2); ids.add(id); res.statusCode = 201; return res.end(JSON.stringify({ id })); }
  const id = req.url.split('/').pop(); res.statusCode = ids.has(id) ? 200 : 404; res.end(JSON.stringify(ids.has(id) ? { id } : { error: 'nope' }));
});
if (require.main === module) module.exports.listen(process.env.PORT, '127.0.0.1');`;
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'app.js'), appSrc);
  fs.writeFileSync(path.join(dir, 'src', 'x.ts'), 'export const one = (a: number) => a === 1;\n');
  const legacy = (await import(pathToFileURL(path.join(dir, 'app.js')).href)).default.listen(0);
  await new Promise((r) => legacy.once('listening', r));
  const rec = path.join(dir, 'rec.jsonl');
  const r = await record({ target: `http://127.0.0.1:${legacy.address().port}`, port: 0, out: rec });
  const base = `http://127.0.0.1:${r.server.address().port}`;
  const { id } = await (await fetch(`${base}/items`, { method: 'POST' })).json();
  await (await fetch(`${base}/items/${id}`)).text();
  await r.stop();
  legacy.close();
  const opts = { nest: dir, recording: rec, start: 'node app.js', limit: 1, log: () => {} };
  await assert.rejects(mutate(opts), /does not pass/);
  const m = await mutate({ ...opts, capture: ['id'] });
  assert.equal(m.tried, 1);
  assert.equal(m.surviving, 1); // app.js never reads src/x.ts: the mutant changes nothing
});

test('traps: a URL with thousands of query params stays within the budget (no stack overflow, no millions of traps)', () => {
  const t = trapCases([c('GET', '/clean?p=a' + '&'.repeat(10000))], { max: 50 });
  assert.equal(t.length, 50);
});
