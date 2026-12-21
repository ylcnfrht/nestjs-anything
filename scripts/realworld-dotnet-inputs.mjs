#!/usr/bin/env node
// Inputs for real-world proof #4 (scripts/try-realworld-dotnet.mjs): the official RealWorld Postman collection
// (the same conversion as proof #3, scripts/realworld-inputs.mjs, with {{APIURL}} = /api because this ASP.NET Core
// app mounts every controller under /api), then extra variety aimed at what this app does: FluentValidation rules
// (blank vs whitespace vs too short, email shape, 256/320 length limits), System.Text.Json binding (case-insensitive
// property names, numbers where strings belong, null list items), 409 conflicts, slug suffixes, Take/Skip edge
// values, ASP.NET routing (case-insensitive paths, trailing slash, 405 + Allow) and the JwtBearer schemes.
// Users are synthetic test data.
// Usage: node scripts/realworld-dotnet-inputs.mjs > examples/realworld-dotnet-to-nest/inputs.jsonl
import { postmanInputs } from './realworld-inputs.mjs';

const env = { APIURL: '/api', USERNAME: 'conduit_tester', EMAIL: 'conduit_tester@example.test', PASSWORD: 'Synthetic-pass-1' };
const out = postmanInputs(env);

const J = { 'content-type': 'application/json' };
const as = (token) => ({ ...J, authorization: `Token {{${token}}}` });
const req = (name, method, p, headers, json, save) => out.push({ name: `extra: ${name}`, method, path: `/api${p}`, headers, ...(json !== undefined ? { body: typeof json === 'string' ? json : JSON.stringify(json) } : {}), ...(save ? { save } : {}) });

// --- users
req('login again', 'POST', '/users/login', J, { user: { email: env.EMAIL, password: env.PASSWORD } }, { token: 'user.token' });
req('register a reader with a unicode name', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'zoë_reader', password: 'Synthetic-pass-2' } }, { reader: 'user.token' });
req('register: duplicate username and email (username wins)', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'zoë_reader', password: 'Synthetic-pass-9' } });
req('register: duplicate email only', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'someone_else', password: 'Synthetic-pass-9' } });
req('register: every field missing', 'POST', '/users', J, { user: {} });
req('register: every field blank', 'POST', '/users', J, { user: { email: '', username: '', password: '' } });
req('register: whitespace only', 'POST', '/users', J, { user: { email: '   ', username: ' \t', password: '        ' } });
req('register: password 7 chars', 'POST', '/users', J, { user: { email: 'short@example.test', username: 'short_pw', password: 'abcdefg' } });
req('register: invalid emails', 'POST', '/users', J, { user: { email: 'not-an-email', username: 'someone_new', password: 'Synthetic-pass-9' } });
req('register: email with two @', 'POST', '/users', J, { user: { email: 'a@b@example.test', username: 'someone_new', password: 'Synthetic-pass-9' } });
req('register: email ends with @', 'POST', '/users', J, { user: { email: 'someone@', username: 'someone_new', password: 'Synthetic-pass-9' } });
req('register: username of 257 chars', 'POST', '/users', J, { user: { email: 'long@example.test', username: 'u'.repeat(257), password: 'Synthetic-pass-9' } });
req('register: email of 321 chars', 'POST', '/users', J, { user: { email: 'e'.repeat(308) + '@example.test', username: 'long_email', password: 'Synthetic-pass-9' } });
req('register: null fields', 'POST', '/users', J, { user: { email: null, username: null, password: null } });
req('register: numbers where strings belong', 'POST', '/users', J, { user: { email: 'num@example.test', username: 42, password: 'Synthetic-pass-9' } });
req('register: user is null', 'POST', '/users', J, { user: null });
req('register: body without the root key', 'POST', '/users', J, { email: 'a@example.test', username: 'a', password: 'x' });
req('register: property names in other case', 'POST', '/users', J, { USER: { Email: 'case@example.test', USERNAME: 'case_user', password: 'Synthetic-pass-4' } });
req('register: unknown fields are ignored', 'POST', '/users', J, { user: { email: 'extra@example.test', username: 'extra_user', password: 'Synthetic-pass-5', bio: 'ignored', admin: true } });
req('register: an array body', 'POST', '/users', J, [1, 2]);
req('register: malformed JSON', 'POST', '/users', J, '{"user":');
req('register: text/plain body', 'POST', '/users', { 'content-type': 'text/plain' }, 'hello');
req('register: no content type', 'POST', '/users', {}, '{"user":{}}');
req('register: empty body', 'POST', '/users', J, '');
req('login: unknown email', 'POST', '/users/login', J, { user: { email: 'nobody@example.test', password: 'whatever-it-is' } });
req('login: wrong password', 'POST', '/users/login', J, { user: { email: env.EMAIL, password: 'wrong-password' } });
req('login: not an email', 'POST', '/users/login', J, { user: { email: 'nobody', password: 'x' } });
req('login: blank', 'POST', '/users/login', J, { user: { email: '', password: '' } });
req('login: no user', 'POST', '/users/login', J, {});

