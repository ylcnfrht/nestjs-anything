#!/usr/bin/env node
// Inputs for real-world proof #3 (scripts/try-realworld-spring.mjs): the official RealWorld Postman collection
// (realworld-apps/realworld commit 065e87e, api/Conduit.postman_collection.json, vendored in
// examples/realworld-spring-to-nest/postman/) converted request by request, in order, then extra variety.
// Values the collection keeps from answers (pm.globals.set('token', user.token)) become "save" entries, and its
// {{token}} placeholders are filled by `record --inputs` from them. Users are synthetic test data.
// Usage: node scripts/realworld-inputs.mjs > examples/realworld-spring-to-nest/inputs.jsonl
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const collection = JSON.parse(fs.readFileSync(path.join(root, 'examples/realworld-spring-to-nest/postman/Conduit.postman_collection.json'), 'utf8'));
// The collection's environment: the Spring app serves the API at the root, so {{APIURL}} is empty.
const env = { APIURL: '', USERNAME: 'conduit_tester', EMAIL: 'conduit_tester@example.test', PASSWORD: 'Synthetic-pass-1' };

const out = [];
const add = (o) => out.push(o);

// pm.globals.set('slug', article.slug) / responseJSON.article.slug: the variable names in these scripts are the
// answer's root keys (var article = responseJSON.article), so both read as the dotted path "article.slug".
function saves(item) {
  const save = {};
  for (const e of item.event ?? []) for (const line of e.script?.exec ?? []) for (const m of line.matchAll(/pm\.globals\.set\('(\w+)',\s*([\w.]+)\)/g)) save[m[1]] = m[2].replace(/^responseJSON\./, '');
  return Object.keys(save).length ? save : undefined;
}
// The collection request by request, in order, with {{APIURL}} etc. filled from env (exported for proof #4,
// scripts/realworld-dotnet-inputs.mjs, whose app serves the API under /api).
export function postmanInputs(env) {
  const fill = (s) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => env[k] ?? m);
  const list = [];
  (function walk(items) {
    for (const item of items) {
      if (item.item) {
        walk(item.item);
        continue;
      }
      const r = item.request;
      const url = fill(typeof r.url === 'string' ? r.url : r.url.raw);
      const headers = Object.fromEntries((r.header ?? []).filter((h) => !h.disabled).map((h) => [h.key.toLowerCase(), fill(h.value)]));
      const raw = r.body?.mode === 'raw' ? fill(r.body.raw) : undefined;
      list.push({ name: `postman: ${item.name}`, method: r.method, path: url, headers, ...(raw ? { body: raw } : {}), ...(saves(item) ? { save: saves(item) } : {}) });
    }
  })(collection.item);
  return list;
}
postmanInputs(env).forEach(add);

// Extra variety the collection does not cover.
const J = { 'content-type': 'application/json' };
const as = (token) => ({ ...J, authorization: `Token {{${token}}}` });
const req = (name, method, p, headers, json, save) => add({ name: `extra: ${name}`, method, path: p, headers, ...(json !== undefined ? { body: typeof json === 'string' ? json : JSON.stringify(json) } : {}), ...(save ? { save } : {}) });

req('login again', 'POST', '/users/login', J, { user: { email: env.EMAIL, password: env.PASSWORD } }, { token: 'user.token' });
req('register a reader with a unicode name', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'zoë_reader', password: 'Synthetic-pass-2' } }, { reader: 'user.token' });
req('register: duplicate username and email', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'zoë_reader', password: 'x' } });
req('register: every field missing', 'POST', '/users', J, { user: {} });
req('register: invalid email only', 'POST', '/users', J, { user: { email: 'not-an-email', username: 'someone_new', password: 'x' } });
req('register: body without the root key', 'POST', '/users', J, { email: 'a@example.test', username: 'a', password: 'x' });
req('register: malformed JSON', 'POST', '/users', J, '{"user":');
req('register: text/plain body', 'POST', '/users', { 'content-type': 'text/plain' }, 'hello');
req('register: empty body', 'POST', '/users', J, '');
req('login: unknown email', 'POST', '/users/login', J, { user: { email: 'nobody@example.test', password: 'x' } });
req('login: not an email', 'POST', '/users/login', J, { user: { email: 'nobody', password: 'x' } });

