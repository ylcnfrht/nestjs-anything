import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { record } from '../src/record.mjs';
import { fuzz } from '../src/fuzz.mjs';
import { gate } from '../src/gate.mjs';
import { readJsonl } from '../src/lib.mjs';

const app = (check) =>
  new Promise((r) => {
    const s = http.createServer((req, res) => {
      const q = new URL(req.url, 'http://x').searchParams.get('q') ?? '';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ q, ok: check(q) }));
    });
    s.listen(0, '127.0.0.1', () => r({ s, url: `http://127.0.0.1:${s.address().port}` }));
  });

test('fuzz finds what a port gets wrong outside the recording, and --keep turns it into cases', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-fuzz-'));
  const legacy = await app((q) => q.includes('@'));
  const port = await app((q) => q === 'a@b' || q === 'plain' ? q.includes('@') : false); // right only on recorded inputs
  t.after(() => [legacy, port].forEach((a) => (a.s.close(), a.s.closeAllConnections())) || fs.rmSync(dir, { recursive: true, force: true }));
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec });
  for (const q of ['a@b', 'plain']) await (await fetch(`http://127.0.0.1:${server.address().port}/check?q=${q}`)).text();
  await stop();

  assert.equal((await gate({ recording: rec, target: port.url })).ok, true, 'the recording alone cannot tell');
  const r = await fuzz({ recording: rec, target: port.url, legacy: legacy.url, seconds: 2, keep: true, seed: 3 });
  assert.ok(r.findings.length >= 1, JSON.stringify(r));
  assert.equal(r.findings[0].diff.at, '$.ok');
  assert.equal(readJsonl(rec).filter((c) => c.source === 'fuzz').length, r.kept);
  assert.equal((await gate({ recording: rec, target: port.url })).ok, false, 'the kept findings now fail the port');
});

test('fuzz: a redirect to each server\'s own address is the same answer', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-fuzz-redirect-'));
  const app = () => http.createServer((req, res) => (req.url.endsWith('/') && req.url !== '/' ? (res.writeHead(307, { location: `http://${req.headers.host}${req.url.slice(0, -1)}` }), res.end()) : (res.writeHead(200, { 'content-type': 'application/json' }), res.end('{"ok":true}'))));
  const [legacy, port] = [app(), app()];
  const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));
  const [legacyUrl, portUrl] = [await listen(legacy), await listen(port)];
  t.after(() => [legacy, port].forEach((s) => s.close()) || fs.rmSync(dir, { recursive: true, force: true }));
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacyUrl, port: 0, out: rec, redact: [] });
  for (const u of ['/items/', '/items/a/', '/items?x=1']) await fetch(`http://127.0.0.1:${server.address().port}${u}`, { redirect: 'manual' });
  await stop();
  const f = await fuzz({ recording: rec, target: portUrl, legacy: legacyUrl, seconds: 1, seed: 7 });
  assert.ok(f.tried > 0);
  assert.deepEqual(f.findings, []);
});
