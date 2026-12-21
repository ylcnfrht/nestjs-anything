import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { bench, printBench } from '../src/bench.mjs';

// /fast answers at once; /slow after `slowMs`; POST is a write and must never be sent.
const app = (slowMs, counts = {}) =>
  new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      counts[req.method] = (counts[req.method] ?? 0) + 1;
      const send = () => res.writeHead(req.url.startsWith('/gone') ? 500 : 200, { 'content-type': 'application/json' }).end('{"ok":true}');
      req.url.startsWith('/slow') ? setTimeout(send, slowMs) : send();
    }).listen(0, '127.0.0.1', () => resolve({ s, url: `http://127.0.0.1:${s.address().port}` }));
  });

test('bench: times safe requests on both apps, finds the slower route, counts wrong answers apart', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-bench-'));
  const rec = path.join(dir, 'rec.jsonl');
  const c = (method, url, status = 200) => JSON.stringify({ method, url, headers: {}, body: '', response: { status, contentType: 'application/json', body: '{"ok":true}' } });
  fs.writeFileSync(rec, [c('GET', '/fast'), c('GET', '/slow'), c('POST', '/fast'), c('GET', '/gone')].join('\n') + '\n');
  const counts = {};
  const [legacy, nest] = [await app(0, counts), await app(25, counts)];
  t.after(() => ([legacy, nest].forEach((a) => (a.s.close(), a.s.closeAllConnections())), fs.rmSync(dir, { recursive: true, force: true })));

  const r = await bench({ recording: rec, target: nest.url, legacy: legacy.url, seconds: 2, concurrency: 2, sliceMs: 200 });
  assert.equal(counts.POST, undefined, 'writes are not benchmarked');
  assert.equal(r.cases, 3);
  assert.ok(r.legacy.requests > 20 && r.nest.requests > 20 && r.nest.p95 >= 20, JSON.stringify([r.legacy, r.nest]));
  assert.deepEqual(r.slower.map((x) => x.route), ['GET /slow']);
  assert.equal(r.routes.find((x) => x.route === 'GET /fast').slower, false);
  // /gone was recorded 200 and now answers 500: not timed, however fast it is.
  assert.ok(r.nest.wrong > 0 && !r.routes.some((x) => x.route === 'GET /gone'));
  const lines = [];
  printBench(r, (l) => lines.push(l));
  assert.match(lines.join('\n'), /! GET \/slow/);
});