// --- articles
const articles = [
  ['İstanbul’da Çay & Simit', ['türkçe', 'çay', 'dragons', 'zeta', 'alpha']],
  ['Hello, World. Again?', ['greeting']],
  ['Ünïcödé — ☕ coffee notes', ['☕', 'alpha', 'beta', 'gamma', 'delta', 'epsilon']],
  ['Pagination one', ['p', 'q']],
  ['Pagination two', []],
  ['Pagination three', ['dragons']],
];
articles.forEach(([title, tagList], i) => req(`create article ${i + 1}`, 'POST', '/articles', as('token'), { article: { title, description: `Description ${i + 1}`, body: `Body ${i + 1}\nwith a second line`, tagList } }, { [`a${i + 1}`]: 'article.slug' }));
req('create: same slug from different punctuation (-1)', 'POST', '/articles', as('token'), { article: { title: 'hello world. again?', description: 'd', body: 'b', tagList: [] } });
req('create: same title again (-2)', 'POST', '/articles', as('token'), { article: { title: 'Hello, World. Again?', description: 'd', body: 'b' } });
req('create: a title with no slug characters', 'POST', '/articles', as('token'), { article: { title: '☕☕☕', description: 'd', body: 'b' } }, { empty1: 'article.slug' });
req('create: another one (slug "-1")', 'POST', '/articles', as('token'), { article: { title: '— — —', description: 'd', body: 'b' } }, { empty2: 'article.slug' });
req('create: a title longer than 45 slug chars', 'POST', '/articles', as('token'), { article: { title: 'A very long title that goes on and on well past the slug limit', description: 'd', body: 'b', tagList: ['  spaced tag  ', 'UPPER'] } });
req('create: without tagList', 'POST', '/articles', as('token'), { article: { title: 'No tag list at all', description: 'd', body: 'b' } });
req('create: tagList is a string', 'POST', '/articles', as('token'), { article: { title: 'Tag list string', description: 'd', body: 'b', tagList: 'one' } });
req('create: tagList with a null item', 'POST', '/articles', as('token'), { article: { title: 'Null tag', description: 'd', body: 'b', tagList: ['ok', null] } });
req('create: title and description blank', 'POST', '/articles', as('token'), { article: { title: ' ', description: '', body: 'b' } });
req('create: everything missing', 'POST', '/articles', as('token'), { article: {} });
req('create: article is null', 'POST', '/articles', as('token'), { article: null });
req('create: no root key', 'POST', '/articles', as('token'), { title: 'x' });
req('create: duplicate tags', 'POST', '/articles', as('reader'), { article: { title: 'Reader writes too', description: 'd', body: 'b', tagList: ['beta', 'beta', 'reader', 'Beta'] } }, { r1: 'article.slug' });
req('create: number body', 'POST', '/articles', as('reader'), { article: { title: 'Numbers as text', description: 7, body: 3.5, tagList: [] } });
req('create: anonymous', 'POST', '/articles', J, { article: { title: 't', description: 'd', body: 'b' } });