const articles = [
  ['İstanbul’da Çay & Simit', ['türkçe', 'çay', 'dragons', 'zeta', 'alpha']],
  ['Hello, World. Again?', ['greeting']],
  ['Ünïcödé — ☕ coffee notes', ['☕', 'alpha', 'beta', 'gamma', 'delta', 'epsilon']],
  ['Pagination one', ['p', 'q']],
  ['Pagination two', []],
  ['Pagination three', ['dragons']],
];
articles.forEach(([title, tagList], i) => req(`create article ${i + 1}`, 'POST', '/articles', as('token'), { article: { title, description: `Description ${i + 1}`, body: `Body ${i + 1}\nwith a second line`, tagList } }, { [`a${i + 1}`]: 'article.slug', [`aid${i + 1}`]: 'article.id' }));
req('create: same slug from different punctuation', 'POST', '/articles', as('token'), { article: { title: 'hello world. again?', description: 'd', body: 'b', tagList: [] } });
req('create: without tagList', 'POST', '/articles', as('token'), { article: { title: 'No tag list at all', description: 'd', body: 'b' } });
req('create: tagList is a string', 'POST', '/articles', as('token'), { article: { title: 'Tag list string', description: 'd', body: 'b', tagList: 'one' } });
// Not all three blank: "title" and "body" share a java.util.HashMap bucket, and which comes first in Spring's 422 is
// a coin flip per request (16 vs 14 in 30 tries), which no port can match.
req('create: title and description blank', 'POST', '/articles', as('token'), { article: { title: ' ', description: '', body: 'b' } });
req('create: duplicate tags', 'POST', '/articles', as('reader'), { article: { title: 'Reader writes too', description: 'd', body: 'b', tagList: ['beta', 'beta', 'reader'] } }, { r1: 'article.slug' });
req('create: number body', 'POST', '/articles', as('reader'), { article: { title: 'Numbers as text', description: 7, body: 3.5, tagList: [] } });

for (const q of ['', '?limit=2', '?limit=2&offset=2', '?offset=4', '?offset=100', '?limit=0', '?limit=-3', '?offset=-1', '?limit=1000', '?limit=abc', '?tag=%C3%A7ay', '?tag=alpha', '?tag=alpha&limit=1&offset=1', '?author=zo%C3%AB_reader', '?author=nobody', '?tag=dragons&author=conduit_tester'])
  req(`list ${q || 'all'}`, 'GET', `/articles${q}`, {});
req('list with auth', 'GET', '/articles?limit=3', as('reader'));

req('reader favorites 1', 'POST', '/articles/{{a1}}/favorite', as('reader'));
req('reader favorites 1 again', 'POST', '/articles/{{a1}}/favorite', as('reader'));
req('reader favorites 3', 'POST', '/articles/{{a3}}/favorite', as('reader'));
req('author favorites 1', 'POST', '/articles/{{a1}}/favorite', as('token'));
req('favorite a missing article', 'POST', '/articles/missing-slug/favorite', as('reader'));
req('unfavorite something never favorited', 'DELETE', '/articles/{{a2}}/favorite', as('reader'));
req('favorited by reader', 'GET', '/articles?favorited=zo%C3%AB_reader', {});
req('favorited by reader, seen by reader', 'GET', '/articles?favorited=zo%C3%AB_reader', as('reader'));
req('single article with counts', 'GET', '/articles/{{a1}}', as('reader'));

req('reader follows the author', 'POST', '/profiles/conduit_tester/follow', as('reader'));
req('reader follows the author again', 'POST', '/profiles/conduit_tester/follow', as('reader'));
req('follow a missing user', 'POST', '/profiles/nobody-here/follow', as('reader'));
req('author follows themselves', 'POST', '/profiles/conduit_tester/follow', as('token'));
for (const q of ['', '?limit=1', '?limit=2', '?limit=3&offset=1', '?offset=5', '?limit=0']) req(`reader feed ${q || 'default'}`, 'GET', `/articles/feed${q}`, as('reader'));
req('author feed (follows themselves)', 'GET', '/articles/feed?limit=4', as('token'));
req('profile of the author, seen by reader', 'GET', '/profiles/conduit_tester', as('reader'));
req('profile with a unicode name', 'GET', '/profiles/zo%C3%AB_reader', {});
req('list seen by a follower', 'GET', '/articles?author=conduit_tester&limit=2', as('reader'));

req('reader comments', 'POST', '/articles/{{a1}}/comments', as('reader'), { comment: { body: 'Çok güzel 👍🏽' } }, { c1: 'comment.id' });
req('author comments', 'POST', '/articles/{{a1}}/comments', as('token'), { comment: { body: 'Thanks!' } }, { c2: 'comment.id' });
req('comment: missing body field', 'POST', '/articles/{{a1}}/comments', as('token'), { comment: {} });
req('comment on a missing article', 'POST', '/articles/missing-slug/comments', as('token'), { comment: { body: 'x' } });
req('comments, anonymous', 'GET', '/articles/{{a1}}/comments', {});
req('comments, seen by reader', 'GET', '/articles/{{a1}}/comments', as('reader'));
req('comments of a missing article', 'GET', '/articles/missing-slug/comments', {});
req('reader deletes the author comment', 'DELETE', '/articles/{{a1}}/comments/{{c2}}', as('reader'));
req('author deletes the reader comment', 'DELETE', '/articles/{{a1}}/comments/{{c1}}', as('token'));
req('delete a missing comment', 'DELETE', '/articles/{{a1}}/comments/no-such-comment', as('token'));
req('comments after delete', 'GET', '/articles/{{a1}}/comments', as('token'));

