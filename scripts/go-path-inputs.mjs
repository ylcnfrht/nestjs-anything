#!/usr/bin/env node
// Writes inputs.jsonl for `nestjs-anything record --inputs`:
// 1. Go's own test tables (path_test.go, match_test.go via scripts/go-path-tables.go), each row on its endpoint, then
//    every path string of every table on every one-argument endpoint, and every pattern against every name.
// 2. Generated variety (seeded): Unicode, invalid UTF-8, %-escapes and '+', empty and missing params, many
//    slashes and dots, long paths, character classes and escapes in patterns.
// 3. HTTP-level cases: ServeMux 404/405, HEAD, bad escapes, ';', duplicate keys, the 10000-parameter limit.
// Usage: node scripts/go-path-inputs.mjs > examples/go-path-to-nest/inputs.jsonl
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const goroot = execFileSync('go', ['env', 'GOROOT'], { encoding: 'utf8' }).trim();
const t = JSON.parse(execFileSync('go', ['run', path.join(here, 'go-path-tables.go'), path.join(goroot, 'src', 'path')], { encoding: 'utf8' }));

// A value is a Buffer (Go strings are bytes). Unreserved bytes stay, everything else becomes %XX.
const bytes = (s) => (Buffer.isBuffer(s) ? s : Buffer.from(s, 'utf8'));
const enc = (s) => [...bytes(s)].map((b) => (/[A-Za-z0-9_~-]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : '%' + b.toString(16).toUpperCase().padStart(2, '0'))).join('');
const counts = {};
const seen = new Set();
const out = [];
const add = (source, url, method = 'GET') => {
  const k = `${method} ${url}`;
  if (seen.has(k)) return;
  seen.add(k);
  counts[source] = (counts[source] ?? 0) + 1;
  out.push({ method, url });
};
const one = (source, ep, p) => add(source, `/${ep}?p=${enc(p)}`);
const join = (source, elems) => add(source, `/join${elems.length ? '?' + elems.map((e) => `e=${enc(e)}`).join('&') : ''}`);
const match = (source, pattern, name) => add(source, `/match?pattern=${enc(pattern)}&name=${enc(name)}`);
const ONE = ['clean', 'base', 'dir', 'ext', 'isabs', 'split'];

// 1. Go's tests
for (const [i, o] of t.cleantests) one('go-tests', 'clean', i), one('go-tests', 'clean', o); // TestClean also cleans the result
for (const [p] of t.splittests) one('go-tests', 'split', p);
for (const [elems] of t.jointests) join('go-tests', elems);
for (const [p] of t.exttests) one('go-tests', 'ext', p);
for (const [p] of t.basetests) one('go-tests', 'base', p);
for (const [p] of t.dirtests) one('go-tests', 'dir', p);
for (const [p] of t.isAbsTests) one('go-tests', 'isabs', p);
for (const [pattern, name] of t.matchTests) match('go-tests', pattern, name);
const strs = new Set();
for (const k of ['cleantests', 'splittests', 'exttests', 'basetests', 'dirtests', 'isAbsTests']) for (const row of t[k]) for (const s of row) strs.add(s);
for (const row of t.jointests) row[0].forEach((s) => strs.add(s)), strs.add(row[1]);
for (const s of strs) for (const ep of ONE) one('go-tests-cross', ep, s);
const patterns = [...new Set(t.matchTests.map((r) => r[0]))];
const names = [...new Set(t.matchTests.map((r) => r[1]))];
for (const p of patterns) for (const n of names) match('go-tests-cross', p, n);