for (const q of ['', '?limit=2', '?limit=2&offset=2', '?offset=4', '?offset=100', '?limit=0', '?limit=-3', '?offset=-1', '?limit=1000', '?limit=abc', '?offset=1.5', '?limit=99999999999', '?limit=', '?limit=1&limit=3', '?tag=%C3%A7ay', '?tag=alpha', '?tag=ALPHA', '?tag=%20%20', '?tag=alpha&limit=1&offset=1', '?author=zo%C3%AB_reader', '?author=nobody', '?tag=dragons&author=conduit_tester', '?Limit=1&TAG=alpha'])
  req(`list ${q || 'all'}`, 'GET', `/articles${q}`, {});
req('list with auth', 'GET', '/articles?limit=3', as('reader'));
req('the article with an empty slug', 'GET', '/articles/{{empty2}}', {});

req('reader favorites 1', 'POST', '/articles/{{a1}}/favorite', as('reader'));
req('reader favorites 1 again', 'POST', '/articles/{{a1}}/favorite', as('reader'));
req('reader favorites 3', 'POST', '/articles/{{a3}}/favorite', as('reader'));
req('author favorites 1', 'POST', '/articles/{{a1}}/favorite', as('token'));
req('favorite a missing article', 'POST', '/articles/missing-slug/favorite', as('reader'));
req('favorite, anonymous', 'POST', '/articles/{{a1}}/favorite', {});
req('unfavorite something never favorited', 'DELETE', '/articles/{{a2}}/favorite', as('reader'));
req('unfavorite a missing article', 'DELETE', '/articles/missing-slug/favorite', as('reader'));
req('favorited by reader', 'GET', '/articles?favorited=zo%C3%AB_reader', {});
req('favorited by reader, seen by reader', 'GET', '/articles?favorited=zo%C3%AB_reader', as('reader'));
req('single article with counts', 'GET', '/articles/{{a1}}', as('reader'));
req('single article, anonymous', 'GET', '/articles/{{a1}}', {});

req('reader follows the author', 'POST', '/profiles/conduit_tester/follow', as('reader'));
req('reader follows the author again', 'POST', '/profiles/conduit_tester/follow', as('reader'));
req('follow a missing user', 'POST', '/profiles/nobody-here/follow', as('reader'));
req('follow, anonymous', 'POST', '/profiles/conduit_tester/follow', {});
req('author follows themselves', 'POST', '/profiles/conduit_tester/follow', as('token'));
for (const q of ['', '?limit=1', '?limit=2', '?limit=3&offset=1', '?offset=5', '?limit=0', '?tag=alpha', '?author=nobody']) req(`reader feed ${q || 'default'}`, 'GET', `/articles/feed${q}`, as('reader'));
req('author feed (follows themselves)', 'GET', '/articles/feed?limit=4', as('token'));
req('feed, anonymous', 'GET', '/articles/feed', {});
req('single article seen by a follower (author.following)', 'GET', '/articles/{{a1}}', as('reader'));
req('profile of the author, seen by reader', 'GET', '/profiles/conduit_tester', as('reader'));
req('profile with a unicode name', 'GET', '/profiles/zo%C3%AB_reader', {});
req('profile names are case-sensitive', 'GET', '/profiles/CONDUIT_TESTER', {});
req('list seen by a follower', 'GET', '/articles?author=conduit_tester&limit=2', as('reader'));