req('update article title (slug changes)', 'PUT', '/articles/{{a4}}', as('token'), { article: { title: 'Pagination one, renamed!' } }, { a4: 'article.slug' });
req('old slug is gone', 'GET', '/articles/pagination-one', {});
req('update article with empty strings', 'PUT', '/articles/{{a4}}', as('token'), { article: { title: '', description: '', body: '' } });
req('update article: description and body', 'PUT', '/articles/{{a4}}', as('token'), { article: { description: 'New description', body: 'New body' } });
req('update article to a taken slug', 'PUT', '/articles/{{a4}}', as('token'), { article: { title: 'Pagination two' } });
req('update article: no root key', 'PUT', '/articles/{{a4}}', as('token'), { body: 'x' });
req('reader updates the author article', 'PUT', '/articles/{{a4}}', as('reader'), { article: { body: 'mine now' } });
req('reader deletes the author article', 'DELETE', '/articles/{{a5}}', as('reader'));
req('author deletes article 5', 'DELETE', '/articles/{{a5}}', as('token'));
req('tags after deletes', 'GET', '/tags', {});

req('update user bio and image', 'PUT', '/user', as('reader'), { user: { bio: 'I read things ✨', image: 'https://example.test/zoe.png' } });
req('update user: taken username', 'PUT', '/user', as('reader'), { user: { username: 'conduit_tester' } });
req('update user: taken email and username', 'PUT', '/user', as('reader'), { user: { email: env.EMAIL, username: 'conduit_tester' } });
req('update user: invalid email', 'PUT', '/user', as('reader'), { user: { email: 'nope' } });
req('update user: rename', 'PUT', '/user', as('reader'), { user: { username: 'zoe_renamed' } });
req('profile after rename', 'GET', '/profiles/zoe_renamed', as('token'));
req('current user after rename', 'GET', '/user', as('reader'));
req('update password then log in with it', 'PUT', '/user', as('reader'), { user: { password: 'Synthetic-pass-3' } });
req('login with the new password', 'POST', '/users/login', J, { user: { email: 'zoe.reader@example.test', password: 'Synthetic-pass-3' } });

req('Bearer scheme also works', 'GET', '/user', { authorization: 'Bearer {{token}}' });
req('scheme only', 'GET', '/user', { authorization: 'Token' });
req('garbage token', 'GET', '/user', { authorization: 'Token not.a.jwt' });
req('garbage token on a public route', 'GET', '/articles/{{a1}}', { authorization: 'Token not.a.jwt' });
req('HEAD on a public route', 'HEAD', '/tags', {});
req('unknown route, anonymous', 'GET', '/nope', {});
req('unknown route, signed in', 'GET', '/nope', as('token'));
req('/api prefix is not served', 'GET', '/api/articles', {});
req('CORS preflight', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' });
req('CORS simple request', 'GET', '/tags', { origin: 'https://app.example.test' });
// Found by held-out and fuzz in the first round: method and path matching outside the handlers.
req('mapped path, wrong method', 'GET', '/users', as('token'));
req('mapped path, wrong method (tags)', 'DELETE', '/tags', as('token'));
req('mapped path, PATCH', 'PATCH', '/articles/{{a1}}', as('token'));
req('feed path takes POST? no', 'POST', '/articles/feed', as('token'));
req('plain OPTIONS on a mapped path', 'OPTIONS', '/articles/{{a1}}', {});
req('plain OPTIONS on tags', 'OPTIONS', '/tags', {});
req('plain OPTIONS on an unknown path', 'OPTIONS', '/nope', {});
req('CORS preflight with a header that is not allowed', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-custom' });
req('paths are case-sensitive', 'GET', '/USER', as('token'));
req('paths are case-sensitive, anonymous', 'GET', '/Tags', {});
req('trailing slash, anonymous', 'GET', '/tags/', {});
req('trailing slash, signed in', 'GET', '/tags/', as('token'));
req('feed with a trailing slash, anonymous', 'GET', '/articles/feed/', {});
req('article with a trailing slash', 'GET', '/articles/{{a1}}/', {});
req('reader unfollows', 'DELETE', '/profiles/conduit_tester/follow', as('reader'));
req('reader unfollows again', 'DELETE', '/profiles/conduit_tester/follow', as('reader'));
req('feed after unfollow', 'GET', '/articles/feed', as('reader'));
req('final list', 'GET', '/articles?limit=100', as('token'));

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(out.map((o) => JSON.stringify(o)).join('\n') + '\n');