// 2. Generated (mulberry32, fixed seed: the file is reproducible)
let a = 20261218;
const r = () => {
  a = (a + 0x6d2b79f5) >>> 0;
  let x = a;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
const pick = (l) => l[Math.floor(r() * l.length)];
const SEG = ['a', 'b', 'abc', '.', '..', '...', '.a', 'a.', 'a.b', 'x.tar.gz', '', 'é', 'İstanbul', '日本語', '👍🏽', 'e\u0301', ' ', 'a b', '+', '%', '%41', '\\', '<b>', '&amp;', '"q"', "'", '\u2028', '\u2029', '\x00', '\n', '\t', '\x7f', '~', '*', '?', '[a]', '#', ';', '='];
const INVALID = [[0xff], [0xfe, 0xff], [0xc3], [0xe2, 0x82], [0xed, 0xa0, 0x80], [0xc0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0x80], [0xf0, 0x9f, 0x91]];
const segment = () => (r() < 0.12 ? Buffer.from(pick(INVALID)) : Buffer.from(pick(SEG)));
const genPath = (n = 1 + Math.floor(r() * 6)) => {
  const parts = [];
  if (r() < 0.4) parts.push(Buffer.from('/'.repeat(1 + Math.floor(r() * 3))));
  for (let i = 0; i < n; i++) {
    if (i) parts.push(Buffer.from('/'.repeat(r() < 0.8 ? 1 : 2 + Math.floor(r() * 3))));
    parts.push(segment());
  }
  if (r() < 0.2) parts.push(Buffer.from('/'.repeat(1 + Math.floor(r() * 2))));
  return Buffer.concat(parts);
};
for (let i = 0; i < 1800; i++) one('generated', ONE[i % ONE.length], genPath());
for (const ep of ONE) {
  for (const n of [40, 150, 300]) one('generated', ep, genPath(n));
  one('generated', ep, '/'.repeat(300));
  one('generated', ep, '../'.repeat(120) + 'x');
  one('generated', ep, 'a/'.repeat(500) + '../'.repeat(499));
  one('generated', ep, '.'.repeat(64));
}
for (let i = 0; i < 400; i++) join('generated', Array.from({ length: Math.floor(r() * 7) }, () => (r() < 0.25 ? Buffer.alloc(0) : genPath(1 + Math.floor(r() * 2)))));
const PAT = ['a', 'b', 'c', '/', '*', '**', '?', '.', 'α', 'ζ', '☺', '日', '[a-c]', '[^a]', '[^a-c]', '[ab]', '[\\]]', '[\\-]', '[α-ω]', '[\\\\]', '\\*', '\\?', '\\[', '\\', '[', ']', '[]', '[^]', '[a-]', '[-a]', '[a', '[\\', '[x-\\', '^', '-', '[!a]', '[a-c-e]', '[c-a]'];
const NAME = ['a', 'b', 'c', '/', '.', 'α', 'β', 'ω', '☺', '日', ']', '-', '\\', '*', '?', '[', '^', 'ab', 'abc', 'x/y', '', '👍'];
for (let i = 0; i < 1100; i++) {
  const pattern = Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick(PAT)).join('');
  // Half the names follow the pattern's literal letters, so true answers are common too.
  const name = r() < 0.5 ? pattern.replace(/\[[^\]]*\]?|[*?\\]/g, () => pick(NAME)) : Array.from({ length: Math.floor(r() * 5) }, () => pick(NAME)).join('');
  match('generated', r() < 0.08 ? Buffer.concat([Buffer.from(pattern), Buffer.from(pick(INVALID))]) : pattern, r() < 0.08 ? Buffer.concat([Buffer.from(name), Buffer.from(pick(INVALID))]) : name);
}
// UTF-8 boundaries (first and last rune of every encoded length, around the surrogates), each also cut short:
// they decide where utf8.DecodeRune says RuneError, which both JSON encoding and ? / [..] in Match depend on.
for (const c of ['\u007f', '\u0080', '\u07bf', '\u07c0', '\u07ff', '\u0800', '\u0fff', '\u1000', '\ud7ff', '\ue000', '\uffbf', '\uffff', '\u{10000}', '\u{3ffff}', '\u{fffbf}', '\u{10ffff}']) {
  const b = Buffer.from(c);
  for (const v of [b, b.subarray(0, b.length - 1), Buffer.concat([b.subarray(0, b.length - 1), Buffer.from('x')])]) {
    for (const ep of ONE) one('generated', ep, Buffer.concat([Buffer.from('a/'), v, Buffer.from('.'), v]));
    for (const pattern of ['?', '??', '[^a]', '[\u0080-\u{10ffff}]', `[${c}]`, `[${c}-${c}]`, '*']) match('generated', pattern, v);
  }
}
match('generated', '*'.repeat(50) + 'b', 'a'.repeat(60));
match('generated', 'a*'.repeat(20) + 'b', 'a'.repeat(40));
match('generated', '[' + 'a-z'.repeat(100) + ']', 'q');

