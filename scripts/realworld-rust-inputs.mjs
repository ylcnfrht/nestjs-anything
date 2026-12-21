#!/usr/bin/env node
// Inputs for real-world proof #6 (scripts/try-realworld-rust.mjs): the official RealWorld Postman collection (the
// same conversion as proof #3, scripts/realworld-inputs.mjs, with {{APIURL}} = /api: Rocket mounts the routes under
// /api), then extra variety aimed at what this app does: Rocket's data guards (Json<T>: syntax errors 400, serde
// data errors 422, `format = "json"` routes that do not match other content types and fall to the 404 catcher),
// the default catcher (HTML or JSON by the Accept header), FromParam/FromForm parsing (i32 ids, i64 limits, percent
// decoding, `+` in queries), serde (missing Vec fields, duplicate fields, null for Option, wrong types), the validator
// crate (email, length in characters), jsonwebtoken 7 (base64 secret, exp required, HS256 only; tokens signed here
// with run.sh's local test key), Diesel quirks (panics on constraint violations -> 500, empty changesets, the
// "Token " prefix, an OR'ed tag filter, COUNT(*) OVER () totals) and rocket_cors. Users are synthetic test data.
// Usage: node scripts/realworld-rust-inputs.mjs > examples/realworld-rust-to-nest/inputs.jsonl
import crypto from 'node:crypto';
import { postmanInputs } from './realworld-inputs.mjs';

const env = { APIURL: '/api', USERNAME: 'conduit_tester', EMAIL: 'conduit_tester@example.test', PASSWORD: 'Synthetic-pass-1' };
const out = postmanInputs(env);

const J = { 'content-type': 'application/json' };
const JA = { ...J, accept: 'application/json' };
const as = (token, extra = {}) => ({ ...J, authorization: `Token {{${token}}}`, ...extra });
const req = (name, method, p, headers, json, save) => out.push({ name: `extra: ${name}`, method, path: `/api${p}`, headers, ...(json !== undefined ? { body: typeof json === 'string' ? json : JSON.stringify(json) } : {}), ...(save ? { save } : {}) });
const login = { user: { email: env.EMAIL, password: env.PASSWORD } };

// Tokens signed with run.sh's local test key (SECRET_KEY, base64-decoded by the app), so the claim checks run.
const key = Buffer.from(process.env.SECRET_KEY ?? 'bG9jYWwtdGVzdC1zZWNyZXQtbm90LWZvci1wcm9kdWN0aW9uLTAx', 'base64');
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const jwt = (claims, header = { typ: 'JWT', alg: 'HS256' }, alg = 'sha256') => {
  const head = `${b64(header)}.${b64(claims)}`;
  return `${head}.${crypto.createHmac(alg, key).update(head).digest('base64url')}`;
};
const FAR = 4102444800; // 2100-01-01

