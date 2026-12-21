import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { record } from '../src/record.mjs';
import { gate, readNoise } from '../src/gate.mjs';
import { calibrateFresh } from '../src/calibrate.mjs';
import { fuzz } from '../src/fuzz.mjs';
import { Bindings } from '../src/flows.mjs';

// A notes API with login: every login issues a random token, every note gets a random id and the current time.
function notes({ honorToken = true } = {}) {
  const tokens = new Map();
  const db = [];
  return http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const send = (status, v) => (res.writeHead(status, { 'content-type': 'application/json' }), res.end(JSON.stringify(v)));
    const user = honorToken ? tokens.get((req.headers.authorization ?? '').split(' ')[1]) : undefined;
    if (req.url === '/login') {
      const token = crypto.randomBytes(12).toString('hex');
      tokens.set(token, JSON.parse(body).name);
      return send(200, { user: { name: JSON.parse(body).name, token } });
    }
    if (!user) return send(401, { error: 'sign in' });
    if (req.method === 'POST') {
      const n = { id: crypto.randomUUID(), owner: user, text: JSON.parse(body).text, createdAt: new Date().toISOString() };
      db.push(n);
      return send(201, n);
    }
    const page = db.filter((n) => n.owner === user).slice(0, Number(new URL(req.url, 'http://x').searchParams.get('limit') ?? 10));
    return send(200, { notes: page });
  });
}
const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${s.address().port}`)));

async function recordNotes(dir, legacyUrl) {
  const rec = path.join(dir, 'rec.jsonl');
  // Test data only: the Authorization header is kept (redact nothing), as with --keep-secrets.
  const { server, stop } = await record({ target: legacyUrl, port: 0, out: rec, redact: [] });
  const proxy = `http://127.0.0.1:${server.address().port}`;
  const j = { 'content-type': 'application/json' };
  const { user } = await (await fetch(`${proxy}/login`, { method: 'POST', headers: j, body: '{"name":"ada"}' })).json();
  const auth = { ...j, authorization: `Token ${user.token}` };
  await (await fetch(`${proxy}/notes`, { method: 'POST', headers: auth, body: '{"text":"one"}' })).text();
  await new Promise((r) => setTimeout(r, 5)); // two notes, two different times
  await (await fetch(`${proxy}/notes`, { method: 'POST', headers: auth, body: '{"text":"two"}' })).text();
  await (await fetch(`${proxy}/notes?limit=1`, { headers: auth })).text();
  await stop();
  return rec;
}

test('substHeaders: a bound token replaces the whole value or one token of it, nothing else', () => {
  const b = new Bindings(['token']);
  b.map.set('legacy.jwt', 'port.jwt');
  b.map.set('7', '9');
  assert.deepEqual(b.substHeaders({ authorization: 'Token legacy.jwt', cookie: 'sid=legacy.jwt; n=17', 'x-id': '7', accept: 'text/7plain' }), {
    authorization: 'Token port.jwt',
    cookie: 'sid=port.jwt; n=17',
    'x-id': '9',
    accept: 'text/7plain',
  });
});

test('auth flows: the port login token is bound and sent in later Authorization headers; time fields are calibrated against a fresh legacy', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-auth-'));
  const legacy = notes();
  const rec = await recordNotes(dir, await listen(legacy));
  assert.match(fs.readFileSync(rec, 'utf8'), /"authorization":"Token [0-9a-f]{24}"/, 'test-data auth header recorded');

  const [fresh, good, deaf] = [notes(), notes(), notes({ honorToken: false })];
  const [freshUrl, goodUrl, deafUrl] = [await listen(fresh), await listen(good), await listen(deaf)];
  t.after(() => [legacy, fresh, good, deaf].forEach((s) => s.close()) || fs.rmSync(dir, { recursive: true, force: true }));

  const before = await gate({ recording: rec, target: goodUrl, capture: ['token', 'id'] });
  assert.equal(before.ok, false);
  assert.match(before.failures[0].diff.at, /createdAt/, 'tokens and ids bind; only the clock differs');

  const cal = await calibrateFresh({ recording: rec, target: freshUrl, capture: ['token', 'id'] });
  assert.deepEqual(cal.unstable, []);
  const noise = readNoise(rec);
  assert.deepEqual(noise[2], ['$.createdAt']);
  assert.deepEqual(noise[4], ['$.notes[0].createdAt']);
  assert.equal(noise[1], undefined, 'the token differs too, but it is bound, not noise');
  assert.ok(noise.fresh, 'marked: header noise is per case from now on');

  const good2 = notes();
  const r = await gate({ recording: rec, target: await listen(good2), capture: ['token', 'id'] });
  t.after(() => good2.close());
  assert.equal(r.ok, true, JSON.stringify(r.failures.map((f) => f.diff)));

  const wrong = await gate({ recording: rec, target: deafUrl, capture: ['token', 'id'] });
  assert.equal(wrong.failures[0].diff.at, 'status', 'a port that ignores the token fails');
  assert.equal(wrong.failures[0].diff.got, 401);
});