// 3. HTTP level: what net/http and url.ParseQuery do before path.X runs
for (const [ep, q] of [
  ['clean', 'p=a+b'], ['clean', 'p=a%20b'], ['clean', 'p=a%2Bb'], ['clean', 'p=%2fa%2F..%2fb'], ['base', 'p=%e6%97%a5'], ['base', 'p=%E6%97%A5'],
  ['clean', 'p=%zz'], ['clean', 'p=%4'], ['clean', 'p=a%'], ['clean', 'p=%'], ['clean', 'p=a;b'], ['clean', 'p=a&p=b'], ['clean', 'p=&p=b'],
  ['clean', 'p'], ['clean', ''], ['clean', 'q=a'], ['clean', '%70=/a/../b'], ['clean', 'P=a'], ['clean', 'p=a&p=%zz'], ['clean', 'p=%zz&p=b'],
  ['clean', 'x=1;y=2&p=a/./b'], ['clean', 'p=a&&&'], ['clean', '&&p=a'], ['clean', 'p==a'], ['clean', 'p=a=b'], ['clean', 'p=a?b'], ['clean', 'p=a%3Fb'],
  ['clean', 'p=/a/b' + '&'.repeat(9998)], ['clean', 'p=/a/../b' + '&'.repeat(9999)], ['clean', 'p=/a/../b' + '&'.repeat(10000)],
  ['join', 'e=a&x=1&e=b'], ['join', 'e'], ['join', 'e&e'], ['join', 'e=a;b&e=c'], ['join', 'e=%zz&e=c'], ['join', 'e=a+b&e=c+d'],
  ['match', 'pattern=a*'], ['match', 'name=a'], ['match', 'pattern=%5B&name=a'], ['match', 'pattern=a&pattern=b&name=b'], ['match', 'pattern=*&name=a+b'], ['match', 'pattern=[&pattern=a&name=a'],
  ['split', 'p=a/b&p=c'], ['isabs', 'p=+/a'], ['isabs', 'p=%2F'], ['ext', 'p=a.b+c'],
])
  add('http', `/${ep}${q === '' ? '' : '?' + q}`);
// ServeMux cleans the request path with path.Clean and answers 307 when it changed (fetch already resolves
// /./ and /../ on the client, so only repeated slashes reach the server); route names match unescaped.
for (const url of ['//', '//clean?p=a', '/clean//', '//clean//?p=x', '///match?pattern=*&name=a', '/clean?', '/a//b/?q=%3C%26%3E', '//nope?x=%22a%22', '/cl%65an?p=a/../b', '/%63lean?p=a', '/MATCH', '/clean%2F', '/clean%2f?p=a', '/j%6F%69n?e=a&e=b'])
  add('http', url);
for (const [method, url] of [['POST', '//clean?p=a'], ['HEAD', '//clean'], ['POST', '/cl%65an']]) add('http', url, method);
for (const url of ['/clean/', '/CLEAN', '/Clean?p=a', '/nope', '/', '/clean/x', '/base/', '/match/', '/join/?e=a', '/__proto__'])
  add('http', url);
for (const [method, url] of [['HEAD', '/clean?p=a/../b'], ['HEAD', '/nope'], ['POST', '/clean?p=a'], ['PUT', '/match'], ['DELETE', '/join?e=a'], ['OPTIONS', '/clean'], ['PATCH', '/split'], ['POST', '/nope']])
  add('http', url, method);

process.stdout.write(out.map((o) => JSON.stringify(o)).join('\n') + '\n');
console.error(`${out.length} inputs: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