// --- users: register / login
req('login again', 'POST', '/users/login', J, login, { token: 'user.token' });
req('register a reader with a unicode name', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'zoë_reader', password: 'Synthetic-pass-2' } }, { reader: 'user.token' });
req('register: duplicate username and email (username constraint fires first)', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'zoë_reader', password: 'Synthetic-pass-x' } });
req('register: duplicate email only', 'POST', '/users', J, { user: { email: 'zoe.reader@example.test', username: 'someone_else', password: 'Synthetic-pass-x' } });
req('register: duplicate username with an invalid email (validation first)', 'POST', '/users', J, { user: { email: 'nope', username: 'zoë_reader', password: 'Synthetic-pass-x' } });
req('register: every field missing', 'POST', '/users', J, { user: {} });
req('register: every field null', 'POST', '/users', J, { user: { email: null, username: null, password: null } });
req('register: empty strings', 'POST', '/users', J, { user: { email: '', username: '', password: '' } });
req('register: password of 7 characters', 'POST', '/users', J, { user: { email: 'seven@example.test', username: 'seven', password: '1234567' } });
req('register: 7 two-byte characters (length counts characters)', 'POST', '/users', J, { user: { email: 'bytes@example.test', username: 'bytes', password: 'ééééééé' } });
req('register: 8 two-byte characters', 'POST', '/users', J, { user: { email: 'bytes8@example.test', username: 'bytes8', password: 'éééééééé' } });
req('register: invalid email', 'POST', '/users', J, { user: { email: 'not-an-email', username: 'nobody', password: 'Synthetic-pass-x' } });
req('register: email without a dot in the domain', 'POST', '/users', J, { user: { email: 'nodot@localhost', username: 'nodot', password: 'Synthetic-pass-x' } });
req('register: email with an IP domain', 'POST', '/users', J, { user: { email: 'ip@[127.0.0.1]', username: 'ipdomain', password: 'Synthetic-pass-x' } });
req('register: email with a plus and mixed case', 'POST', '/users', J, { user: { email: 'Mixed.Case+tag@Example.TEST', username: 'mixed_case', password: 'Synthetic-pass-3' } });
req('login: emails are compared as stored (case-sensitive)', 'POST', '/users/login', J, { user: { email: 'mixed.case+tag@example.test', password: 'Synthetic-pass-3' } });
req('login: the stored case works', 'POST', '/users/login', J, { user: { email: 'Mixed.Case+tag@Example.TEST', password: 'Synthetic-pass-3' } });
req('register: email with a space', 'POST', '/users', J, { user: { email: 'a b@example.test', username: 'spacey', password: 'Synthetic-pass-x' } });
req('register: email with a unicode domain', 'POST', '/users', J, { user: { email: 'uni@exämple.test', username: 'unidomain', password: 'Synthetic-pass-x' } });
req('register: display-name email form', 'POST', '/users', J, { user: { email: 'Display Name <display@example.test>', username: 'display_name', password: 'Synthetic-pass-4' } });
req('register: invalid email and short password and empty username', 'POST', '/users', J, { user: { email: 'a@', username: '', password: 'x' } });
req('register: whitespace-only username is accepted', 'POST', '/users', J, { user: { email: 'space@example.test', username: '   ', password: 'Synthetic-pass-x' } });
req('register: extra fields are ignored', 'POST', '/users', J, { user: { email: 'extra@example.test', username: 'extra_fields', password: 'Synthetic-pass-x', bio: 'ignored', admin: true } });
req('register: number for the username (serde: no coercion)', 'POST', '/users', J, '{"user":{"email":"n5@example.test","username":12345,"password":"Synthetic-pass-x"}}');
req('register: boolean for the email', 'POST', '/users', J, '{"user":{"email":true,"username":"b","password":"Synthetic-pass-x"}}');
req('register: list for the password', 'POST', '/users', J, '{"user":{"email":"lst@example.test","username":"lst","password":["x"]}}');
req('register: object for the username', 'POST', '/users', J, '{"user":{"email":"obj@example.test","username":{},"password":"Synthetic-pass-x"}}');
req('register: a repeated key (serde: duplicate field)', 'POST', '/users', J, '{"user":{"email":"first@example.test","email":"dup@example.test","username":"dup_key","password":"Synthetic-pass-x"}}');
req('register: a repeated root key', 'POST', '/users', J, '{"user":{},"user":{}}');
req('register: no user key', 'POST', '/users', J, { email: 'a@example.test', username: 'a', password: 'x' });
req('register: user is null', 'POST', '/users', J, { user: null });
req('register: user is a list', 'POST', '/users', J, { user: [] });
req('register: user is a list of three strings (serde reads a struct from a sequence)', 'POST', '/users', J, { user: ['seq_user', 'seq@example.test', 'Synthetic-pass-6'] });
req('register: user is a string', 'POST', '/users', J, { user: 'x' });
req('register: body is a JSON array', 'POST', '/users', J, '[]');
req('register: body is a JSON number', 'POST', '/users', J, '5');
req('register: malformed JSON (cut off)', 'POST', '/users', J, '{"user":');
req('register: malformed JSON (cut off), JSON accepted', 'POST', '/users', JA, '{"user":');
req('register: malformed JSON (trailing comma)', 'POST', '/users', J, '{"user": {"email": "a@example.test",}}');
req('register: malformed JSON (single quotes)', 'POST', '/users', J, "{'user': {}}");
req('register: trailing data after the JSON', 'POST', '/users', J, '{"user": {}} []');
req('register: whitespace after the JSON is fine', 'POST', '/users', J, '{"user": {}}  \n');
req('register: UTF-8 BOM before the JSON', 'POST', '/users', J, '\ufeff{"user":{}}');
req('register: empty body', 'POST', '/users', J, '');
req('register: empty body, JSON accepted', 'POST', '/users', JA, '');
req('register: missing fields, JSON accepted (default catcher in JSON)', 'POST', '/users', JA, { email: 'x' });
req('register: missing fields, HTML accepted', 'POST', '/users', { ...J, accept: 'text/html' }, { email: 'x' });
req('register: missing fields, any type accepted', 'POST', '/users', { ...J, accept: '*/*' }, { email: 'x' });
req('register: text/plain does not match format = "json"', 'POST', '/users', { 'content-type': 'text/plain' }, { user: { email: 'plain@example.test', username: 'plain', password: 'Synthetic-pass-x' } });
req('register: no content type', 'POST', '/users', {}, { user: { email: 'noct@example.test', username: 'no_content_type', password: 'Synthetic-pass-x' } });
req('login: +json content type', 'POST', '/users/login', { 'content-type': 'application/vnd.api+json' }, login);
req('login: json with a charset', 'POST', '/users/login', { 'content-type': 'application/json; charset=utf-8' }, login);
req('login: upper-case content type', 'POST', '/users/login', { 'content-type': 'Application/JSON' }, login);
req('login: form-encoded body', 'POST', '/users/login', { 'content-type': 'application/x-www-form-urlencoded' }, 'user=x');
req('login: application/* matches a JSON route', 'POST', '/users/login', { 'content-type': 'application/*' }, login);
req('login: */* matches a JSON route', 'POST', '/users/login', { 'content-type': '*/*' }, login);
req('login: text/json does not', 'POST', '/users/login', { 'content-type': 'text/json' }, login);
req('register: \\u escapes, a surrogate pair at the top of the range', 'POST', '/users', J, '{"user":{"email":"esc@example.test","username":"\\u00e9t\\u00E9 \\ud83e\\udd80 \\ud83d\\udfff","password":"Synthetic-pass-7"}}');
req('register: a lone trailing surrogate escape', 'POST', '/users', J, '{"user":{"email":"lone@example.test","username":"\\udc00","password":"Synthetic-pass-x"}}');
req('register: a leading surrogate without its pair', 'POST', '/users', J, '{"user":{"email":"lone@example.test","username":"\\ud83e x","password":"Synthetic-pass-x"}}');
req('register: a leading surrogate followed by another escape', 'POST', '/users', J, '{"user":{"email":"lone@example.test","username":"\\ud83e\\u0041","password":"Synthetic-pass-x"}}');
req('register: a short \\u escape', 'POST', '/users', J, '{"user":{"email":"lone@example.test","username":"\\u12","password":"Synthetic-pass-x"}}');
req('register: a number past f64', 'POST', '/users', J, '{"user":{"email":"big@example.test","username":"big","password":"Synthetic-pass-x"},"n":1e400}');
for (const accept of ['text/html, application/json', 'text/*, application/json', 'application/json;q=0.5, text/html', 'text/html;q=0.5, application/json;q=0.9', 'application/json, text/html;q=0.9', 'application/xml, application/json', '*/*, application/json', 'application/json; a=b, text/html; a=b; c=d', 'not a media type'])
  req(`register: missing fields, Accept ${accept}`, 'POST', '/users', { ...J, accept }, { email: 'x' });
