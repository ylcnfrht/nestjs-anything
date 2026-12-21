import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { record } from '../src/record.mjs';
import { gate } from '../src/gate.mjs';
import { FrameReader, OP, acceptUpgrade, connect, encodeFrame } from '../src/ws.mjs';
import { SseReader } from '../src/sse.mjs';
import { addPorted, readJsonl } from '../src/lib.mjs';
import { serve } from '../src/serve.mjs';

test('frames: encode/decode, masks, 16-bit lengths, fragments', () => {
  const got = [];
  const r = new FrameReader((m) => got.push(m));
  const big = 'x'.repeat(70000);
  const frames = Buffer.concat([encodeFrame(OP.text, 'hi', { mask: true }), encodeFrame(OP.text, big), encodeFrame(OP.text, 'ab', { fin: false }), encodeFrame(OP.cont, 'cd')]);
  for (let i = 0; i < frames.length; i += 999) r.push(frames.subarray(i, i + 999)); // arrives in pieces
  assert.deepEqual(got.map((m) => m.payload.toString()), ['hi', big, 'abcd']);
});

test('sse reader: events, multi-line data, ids, comments', () => {
  const got = [];
  const r = new SseReader((e) => got.push(e));
  r.push(': keep-alive\n\nevent: tick\nid: 1\ndata: {"n":1}\n\ndata: a\nda');
  r.push('ta: b\n\n');
  assert.deepEqual(got, [{ event: 'tick', data: '{"n":1}', id: '1' }, { data: 'a\nb' }]);
});

// A chat over WebSocket (JSON messages) and a counter over SSE; `variant` changes one thing.
function app(variant = {}) {
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/events')) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      let n = 0;
      const t = setInterval(() => {
        n++;
        res.write(`event: tick\nid: ${n}\ndata: ${JSON.stringify(variant.sse ? variant.sse(n) : { n, even: n % 2 === 0 })}\n\n`);
      }, 10);
      return req.on('close', () => clearInterval(t));
    }
    res.writeHead(404).end();
  });
  server.on('upgrade', (req, socket) => {
    if (!req.url.startsWith('/chat')) return socket.end('HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n');
    const ws = acceptUpgrade(req, socket);
    ws.send(JSON.stringify({ type: 'welcome', room: 'lobby' }));
    const reader = new FrameReader(({ opcode, payload }) => {
      if (opcode === OP.close) return ws.close(1000);
      const msg = JSON.parse(payload.toString());
      const text = variant.echo ? variant.echo(msg.text) : msg.text.toUpperCase();
      ws.send(variant.keys ? JSON.stringify({ text, type: 'echo' }) : JSON.stringify({ type: 'echo', text }));
    });
    socket.on('data', (d) => reader.push(d));
    socket.on('error', () => {});
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

test('WebSocket and SSE: recorded through the proxy, replayed against the port, differences caught', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-rt-'));
  const legacy = await app();
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec });
  const proxy = `http://127.0.0.1:${server.address().port}`;

  const ws = await connect(proxy, '/chat?room=lobby');
  await ws.waitFor(1, 1000);
  ws.send({ text: JSON.stringify({ text: 'hi' }) });
  await ws.waitFor(2, 1000);
  ws.send({ text: JSON.stringify({ text: 'straße' }) });
  await ws.waitFor(3, 1000);
  ws.close();
  const sse = await fetch(`${proxy}/events`);
  const reader = sse.body.getReader();
  let text = '';
  while ((text.match(/\n\n/g) ?? []).length < 3) text += new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  await new Promise((r) => setTimeout(r, 100));
  await stop();

  const cases = readJsonl(rec);
  const wsCase = cases.find((c) => c.type === 'ws');
  assert.deepEqual(wsCase.messages.map((m) => m.dir), ['in', 'out', 'in', 'out', 'in']);
  assert.equal(JSON.parse(wsCase.messages[4].text).text, 'STRASSE');
  const sseCase = cases.find((c) => c.response.events);
  assert.ok(sseCase.response.events.length >= 3);
  assert.equal(sseCase.response.events[0].event, 'tick');

  const ports = { good: await app(), echo: await app({ echo: (s) => s.toLocaleUpperCase('tr') }), keys: await app({ keys: true }), sse: await app({ sse: (n) => ({ n, even: n % 2 === 1 }) }) };
  t.after(() => [legacy, ...Object.values(ports)].forEach((p) => (p.server.close(), p.server.closeAllConnections())) || fs.rmSync(dir, { recursive: true, force: true }));

  const ok = await gate({ recording: rec, target: ports.good.url });
  assert.equal(ok.ok, true, JSON.stringify(ok.failures.map((f) => f.diff)));
  const echo = await gate({ recording: rec, target: ports.echo.url });
  assert.deepEqual([echo.failures[0].diff.kind, echo.failures[0].diff.at], ['ws', 'ws[1].text']);
  const keys = await gate({ recording: rec, target: ports.keys.url });
  assert.equal(keys.failures[0].diff.class, 'key-order');
  const sseBad = await gate({ recording: rec, target: ports.sse.url });
  assert.deepEqual([sseBad.failures[0].diff.kind, sseBad.failures[0].diff.at], ['sse', 'sse[0].data.even']);
});

test('serve: WebSocket upgrades and event streams go to Nest once ported, to legacy before', async (t) => {
  const legacy = await app();
  const nest = await app({ echo: (s) => `nest:${s}` });
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'na-door-'));
  const { server: door, stats } = await serve({ nest: nest.url, legacy: legacy.url, port: 0, cwd });
  t.after(() => [legacy.server, nest.server, door].forEach((s) => (s.close(), s.closeAllConnections())) || fs.rmSync(cwd, { recursive: true, force: true }));
  const url = `http://127.0.0.1:${door.address().port}`;
  const echo = async () => {
    const ws = await connect(url, '/chat');
    await ws.waitFor(1, 1000);
    ws.send({ text: '{"text":"a"}' });
    await ws.waitFor(2, 1000);
    ws.close();
    return JSON.parse(ws.messages[1].text).text;
  };
  assert.equal(await echo(), 'A');
  addPorted({ method: 'GET', path: '/chat' }, cwd);
  assert.equal(await echo(), 'nest:a');
  const res = await fetch(`${url}/events`);
  const reader = res.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  await reader.cancel();
  assert.match(first, /event: tick/);
  assert.equal(stats.nest, 1);
});