req('reader comments', 'POST', '/articles/{{a1}}/comments', as('reader'), { comment: { body: 'Çok güzel 👍🏽' } }, { c1: 'comment.id' });
req('author comments', 'POST', '/articles/{{a1}}/comments', as('token'), { comment: { body: 'Thanks!' } }, { c2: 'comment.id' });
req('author comments on article 2', 'POST', '/articles/{{a2}}/comments', as('token'), { comment: { body: 'Elsewhere' } }, { c3: 'comment.id' });
req('comment: missing body field', 'POST', '/articles/{{a1}}/comments', as('token'), { comment: {} });
req('comment: whitespace body', 'POST', '/articles/{{a1}}/comments', as('token'), { comment: { body: '   ' } });
req('comment: comment is null', 'POST', '/articles/{{a1}}/comments', as('token'), { comment: null });
req('comment: no root key', 'POST', '/articles/{{a1}}/comments', as('token'), { body: 'x' });
req('comment on a missing article', 'POST', '/articles/missing-slug/comments', as('token'), { comment: { body: 'x' } });
req('comment, anonymous', 'POST', '/articles/{{a1}}/comments', J, { comment: { body: 'x' } });
req('comments, anonymous', 'GET', '/articles/{{a1}}/comments', {});
req('comments, seen by reader', 'GET', '/articles/{{a1}}/comments', as('reader'));
req('comments of a missing article', 'GET', '/articles/missing-slug/comments', {});
req('reader deletes the author comment', 'DELETE', '/articles/{{a1}}/comments/{{c2}}', as('reader'));
req('delete a comment through another article', 'DELETE', '/articles/{{a1}}/comments/{{c3}}', as('token'));
req('author deletes the reader comment', 'DELETE', '/articles/{{a1}}/comments/{{c1}}', as('token'));
req('delete it again', 'DELETE', '/articles/{{a1}}/comments/{{c1}}', as('token'));
req('delete a comment: id is not a number', 'DELETE', '/articles/{{a1}}/comments/no-such-comment', as('token'));
req('delete a comment: id 0', 'DELETE', '/articles/{{a1}}/comments/0', as('token'));
req('delete a comment on a missing article', 'DELETE', '/articles/missing-slug/comments/1', as('token'));
req('delete a comment, anonymous', 'DELETE', '/articles/{{a1}}/comments/{{c2}}', {});
req('comments after delete', 'GET', '/articles/{{a1}}/comments', as('token'));

req('update article title (slug changes)', 'PUT', '/articles/{{a4}}', as('token'), { article: { title: 'Pagination one, renamed!' } }, { a4: 'article.slug' });
req('old slug is gone', 'GET', '/articles/pagination-one', {});
req('update article with empty strings', 'PUT', '/articles/{{a4}}', as('token'), { article: { title: '', description: '', body: '' } });
req('update article: nulls keep values', 'PUT', '/articles/{{a4}}', as('token'), { article: { title: null, description: null, body: null } });
req('update article: same title, nothing changes', 'PUT', '/articles/{{a4}}', as('token'), { article: { title: 'Pagination one, renamed!' } });
req('update article: description and body', 'PUT', '/articles/{{a4}}', as('token'), { article: { description: 'New description', body: 'New body' } });
req('update article: new tags', 'PUT', '/articles/{{a4}}', as('token'), { article: { tagList: ['q', 'new', 'new', 'aaa'] } });
req('update article: tagList null', 'PUT', '/articles/{{a4}}', as('token'), { article: { tagList: null } });
req('update article: tagList cleared', 'PUT', '/articles/{{a4}}', as('token'), { article: { tagList: [] } });
req('reader updates the author article with an invalid tagList (422 before 403)', 'PUT', '/articles/{{a4}}', as('reader'), { article: { tagList: null } });
req('reader updates the author article with an unreadable body (422 before 403)', 'PUT', '/articles/{{a4}}', as('reader'), '{"article":{"title":1}}');
req('update article to a taken slug', 'PUT', '/articles/{{a4}}', as('token'), { article: { title: 'Pagination two' } }, { a4: 'article.slug' });
req('update article: no root key', 'PUT', '/articles/{{a4}}', as('token'), { body: 'x' });
req('update article: article is null', 'PUT', '/articles/{{a4}}', as('token'), { article: null });
req('update a missing article', 'PUT', '/articles/missing-slug', as('token'), { article: { body: 'x' } });
req('reader updates the author article', 'PUT', '/articles/{{a4}}', as('reader'), { article: { body: 'mine now' } });
req('update, anonymous', 'PUT', '/articles/{{a4}}', J, { article: { body: 'x' } });
req('reader deletes the author article', 'DELETE', '/articles/{{a5}}', as('reader'));
req('author deletes article 5', 'DELETE', '/articles/{{a5}}', as('token'));
req('delete it again', 'DELETE', '/articles/{{a5}}', as('token'));
req('author deletes article 1 (with favorites and comments)', 'DELETE', '/articles/{{a1}}', as('token'));
req('tags after deletes', 'GET', '/tags', {});