req('login: unknown email', 'POST', '/users/login', J, { user: { email: 'nobody@example.test', password: 'x' } });
req('login: missing password', 'POST', '/users/login', J, { user: { email: env.EMAIL } });
req('login: missing both', 'POST', '/users/login', J, { user: {} });
req('login: not an email at all (login has no validation)', 'POST', '/users/login', J, { user: { email: 'nope', password: 'x' } });
req('login: number for the password', 'POST', '/users/login', J, '{"user":{"email":"a@example.test","password":1}}');
req('login: unicode password user', 'POST', '/users/login', J, { user: { email: 'bytes8@example.test', password: 'éééééééé' } });

// --- current user: the "Token " prefix and jsonwebtoken 7
req('current user as the reader', 'GET', '/user', as('reader'));
req('auth: no header, JSON accepted', 'GET', '/user', { accept: 'application/json' });
req('auth: empty header', 'GET', '/user', { authorization: '' });
req('auth: scheme only', 'GET', '/user', { authorization: 'Token' });
req('auth: scheme and a space', 'GET', '/user', { authorization: 'Token ' });
req('auth: Bearer scheme', 'GET', '/user', { authorization: 'Bearer {{token}}' });
req('auth: lower-case scheme', 'GET', '/user', { authorization: 'token {{token}}' });
req('auth: two spaces after the scheme', 'GET', '/user', { authorization: 'Token  {{token}}' });
req('auth: three parts', 'GET', '/user', { authorization: 'Token {{token}} extra' });
req('auth: not a JWT', 'GET', '/user', { authorization: 'Token not-a-jwt' });
req('auth: unsigned JWT (alg none)', 'GET', '/user', { authorization: `Token ${b64({ typ: 'JWT', alg: 'none' })}.${b64({ exp: FAR, id: 1, username: 'conduit_tester' })}.` });
req('auth: wrong signature', 'GET', '/user', { authorization: `Token ${b64({ typ: 'JWT', alg: 'HS256' })}.${b64({ exp: FAR, id: 1, username: 'conduit_tester' })}.c2lnbmF0dXJl` });
req('auth: signed token for user 1', 'GET', '/user', { authorization: `Token ${jwt({ exp: FAR, id: 1, username: 'conduit_tester' })}` });
req('auth: header with alg first is the same token', 'GET', '/user', { authorization: `Token ${jwt({ exp: FAR, id: 1, username: 'x' }, { alg: 'HS256', typ: 'JWT' })}` });
req('auth: expired token', 'GET', '/user', { authorization: `Token ${jwt({ exp: 1000000000, id: 1, username: 'conduit_tester' })}` });
req('auth: token without exp', 'GET', '/user', { authorization: `Token ${jwt({ id: 1, username: 'conduit_tester' })}` });
req('auth: token without username', 'GET', '/user', { authorization: `Token ${jwt({ exp: FAR, id: 1 })}` });
req('auth: token with a string id', 'GET', '/user', { authorization: `Token ${jwt({ exp: FAR, id: '1', username: 'conduit_tester' })}` });
req('auth: token with a float exp', 'GET', '/user', { authorization: `Token ${jwt({ exp: 4102444800.5, id: 1, username: 'conduit_tester' })}` });
req('auth: token with extra claims', 'GET', '/user', { authorization: `Token ${jwt({ exp: FAR, id: 1, username: 'conduit_tester', admin: true })}` });
req('auth: HS384 token', 'GET', '/user', { authorization: `Token ${jwt({ exp: FAR, id: 1, username: 'conduit_tester' }, { typ: 'JWT', alg: 'HS384' }, 'sha384')}` });
req('auth: token for a user that does not exist', 'GET', '/user', { authorization: `Token ${jwt({ exp: FAR, id: 9999, username: 'ghost' })}` });
req('auth: optional auth with a bad token is anonymous', 'GET', '/articles', { authorization: 'Token not-a-jwt' });
req('auth: optional auth with a Bearer scheme is anonymous', 'GET', '/profiles/conduit_tester', { authorization: 'Bearer x' });

