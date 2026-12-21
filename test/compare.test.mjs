import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allDiffs, groupFailures, headerDiffs, parseJson } from '../src/compare.mjs';

const diff = (a, b, opts) => allDiffs(parseJson(a), parseJson(b), '$', [], opts).map((d) => `${d.class} ${d.at}`);

test('compare sees what JSON.parse hides: key order, int vs float, big integers', () => {
  assert.deepEqual(diff('{"b":1,"a":2}', '{"a":2,"b":1}'), ['key-order $']);
  assert.deepEqual(diff('{"2":1,"10":2}', '{"10":2,"2":1}'), ['key-order $']);
  assert.deepEqual(diff('{"b":1,"a":2}', '{"a":2,"b":1}', { normalize: new Set(['key-order']) }), []);
  assert.deepEqual(diff('{"price":1.0}', '{"price":1}'), ['number-format $.price']);
  assert.deepEqual(diff('{"price":1.0}', '{"price":1}', { normalize: new Set(['numbers']) }), []);
  assert.deepEqual(diff('{"id":9007199254740993}', '{"id":9007199254740992}'), ['number-precision $.id']);
  assert.deepEqual(diff('{"a":null}', '{}'), ['null-vs-missing $.a']);
  assert.deepEqual(diff('{"a":1}', '{"a":1,"b":2}'), ['extra-field $.b']);
  assert.deepEqual(diff('["Ada"]', '["ada"]'), ['letter-case $[0]']);
  assert.deepEqual(diff('"é"', '"e\\u0301"'), ['unicode $']);
  assert.deepEqual(diff('{"x":[1,{"y":"\\u00e9\\"q"}]}', '{"x":[1,{"y":"é\\"q"}]}'), []);
  assert.throws(() => parseJson('{"a":1,}'));
});

test('headers: compared except volatile ones; ETag presence only; extra headers count', () => {
  const at = (e, g) => headerDiffs(e, g).map((d) => `${d.class} ${d.at}`);
  assert.deepEqual(at({ location: '/u/1', date: 'x' }, { date: 'y' }), ['missing-header header:location']);
  assert.deepEqual(at({ etag: 'W/"a"' }, { etag: 'W/"b"' }), []);
  assert.deepEqual(at({}, { 'cache-control': 'no-store', 'x-powered-by': 'Express' }), ['extra-header header:cache-control']);
  // token lists are sets: a hash-set order is no difference, another member is
  assert.deepEqual(at({ 'access-control-allow-methods': 'HEAD, GET, PUT' }, { 'access-control-allow-methods': 'GET, PUT, HEAD' }), []);
  assert.deepEqual(at({ 'access-control-allow-headers': 'content-type, authorization' }, { 'access-control-allow-headers': 'authorization,content-type' }), []);
  assert.deepEqual(at({ 'access-control-allow-methods': 'GET, PUT' }, { 'access-control-allow-methods': 'GET, POST' }), ['header-value header:access-control-allow-methods']);
  assert.deepEqual(at({ location: '/a, /b' }, { location: '/b, /a' }), ['header-value header:location']);
});

test('failures from one bug group into one line', () => {
  const f = (url, at) => ({ url, method: 'GET', diff: { kind: 'body', class: 'value', at } });
  const g = groupFailures([f('/a', '$.items[0].x'), f('/b', '$.items[3].x'), f('/c', '$.name')]);
  assert.equal(g.length, 2);
  assert.equal(g[0].count, 2);
  assert.equal(g[0].at, '$.items[].x');
});
