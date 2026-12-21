import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selftest } from '../src/selftest.mjs';

test('selftest: every planted wrong port is refused for the expected reason, the correct port passes', async () => {
  const { ok, rows } = await selftest({ log: () => {} });
  assert.ok(ok, JSON.stringify(rows.filter((r) => !r.asExpected), null, 2));
  assert.equal(rows.filter((r) => r.verdict === 'refused').length, rows.length - 1);
});
