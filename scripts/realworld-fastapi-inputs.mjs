#!/usr/bin/env node
// Inputs for real-world proof #5 (scripts/try-realworld-fastapi.mjs): the official RealWorld Postman collection
// (the same conversion as proof #3, scripts/realworld-inputs.mjs, with {{APIURL}} = /api: the FastAPI app mounts its
// router under settings.api_prefix), then extra variety aimed at what this app does: pydantic v1 validation (422
// {"errors": [{loc, msg, type, ctx}]}, field order, str coercion of numbers and booleans, EmailStr domain lowering and
// "Name <addr>" forms, HttpUrl rules, Query(ge=) bounds and Python int() parsing), Python's json decoder errors,
// FastAPI's body handling by content type, dependency order (404 before 403 before 422), the APIKeyHeader "Token x"
// split, python-slugify slugs, Starlette routing (307 slash redirects, 405, CORS) and this app's own quirks
// ("x or old" updates, articlesCount = page length, unordered SELECTs). Users are synthetic test data.
// Usage: node scripts/realworld-fastapi-inputs.mjs > examples/realworld-fastapi-to-nest/inputs.jsonl
import { postmanInputs } from './realworld-inputs.mjs';

const env = { APIURL: '/api', USERNAME: 'conduit_tester', EMAIL: 'conduit_tester@example.test', PASSWORD: 'Synthetic-pass-1' };
const out = postmanInputs(env);

const J = { 'content-type': 'application/json' };
const as = (token, extra = {}) => ({ ...J, authorization: `Token {{${token}}}`, ...extra });
const req = (name, method, p, headers, json, save) => out.push({ name: `extra: ${name}`, method, path: `/api${p}`, headers, ...(json !== undefined ? { body: typeof json === 'string' ? json : JSON.stringify(json) } : {}), ...(save ? { save } : {}) });
const login = { user: { email: env.EMAIL, password: env.PASSWORD } };

