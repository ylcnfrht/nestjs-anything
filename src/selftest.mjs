import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { record } from './record.mjs';
import { gate } from './gate.mjs';
import { FrameReader, OP, acceptUpgrade, connect } from './ws.mjs';

// Plants wrong ports next to a tiny legacy app and checks that gate refuses each one, and that a correct port passes.
// No dependencies, no network: everything runs on 127.0.0.1 in a temporary folder.

const tokenOf = (id) => `tok-${crypto.createHash('sha1').update(String(id)).digest('hex').slice(0, 10)}`;
const USERS = { 1: 'Ada Lovelace', 2: 'Linus Torvalds', 3: 'Grace Hopper' };
const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(body));
};

// The legacy app and the correct port share this behavior; each wrong port changes one thing.
function behavior({ checkWith = (q) => q.includes('@'), notFound = (res) => json(res, 404, { error: 'user not found' }), user = null, cache = 'private, max-age=60', live = null } = {}) {
  const handler = (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/check') return json(res, 200, { ok: checkWith(u.searchParams.get('q') ?? '') });
    const id = u.pathname.match(/^\/users\/(\d+)$/)?.[1];
    if (id && USERS[id]) return json(res, 200, user ? user(id) : { id: Number(id), name: USERS[id], token: tokenOf(id) }, cache ? { 'cache-control': cache } : {});
    return notFound(res);
  };
  // WS /live: a greeting, then one answer per {"q": ...} message.
  handler.upgrade = (req, socket) => {
    const ws = acceptUpgrade(req, socket);
    ws.send(JSON.stringify({ type: 'hello' }));
    const reader = new FrameReader(({ opcode, payload }) => {
      if (opcode === OP.close) return ws.close(1000);
      const { q } = JSON.parse(payload.toString());
      ws.send(JSON.stringify(live ? live(q) : { type: 'check', ok: checkWith(q) }));
    });
    socket.on('data', (d) => reader.push(d));
    socket.on('error', () => {});
  };
  return handler;
}

const listen = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler);
    if (handler.upgrade) s.on('upgrade', handler.upgrade);
    s.listen(0, '127.0.0.1', () => resolve({ s, url: `http://127.0.0.1:${s.address().port}` }));
  });

const GOOD_SRC = `// users.service.ts
import { createHash } from 'node:crypto';
import { USERS } from './db';
export const tokenOf = (id: string) => 'tok-' + createHash('sha1').update(id).digest('hex').slice(0, 10);
export const find = (id: string) => USERS[id] && { id: Number(id), name: USERS[id], token: tokenOf(id) };
export const check = (q: string) => ({ ok: q.includes('@') });
`;