// --- current user
req('update user bio and image', 'PUT', '/user', as('reader'), { user: { bio: 'I read things ✨', image: 'https://example.test/zoe.png' } });
req('update user: empty bio, null image', 'PUT', '/user', as('reader'), { user: { bio: '', image: null } });
req('update user: taken username', 'PUT', '/user', as('reader'), { user: { username: 'conduit_tester' } });
req('update user: taken email', 'PUT', '/user', as('reader'), { user: { email: env.EMAIL } });
req('update user: invalid email', 'PUT', '/user', as('reader'), { user: { email: 'nope' } });
req('update user: null username and email', 'PUT', '/user', as('reader'), { user: { username: null, email: null } });
req('update user: short password', 'PUT', '/user', as('reader'), { user: { password: 'short' } });
req('update user: user is null', 'PUT', '/user', as('reader'), { user: null });
req('update user: empty object', 'PUT', '/user', as('reader'), { user: {} });
req('update user: own username again', 'PUT', '/user', as('reader'), { user: { username: 'zoë_reader' } });
req('update user: rename', 'PUT', '/user', as('reader'), { user: { username: 'zoe_renamed' } });
req('profile after rename', 'GET', '/profiles/zoe_renamed', as('token'));
req('current user after rename', 'GET', '/user', as('reader'));
req('update password then log in with it', 'PUT', '/user', as('reader'), { user: { password: 'Synthetic-pass-3' } });
req('login with the old password', 'POST', '/users/login', J, { user: { email: 'zoe.reader@example.test', password: 'Synthetic-pass-2' } });
req('login with the new password', 'POST', '/users/login', J, { user: { email: 'zoe.reader@example.test', password: 'Synthetic-pass-3' } });
req('update user, anonymous', 'PUT', '/user', J, { user: { bio: 'x' } });

// --- auth schemes and the HTTP layer
req('Bearer scheme also works', 'GET', '/user', { authorization: 'Bearer {{token}}' });
req('lowercase token scheme', 'GET', '/user', { authorization: 'token {{token}}' });
req('scheme only', 'GET', '/user', { authorization: 'Token' });
req('scheme and a space', 'GET', '/user', { authorization: 'Token ' });
req('unknown scheme', 'GET', '/user', { authorization: 'Basic {{token}}' });
req('garbage token', 'GET', '/user', { authorization: 'Token not.a.jwt' });
req('garbage token on a public route', 'GET', '/articles?limit=1', { authorization: 'Token not.a.jwt' });
req('no auth on /user', 'GET', '/user', {});
req('HEAD on a public route', 'HEAD', '/tags', {});
req('unknown route, anonymous', 'GET', '/nope', {});
req('unknown route, signed in', 'GET', '/nope', as('token'));
req('the API is only under /api', 'GET', '/../tags', {});
req('CORS preflight', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' });
req('CORS preflight, any header', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'DELETE', 'access-control-request-headers': 'x-custom' });
req('CORS simple request', 'GET', '/tags', { origin: 'https://app.example.test' });
req('mapped path, wrong method', 'GET', '/users', as('token'));
req('mapped path, wrong method (tags)', 'DELETE', '/tags', as('token'));
req('mapped path, PATCH', 'PATCH', '/articles/{{a2}}', as('token'));
req('feed path takes POST? no', 'POST', '/articles/feed', as('token'));
req('plain OPTIONS on a mapped path', 'OPTIONS', '/articles/{{a2}}', {});
req('plain OPTIONS on an unknown path', 'OPTIONS', '/nope', {});
req('paths are case-insensitive', 'GET', '/USER', as('token'));
req('paths are case-insensitive, anonymous', 'GET', '/Tags', {});
req('trailing slash', 'GET', '/tags/', {});
req('feed with a trailing slash', 'GET', '/articles/feed/', as('reader'));
req('article with a trailing slash', 'GET', '/articles/{{a2}}/', {});
req('reader unfollows', 'DELETE', '/profiles/conduit_tester/follow', as('reader'));
req('reader unfollows again', 'DELETE', '/profiles/conduit_tester/follow', as('reader'));
req('unfollow a missing user', 'DELETE', '/profiles/nobody-here/follow', as('reader'));
req('feed after unfollow', 'GET', '/articles/feed', as('reader'));
req('final list', 'GET', '/articles?limit=100', as('token'));