// --- update the current user: no validation, empty changesets, the password "hack"
req('update: bio and image', 'PUT', '/user', as('reader'), { user: { bio: 'I read things', image: 'https://img.example.test/zoe.png' } });
req('update: null bio keeps the old one', 'PUT', '/user', as('reader'), { user: { bio: null } });
req('update: empty bio is stored', 'PUT', '/user', as('reader'), { user: { bio: '' } });
req('update: nothing at all (empty changeset)', 'PUT', '/user', as('reader'), { user: {} });
req('update: only a password (skipped: empty changeset)', 'PUT', '/user', as('reader'), { user: { password: 'Synthetic-pass-5' } });
req('login: the password did not change', 'POST', '/users/login', J, { user: { email: 'zoe.reader@example.test', password: 'Synthetic-pass-2' } }, { reader: 'user.token' });
req('update: image is not a URL (no validation)', 'PUT', '/user', as('reader'), { user: { image: 'not a url' } });
req('update: invalid email is stored', 'PUT', '/user', as('reader'), { user: { email: 'still-not-an-email' } });
req('update: email back', 'PUT', '/user', as('reader'), { user: { email: 'zoe.reader@example.test' } });
req('update: number for bio', 'PUT', '/user', as('reader'), '{"user":{"bio":5}}');
req('update: username taken', 'PUT', '/user', as('reader'), { user: { username: env.USERNAME } });
req('update: email taken', 'PUT', '/user', as('reader'), { user: { email: env.EMAIL } });
req('update: empty username is stored', 'PUT', '/user', as('reader'), { user: { username: '' } });
req('update: username back', 'PUT', '/user', as('reader'), { user: { username: 'zoë_reader' } });
req('update: no user key', 'PUT', '/user', as('reader'), { bio: 'x' });
req('update: user is a string', 'PUT', '/user', as('reader'), '{"user":"bio"}');
req('update: malformed JSON', 'PUT', '/user', as('reader'), '{"user":');
req('update: no auth and an invalid body (the body guard runs first)', 'PUT', '/user', J, { user: 5 });
req('update: no auth and a valid body', 'PUT', '/user', J, { user: { bio: 'x' } });
req('update: text/plain with auth', 'PUT', '/user', { 'content-type': 'text/plain', authorization: 'Token {{reader}}' }, { user: { bio: 'x' } });
req('update: token for a user that does not exist', 'PUT', '/user', { ...J, authorization: `Token ${jwt({ exp: FAR, id: 9999, username: 'ghost' })}` }, { user: { bio: 'x' } });