test('held-out and fuzz send the port its own token and skip noise of the case they vary (indices generalized)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-auth2-'));
  const legacy = notes();
  const legacyUrl = await listen(legacy);
  const rec = await recordNotes(dir, legacyUrl);
  const [fresh, port] = [notes(), notes()];
  const [freshUrl, portUrl] = [await listen(fresh), await listen(port)];
  t.after(() => [legacy, fresh, port].forEach((s) => s.close()) || fs.rmSync(dir, { recursive: true, force: true }));
  await calibrateFresh({ recording: rec, target: freshUrl, capture: ['token', 'id'] });
  // Held-out varies GET /notes?limit=1 (limit=2 shows a second note, whose createdAt is noise by generalization).
  const r = await gate({ recording: rec, target: portUrl, capture: ['token', 'id'], legacy: legacyUrl, heldOut: 10, seed: 3 });
  const h = r.checks.find((k) => k.name === 'held-out');
  assert.equal(r.ok, true, JSON.stringify([h, r.failures.map((f) => [f.url, f.diff])]));
  assert.match(h.detail, /^(\d+)\/\1 fresh/);
  const f = await fuzz({ recording: rec, target: portUrl, legacy: legacyUrl, seconds: 0.5, seed: 5 });
  assert.equal(f.tried > 0, true);
  assert.deepEqual(f.findings, []);
});

test('routeNoise: a varied request gets the noise of every recorded case on the route it was varied from', async () => {
  const { routeNoise } = await import('../src/probe.mjs');
  const c = (line, url, status) => ({ line, method: 'GET', url, response: { status } });
  const cases = [c(1, '/articles/a/comments', 200), c(2, '/articles/a/favorite', 200), c(3, '/articles/missing/comments', 404), c(4, '/tags', 200)];
  const noiseOf = routeNoise(cases, { 3: ['$.timestamp'], 1: ['$.comments[0].createdAt'] });
  const varied = { ...cases[0], url: '/articles/MISSING/comments' };
  assert.equal(noiseOf(varied)('$.timestamp'), true);
  assert.equal(noiseOf(varied)('$.comments[3].createdAt'), true);
  assert.equal(noiseOf({ ...cases[3], url: '/tags?x=1' })('$.timestamp'), false);
  // fetch resolves dot segments before sending: this one is answered by the /tags route.
  const listNoise = routeNoise([...cases, c(5, '/tags', 200)], { 5: ['$.tags[0]'] });
  assert.equal(listNoise({ ...cases[0], url: '/tags/x/%2E%2E' })('$.tags[2]'), true);
  // A field noisy in every recorded answer that has it is noise on any route; one noisy only sometimes is not.
  const err = (line, url, ts) => ({ line, method: 'GET', url, response: { status: 404, body: JSON.stringify({ timestamp: ts, status: 404, tags: ['a'] }) } });
  const everywhere = routeNoise([err(1, '/a', 't1'), err(2, '/b', 't2'), err(3, '/c', 't3')], { 1: ['$.timestamp', '$.tags[0]'], 2: ['$.timestamp'], 3: ['$.timestamp'] });
  assert.equal(everywhere({ method: 'OPTIONS', url: '/elsewhere/x' })('$.timestamp'), true);
  assert.equal(everywhere({ method: 'OPTIONS', url: '/elsewhere/x' })('$.tags[0]'), false);
});

test('calibrate --fresh: a Location with the fresh app\'s own address is not noise', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-redirect-'));
  const app = () => http.createServer((req, res) => (res.writeHead(307, { location: `http://${req.headers.host}/new` }), res.end()));
  const [legacy, fresh] = [app(), app()];
  const [legacyUrl, freshUrl] = [await listen(legacy), await listen(fresh)];
  t.after(() => [legacy, fresh].forEach((s) => s.close()) || fs.rmSync(dir, { recursive: true, force: true }));
  const rec = path.join(dir, 'rec.jsonl');
  const { server, stop } = await record({ target: legacyUrl, port: 0, out: rec, redact: [] });
  await fetch(`http://127.0.0.1:${server.address().port}/old`, { redirect: 'manual' });
  await stop();
  await calibrateFresh({ recording: rec, target: freshUrl });
  assert.deepEqual(readNoise(rec)[1], undefined);
});