// --- binding: route values, query values and bodies the API cannot bind
req('blank slug', 'GET', '/articles/%20', {});
req('blank slug, favorite', 'POST', '/articles/%20/favorite', as('reader'));
req('blank slug, update', 'PUT', '/articles/%20', as('token'), { article: { body: 'x' } });
req('blank slug, delete a comment', 'DELETE', '/articles/%20/comments/1', as('token'));
req('blank slug, comments', 'GET', '/articles/%20/comments', {});
req('blank username', 'GET', '/profiles/%20', {});
req('blank username, unfollow', 'DELETE', '/profiles/%20/follow', as('reader'));
req('encoded slash in a slug', 'GET', '/articles/a%2Fb', {});
req('comment id in hex', 'DELETE', '/articles/{{a2}}/comments/0x1', as('token'));
req('comment id out of range', 'DELETE', '/articles/{{a2}}/comments/99999999999', as('token'));
req('comment id with spaces', 'DELETE', '/articles/{{a2}}/comments/%205%20', as('token'));
for (const q of ['?limit=0x', '?limit=0x-1', '?limit=%23', '?limit=0xZZ', '?limit=0x0x1', '?limit=0xFFFFFFFF', '?limit=0x2', '?limit=%2B1&offset=%201%20', '?limit=1e1', '?limit', '?offset=q&favorited=z&limit=abc&author=y&tag=x', '?limit=abc&limit=2', '?limit=+3'])
  req(`list ${q}`, 'GET', `/articles${q}`, {});
