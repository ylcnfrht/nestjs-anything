import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { record } from '../src/record.mjs';
import { gate } from '../src/gate.mjs';

// An order API that generates uuids: no two runs agree on an id.
function orders({ item = (b) => b.item } = {}) {
  const db = new Map();
  return http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const send = (status, v, h = {}) => (res.writeHead(status, { 'content-type': 'application/json', ...h }), res.end(JSON.stringify(v)));
    if (req.method === 'POST') {
      const id = crypto.randomUUID();
      const b = JSON.parse(body);
      db.set(id, { id, item: item(b), qty: 1 });
      return send(201, db.get(id), { location: `/orders/${id}` });
    }
    const id = req.url.split('/')[2];
    return db.has(id) ? send(200, db.get(id)) : send(404, { error: 'no order' });
  });
}
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));

test('--capture binds generated ids, so create-then-read flows replay against the port', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-flow-'));
  const legacy = orders();
  const legacyUrl = await listen(legacy);
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacyUrl, port: 0, out: rec });
  const proxy = `http://127.0.0.1:${server.address().port}`;
  const created = await (await fetch(`${proxy}/orders`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"item":"tea"}' })).json();
  await (await fetch(`${proxy}/orders/${created.id}`)).text();
  await stop();

  const good = orders();
  const bad = orders({ item: (b) => b.item.toUpperCase() });
  const [goodUrl, badUrl] = [await listen(good), await listen(bad)];
  t.after(() => [legacy, good, bad].forEach((s) => s.close()) || fs.rmSync(dir, { recursive: true, force: true }));

  const without = await gate({ recording: rec, target: goodUrl });
  assert.equal(without.ok, false, 'uuids differ without --capture');
  const r = await gate({ recording: rec, target: goodUrl, capture: ['id'] });
  assert.equal(r.ok, true, JSON.stringify(r.failures.map((f) => f.diff)));
  assert.match(r.loosened.join(), /--capture id/);
  const wrong = await gate({ recording: rec, target: badUrl, capture: ['id'] });
  assert.equal(wrong.failures[0].diff.at, '$.item', 'a real difference still fails');
});

test('--db-dump: a port that answers right but writes the wrong row fails', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-db-'));
  // Each app keeps its "database" in its own JSON file; the dump command prints it.
  const app = (file, store = (n) => n) => {
    fs.writeFileSync(file, '[]');
    return http.createServer(async (req, res) => {
      let body = '';
      for await (const c of req) body += c;
      const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (req.method === 'POST') {
        const { name } = JSON.parse(body);
        rows.push({ id: rows.length + 1, name: store(name) });
        fs.writeFileSync(file, JSON.stringify(rows));
        res.writeHead(201, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ id: rows.length, name }));
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(rows.length));
    });
  };
  const [legacyDb, goodDb, badDb] = ['legacy', 'good', 'bad'].map((n) => path.join(dir, `${n}.json`));
  const legacy = app(legacyDb);
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: await listen(legacy), port: 0, out: rec, dbDump: `cat ${JSON.stringify(legacyDb)}` });
  await (await fetch(`http://127.0.0.1:${server.address().port}/users`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"Ada"}' })).text();
  await stop();
  const good = app(goodDb);
  const bad = app(badDb, (n) => n.toLowerCase());
  const [goodUrl, badUrl] = [await listen(good), await listen(bad)];
  t.after(() => [legacy, good, bad].forEach((s) => s.close()) || fs.rmSync(dir, { recursive: true, force: true }));

  assert.match((await gate({ recording: rec, target: goodUrl })).loosened.join(), /pass --db-dump/);
  fs.writeFileSync(goodDb, '[]');
  assert.equal((await gate({ recording: rec, target: goodUrl, dbDump: `cat ${JSON.stringify(goodDb)}`, dbReset: `echo [] > ${JSON.stringify(goodDb)}` })).ok, true);
  const r = await gate({ recording: rec, target: badUrl, dbDump: `cat ${JSON.stringify(badDb)}` });
  assert.deepEqual([r.failures[0].diff.kind, r.failures[0].diff.at], ['db', '$db[0].name']);
});