// --- users: register / login
req('login again', 'POST', '/users/login', J, login, { token: 'user.token' });
req('register a reader with a unicode name', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'zoë_reader', password: 'Synthetic-pass-2' } }, { reader: 'user.token' });
req('register: duplicate username and email (username is checked first)', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'zoë_reader', password: 'x' } });
req('register: duplicate email only', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'someone_else', password: 'x' } });
req('register: no user key', 'POST', '/users', J, { email: 'a@example.test', username: 'a', password: 'x' });
req('register: every field missing (pydantic field order)', 'POST', '/users', J, { user: {} });
req('register: user is null', 'POST', '/users', J, { user: null });
req('register: user is a list', 'POST', '/users', J, { user: [] });
req('register: user is a string', 'POST', '/users', J, { user: 'x' });
req('register: body is a JSON array', 'POST', '/users', J, '[]');
req('register: body is a JSON string', 'POST', '/users', J, '"user"');
req('register: body is a JSON number', 'POST', '/users', J, '5');
req('register: invalid email', 'POST', '/users', J, { user: { email: 'not-an-email', username: 'nobody', password: 'x' } });
req('register: invalid email and missing password', 'POST', '/users', J, { user: { email: 'a@b', username: 'nobody' } });
req('register: null username', 'POST', '/users', J, { user: { email: 'nul@example.test', username: null, password: 'x' } });
req('register: number for the email', 'POST', '/users', J, '{"user":{"email":5,"username":"n5","password":"x"}}');
req('register: object for the username', 'POST', '/users', J, '{"user":{"email":"obj@example.test","username":{},"password":"x"}}');
req('register: list for the password', 'POST', '/users', J, '{"user":{"email":"lst@example.test","username":"lst","password":["x"]}}');
req('register: mixed-case email domain (pydantic lowers the domain only)', 'POST', '/users', J, { user: { email: 'Mixed.Case@Example.TEST', username: 'mixed_case', password: 'Synthetic-pass-3' } });
req('login: mixed-case domain finds the lowered address', 'POST', '/users/login', J, { user: { email: 'Mixed.Case@EXAMPLE.test', password: 'Synthetic-pass-3' } });
req('login: other local-part case is another address', 'POST', '/users/login', J, { user: { email: 'mixed.case@example.test', password: 'Synthetic-pass-3' } });
req('register: display-name email form', 'POST', '/users', J, { user: { email: 'Display Name <display@example.test>', username: 'display_name', password: 'Synthetic-pass-4' } });
req('register: numbers and booleans become strings', 'POST', '/users', J, '{"user":{"email":"numbers@example.test","username":12345,"password":1.0}}', { numbers: 'user.token' });
req('login: the float password was stored as "1.0"', 'POST', '/users/login', J, { user: { email: 'numbers@example.test', password: '1.0' } });
req('register: boolean username', 'POST', '/users', J, '{"user":{"email":"bool@example.test","username":true,"password":"x"}}');
req('register: big integer and exponent', 'POST', '/users', J, '{"user":{"email":"big@example.test","username":123456789012345678901234567890,"password":1e3}}');
req('register: extra fields are ignored', 'POST', '/users', J, { user: { email: 'extra@example.test', username: 'extra_fields', password: 'x', bio: 'ignored', admin: true } });
req('register: whitespace-only username is accepted', 'POST', '/users', J, { user: { email: 'space@example.test', username: '   ', password: 'x' } });
req('register: malformed JSON (cut off)', 'POST', '/users', J, '{"user":');
req('register: malformed JSON (trailing comma)', 'POST', '/users', J, '{"user": {"email": "a@example.test",}}');
req('register: malformed JSON (missing colon)', 'POST', '/users', J, '{"user" {}}');
req('register: malformed JSON (extra data)', 'POST', '/users', J, '{"user": {}} []');
req('register: malformed JSON (bad escape)', 'POST', '/users', J, '{"user": "\\x"}');
req('register: malformed JSON (unterminated string)', 'POST', '/users', J, '{"user": "abc');
req('register: malformed JSON (single quotes)', 'POST', '/users', J, "{'user': {}}");
req('register: malformed JSON on the second line', 'POST', '/users', J, '{\n  "user": {\n    "email": nope\n  }\n}');
req('register: a repeated key keeps its last value', 'POST', '/users', J, '{"user":{"email":"first@example.test","email":"dup@example.test","username":"dup_key","password":"x"}}');
req('register: UTF-8 BOM before the JSON', 'POST', '/users', J, '\ufeff{"user":{}}');
req('register: empty body', 'POST', '/users', J, '');
req('register: JSON sent as text/plain is not parsed', 'POST', '/users', { 'content-type': 'text/plain' }, { user: { email: 'plain@example.test', username: 'plain', password: 'x' } });
req('register: JSON without a content type is parsed', 'POST', '/users', {}, { user: { email: 'noct@example.test', username: 'no_content_type', password: 'x' } });
req('login: +json content type is parsed', 'POST', '/users/login', { 'content-type': 'application/vnd.api+json' }, login);
req('login: json with a charset', 'POST', '/users/login', { 'content-type': 'application/json; charset=utf-8' }, login);
req('login: form-encoded body is not parsed', 'POST', '/users/login', { 'content-type': 'application/x-www-form-urlencoded' }, 'user=x');
req('login: unknown email', 'POST', '/users/login', J, { user: { email: 'nobody@example.test', password: 'x' } });
req('login: missing password', 'POST', '/users/login', J, { user: { email: env.EMAIL } });
req('login: invalid email', 'POST', '/users/login', J, { user: { email: 'nope', password: 'x' } });