// --- profiles
req('profile: anonymous', 'GET', '/profiles/conduit_tester');
req('profile: unicode name, percent-encoded', 'GET', '/profiles/zo%C3%AB_reader', as('token'));
req('profile: invalid UTF-8 in the path', 'GET', '/profiles/%FF', {});
req('profile: names are case-sensitive', 'GET', '/profiles/Conduit_Tester');
req('profile: whitespace username', 'GET', '/profiles/%20%20%20');
req('profile: unknown, JSON accepted', 'GET', '/profiles/nobody_here', { accept: 'application/json' });
req('follow: yourself (CHECK constraint: panic)', 'POST', '/profiles/conduit_tester/follow', as('token'));
req('follow: yourself, JSON accepted', 'POST', '/profiles/conduit_tester/follow', as('token', { accept: 'application/json' }));
req('unfollow: yourself', 'DELETE', '/profiles/conduit_tester/follow', as('token'));
req('follow: unknown user (panic)', 'POST', '/profiles/nobody_here/follow', as('token'));
req('follow: unknown user, no auth', 'POST', '/profiles/nobody_here/follow', J);
req('unfollow: unknown user (panic)', 'DELETE', '/profiles/nobody_here/follow', as('token'));
req('follow: reader follows the tester', 'POST', '/profiles/conduit_tester/follow', as('reader'));
req('follow: twice (primary key: panic)', 'POST', '/profiles/conduit_tester/follow', as('reader'));
req('profile: following as the reader', 'GET', '/profiles/conduit_tester', as('reader'));
req('unfollow: not followed', 'DELETE', '/profiles/zo%C3%AB_reader/follow', as('token'));
req('follow: as a user that does not exist (foreign key: panic)', 'POST', '/profiles/conduit_tester/follow', { authorization: `Token ${jwt({ exp: FAR, id: 9999, username: 'ghost' })}` });

