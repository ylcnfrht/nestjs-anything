import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderStatus } from '../src/status.mjs';

test('status prints progress, gate, failing routes first and recent notes', () => {
  const s = {
    stack: [{ layer: 'Framework', from: 'FastAPI' }],
    stage: 'fixing differences',
    lastGate: { ok: false, passed: 9, total: 10 },
    recording: { cases: 10, locked: 10, counts: { trap: 3 } },
    progress: { migrated: 50, routes: { total: 2, ported: 1, failing: 1, waived: 0 }, cases: { passed: 9, total: 10 } },
    routes: [{ method: 'GET', path: '/a', status: 'ported', cases: 4 }, { method: 'POST', path: '/b', status: 'failing', cases: 6 }],
    activity: [{ at: '2026-12-18T10:00:00Z', kind: 'note', text: 'old' }, { at: '2026-12-18T11:00:00Z', kind: 'note', text: 'porting POST /b' }],
  };
  const out = renderStatus(s);
  assert.match(out, /FastAPI → NestJS/);
  assert.match(out, /50% migrated · 1\/2 routes ported · 1 failing/);
  assert.match(out, /last gate failed 9\/10/);
  assert.ok(out.indexOf('POST    /b') < out.indexOf('GET     /a'));
  assert.ok(out.indexOf('porting POST /b') < out.indexOf('old'));
  assert.doesNotMatch(out, /\x1b\[/);
});
