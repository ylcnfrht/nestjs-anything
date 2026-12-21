import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { databaseNotes, defaultOrm, detectDatabase } from '../src/database.mjs';

test('legacy database and ORM are read from manifests and config; the Nest ORM suggestion follows', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-db-'));
  fs.mkdirSync(path.join(dir, 'src', 'main', 'resources'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'pom.xml'), '<artifactId>spring-boot-starter-data-jpa</artifactId><artifactId>postgresql</artifactId>');
  fs.writeFileSync(path.join(dir, 'src', 'main', 'resources', 'application.properties'), 'spring.datasource.url=jdbc:postgresql://localhost/app');
  const d = detectDatabase(dir);
  assert.deepEqual([d.orms, d.databases], [['JPA / Hibernate'], ['postgres']]);
  assert.equal(defaultOrm(d), 'typeorm'); // JPA: an entity ORM
  assert.equal(defaultOrm({ orms: ['MyBatis'], databases: ['sqlite'] }), 'drizzle');
  assert.equal(defaultOrm({ orms: ['aiosql', 'asyncpg'], databases: ['postgres'] }), 'drizzle');
  assert.equal(defaultOrm({ orms: [], databases: ['postgres'] }), 'prisma');
  assert.match(databaseNotes(d, 'typeorm').join('\n'), /synchronize: false/);
  assert.equal(defaultOrm({ orms: ['Mongoose'], databases: ['mongodb'] }), 'mongoose');
  assert.deepEqual(databaseNotes({ orms: [], databases: [] }, 'prisma'), []);
});