// --- articles
const art = (title, extra = {}) => ({ article: { title, description: 'About it', body: 'The body', tagList: [], ...extra } });
req('create: tags with a duplicate (kept, in order)', 'POST', '/articles', as('token'), art('Tagged Article', { tagList: ['zeta', 'alpha', 'zeta', 'Mixed Case'] }), { tagged: 'article.slug' });
req('create: unicode title (deunicode slug)', 'POST', '/articles', as('token'), art('Ünïcödé Çafé Ärticle 日本語 Ωμέγα', { tagList: ['ünï'] }), { uni: 'article.slug' });
req('create: punctuation and quotes in the title', 'POST', '/articles', as('token'), art("Hello, World! It's   me -- again?"), { punct: 'article.slug' });
req('create: emoji and symbols in the title', 'POST', '/articles', as('token'), art('Rust 🦀 & Nest ❤ — “quotes” © 2026'));
req('create: same slug as an existing article (unique violation: panic)', 'POST', '/articles', as('token'), art('tagged   ARTICLE'));
req('create: title with only punctuation (empty slug)', 'POST', '/articles', as('token'), art('!!!'), { empty: 'article.slug' });
req('create: another empty slug (panic)', 'POST', '/articles', as('token'), art('???'));
req('create: tagList missing (serde: missing field)', 'POST', '/articles', as('token'), { article: { title: 'No Tags', description: 'd', body: 'b' } });
req('create: tagList is a string', 'POST', '/articles', as('token'), art('Bad Tags', { tagList: 'abc' }));
req('create: tagList is null', 'POST', '/articles', as('token'), art('Null Tags', { tagList: null }));
req('create: tagList holds null', 'POST', '/articles', as('token'), art('Null Tag Item', { tagList: ['ok', null] }));
req('create: tagList holds a number', 'POST', '/articles', as('token'), art('Number Tag', { tagList: [1] }));
req('create: every field missing but tagList', 'POST', '/articles', as('token'), { article: { tagList: [] } });
req('create: empty strings', 'POST', '/articles', as('token'), { article: { title: '', description: '', body: '', tagList: [] } });
req('create: empty title, missing body', 'POST', '/articles', as('token'), { article: { title: '', description: 'd', tagList: [] } });
req('create: every field missing', 'POST', '/articles', as('token'), { article: {} });
req('create: no article key', 'POST', '/articles', as('token'), { title: 'x' });
req('create: no auth and an invalid body (the body guard runs first)', 'POST', '/articles', J, { article: {} });
req('create: no auth and a valid body', 'POST', '/articles', J, art('Nobody'));
req('create: bad token and malformed JSON', 'POST', '/articles', { ...J, authorization: 'Token x' }, '{"article":');
req('create: numeric title', 'POST', '/articles', as('token'), '{"article":{"title":2024,"description":"d","body":"b","tagList":[]}}');
req('create: empty tag strings and spaces are kept', 'POST', '/articles', as('reader'), art('Reader Notes', { tagList: ['alpha', '', ' spaced '] }), { readerArt: 'article.slug' });
req('create: as a user that does not exist (panic)', 'POST', '/articles', { ...J, authorization: `Token ${jwt({ exp: FAR, id: 9999, username: 'ghost' })}` }, art('Ghost Article'));
req('create: a long title', 'POST', '/articles', as('reader'), art('A'.repeat(300) + ' end'));
req('list: everything (no ORDER BY)', 'GET', '/articles');
req('list: signed in', 'GET', '/articles', as('reader'));
req('list: by tag', 'GET', '/articles?tag=alpha');
req('list: by unicode tag', 'GET', '/articles?tag=%C3%BCn%C3%AF');
req('list: by tag with a plus for the space', 'GET', '/articles?tag=Mixed+Case');
req('list: by tag with %20', 'GET', '/articles?tag=Mixed%20Case');
req('list: by an empty tag', 'GET', '/articles?tag=');
req('list: by author', 'GET', '/articles?author=zo%C3%AB_reader');
req('list: by tag OR author (or_filter)', 'GET', '/articles?tag=alpha&author=conduit_tester');
req('list: author and unknown tag', 'GET', '/articles?author=zo%C3%AB_reader&tag=nope');
req('list: unknown author', 'GET', '/articles?author=nobody_here');
req('list: empty author', 'GET', '/articles?author=');
req('list: favorited by nobody known', 'GET', '/articles?favorited=nobody_here');
req('list: empty favorited', 'GET', '/articles?favorited=');
req('list: limit 0', 'GET', '/articles?limit=0');
req('list: limit 1', 'GET', '/articles?limit=1');
req('list: negative limit (PostgreSQL error: panic)', 'GET', '/articles?limit=-1');
req('list: negative offset (panic)', 'GET', '/articles?offset=-1');
req('list: limit not a number', 'GET', '/articles?limit=abc');
req('list: limit not a number, JSON accepted', 'GET', '/articles?limit=abc', { accept: 'application/json' });
req('list: limit with a plus sign', 'GET', '/articles?limit=%2B2');
req('list: limit with spaces', 'GET', '/articles?limit=%202%20');
req('list: limit as a decimal', 'GET', '/articles?limit=2.0');
req('list: empty limit', 'GET', '/articles?limit=');
req('list: repeated limit', 'GET', '/articles?limit=1&limit=2');
req('list: repeated tag', 'GET', '/articles?tag=zeta&tag=alpha');
req('list: limit beyond a 64-bit integer', 'GET', '/articles?limit=99999999999999999999');
req('list: largest 64-bit limit', 'GET', '/articles?limit=9223372036854775807');
req('list: offset past the end (count 0)', 'GET', '/articles?offset=100');
req('list: page 2', 'GET', '/articles?limit=2&offset=1');
req('list: unknown query parameter', 'GET', '/articles?page=2');
req('list: upper-case parameter name', 'GET', '/articles?LIMIT=1');
req('list: parameter without a value', 'GET', '/articles?limit');
req('get: percent-encoded unicode slug', 'GET', '/articles/{{uni}}', as('reader'));
req('get: slug is case-sensitive', 'GET', '/articles/TAGGED-ARTICLE');
req('get: unknown slug, JSON accepted', 'GET', '/articles/no-such-article', { accept: 'application/json' });
req('update: title changes the slug', 'PUT', '/articles/{{punct}}', as('token'), { article: { title: 'A Brand New Title', tagList: ['renamed'] } }, { punct: 'article.slug' });
req('update: tagList missing (serde: missing field)', 'PUT', '/articles/{{punct}}', as('token'), { article: { body: 'x' } });
req('update: empty tagList clears the tags', 'PUT', '/articles/{{punct}}', as('token'), { article: { body: 'New body', tagList: [] } });
req('update: empty strings are stored', 'PUT', '/articles/{{punct}}', as('token'), { article: { description: '', body: '', tagList: ['back'] } });
req('update: null fields keep the old values', 'PUT', '/articles/{{punct}}', as('token'), { article: { title: null, description: null, body: null, tagList: ['nulls'] } });
req('update: a slug field is ignored (serde skip)', 'PUT', '/articles/{{punct}}', as('token'), { article: { slug: 'my-own-slug', tagList: [] } });
req('update: number for the body', 'PUT', '/articles/{{punct}}', as('token'), '{"article":{"body":42,"tagList":[]}}');
req('update: no article key', 'PUT', '/articles/{{punct}}', as('token'), { title: 'x' });
req('update: title of another article (unique violation: panic)', 'PUT', '/articles/{{punct}}', as('token'), { article: { title: 'Tagged Article', tagList: [] } });
req('update: by someone else (no author check)', 'PUT', '/articles/{{punct}}', as('reader'), { article: { body: 'mine now', tagList: ['hijacked'] } });
req('update: unknown slug (panic)', 'PUT', '/articles/no-such-article', as('token'), { article: { body: 'x', tagList: [] } });
req('update: unknown slug, no auth', 'PUT', '/articles/no-such-article', J, { article: { body: 'x', tagList: [] } });
req('update: empty title makes an empty slug', 'PUT', '/articles/{{readerArt}}', as('reader'), { article: { title: '', tagList: ['alpha'] } });
req('update: the empty slug is not routable', 'GET', '/articles/', {});
req('update: unicode title', 'PUT', '/articles/{{tagged}}', as('token'), { article: { title: 'Tagged Article ß', tagList: ['zeta', 'alpha', 'zeta', 'Mixed Case'] } }, { tagged: 'article.slug' });
req('favorite: as the reader', 'POST', '/articles/{{tagged}}/favorite', as('reader'));
req('favorite: twice (primary key: rolled back, 404)', 'POST', '/articles/{{tagged}}/favorite', as('reader'));
req('favorite: as the tester too', 'POST', '/articles/{{tagged}}/favorite', as('token'));
req('list: favorited by the reader', 'GET', '/articles?favorited=zo%C3%AB_reader', as('token'));
req('list: favorited and author', 'GET', '/articles?favorited=zo%C3%AB_reader&author=conduit_tester');
req('get: favorites count 2', 'GET', '/articles/{{tagged}}', as('reader'));
req('unfavorite: as the tester', 'DELETE', '/articles/{{tagged}}/favorite', as('token'));
req('unfavorite: not favorited (count still goes down)', 'DELETE', '/articles/{{tagged}}/favorite', as('token'));
req('unfavorite: again', 'DELETE', '/articles/{{tagged}}/favorite', as('token'));
req('get: favorites count after the extra unfavorites', 'GET', '/articles/{{tagged}}', as('token'));
req('favorite: unknown slug', 'POST', '/articles/no-such-article/favorite', as('token'));
req('favorite: unknown slug, no auth', 'POST', '/articles/no-such-article/favorite', J);
req('favorite: as a user that does not exist (foreign key: 404)', 'POST', '/articles/{{tagged}}/favorite', { authorization: `Token ${jwt({ exp: FAR, id: 9999, username: 'ghost' })}` });
req('feed: reader follows the tester', 'GET', '/articles/feed', as('reader'));
req('feed: limit 2 (articlesCount is the page length)', 'GET', '/articles/feed?limit=2', as('reader'));
req('feed: offset 1', 'GET', '/articles/feed?offset=1', as('reader'));
req('feed: limit not a number', 'GET', '/articles/feed?limit=x', as('reader'));
req('feed: negative limit (panic)', 'GET', '/articles/feed?limit=-5', as('reader'));
req('feed: no auth', 'GET', '/articles/feed');
req('feed: no auth and a bad limit', 'GET', '/articles/feed?limit=x');
req('feed: nobody followed', 'GET', '/articles/feed', as('token'));
req('tags: after the new articles (distinct unnest, no ORDER BY)', 'GET', '/tags');

