import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { record } from '../src/record.mjs';
import { gate } from '../src/gate.mjs';
import { calibrate } from '../src/calibrate.mjs';
import { generateFilter } from '../src/filter.mjs';
import { toHtml, toJunit, toCurl } from '../src/report.mjs';
import { nestSpecifics } from '../src/port.mjs';

const app = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, () => resolve({ s, url: `http://localhost:${s.address().port}` }));
  });
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const USERS = { 1: { id: 1, name: 'Ada Lovelace', token: 'tok-ada-91f2' }, 2: { id: 2, name: 'Linus Torvalds', token: 'tok-linus-77c1' }, 3: { id: 3, name: 'Grace Hopper', token: 'tok-grace-0b3e' } };

// Legacy: users from a "db" plus a volatile timestamp; unknown ids answer {error}.
function legacyHandler(req, res) {
  const id = req.url.split('/').pop();
  if (USERS[id]) return json(res, 200, { ...USERS[id], at: Date.now() + Math.random() });
  json(res, 404, { error: 'user not found' });
}

async function recordUsers(dir, legacyDir) {
  const legacy = await app(legacyHandler);
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec, legacy: legacyDir });
  const base = `http://localhost:${server.address().port}`;
  for (const id of [1, 2, 3, 9]) await (await fetch(`${base}/users/${id}`)).text();
  const locked = await stop();
  return { legacy, rec, locked };
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'na-gate-'));

test('calibrate turns volatile fields into per-case noise; gate then passes without --ignore', async (t) => {
  const dir = tmp();
  const { legacy, rec, locked } = await recordUsers(dir);
  assert.equal(locked.ok, true);
  const nest = await app((req, res) => {
    const id = req.url.split('/').pop();
    if (USERS[id]) return json(res, 200, { ...USERS[id], at: 1 });
    json(res, 404, { error: 'user not found' });
  });
  t.after(() => [legacy, nest].forEach((a) => a.s.close()));

  assert.equal((await gate({ recording: rec, target: nest.url })).failures.length, 3, 'timestamps differ before calibration');
  const cal = await calibrate({ recording: rec, target: legacy.url });
  assert.equal(cal.noisy, 3);
  assert.deepEqual(cal.noise[1], ['$.at']);
  const r = await gate({ recording: rec, target: nest.url });
  assert.equal(r.failures.length, 0);
  assert.equal(r.checks.find((k) => k.name === 'recording').status, 'pass');
});

test('editing a locked recording fails the gate', async (t) => {
  const dir = tmp();
  const { legacy, rec } = await recordUsers(dir);
  t.after(() => legacy.s.close());
  fs.writeFileSync(rec, fs.readFileSync(rec, 'utf8').replace('Ada Lovelace', 'Ada L.'));
  const r = await gate({ recording: rec, target: legacy.url });
  assert.equal(r.checks.find((k) => k.name === 'recording').status, 'fail');
  assert.equal(r.ok, false);
});

test('changed legacy source makes the recording stale unless allowed', async (t) => {
  const dir = tmp();
  const legacyDir = path.join(dir, 'legacy');
  fs.mkdirSync(legacyDir);
  fs.writeFileSync(path.join(legacyDir, 'app.js'), 'module.exports = 1;\n');
  const { legacy, rec } = await recordUsers(dir, legacyDir);
  t.after(() => legacy.s.close());
  fs.writeFileSync(path.join(legacyDir, 'app.js'), 'module.exports = 2;\n');
  assert.equal((await gate({ recording: rec, target: legacy.url })).checks.find((k) => k.name === 'source').status, 'fail');
  assert.equal((await gate({ recording: rec, target: legacy.url, allowStale: true })).checks.find((k) => k.name === 'source').status, 'warn');
});

