import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportTests } from '../src/export.mjs';

test('export-tests writes a self-contained spec and the recording into the Nest project', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-export-'));
  const rec = path.join(dir, 'rec.jsonl');
  const http = { method: 'GET', url: '/a', headers: {}, body: '', response: { status: 200, contentType: 'application/json', body: '{"a":1}' } };
  fs.writeFileSync(rec, [http, { type: 'ws', url: '/chat', messages: [], response: { status: 101 } }].map((c) => JSON.stringify(c)).join('\n') + '\n');
  const nest = path.join(dir, 'nest');
  const r = exportTests({ recording: rec, nest, capture: ['id'], start: 'node dist/main.js' });
  assert.deepEqual([r.cases, r.skipped], [1, 1]);
  const spec = fs.readFileSync(r.file, 'utf8');
  assert.match(spec, /describe\('recorded legacy behavior'/);
  assert.match(spec, /new Set<string>\(\["id"\]\)/);
  assert.ok(fs.existsSync(path.join(nest, 'test', 'recorded', 'recordings.jsonl')));
  assert.doesNotMatch(spec, /from '(jest|vitest|supertest)'/, 'no test-library imports: globals only');
});
