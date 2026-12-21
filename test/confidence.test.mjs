import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lockRecording } from '../src/integrity.mjs';
import { appendAudit, confidence, fingerprints, waive } from '../src/confidence.mjs';

test('confidence walks from incomplete to checked, one next step at a time', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'na-conf-'));
  const legacy = path.join(cwd, 'legacy');
  fs.mkdirSync(legacy);
  fs.writeFileSync(path.join(legacy, 'app.js'), "app.get('/users/:id', show);\napp.get('/admin', admin);\n");
  const rec = path.join(cwd, 'rec.jsonl');
  const c = (url, status, extra = {}) => JSON.stringify({ method: 'GET', url, headers: {}, body: '', response: { status, contentType: 'application/json', body: '{}' }, ...extra });
  fs.writeFileSync(rec, [c('/users/1', 200), c('/users/x', 404, { source: 'trap' })].join('\n') + '\n');
  lockRecording(rec, { legacy });
  const run = () => confidence({ recording: rec, framework: 'express', cwd });

  let r = run();
  assert.equal(r.verdict, 'incomplete');
  assert.match(r.next, /GET \/admin/);
  waive('GET /admin', 'removed in the NestJS app', cwd);
  assert.match(run().next, /nestjs-anything gate/);

  const gate = (extra) => appendAudit({ cmd: 'gate', recordingPath: path.resolve(rec), ok: true, passed: 2, total: 2, loosened: [], fingerprints: fingerprints({ recording: rec }), ...extra }, cwd);
  gate({ ok: false, passed: 1 });
  assert.equal(run().verdict, 'blocked');
  gate({});
  r = run();
  assert.deepEqual([r.verdict, /--legacy-url/.test(r.next)], ['review', true]);
  gate({ heldOut: { compared: 30, failed: 0, seed: 1 } });
  assert.match(run().next, /mutate/);
  appendAudit({ cmd: 'mutate', recordingPath: path.resolve(rec), detected: 4, surviving: 0, invalid: 1, tried: 5, fingerprints: fingerprints({ recording: rec }) }, cwd);
  assert.equal(run().verdict, 'checked');

  fs.appendFileSync(rec, c('/users/2', 200) + '\n'); // a new case makes every result stale
  assert.equal(run().verdict, 'incomplete');
  fs.rmSync(cwd, { recursive: true, force: true });
});