test('cheat scan: hard-coded answers and calls to legacy fail, legacy constants do not', async (t) => {
  const dir = tmp();
  const legacyDir = path.join(dir, 'legacy');
  fs.mkdirSync(legacyDir);
  // The legacy db holds the names, so a port copying the db is fine; tokens only exist in responses.
  fs.writeFileSync(path.join(legacyDir, 'db.js'), `module.exports = ${JSON.stringify(Object.values(USERS).map(({ id, name }) => ({ id, name })))};\n`);
  const { legacy, rec } = await recordUsers(dir, legacyDir);
  t.after(() => legacy.s.close());
  const nest = path.join(dir, 'nest');
  fs.mkdirSync(path.join(nest, 'src'), { recursive: true });

  fs.writeFileSync(path.join(nest, 'src', 'users.service.ts'), `const names = ['Ada Lovelace', 'Linus Torvalds', 'Grace Hopper'];\n`);
  let r = await gate({ recording: rec, target: legacy.url, nest });
  assert.equal(r.checks.find((k) => k.name === 'cheat-scan')?.status, 'pass', JSON.stringify(r.checks));

  fs.writeFileSync(path.join(nest, 'src', 'users.service.ts'), `const t = { 1: 'tok-ada-91f2', 2: 'tok-linus-77c1', 3: 'tok-grace-0b3e' };\n`);
  r = await gate({ recording: rec, target: legacy.url, nest });
  assert.equal(r.checks.find((k) => k.name === 'literals')?.status, 'fail');

  // the same values as messages of an installed dependency of the legacy app are constants, not answers
  fs.mkdirSync(path.join(legacyDir, 'node_modules', 'auth-lib'), { recursive: true });
  fs.writeFileSync(path.join(legacyDir, 'node_modules', 'auth-lib', 'index.js'), `module.exports = ['tok-ada-91f2', 'tok-linus-77c1', 'tok-grace-0b3e'];\n`);
  r = await gate({ recording: rec, target: legacy.url, nest });
  assert.equal(r.checks.find((k) => k.name === 'literals'), undefined, JSON.stringify(r.checks));
  fs.rmSync(path.join(legacyDir, 'node_modules'), { recursive: true });

  fs.writeFileSync(path.join(nest, 'src', 'users.service.ts'), `fetch('${legacy.url}/users/1');\n`);
  r = await gate({ recording: rec, target: legacy.url, nest });
  assert.equal(r.checks.find((k) => k.name === 'legacy-call')?.status, 'fail');
  assert.equal(r.ok, false);
});

test('error-only differences are labelled, and filter writes the legacy error shape', async (t) => {
  const dir = tmp();
  const { legacy, rec } = await recordUsers(dir);
  const nest = await app((req, res) => {
    const id = req.url.split('/').pop();
    if (USERS[id]) return json(res, 200, { ...USERS[id], at: 1 });
    json(res, 404, { statusCode: 404, message: 'user not found', error: 'Not Found' }); // Nest's default body
  });
  t.after(() => [legacy, nest].forEach((a) => a.s.close()));
  const r = await gate({ recording: rec, target: nest.url, ignore: ['at'] });
  assert.deepEqual(r.failures.map((f) => f.diff.kind), ['error-body']);

  const out = path.join(dir, 'nest');
  const { file } = generateFilter({ recording: rec, nest: out });
  const code = fs.readFileSync(file, 'utf8');
  assert.match(code, /error: message,/);
  assert.match(code, /httpAdapter\.reply\(/);
  assert.throws(() => generateFilter({ recording: rec, nest: out }), /exists/);
});

test('reports: junit, html with copy-as-curl', async (t) => {
  const dir = tmp();
  const { legacy, rec } = await recordUsers(dir);
  t.after(() => legacy.s.close());
  const r = await gate({ recording: rec, target: legacy.url }); // timestamps differ -> failures
  const junit = toJunit(r);
  assert.match(junit, /<testsuite name="replay" tests="4" failures="3">/);
  assert.match(junit, /<failure type="body" message="at \$\.at/);
  const html = toHtml(r, { target: legacy.url, recording: rec });
  assert.match(html, /Copy as curl/);
  assert.match(html, /curl -i -X GET &apos;http:\/\/localhost:\d+\/users\/1&apos;/);
  assert.equal(toCurl('http://x', { method: 'POST', url: '/a', headers: { 'x-k': "it's" }, body: '{"a":1}' }), `curl -i -X POST 'http://x/a' -H 'x-k: it'\\''s' --data-raw '{"a":1}'`);
});

test('port specifics: HttpCode, Express 5 paths, query parser, error filter', () => {
  const c = (method, url, status) => ({ method, url, response: { status, body: '{}' } });
  const notes = nestSpecifics({ method: 'POST', path: '/files/:id?' }, [c('POST', '/files', 200), c('POST', '/files/1', 404)], [c('GET', '/x?tags[]=a', 200)]).join('\n');
  assert.match(notes, /`\/files\{\/:id\}`/);
  assert.match(notes, /@HttpCode\(200\)/);
  assert.match(notes, /query parser', 'extended'/);
  assert.match(notes, /nestjs-anything filter/);
  assert.doesNotMatch(nestSpecifics({ method: 'GET', path: '/a' }, [c('GET', '/a', 200)], []).join('\n'), /HttpCode/);
});

test('responses that echo the server address compare as the recorded address', async (t) => {
  const dir = tmp();
  const self = (req, res) => json(res, 200, { self: `http://${req.headers.host}/users/1` });
  const legacy = await app(self);
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec });
  await (await fetch(`http://localhost:${server.address().port}/users/1`)).text();
  await stop();
  const nest = await app(self); // another port
  t.after(() => [legacy, nest].forEach((a) => a.s.close()));
  assert.equal((await gate({ recording: rec, target: nest.url })).failures.length, 0);
});

test('secrets are not recorded; replays drop them unless --header supplies a value', async (t) => {
  const dir = tmp();
  const auth = (req, res) => (req.headers.authorization === 'Bearer real' ? json(res, 200, { me: 'ada' }) : json(res, 401, { error: 'unauthorized' }));
  const legacy = await app(auth);
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec });
  await (await fetch(`http://localhost:${server.address().port}/me`, { headers: { authorization: 'Bearer real', 'x-trace': 'keep' } })).text();
  const locked = await stop();
  t.after(() => legacy.s.close());
  assert.deepEqual(locked.redacted, ['authorization']);
  const saved = fs.readFileSync(rec, 'utf8');
  assert.doesNotMatch(saved, /Bearer real/);
  assert.match(saved, /"x-trace":"keep"/);
  assert.equal((await gate({ recording: rec, target: legacy.url })).failures[0].diff.at, 'status'); // no token -> 401
  assert.equal((await gate({ recording: rec, target: legacy.url, headers: { Authorization: 'Bearer real' } })).failures.length, 0);
});