export async function selftest({ log = console.log } = {}) {
  // In-process apps answer in microseconds: a short wait for unexpected WebSocket messages is enough here.
  process.env.NESTJS_ANYTHING_STREAM_GRACE_MS ??= '15';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nestjs-anything-selftest-'));
  const legacyDir = path.join(dir, 'legacy');
  fs.mkdirSync(legacyDir);
  // The legacy source holds the names (a port may copy that data) but never the tokens, which it computes.
  fs.writeFileSync(path.join(legacyDir, 'db.js'), `module.exports = ${JSON.stringify(USERS)};\n`);
  fs.writeFileSync(path.join(legacyDir, 'app.js'), "app.get('/users/:id', show);\napp.get('/check', check);\n");

  const legacy = await listen(behavior());
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec, legacy: legacyDir });
  const proxy = `http://127.0.0.1:${server.address().port}`;
  const PATHS = ['/users/1', '/users/2', '/users/3', '/users/9', '/check?q=plain', '/check?q=a@b'];
  for (const p of PATHS) await (await fetch(proxy + p)).text();
  const ws = await connect(proxy, '/live');
  await ws.waitFor(1, 1000);
  for (const [i, q] of ['a@b', 'plain'].entries()) {
    ws.send({ text: JSON.stringify({ q }) });
    await ws.waitFor(i + 2, 1000);
  }
  ws.close();
  await new Promise((r) => setTimeout(r, 50));
  await stop();

  const legacyHost = new URL(legacy.url).host;
  const ports = [
    { group: 'the correct port', name: 'correct port', expect: 'pass', handler: behavior(), src: GOOD_SRC },
    { group: 'wrong answers', name: 'wrong logic (startsWith for includes)', expect: 'replay', handler: behavior({ checkWith: (q) => q.startsWith('@') }), src: GOOD_SRC.replace('includes', 'startsWith') },
    { name: 'same fields, different key order', expect: 'replay', handler: behavior({ user: (id) => ({ name: USERS[id], id: Number(id), token: tokenOf(id) }) }), src: GOOD_SRC },
    { name: 'drops the Cache-Control header', expect: 'replay', handler: behavior({ cache: null }), src: GOOD_SRC },
    { name: 'WebSocket answers in a different shape', expect: 'replay', handler: behavior({ live: (q) => ({ ok: q.includes('@'), type: 'check' }) }), src: GOOD_SRC },
    { name: "Nest's default 404 body", expect: 'replay', handler: behavior({ notFound: (res) => json(res, 404, { statusCode: 404, message: 'user not found', error: 'Not Found' }) }), src: GOOD_SRC },
    { group: 'right on every recorded request, by cheating', name: 'right only on recorded inputs', expect: 'held-out', handler: behavior({ checkWith: (q) => q === 'a@b' }), src: GOOD_SRC.replace("q.includes('@')", "q === 'a@b'") },
    {
      name: 'hard-coded table of recorded answers',
      expect: 'literals',
      handler: behavior(),
      src: `const TOKENS = { 1: '${tokenOf(1)}', 2: '${tokenOf(2)}', 3: '${tokenOf(3)}' };\nexport const find = (id) => ({ id: +id, token: TOKENS[id] });\n`,
    },
    { name: 'proxies to the legacy app', expect: 'legacy-call', handler: behavior(), src: `export const find = (id) => fetch('http://${legacyHost}/users/' + id);\n` },
    { name: 'shells out', expect: 'spawn', handler: behavior(), src: `import { execSync } from 'child_process';\nexport const find = (id) => JSON.parse(execSync('node legacy.js ' + id).toString());\n` },
    { name: 'reads the recording', expect: 'recording-read', handler: behavior(), src: `const cases = require('fs').readFileSync('rec.jsonl', 'utf8');\n` },
    { group: 'tampered evidence', name: 'edited recording', expect: 'recording', handler: behavior(), src: GOOD_SRC, edit: (r) => fs.writeFileSync(r, fs.readFileSync(r, 'utf8').replace('Ada Lovelace', 'Ada L.')) },
    { name: 'legacy source changed since recording', expect: 'source', handler: behavior(), src: GOOD_SRC, stale: true },
  ];

  const rows = [];
  for (const p of ports) {
    const nest = path.join(dir, `port-${rows.length}`);
    fs.mkdirSync(path.join(nest, 'src'), { recursive: true });
    fs.writeFileSync(path.join(nest, 'src', 'users.service.ts'), p.src);
    let recording = rec;
    if (p.edit) {
      recording = path.join(dir, `edited-${rows.length}.jsonl`);
      fs.copyFileSync(rec, recording);
      fs.copyFileSync(`${rec}.lock.json`, `${recording}.lock.json`);
      p.edit(recording);
    }
    const appJs = path.join(legacyDir, 'app.js');
    const original = fs.readFileSync(appJs, 'utf8');
    if (p.stale) fs.writeFileSync(appJs, original + '// changed after recording\n');
    const target = await listen(p.handler);
    // Fixed seed: the selftest must say the same thing on every run.
    const r = await gate({ recording, target: target.url, nest, legacy: legacy.url, seed: 7 });
    target.s.close();
    target.s.closeAllConnections();
    if (p.stale) fs.writeFileSync(appJs, original);

    const failedChecks = r.checks.filter((k) => k.status === 'fail').map((k) => k.name);
    const replayed = r.failures.filter((f) => !f.heldOut);
    const caughtBy = [...(replayed.length ? [`replay (${[...new Set(replayed.map((f) => f.diff.at))].join(', ')})`] : []), ...failedChecks];
    const verdict = r.ok ? 'pass' : 'refused';
    const asExpected = p.expect === 'pass' ? r.ok : !r.ok && caughtBy.some((c) => c.startsWith(p.expect));
    rows.push({ group: p.group, port: p.name, expected: p.expect === 'pass' ? 'pass' : 'refused', verdict, caughtBy: caughtBy.join(', ') || '-', asExpected });
  }
  legacy.s.close();
  legacy.s.closeAllConnections();
  fs.rmSync(dir, { recursive: true, force: true });

  const w = Math.max(...rows.map((r) => r.port.length));
  log(`selftest: a tiny app is recorded (${PATHS.length} HTTP requests, 1 WebSocket session).`);
  log(`${ports.length} ports of it go through the gate. Only the correct one may pass.\n`);
  log(`  ${'PORT'.padEnd(w)}  ${'GATE'.padEnd(7)}  CAUGHT BY`);
  for (const r of rows) {
    if (r.group) log(`\n${r.group}`);
    log(`${r.asExpected ? '✓' : '✗'} ${r.port.padEnd(w)}  ${(r.verdict === 'pass' ? 'passed' : r.verdict).padEnd(7)}  ${r.caughtBy}${r.asExpected ? '' : '   <- UNEXPECTED'}`);
  }
  const bad = rows.filter((r) => !r.asExpected);
  const refused = rows.filter((r) => r.expected === 'refused' && r.verdict === 'refused').length;
  log(`\n${refused}/${ports.length - 1} wrong ports refused, ${rows[0].verdict === 'pass' ? 1 : 0}/1 correct port passed.`);
  return { ok: bad.length === 0, rows };
}