// --- current user: the APIKeyHeader + "Token x" split
req('current user as the reader', 'GET', '/user', as('reader'));
req('auth: empty header', 'GET', '/user', { authorization: '' });
req('auth: scheme only', 'GET', '/user', { authorization: 'Token' });
req('auth: Bearer scheme', 'GET', '/user', { authorization: 'Bearer {{token}}' });
req('auth: lower-case scheme', 'GET', '/user', { authorization: 'token {{token}}' });
req('auth: two spaces after the scheme', 'GET', '/user', { authorization: 'Token  {{token}}' });
req('auth: three parts', 'GET', '/user', { authorization: 'Token {{token}} extra' });
req('auth: not a JWT', 'GET', '/user', { authorization: 'Token not-a-jwt' });
req('auth: unsigned JWT (alg none)', 'GET', '/user', { authorization: 'Token eyJ0eXAiOiJKV1QiLCJhbGciOiJub25lIn0.eyJ1c2VybmFtZSI6ImNvbmR1aXRfdGVzdGVyIn0.' });
req('auth: wrong signature', 'GET', '/user', { authorization: 'Token eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJ1c2VybmFtZSI6ImNvbmR1aXRfdGVzdGVyIiwiZXhwIjo0MTAyNDQ0ODAwLCJzdWIiOiJhY2Nlc3MifQ.c2lnbmF0dXJl' });
req('auth: optional auth with a bad token still fails', 'GET', '/articles', { authorization: 'Token not-a-jwt' });
req('auth: optional auth with a bad scheme still fails', 'GET', '/articles', { authorization: 'Bearer x' });
req('auth: optional auth with an empty header is anonymous', 'GET', '/tags', { authorization: '' });

// --- update the current user: "new or old" quirks and validation
req('update: bio and a valid image', 'PUT', '/user', as('reader'), { user: { bio: 'I read things', image: 'https://img.example.test/zoe.png' } });
req('update: empty bio keeps the old one (bio or old)', 'PUT', '/user', as('reader'), { user: { bio: '' } });
req('update: null image keeps the old one', 'PUT', '/user', as('reader'), { user: { image: null } });
req('update: nothing at all', 'PUT', '/user', as('reader'), { user: {} });
req('update: image is not a URL', 'PUT', '/user', as('reader'), { user: { image: 'not a url' } });
req('update: image without a top level domain', 'PUT', '/user', as('reader'), { user: { image: 'http://localhost/a.png' } });
req('update: empty image', 'PUT', '/user', as('reader'), { user: { image: '' } });
req('update: image with a port and query', 'PUT', '/user', as('reader'), { user: { image: 'http://img.example.test:8080/a.png?size=2#top' } });
req('update: image with a bad port', 'PUT', '/user', as('reader'), { user: { image: 'http://img.example.test:99999/a.png' } });
req('update: image as an IP address', 'PUT', '/user', as('reader'), { user: { image: 'http://127.0.0.1/a.png' } });
req('update: image with spaces after the URL', 'PUT', '/user', as('reader'), { user: { image: 'http://img.example.test/a b.png' } });
req('update: invalid email', 'PUT', '/user', as('reader'), { user: { email: 'nope' } });
req('update: number for bio', 'PUT', '/user', as('reader'), '{"user":{"bio":5}}');
req('update: username taken', 'PUT', '/user', as('reader'), { user: { username: env.USERNAME } });
req('update: email taken', 'PUT', '/user', as('reader'), { user: { email: env.EMAIL } });
req('update: same username as now is fine', 'PUT', '/user', as('reader'), { user: { username: 'zoë_reader' } });
req('update: user is a list of pairs (dict())', 'PUT', '/user', as('reader'), '{"user":[["bio","from pairs"]]}');
req('update: user is a string (not a dict)', 'PUT', '/user', as('reader'), '{"user":"bio"}');
req('update: no user key', 'PUT', '/user', as('reader'), { bio: 'x' });
req('update: no auth and an invalid body (auth first)', 'PUT', '/user', J, { user: { email: 'nope' } });
req('update: new password', 'PUT', '/user', as('reader'), { user: { password: 'Synthetic-pass-5' } });
req('login: old password fails', 'POST', '/users/login', J, { user: { email: 'zoe.reader@example.test', password: 'Synthetic-pass-2' } });
req('login: new password', 'POST', '/users/login', J, { user: { email: 'zoe.reader@example.test', password: 'Synthetic-pass-5' } }, { reader: 'user.token' });
req('update: rename the numbers user', 'PUT', '/user', as('numbers'), { user: { username: 'renamed_numbers' } });
req('auth: the old token names a user that is gone', 'GET', '/user', as('numbers'));

