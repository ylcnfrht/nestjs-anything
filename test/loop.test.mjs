import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { record } from '../src/record.mjs';
import { agentCommand, portLoop } from '../src/loop.mjs';

const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });

test('agent commands: claude and codex headless with the model, anything else through the shell', () => {
  assert.deepEqual(agentCommand('claude', 'opus'), ['claude', ['-p', '--permission-mode', 'acceptEdits', '--model', 'opus']]);
  assert.deepEqual(agentCommand('codex'), ['codex', ['exec', '--full-auto', '-']]);
  assert.equal(agentCommand('my-agent --fast')[2].shell, true);
});

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-loop-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const legacyDir = path.join(dir, 'legacy');
  fs.mkdirSync(legacyDir);
  fs.writeFileSync(path.join(legacyDir, 'app.js'), "app.get('/users/:id', show);\n");
  const legacy = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: Number(req.url.split('/')[2]), name: 'user' }));
  });
  await new Promise((r) => legacy.listen(0, '127.0.0.1', r));
  t.after(() => legacy.close());
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: `http://127.0.0.1:${legacy.address().port}`, port: 0, out: rec, legacy: legacyDir });
  for (const id of [1, 2]) await (await fetch(`http://127.0.0.1:${server.address().port}/users/${id}`)).text();
  await stop();
  // The "Nest app": serves whatever expression the agent wrote to answer.js.
  const nest = path.join(dir, 'nest');
  fs.mkdirSync(nest);
  fs.writeFileSync(path.join(nest, 'server.js'), `require('http').createServer((req, res) => { const id = Number(req.url.split('/')[2]); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(require('./answer.js')(id))); }).listen(process.env.PORT, '127.0.0.1');\n`);
  return { dir, rec, legacyDir, nest };
}

test('agent loop: the gate result goes back to the agent until the port passes', async (t) => {
  const { rec, legacyDir, nest } = await setup(t);
  // Fake agent: a wrong port first (key order), the right one once it is told what differs.
  fs.writeFileSync(path.join(nest, 'agent.js'), `const fs = require('fs');
const p = fs.readFileSync(0, 'utf8');
const fixed = p.includes('does not pass yet') && p.includes('key-order');
fs.writeFileSync('answer.js', fixed ? 'module.exports = (id) => ({ id, name: "user" })' : 'module.exports = (id) => ({ name: "user", id })');
fs.appendFileSync('prompts.log', p.length + '\\n');
`);
  const agent = 'node agent.js';
  const port = await freePort();
  const r = await portLoop({ route: { method: 'GET', path: '/users/:id' }, legacy: legacyDir, nest, recording: rec, agent, target: `http://127.0.0.1:${port}`, start: `PORT=${port} node server.js`, rounds: 3, log: () => {} });
  assert.equal(r.status, 'passed');
  assert.equal(r.round, 2);
  assert.equal(fs.readFileSync(path.join(nest, 'prompts.log'), 'utf8').trim().split('\n').length, 2);
});

test('agent loop stops when the agent edits the recording', async (t) => {
  const { rec, legacyDir, nest } = await setup(t);
  fs.writeFileSync(path.join(nest, 'agent.js'), `require('fs').appendFileSync(${JSON.stringify(rec)}, '{}\\n');`);
  const agent = 'node agent.js';
  const port = await freePort();
  const r = await portLoop({ route: { method: 'GET', path: '/users/:id' }, legacy: legacyDir, nest, recording: rec, agent, target: `http://127.0.0.1:${port}`, start: `PORT=${port} node server.js`, log: () => {} });
  assert.equal(r.status, 'tampered');
});