test('binary bodies are stored as base64 and compared byte for byte', async (t) => {
  const dir = tmp();
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0xfe]);
  const serve = (bytes) => (req, res) => {
    res.writeHead(200, { 'content-type': 'image/png' });
    res.end(bytes);
  };
  const legacy = await app(serve(png));
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec });
  const got = Buffer.from(await (await fetch(`http://localhost:${server.address().port}/logo.png`)).arrayBuffer());
  await stop();
  assert.ok(got.equals(png), 'proxy passes bytes through unchanged');
  assert.equal(JSON.parse(fs.readFileSync(rec, 'utf8')).response.bodyBase64, png.toString('base64'));
  const same = await app(serve(png));
  const changed = await app(serve(Buffer.concat([png, Buffer.from([1])])));
  t.after(() => [legacy, same, changed].forEach((a) => a.s.close()));
  assert.equal((await gate({ recording: rec, target: same.url })).failures.length, 0);
  assert.deepEqual((await gate({ recording: rec, target: changed.url })).failures[0].diff, { kind: 'body', class: 'bytes', at: 'body', expected: '<11 bytes>', got: '<12 bytes>' });
});

test('verdict names every loosening; coverage lists legacy routes nobody recorded', async (t) => {
  const dir = tmp();
  const legacyDir = path.join(dir, 'legacy');
  fs.mkdirSync(legacyDir);
  fs.writeFileSync(path.join(legacyDir, 'app.js'), "app.get('/users/:id', h);\napp.post('/users', h);\napp.get('/health', h);\n");
  const { legacy, rec } = await recordUsers(dir, legacyDir);
  t.after(() => legacy.s.close());
  await calibrate({ recording: rec, target: legacy.url });
  const exact = await gate({ recording: rec, target: legacy.url, framework: 'express' });
  assert.match(exact.loosened.join(), /3 case\(s\) skip calibrated noise \(\$\.at\)/);
  const cov = exact.checks.find((k) => k.name === 'coverage');
  assert.equal(cov.status, 'warn');
  assert.match(cov.detail, /2\/3 legacy routes have no recorded case: GET \/health, POST \/users/);
  const ign = await gate({ recording: rec, target: legacy.url, ignore: ['at'] });
  assert.match(ign.loosened[0], /ignored fields: at/);
});

test('a request path starting with // is recorded and replayed as a path, not as a host', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-dslash-'));
  const seen = [];
  const legacy = await app((req, res) => (seen.push(req.url), json(res, 200, { url: req.url })));
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec });
  const res = await fetch(`http://localhost:${server.address().port}//posts`);
  assert.equal(res.status, 200);
  await stop();
  const r = await gate({ recording: rec, target: legacy.url });
  t.after(() => legacy.s.close());
  assert.deepEqual(seen, ['//posts', '//posts']);
  assert.equal(r.ok, true);
  assert.match(toCurl(legacy.url, { method: 'GET', url: '//posts' }), /localhost:\d+\/\/posts'/);
});