// --- profiles
req('profile: anonymous', 'GET', '/profiles/conduit_tester');
req('profile: unicode name, percent-encoded', 'GET', '/profiles/zo%C3%AB_reader', as('token'));
req('profile: names are case-sensitive', 'GET', '/profiles/Conduit_Tester');
req('follow: yourself', 'POST', '/profiles/conduit_tester/follow', as('token'));
req('unfollow: yourself', 'DELETE', '/profiles/conduit_tester/follow', as('token'));
req('follow: unknown user, no auth (404 before 403)', 'POST', '/profiles/nobody_here/follow', J);
req('follow: reader follows the tester', 'POST', '/profiles/conduit_tester/follow', as('reader'));
req('follow: twice', 'POST', '/profiles/conduit_tester/follow', as('reader'));
req('profile: following as the reader', 'GET', '/profiles/conduit_tester', as('reader'));
req('unfollow: not followed', 'DELETE', '/profiles/zo%C3%AB_reader/follow', as('token'));

// --- articles
const art = (title, extra = {}) => ({ article: { title, description: 'About it', body: 'The body', ...extra } });
req('create: tags with a duplicate', 'POST', '/articles', as('token'), art('Tagged Article', { tagList: ['zeta', 'alpha', 'zeta', 'Mixed Case'] }), { tagged: 'article.slug' });
req('create: unicode title (unidecode slug)', 'POST', '/articles', as('token'), art('Ünïcödé Çafé Ärticle', { tagList: ['ünï'] }), { uni: 'article.slug' });
req('create: punctuation and quotes in the title', 'POST', '/articles', as('token'), art("Hello, World! It's   me -- again?"), { punct: 'article.slug' });
req('create: HTML entities in the title', 'POST', '/articles', as('token'), art('Fish &amp; Chips &#38; More'));
req('create: same slug as an existing article', 'POST', '/articles', as('token'), art('tagged   ARTICLE'));
req('create: numeric title and tags', 'POST', '/articles', as('reader'), '{"article":{"title":2024,"description":"d","body":"b","tagList":[1,2.5,true]}}', { numeric: 'article.slug' });
req('create: tagList is a string', 'POST', '/articles', as('token'), art('Bad Tags', { tagList: 'abc' }));
req('create: tagList is null', 'POST', '/articles', as('token'), art('Null Tags', { tagList: null }));
req('create: tagList holds null', 'POST', '/articles', as('token'), art('Null Tag Item', { tagList: ['ok', null] }));
req('create: every field missing', 'POST', '/articles', as('token'), { article: {} });
req('create: no article key', 'POST', '/articles', as('token'), { title: 'x' });
req('create: no auth and an invalid body (auth first)', 'POST', '/articles', J, { article: {} });
req('create: malformed JSON without auth (the body is decoded first)', 'POST', '/articles', J, '{"article":');
req('create: tags under the field name', 'POST', '/articles', as('token'), art('Field Name Tags', { tags: ['beta'] }));
req('create: a string article reads str.title', 'POST', '/articles', as('token'), { article: 'x' });
req('create: a second reader article', 'POST', '/articles', as('reader'), art('Reader Notes', { tagList: ['alpha'] }), { readerArt: 'article.slug' });
req('list: everything (no ORDER BY)', 'GET', '/articles');
req('list: signed in', 'GET', '/articles', as('reader'));
req('list: by tag', 'GET', '/articles?tag=alpha');
req('list: by unicode tag', 'GET', '/articles?tag=%C3%BCn%C3%AF');
req('list: by author', 'GET', '/articles?author=zo%C3%AB_reader');
req('list: by tag and author', 'GET', '/articles?tag=alpha&author=conduit_tester');
req('list: unknown author', 'GET', '/articles?author=nobody_here');
req('list: empty filters are ignored', 'GET', '/articles?tag=&author=&favorited=');
req('list: limit 0', 'GET', '/articles?limit=0');
req('list: negative offset', 'GET', '/articles?offset=-1');
req('list: limit not a number', 'GET', '/articles?limit=abc');
req('list: limit 0 and offset -1 (both errors)', 'GET', '/articles?limit=0&offset=-1');
req('list: limit with spaces and a plus sign', 'GET', '/articles?limit=%20%2B2%20');
req('list: limit with an underscore', 'GET', '/articles?limit=1_0');
req('list: limit as a decimal', 'GET', '/articles?limit=2.0');
req('list: repeated limit (the last wins)', 'GET', '/articles?limit=1&limit=2');
req('list: limit beyond a 64-bit integer', 'GET', '/articles?limit=99999999999999999999');
req('list: offset past the end', 'GET', '/articles?offset=100');
req('list: articlesCount is the page length', 'GET', '/articles?limit=2&offset=1');
req('get: percent-encoded unicode slug', 'GET', '/articles/{{uni}}', as('reader'));
req('get: slug is case-sensitive', 'GET', '/articles/TAGGED-ARTICLE');
req('update: title changes the slug', 'PUT', '/articles/{{punct}}', as('token'), { article: { title: 'A Brand New Title' } }, { punct: 'article.slug' });
req('update: empty fields keep the old values (x or old)', 'PUT', '/articles/{{punct}}', as('token'), { article: { title: '', description: '', body: '' } });
req('update: nothing at all', 'PUT', '/articles/{{punct}}', as('token'), { article: {} });
req('update: tagList is ignored', 'PUT', '/articles/{{punct}}', as('token'), { article: { tagList: ['ignored'] } });
req('update: number for the body', 'PUT', '/articles/{{punct}}', as('token'), '{"article":{"body":42}}');
req('update: object for the title', 'PUT', '/articles/{{punct}}', as('token'), '{"article":{"title":{}}}');
req('update: no article key', 'PUT', '/articles/{{punct}}', as('token'), { title: 'x' });
req('update: title of another article (unique slug violation)', 'PUT', '/articles/{{punct}}', as('token'), { article: { title: 'Tagged Article' } });
req('update: by someone else', 'PUT', '/articles/{{punct}}', as('reader'), { article: { body: 'mine now' } });
req('update: by someone else with an invalid body (403 before 422)', 'PUT', '/articles/{{punct}}', as('reader'), { article: { body: {} } });
req('update: unknown slug, no auth (404 before 403)', 'PUT', '/articles/no-such-article', J, { article: { body: 'x' } });
req('favorite: as the reader', 'POST', '/articles/{{tagged}}/favorite', as('reader'));
req('favorite: twice', 'POST', '/articles/{{tagged}}/favorite', as('reader'));
req('favorite: as the tester too', 'POST', '/articles/{{tagged}}/favorite', as('token'));
req('list: favorited by the reader', 'GET', '/articles?favorited=zo%C3%AB_reader', as('token'));
req('get: favorites count 2', 'GET', '/articles/{{tagged}}', as('reader'));
req('unfavorite: as the tester', 'DELETE', '/articles/{{tagged}}/favorite', as('token'));
req('unfavorite: not favorited', 'DELETE', '/articles/{{tagged}}/favorite', as('token'));
req('favorite: unknown slug', 'POST', '/articles/no-such-article/favorite', as('token'));
req('feed: reader follows the tester (oldest first)', 'GET', '/articles/feed', as('reader'));
req('feed: limit not a number', 'GET', '/articles/feed?limit=x', as('reader'));
req('feed: limit 0, no auth (auth first)', 'GET', '/articles/feed?limit=0');
req('feed: nobody followed', 'GET', '/articles/feed', as('token'));
req('tags: after the new articles (no ORDER BY)', 'GET', '/tags');

