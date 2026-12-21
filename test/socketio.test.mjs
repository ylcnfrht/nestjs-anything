import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { record } from '../src/record.mjs';
import { gate } from '../src/gate.mjs';
import { FrameReader, OP, acceptUpgrade, connect } from '../src/ws.mjs';
import { decodePacket, encodePacket, appUrl } from '../src/socketio.mjs';
import { readJsonl } from '../src/lib.mjs';

test('socket.io packets: namespaces, ack ids, data; transport params dropped from the URL', () => {
  // socket.io packets come inside engine.io message packets ("4" + packet); the decoder takes the inner one.
  assert.deepEqual(decodePacket('2/chat,7["say",{"t":1}]'), { type: 'event', nsp: '/chat', id: 7, data: '["say",{"t":1}]' });
  assert.deepEqual(decodePacket('0'), { type: 'connect', nsp: '/' });
  assert.equal(encodePacket({ type: 'ack', nsp: '/chat', id: 7, data: '["ok"]' }), '3/chat,7["ok"]');
  assert.equal(appUrl('/socket.io/?EIO=4&transport=polling&t=abc&sid=x&room=lobby'), '/socket.io/?room=lobby');
});

// A minimal socket.io v4 server over the WebSocket transport; `variant` changes one behavior.
function sioServer(variant = {}) {
  const server = http.createServer((req, res) => res.writeHead(400).end());
  server.on('upgrade', (req, socket) => {
    const ws = acceptUpgrade(req, socket);
    ws.send('0' + JSON.stringify({ sid: crypto.randomUUID(), upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1e6 }));
    const reader = new FrameReader(({ opcode, payload }) => {
      if (opcode === OP.close) return ws.close(1000);
      const text = payload.toString();
      if (text[0] !== '4') return;
      const p = decodePacket(text.slice(1));
      if (p.type === 'connect') return ws.send('4' + encodePacket({ type: 'connect', nsp: p.nsp, data: JSON.stringify({ sid: crypto.randomUUID() }) }));
      const [event, arg] = JSON.parse(p.data);
      if (p.id != null) return ws.send('4' + encodePacket({ type: 'ack', nsp: p.nsp, id: p.id, data: JSON.stringify([variant.ack ?? { ok: true, event }]) }));
      ws.send('4' + encodePacket({ type: 'event', nsp: p.nsp, data: JSON.stringify(['said', { text: variant.upper ? arg.toLocaleUpperCase('tr') : arg.toUpperCase() }]) }));
    });
    socket.on('data', (d) => reader.push(d));
    socket.on('error', () => {});
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

test('socket.io: a session recorded through the proxy replays against the port; differences caught', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-sio-'));
  const legacy = await sioServer();
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec });
  const ws = await connect(`http://127.0.0.1:${server.address().port}`, '/socket.io/?EIO=4&transport=websocket&room=lobby');
  await ws.waitFor(1, 1000); // engine.io open
  for (const [i, m] of ['40/chat,', '42/chat,["say","hi"]', '42/chat,3["ping"]'].entries()) {
    ws.send({ text: m }); // engine.io "4" + socket.io packet
    await ws.waitFor(i + 2, 1000);
  }
  ws.close();
  await new Promise((r) => setTimeout(r, 50));
  await stop();

  const [c] = readJsonl(rec);
  assert.equal(c.type, 'socketio');
  assert.equal(c.url, '/socket.io/?room=lobby');
  assert.deepEqual(c.packets.map((p) => `${p.dir} ${p.type}`), ['out connect', 'in connect', 'out event', 'in event', 'out event', 'in ack']);

  const ports = { good: await sioServer(), upper: await sioServer({ upper: true }), ack: await sioServer({ ack: { event: 'ping', ok: true } }) };
  t.after(() => [legacy, ...Object.values(ports)].forEach((p) => (p.server.close(), p.server.closeAllConnections())) || fs.rmSync(dir, { recursive: true, force: true }));
  const ok = await gate({ recording: rec, target: ports.good.url });
  assert.equal(ok.ok, true, JSON.stringify(ok.failures.map((f) => f.diff)));
  const upper = await gate({ recording: rec, target: ports.upper.url });
  assert.deepEqual([upper.failures[0].diff.kind, upper.failures[0].diff.at, upper.failures[0].diff.got], ['socketio', 'sio[1][1].text', 'Hİ']);
  const ack = await gate({ recording: rec, target: ports.ack.url });
  assert.equal(ack.failures[0].diff.class, 'key-order');
  assert.equal((await gate({ recording: rec, target: ports.good.url, route: { method: 'WS', path: '/socket.io/' } })).total, 1);
});