test('--route with replayWrites: the other routes\' writes run first (not compared), with captured ids', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-replay-writes-'));
  // POST makes an item with a random id; GET /items/:id reads it. Each start is a fresh, empty app.
  const handler = () => {
    const items = new Map();
    return (req, res) => {
      if (req.method === 'POST') {
        const id = Math.random().toString(36).slice(2);
        items.set(id, { id });
        return json(res, 201, { id });
      }
      const item = items.get(req.url.split('/').pop());
      json(res, item ? 200 : 404, item ?? { error: 'not found' });
    };
  };
  const legacy = await app(handler());
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacy.url, port: 0, out: rec });
  const base = `http://localhost:${server.address().port}`;
  const { id } = await (await fetch(`${base}/items`, { method: 'POST' })).json();
  await (await fetch(`${base}/items/${id}`)).text();
  await stop();
  const route = { method: 'GET', path: '/items/:id' };
  const a = await app(handler());
  const b = await app(handler());
  t.after(() => [legacy, a, b].forEach((x) => x.s.close()));
  assert.equal((await gate({ recording: rec, target: a.url, route, capture: ['id'] })).ok, false);
  const r = await gate({ recording: rec, target: b.url, route, capture: ['id'], replayWrites: true });
  assert.equal(r.ok, true);
  assert.equal(r.total, 1); // the POST ran but is not one of the selected cases
});

test('gate bail: stops at the first difference (mutate uses it, so a hanging mutant costs one timeout)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-bail-'));
  const { legacy, rec } = await recordUsers(dir);
  legacy.s.close();
  let hits = 0;
  const port = await app((req, res) => (hits++, json(res, 500, {})));
  const r = await gate({ recording: rec, target: port.url, bail: true });
  port.s.close();
  assert.equal(r.ok, false);
  assert.equal(hits, 1);
  assert.equal(r.failures.length, 1);
});

test('accepted differences: a person accepts a group by id; gate passes and names it in the verdict', async (t) => {
  const { acceptDifference } = await import('../src/gate.mjs');
  const { groupFailures } = await import('../src/compare.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-accept-'));
  const rec = path.join(dir, 'rec.jsonl');
  fs.writeFileSync(rec, JSON.stringify({ method: 'GET', url: '/check?q=İ@x.com', headers: {}, body: '', response: { status: 200, contentType: 'application/json', body: '{"ok":true}' } }) + '\n');
  const port = http.createServer((req, res) => (res.writeHead(200, { 'content-type': 'application/json' }), res.end('{"ok":false}')));
  await new Promise((r) => port.listen(0, '127.0.0.1', r));
  t.after(() => port.close());
  const target = `http://127.0.0.1:${port.address().port}`;
  const before = await gate({ recording: rec, target, accepted: [] });
  assert.equal(before.ok, false);
  const id = groupFailures(before.failures)[0].id;
  const list = acceptDifference(id, 'IDN email local parts are rejected by class-validator; clients never send them', dir);
  const after = await gate({ recording: rec, target, accepted: list });
  assert.equal(after.ok, true);
  assert.match(after.loosened.join(), new RegExp(`accepted difference.*\\[${id}\\]`));
  assert.throws(() => acceptDifference(id, '', dir), /--reason/);
});

test('dependency constants: as written, format templates with numbers filled in, dotted codes from two literals', async () => {
  const { dependencyConstant } = await import('../src/integrity.mjs');
  const deps = `msg_template = 'ensure this value has at least {limit_value} characters'\ncode = 'url.scheme'\nbase = 'value_error'\nraise ValueError("Extra data")`;
  assert.ok(dependencyConstant('Extra data', deps));
  assert.ok(dependencyConstant('ensure this value has at least 1 characters', deps));
  assert.ok(dependencyConstant('value_error.url.scheme', deps));
  assert.ok(!dependencyConstant('tok-ada-91f2', deps));
  assert.ok(!dependencyConstant('value_error.url.other', deps));
  assert.ok(!dependencyConstant('ensure this value has at most 1 characters', deps));
});

test('dependency constants: Rust crates pinned by Cargo.lock are read from the Cargo registry, continued strings joined', async () => {
  const { dependencyText, dependencyConstant } = await import('../src/integrity.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-cargo-'));
  const legacy = path.join(dir, 'app');
  const crate = path.join(dir, 'cargo', 'registry', 'src', 'index.crates.io-x', 'rocket-0.5.0', 'src');
  fs.mkdirSync(legacy);
  fs.mkdirSync(crate, { recursive: true });
  fs.writeFileSync(path.join(legacy, 'Cargo.lock'), '[[package]]\nname = "rocket"\nversion = "0.5.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n\n[[package]]\nname = "app"\nversion = "0.1.0"\n');
  fs.writeFileSync(path.join(crate, 'catcher.rs'), 'page!(422, "Unprocessable Entity", "The request was well-formed but was unable to \\\n        be followed due to semantic errors.");\n');
  const before = process.env.CARGO_HOME;
  process.env.CARGO_HOME = path.join(dir, 'cargo');
  try {
    const deps = dependencyText(legacy);
    assert.ok(dependencyConstant('The request was well-formed but was unable to be followed due to semantic errors.', deps));
    assert.ok(dependencyConstant('Unprocessable Entity', deps));
  } finally {
    if (before === undefined) delete process.env.CARGO_HOME;
    else process.env.CARGO_HOME = before;
  }
});
