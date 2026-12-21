import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectLibraries, libraryNotes } from '../src/libmap.mjs';

test('legacy libraries map to the usual NestJS packages, only within the project language', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-lib-'));
  fs.writeFileSync(path.join(dir, 'pom.xml'), '<artifactId>jjwt</artifactId><artifactId>spring-boot-starter-validation</artifactId><!-- bcrypt -->');
  const libs = detectLibraries(dir);
  const by = Object.fromEntries(libs.map((l) => [l.task, l]));
  assert.equal(by.JWT.nest.pkg, '@nestjs/jwt');
  assert.deepEqual(by.JWT.found, ['jjwt']); // not PyJWT: wrong language
  assert.equal(by['Email validation'].nest.pkg, 'class-validator');
  assert.match(libraryNotes(libs, 'exact').join('\n'), /src\/compat\/<task>\.ts/);
  assert.match(libraryNotes(libs, 'pragmatic').join('\n'), /nestjs-anything accept/);
  assert.deepEqual(libraryNotes([], 'exact'), []);
});

test('Rust crates in Cargo.toml map to NestJS packages (validator, scrypt, slug, serde, dotenv)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-lib-rs-'));
  fs.writeFileSync(path.join(dir, 'Cargo.toml'), '[dependencies]\nserde = "1"\nscrypt = "0.8"\nslug = "0.1"\nvalidator = "0.14"\ndotenv = "0.15"\njsonwebtoken = "7"\n');
  const by = Object.fromEntries(detectLibraries(dir).map((l) => [l.task, l.found]));
  assert.deepEqual(by['Email validation'], ['validator (Rust)']);
  assert.deepEqual(by['Password hashing'], ['scrypt (Rust)']);
  assert.deepEqual(by.Slugs, ['slug / slugify (Rust)']);
  assert.deepEqual(by['Object mapping / serialization'], ['serde (Rust)']);
  assert.deepEqual(by.Configuration, ['dotenv / dotenvy (Rust)']);
  assert.deepEqual(by.JWT, ['jsonwebtoken (Rust)']);
  assert.match(detectLibraries(dir).find((l) => l.task === 'Password hashing').differs, /node:crypto scrypt/);
});

test('stack map: a port with its own GraphQL driver counts as installed', async () => {
  const { stackMap } = await import('../src/stackmap.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-stack-'));
  fs.mkdirSync(path.join(dir, 'legacy'));
  fs.writeFileSync(path.join(dir, 'legacy', 'go.mod'), 'module x\nrequire github.com/99designs/gqlgen v0.17.98\n');
  fs.mkdirSync(path.join(dir, 'nest', 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'nest', 'package.json'), '{"dependencies":{"@nestjs/core":"^12.0.0","@nestjs/graphql":"^14.0.0"}}');
  const gql = () => stackMap({ cfg: { source: 'go', framework: 'nethttp' }, legacyDir: path.join(dir, 'legacy'), nestDir: path.join(dir, 'nest') }).find((r) => r.layer === 'GraphQL');
  assert.equal(gql().installed, false);
  fs.writeFileSync(path.join(dir, 'nest', 'src', 'driver.ts'), 'export class D extends AbstractGraphQLDriver {}\n');
  assert.deepEqual([gql().to, gql().installed], ['@nestjs/graphql + own driver', true]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('--adapter: the port task and the stack map follow the chosen HTTP adapter', async () => {
  const { port } = await import('../src/port.mjs');
  const { stackMap } = await import('../src/stackmap.mjs');
  const { defaultAdapter } = await import('../src/stack.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-adapter-'));
  fs.mkdirSync(path.join(dir, 'legacy'));
  fs.writeFileSync(path.join(dir, 'legacy', 'app.js'), "const app = require('express')();\napp.get('/files/*', (req, res) => res.json({ a: req.query.a }));\n");
  const rec = path.join(dir, 'rec.jsonl');
  fs.writeFileSync(rec, JSON.stringify({ method: 'GET', url: '/files/x?a[b]=1', headers: {}, body: '', response: { status: 200, contentType: 'application/json', body: '{}' } }) + '\n');
  const task = (adapter) => port({ route: { method: 'GET', path: '/files/*' }, legacy: path.join(dir, 'legacy'), nest: path.join(dir, 'nest'), recording: rec, adapter }).task;
  const log = console.log;
  console.log = () => {};
  try {
    assert.match(task('express'), /`\/files\/\*splat`[^\n]*\n[\s\S]*'query parser', 'extended'[\s\S]*HTTP adapter: Express \(`@nestjs\/platform-express`\)/);
    assert.match(task('fastify'), /Path in Nest: `\/files\/\*` \(Fastify[\s\S]*querystringParser[\s\S]*new FastifyAdapter\(\)/);
    assert.match(task('node'), /HTTP adapter: node:http \(`@nestjs\/platform-node`\)[^\n]*NodeAdapter/);
    assert.throws(() => task('koa'), /unknown adapter/);
  } finally {
    console.log = log;
  }
  assert.deepEqual([defaultAdapter('fastify'), defaultAdapter('spring')], ['fastify', 'express']);
  fs.writeFileSync(path.join(dir, 'nest', 'package.json'), '{"dependencies":{"@nestjs/core":"^12.0.0","@nestjs/platform-express":"^12.0.0"}}');
  const fw = stackMap({ cfg: { source: 'node', framework: 'express', adapter: 'node' }, legacyDir: path.join(dir, 'legacy'), nestDir: path.join(dir, 'nest') }).find((r) => r.layer === 'Framework');
  assert.equal(fw.note, 'Express · planned: node:http');
  fs.rmSync(dir, { recursive: true, force: true });
});