// --- comments
req('comment: as the reader', 'POST', '/articles/{{tagged}}/comments', as('reader'), { comment: { body: 'Nice tags' } }, { readerComment: 'comment.id' });
req('comment: as the tester', 'POST', '/articles/{{tagged}}/comments', as('token'), { comment: { body: 'Thanks!' } }, { testerComment: 'comment.id' });
req('comment: number for the body', 'POST', '/articles/{{tagged}}/comments', as('token'), '{"comment":{"body":5}}');
req('comment: a float body prints like Python (exponent form)', 'POST', '/articles/{{tagged}}/comments', as('token'), '{"comment":{"body":1.5e16}}');
req('comment: a string comment has no body attribute', 'POST', '/articles/{{tagged}}/comments', as('token'), { comment: 'x' });
req('comment: missing body', 'POST', '/articles/{{tagged}}/comments', as('token'), { comment: {} });
req('comment: no comment key', 'POST', '/articles/{{tagged}}/comments', as('token'), { body: 'x' });
req('comment: unknown article, no auth (404 before 403)', 'POST', '/articles/no-such-article/comments', J, { comment: { body: 'x' } });
req('comment: no auth, invalid body (403 before 422)', 'POST', '/articles/{{tagged}}/comments', J, { comment: {} });
req('comments: list (no ORDER BY)', 'GET', '/articles/{{tagged}}/comments', as('reader'));
req('comments: unknown article', 'GET', '/articles/no-such-article/comments');
req('comment delete: id is not a number', 'DELETE', '/articles/{{tagged}}/comments/abc', as('token'));
req('comment delete: id 0', 'DELETE', '/articles/{{tagged}}/comments/0', as('token'));
req('comment delete: unknown id', 'DELETE', '/articles/{{tagged}}/comments/99999', as('token'));
req('comment delete: id beyond a 32-bit integer', 'DELETE', '/articles/{{tagged}}/comments/99999999999', as('token'));
req('comment delete: someone else\'s comment', 'DELETE', '/articles/{{tagged}}/comments/{{readerComment}}', as('token'));
req('comment delete: invalid id without auth (auth before 422)', 'DELETE', '/articles/{{tagged}}/comments/abc', J);
req('comment delete: no auth', 'DELETE', '/articles/{{tagged}}/comments/{{readerComment}}', J);
req('comment delete: on another article', 'DELETE', '/articles/{{readerArt}}/comments/{{readerComment}}', as('reader'));
req('comment delete: own comment', 'DELETE', '/articles/{{tagged}}/comments/{{readerComment}}', as('reader'));
req('comments: after the delete', 'GET', '/articles/{{tagged}}/comments');
req('article delete: by someone else', 'DELETE', '/articles/{{tagged}}', as('reader'));
req('article delete: own article', 'DELETE', '/articles/{{readerArt}}', as('reader'));
req('article delete: again', 'DELETE', '/articles/{{readerArt}}', as('reader'));
req('list: after the deletes', 'GET', '/articles', as('reader'));
req('unfollow: reader unfollows', 'DELETE', '/profiles/conduit_tester/follow', as('reader'));