// --- comments
req('comment: as the reader', 'POST', '/articles/{{tagged}}/comments', as('reader'), { comment: { body: 'Nice tags' } }, { readerComment: 'comment.id' });
req('comment: as the tester', 'POST', '/articles/{{tagged}}/comments', as('token'), { comment: { body: 'Thanks!' } }, { testerComment: 'comment.id' });
req('comment: on the reader article', 'POST', '/articles/{{readerArt}}/comments', as('token'), { comment: { body: 'On yours' } }, { otherComment: 'comment.id' });
req('comment: number for the body', 'POST', '/articles/{{tagged}}/comments', as('token'), '{"comment":{"body":5}}');
req('comment: empty body', 'POST', '/articles/{{tagged}}/comments', as('token'), { comment: { body: '' } });
req('comment: null body', 'POST', '/articles/{{tagged}}/comments', as('token'), { comment: { body: null } });
req('comment: missing body', 'POST', '/articles/{{tagged}}/comments', as('token'), { comment: {} });
req('comment: no comment key', 'POST', '/articles/{{tagged}}/comments', as('token'), { body: 'x' });
req('comment: unknown article (panic)', 'POST', '/articles/no-such-article/comments', as('token'), { comment: { body: 'x' } });
req('comment: unknown article, no auth', 'POST', '/articles/no-such-article/comments', J, { comment: { body: 'x' } });
req('comment: no auth, invalid body', 'POST', '/articles/{{tagged}}/comments', J, { comment: 5 });
req('comment: unicode body', 'POST', '/articles/{{tagged}}/comments', as('reader'), { comment: { body: 'çok güzel 🦀\nsecond line' } }, { uniComment: 'comment.id' });
req('comments: list (no ORDER BY)', 'GET', '/articles/{{tagged}}/comments', as('reader'));
req('comments: unknown article is an empty list', 'GET', '/articles/no-such-article/comments');
req('comment delete: id is not a number', 'DELETE', '/articles/{{tagged}}/comments/abc', as('token'));
req('comment delete: id with a plus sign', 'DELETE', '/articles/{{tagged}}/comments/+1', as('token'));
req('comment delete: id 0', 'DELETE', '/articles/{{tagged}}/comments/0', as('token'));
req('comment delete: negative id', 'DELETE', '/articles/{{tagged}}/comments/-1', as('token'));
req('comment delete: unknown id', 'DELETE', '/articles/{{tagged}}/comments/99999', as('token'));
req('comment delete: id beyond a 32-bit integer', 'DELETE', '/articles/{{tagged}}/comments/2147483648', as('token'));
req('comment delete: largest 32-bit id', 'DELETE', '/articles/{{tagged}}/comments/2147483647', as('token'));
req('comment delete: invalid id without auth', 'DELETE', '/articles/{{tagged}}/comments/abc', J);
req('comment delete: no auth', 'DELETE', '/articles/{{tagged}}/comments/{{readerComment}}', J);
req('comment delete: someone else\'s comment on someone else\'s article (no check)', 'DELETE', '/articles/{{tagged}}/comments/{{otherComment}}', as('reader'));
req('comment delete: through an unknown article', 'DELETE', '/articles/no-such-article/comments/{{uniComment}}', as('reader'));
req('comment delete: own comment', 'DELETE', '/articles/{{tagged}}/comments/{{readerComment}}', as('reader'));
req('comments: after the deletes', 'GET', '/articles/{{tagged}}/comments');
req('article delete: by someone else (silently nothing)', 'DELETE', '/articles/{{tagged}}', as('reader'));
req('article delete: unknown, no auth', 'DELETE', '/articles/no-such-article', J);
req('get: still there', 'GET', '/articles/{{tagged}}');
req('article delete: empty-slug article', 'DELETE', '/articles/{{empty}}', as('token'));
req('article delete: unknown slug', 'DELETE', '/articles/no-such-article', as('reader'));
req('list: after the deletes', 'GET', '/articles', as('reader'));
req('unfollow: reader unfollows', 'DELETE', '/profiles/conduit_tester/follow', as('reader'));
req('feed: after the unfollow', 'GET', '/articles/feed', as('reader'));