req('feed with a bad limit', 'GET', '/articles/feed?limit=x&tag=y', as('reader'));
const bodies = [
  ['trailing comma', '{"user":{"email":"a@b.test","password":"Synthetic-pass-1",}}'],
  ['bare word', '{"user":{"email":x}}'],
  ['missing colon', '{"user" {"email":"a@b.test"}}'],
  ['data after the value', '{"user":{}} x'],
  ['unquoted name', '{user:1}'],
  ["single quotes", "{'user':1}"],
  ['unterminated string', '{"user":{"email":"abc'],
  ['whitespace only', '   '],
  ['null', 'null'],
  ['a string', '"str"'],
  ['a comment after', '{"user":{}}/*c*/'],
  ['bad literal', '{"user":{"email":tru}}'],
  ['bad null', '{"user":{"email":nul}}'],
  ['leading zero', '{"user":{"email":01}}'],
  ['lone minus', '{"user":{"email":-}}'],
  ['dot without digits', '{"user":{"email":1.}}'],
  ['bad exponent', '{"user":{"email":1e}}'],
  ['number then letter', '{"user":{"email":12a}}'],
  ['bad escape', '{"user":{"email":"a\\u0041b","password":"x\\q"}}'],
  ['bad unicode escape', '{"user":{"email":"\\u12G4"}}'],
  ['ends inside a unicode escape', '{"user":{"email":"\\u12'],
  ['tab in a string', '{"user":{"email":"a\tb"}}'],
  ['trailing comma in a list', '{"x":[1,2,],"user":{}}'],
  ['bad literal in an unknown field', '{"x":tru}'],
  ['an object for a string', '{"user":{"email":{"a":1}}}'],
  ['a list for a string', '{"user":{"email":[1]}}'],
  ['true for a string', '{"user":{"email":true}}'],
  ['a number for the user', '{"user":5}'],
  ['a list for the user', '{"user":[]}'],
  ['other case for the user', '{"USER":5}'],
  ['other case for a field', '{"user":{"EMAIL":5}}'],
  ['an array body', '[]'],
  ['the last duplicate wins', '{"user":{"email":"conduit_tester@example.test","password":"Synthetic-pass-1"},"user":null}'],
  ['unclosed object', '{"user":{}'],
  ['mismatched close', '{"user":{}]'],
  ['comma first', '{,}'],
  ['missing comma', '{"x":1 "y":2}'],
  ['ends after a comma', '{"user":{"email":"a"},'],
  ['ends after a value', '{"user":{"email":"a"'],
  ['two lines', '{"user":{"email":"a@b.test",\n"password":true}}'],
  ['bytes before the error count', '{"a":"çağ","user":{"email":"é@b","password":1}}'],
  ['a field name with a dot', '{"user":{"e.mail":tru}}'],
  ['nested unknown with an error', '{"meta":{"list":[1,{"a":x}]}}'],
];
for (const [name, body] of bodies) req(`login body: ${name}`, 'POST', '/users/login', J, body);
req('register body: a number for a field (positional type)', 'POST', '/users', J, '{"user":{"email":5,"username":true}}');
req('register body: a number for the user', 'POST', '/users', J, '{"user":5}');
req('article body: a number in tagList', 'POST', '/articles', as('token'), '{"article":{"title":"t","description":"d","body":"b","tagList":[1]}}');
req('article body: an object in tagList', 'POST', '/articles', as('token'), '{"article":{"title":"t","description":"d","body":"b","tagList":[{}]}}');
req('article body: a number for the article', 'POST', '/articles', as('token'), '{"article":5}');
req('article update body: a number in tagList', 'PUT', '/articles/{{a2}}', as('token'), '{"article":{"tagList":[1]}}');
req('article update body: empty', 'PUT', '/articles/{{a2}}', as('token'), '');
req('article update body: ends after a comma', 'PUT', '/articles/{{a2}}', as('token'), '{"article":{"title":"x"},');
req('comment body: a number for the body', 'POST', '/articles/{{a2}}/comments', as('token'), '{"comment":{"body":5}}');
req('comment body: empty', 'POST', '/articles/{{a2}}/comments', as('token'), '');
req('comment body: a number for the comment', 'POST', '/articles/{{a2}}/comments', as('token'), '{"comment":5}');
req('user update body: empty', 'PUT', '/user', as('token'), '');
req('user update body: a number for bio', 'PUT', '/user', as('token'), '{"user":{"bio":5}}');
req('user update body: a number for the user', 'PUT', '/user', as('token'), '{"user":5}');
req('json with a charset', 'POST', '/users/login', { 'content-type': 'application/json; charset=utf-8' }, { user: { email: env.EMAIL, password: env.PASSWORD } });
req('json as text/json', 'POST', '/users/login', { 'content-type': 'text/json' }, { user: { email: env.EMAIL, password: env.PASSWORD } });
req('json as application/problem+json', 'POST', '/users/login', { 'content-type': 'application/problem+json' }, { user: { email: env.EMAIL, password: env.PASSWORD } });
req('xml content type', 'POST', '/users/login', { 'content-type': 'application/xml' }, '<user/>');
req('415 needs a signed-in user first', 'POST', '/articles', { 'content-type': 'text/plain' }, 'x');
req('415 for a signed-in user', 'POST', '/articles', { authorization: 'Token {{token}}', 'content-type': 'text/plain' }, 'x');
req('two spaces after the scheme', 'GET', '/user', { authorization: 'Token  {{token}}' });
req('BEARER in capitals', 'GET', '/user', { authorization: 'BEARER {{token}}' });
req('CORS preflight on an unknown path', 'OPTIONS', '/nope', { origin: 'https://app.example.test', 'access-control-request-method': 'GET' });
req('CORS preflight, spaced header list', 'OPTIONS', '/tags', { origin: 'https://app.example.test', 'access-control-request-method': 'GET', 'access-control-request-headers': 'a, b,,c' });
req('CORS on a 405', 'PATCH', '/tags', { origin: 'https://app.example.test' });
req('CORS on a 401', 'GET', '/user', { origin: 'https://app.example.test' });
req('CORS on a 404', 'GET', '/nope', { origin: 'https://app.example.test' });
req('OPTIONS without an origin is no preflight', 'OPTIONS', '/tags', { 'access-control-request-method': 'PATCH' });

process.stdout.write(out.map((o) => JSON.stringify(o)).join('\n') + '\n');