// --- Starlette routing and CORS
req('trailing slash redirects', 'GET', '/tags/', {});
req('trailing slash on a POST redirects too', 'POST', '/users/login/', J, login);
req('HEAD is not routed', 'HEAD', '/tags', {});
req('PATCH is not allowed', 'PATCH', '/tags', {});
req('unknown path', 'GET', '/nope', {});
req('paths are case-sensitive', 'GET', '/TAGS', {});
req('CORS: simple request with an origin', 'GET', '/tags', { origin: 'https://app.example.test' });
req('CORS: with a cookie the origin is echoed', 'GET', '/tags', { origin: 'https://app.example.test', cookie: 'a=b' });
req('CORS: preflight', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' });
req('CORS: preflight with any header', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'DELETE', 'access-control-request-headers': 'x-custom' });
req('CORS: preflight on an unknown path', 'OPTIONS', '/nope', { origin: 'https://app.example.test', 'access-control-request-method': 'GET' });
req('CORS: preflight with a strange method', 'OPTIONS', '/tags', { origin: 'https://app.example.test', 'access-control-request-method': 'FOO' });
req('CORS: OPTIONS without an origin is no preflight', 'OPTIONS', '/tags', { 'access-control-request-method': 'GET' });
req('CORS: on a 403', 'GET', '/user', { origin: 'https://app.example.test' });
req('CORS: on a 404', 'GET', '/nope', { origin: 'https://app.example.test' });

process.stdout.write(out.map((o) => JSON.stringify(o)).join('\n') + '\n');