// --- Rocket routing and rocket_cors
req('trailing slash', 'GET', '/tags/', {});
req('double slash', 'GET', '//tags', {});
req('HEAD is answered by the GET route', 'HEAD', '/tags', {});
req('PATCH has no route', 'PATCH', '/tags', {});
req('PATCH has no route, JSON accepted', 'PATCH', '/tags', { accept: 'application/json' });
req('unknown path', 'GET', '/nope', {});
req('outside /api', 'GET', '/../tags', {});
req('root', 'GET', '/', {});
req('paths are case-sensitive', 'GET', '/TAGS', {});
req('query on tags is ignored', 'GET', '/tags?x=1', {});
req('CORS: simple request with an origin', 'GET', '/tags', { origin: 'https://app.example.test' });
req('CORS: with a cookie', 'GET', '/tags', { origin: 'https://app.example.test', cookie: 'a=b' });
req('CORS: null origin', 'GET', '/tags', { origin: 'null' });
req('CORS: malformed origin', 'GET', '/tags', { origin: 'not a url' });
req('CORS: preflight', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type' });
req('CORS: preflight with any header', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'DELETE', 'access-control-request-headers': 'x-custom' });
req('CORS: preflight with one padded header', 'OPTIONS', '/articles', { origin: 'https://app.example.test', 'access-control-request-method': 'PUT', 'access-control-request-headers': ' X-Custom ' });
req('CORS: preflight on an unknown path', 'OPTIONS', '/nope', { origin: 'https://app.example.test', 'access-control-request-method': 'GET' });
req('CORS: preflight with a strange method', 'OPTIONS', '/tags', { origin: 'https://app.example.test', 'access-control-request-method': 'FOO' });
req('CORS: preflight without a method', 'OPTIONS', '/tags', { origin: 'https://app.example.test' });
req('CORS: OPTIONS without an origin', 'OPTIONS', '/tags', { 'access-control-request-method': 'GET' });
req('CORS: on a 403', 'GET', '/user', { origin: 'https://app.example.test' });
req('CORS: on a 404', 'GET', '/nope', { origin: 'https://app.example.test' });
req('CORS: on a 422', 'POST', '/users', { ...J, origin: 'https://app.example.test' }, { user: {} });

process.stdout.write(out.map((o) => JSON.stringify(o)).join('\n') + '\n');
