import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describeOperation, fieldPath, graphqlOf, graphqlTraps, gqlRequests, parseDocument, parseSdl, perturbGraphql, rootFields, sdlFor, tagCase } from '../src/graphql.mjs';
import { analyze } from '../src/analyze.mjs';
import { caseMatches, isSafeCase } from '../src/lib.mjs';
import { compare } from '../src/gate.mjs';
import { rng, trapCases } from '../src/probe.mjs';
import { calibrateFresh } from '../src/calibrate.mjs';
import { confidence } from '../src/confidence.mjs';
import { listDiffs, parseJson } from '../src/compare.mjs';
import { dependencyText } from '../src/integrity.mjs';
import { Bindings } from '../src/flows.mjs';
import { serve } from '../src/serve.mjs';
import http from 'node:http';

const tmp = (files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nestjs-anything-gql-'));
  for (const [f, t] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), t);
  }
  return dir;
};
const gqlCase = (query, variables, extra = {}) => ({ method: 'POST', url: '/graphql', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, ...(variables ? { variables } : {}), ...extra }) });

test('GraphQL parser: root fields through aliases, inline and named fragments; variables and spans', () => {
  const q = 'query Q($slug: String!, $n: Int = 3) { a: article(slug: $slug) { t: title } ... on Query { tags } ...R } fragment R on Query { me { email } }';
  const d = describeOperation(q);
  assert.equal(d.op, 'query');
  assert.deepEqual(d.fields, ['article', 'tags', 'me']);
  assert.deepEqual(d.operation.varDefs.map((v) => [v.name, v.type, v.hasDefault]), [['slug', 'String!', false], ['n', 'Int', true]]);
  const f = rootFields(d.operation.selection)[0];
  assert.equal(q.slice(f.selection.s, f.selection.e), '{ t: title }');
  assert.equal(describeOperation('query A { tags } query B { me { email } }', 'B').fields[0], 'me');
  assert.equal(describeOperation('{ tags '), null);
  assert.throws(() => parseDocument('{ a(x: ) }'), /Unexpected/);
  assert.deepEqual(describeOperation('{ a(s: "#not a comment", b: """block "x" """) }').fields, ['a']);
});

const SCHEMA = `
"""The API"""
type Query { article(slug: String!): Article  "all tags" tags: [String] }
union UserResult = UserPayload | Error
type Mutation { createUser(input: CreateUserInput!): UserResult }
type Article { slug: String! status: Status! author: Profile! }
enum Status { DRAFT PUBLISHED }
type Profile { username: String! }
type UserPayload { user: Profile }
type Error { message: String }
input CreateUserInput { email: String! role: Status = DRAFT }
`;
test('SDL parser: types, unions, inputs with defaults, and the SDL a field reaches', () => {
  const s = parseSdl(SCHEMA);
  assert.deepEqual(Object.keys(s.types), ['Query', 'UserResult', 'Mutation', 'Article', 'Status', 'Profile', 'UserPayload', 'Error', 'CreateUserInput']);
  assert.deepEqual(s.types.Status.values, ['DRAFT', 'PUBLISHED']);
  assert.deepEqual(s.types.UserResult.members, ['UserPayload', 'Error']);
  assert.equal(s.types.CreateUserInput.fields[1].hasDefault, true);
  const sdl = sdlFor({ ...s, roots: { mutation: 'Mutation' } }, 'Mutation', 'createUser');
  assert.match(sdl, /^type Mutation \{\n  createUser\(input: CreateUserInput!\): UserResult\n\}/);
  assert.match(sdl, /union UserResult/);
  assert.match(sdl, /input CreateUserInput/);
  assert.doesNotMatch(sdl, /type Article/);
});

const DGS = {
  'src/main/resources/schema/schema.graphqls': 'type Query { article(slug: String!): Article feed: [Article] tags: [String] }\ntype Mutation { addArticle(title: String!): ArticlePayload }\ntype Article { slug: String! author: Profile }\ntype Profile { username: String! }\ntype ArticlePayload { article: Article }\n',
  'src/main/resources/application.properties': 'dgs.graphql.path=/api/graphql\n',
  'src/main/java/app/ArticleDatafetcher.java':
    'package app;\nimport com.netflix.graphql.dgs.*;\nimport app.DgsConstants.QUERY;\n@DgsComponent\npublic class ArticleDatafetcher {\n  @DgsQuery(field = QUERY.Article)\n  public Article findBySlug(@InputArgument("slug") String slug) { return repo.find(slug); }\n  @DgsQuery\n  public List<Article> feed() { return repo.all(); }\n  @DgsData(parentType = ARTICLEPAYLOAD.TYPE_NAME, field = ARTICLEPAYLOAD.Article)\n  public Article payload(DataFetchingEnvironment dfe) { return dfe.getLocalContext(); }\n}\n',
  'src/main/java/app/ArticleMutation.java': 'package app;\nimport com.netflix.graphql.dgs.*;\n@DgsComponent\npublic class ArticleMutation {\n  @DgsData(parentType = "Mutation", field = "addArticle")\n  public ArticlePayload add(@InputArgument("title") String title) { return null; }\n}\n',
};
test('analyze lists the root fields of a DGS schema as routes, with endpoint, resolver and field resolvers', () => {
  const routes = analyze(tmp(DGS), 'spring').filter((r) => r.graphql);
  assert.deepEqual(routes.map((r) => `${r.method} ${r.path}`).sort(), ['MUTATION addArticle', 'QUERY article', 'QUERY feed', 'QUERY tags']);
  assert.ok(routes.every((r) => r.endpoint === '/api/graphql'));
  const article = routes.find((r) => r.path === 'article');
  assert.equal(article.file, path.join('src', 'main', 'java', 'app', 'ArticleDatafetcher.java'));
  assert.match(article.source, /findBySlug/);
  assert.match(article.sdl, /type Article/);
  const add = routes.find((r) => r.path === 'addArticle');
  assert.match(add.source, /field resolver ArticlePayload.article/);
  assert.equal(routes.find((r) => r.path === 'tags').resolver, false);
});

test('analyze: Apollo typeDefs in a template literal and Strawberry code-first', () => {
  const js = tmp({ 'server.js': "const typeDefs = `type Query { hello(name: String): String }\\ntype Mutation { bump: Int }`;\nconst resolvers = {\n  Query: {\n    hello: (_, { name }) => `hi ${name}`,\n  },\n  Mutation: {\n    bump: () => 1,\n  },\n};\nnew ApolloServer({ typeDefs, resolvers });\n" });
  const jr = analyze(js, 'express').filter((r) => r.graphql);
  assert.deepEqual(jr.map((r) => `${r.method} ${r.path} ${r.endpoint}`).sort(), ['MUTATION bump /graphql', 'QUERY hello /graphql']);
  assert.match(jr.find((r) => r.path === 'hello').source, /hi \$\{name\}/);
  const py = tmp({ 'app/schema.py': 'import strawberry\n\n@strawberry.type\nclass Query:\n    @strawberry.field\n    def top_articles(self, limit: int = 3) -> list[str]:\n        return []\n\nschema = strawberry.Schema(query=Query)\n' });
  assert.deepEqual(analyze(py, 'fastapi').filter((r) => r.graphql).map((r) => `${r.method} ${r.path}`), ['QUERY topArticles']);
});

test('cases: tagging, route matching per root field, safe queries and gate coverage', () => {
  const two = tagCase(gqlCase('{ tags me { email } }'));
  assert.equal(two.type, 'graphql');
  assert.deepEqual(two.graphql, { op: 'query', fields: ['tags', 'me'], operationName: null });
  assert.ok(caseMatches({ method: 'QUERY', path: 'me' }, two) && caseMatches({ method: 'QUERY', path: 'tags' }, two));
  assert.ok(!caseMatches({ method: 'MUTATION', path: 'me' }, two) && !caseMatches({ method: 'GET', path: '/graphql' }, two));
  assert.ok(isSafeCase(two));
  const m = gqlCase('mutation { login { token } }');
  assert.ok(!isSafeCase(m) && caseMatches({ method: 'MUTATION', path: 'login', endpoint: '/graphql' }, m)); // untagged recordings too
  assert.ok(!caseMatches({ method: 'MUTATION', path: 'login', endpoint: '/api/graphql' }, m));
  const get = { method: 'GET', url: `/graphql?query=${encodeURIComponent('{ tags }')}`, headers: {} };
  assert.deepEqual(graphqlOf(get).fields, ['tags']);
  assert.equal(gqlRequests({ method: 'POST', url: '/x', body: '{"query":5}', headers: {} }), null);
  assert.equal(graphqlOf({ method: 'POST', url: '/x', body: '{"name":"a"}', headers: {} }), null);
  const batch = tagCase({ ...gqlCase('x'), body: JSON.stringify([{ query: '{ tags }' }, { query: 'mutation { a }' }]) });
  assert.deepEqual([batch.graphql.op, batch.graphql.fields, batch.graphql.batch], ['mutation', ['tags', 'a'], 2]);
});

test('confidence counts a GraphQL route only when a case returned its data without errors', () => {
  const dir = tmp({ ...DGS, 'rec.jsonl': [gqlCase('{ article(slug: "x") { slug } }'), gqlCase('{ tags }'), gqlCase('{ feed { slug } }'), gqlCase('mutation { addArticle(title: "t") { article { slug } } }')]
    .map((c, i) => tagCase({ ...c, url: '/api/graphql', response: { status: 200, body: ['{"errors":[{"message":"no","path":["article"]}],"data":{"article":null}}', '{"data":{"tags":["a"]}}', '{"data":{"feed":[]}}', '{"data":{"addArticle":{"article":{"slug":"t"}}}}'][i] } }))
    .map((c) => JSON.stringify(c)).join('\n') + '\n' });
  fs.writeFileSync(path.join(dir, 'rec.jsonl.lock.json'), JSON.stringify({ lines: 4, legacy: dir, sha: 'x' }));
  const c = confidence({ recording: path.join(dir, 'rec.jsonl'), framework: 'spring', cwd: dir });
  const by = Object.fromEntries(c.obligations.map((o) => [o.route, o]));
  assert.equal(by['QUERY article'].ok2xx, false);
  assert.equal(by['QUERY article'].cases, 1);
  assert.equal(by['QUERY tags'].ok2xx, true);
  assert.equal(by['MUTATION addArticle'].ok2xx, true);
});

test('compare names GraphQL differences', () => {
  const r = (body) => ({ status: 200, contentType: 'application/json', headers: {}, body: JSON.stringify(body) });
  const cls = (a, b) => compare(r(a), r(b), { graphql: true });
  const err = (o = {}) => ({ errors: [{ message: 'm', locations: [], path: ['a'], extensions: { classification: 'X' }, ...o }], data: null });
  assert.equal(cls({ data: { a: 1 } }, { errors: [], data: { a: 1 } }).class, 'gql-errors-presence');
  assert.equal(cls(err(), { ...err(), data: undefined }).class, 'gql-data-null');
  assert.equal(cls({ errors: [{ message: 'm' }] }, { errors: [{ message: 'm' }], data: null }).class, 'gql-data-null');
  assert.equal(cls(err(), err({ message: 'other' })).class, 'gql-error-message');
  assert.equal(cls(err(), err({ locations: undefined })).class, 'gql-error-locations');
  assert.equal(cls(err(), err({ path: ['b'] })).class, 'gql-error-path');
  assert.equal(cls(err(), err({ extensions: { classification: 'Y' } })).class, 'gql-error-code');
  assert.equal(cls(err(), err({ extensions: { classification: 'X', code: 'Z' } })).class, 'gql-error-shape');
  assert.equal(cls({ data: { a: { x: 1, y: 2 } } }, { data: { a: { y: 2, x: 1 } } }).class, 'gql-selection-order');
  assert.equal(cls({ errors: [], data: null }, { data: null, errors: [] }).class, 'gql-key-order');
  const plain = compare(r({ data: { a: 1 } }), r({ data: { a: 2 } }));
  assert.equal(plain.kind, 'body');
  assert.equal(cls({ data: { a: 1 } }, { data: { a: 2 } }).kind, 'graphql');
});

test('traps from the schema: variables by type, invalid documents, transports; mutations only with unsafe', () => {
  const schema = { ...parseSdl(SCHEMA), roots: { query: 'Query', mutation: 'Mutation' } };
  const q = tagCase(gqlCase('query A($slug: String!) { article(slug: $slug) { slug } }', { slug: 'x' }));
  const traps = graphqlTraps(q, { schema });
  const body = (t) => t.body && JSON.parse(t.body);
  const queries = traps.map((t) => (Array.isArray(body(t)) ? body(t)[0] : body(t))?.query);
  assert.ok(queries.includes('query A($slug: String!) { article(slug: $slug) { slug } ')); // syntax error
  assert.ok(queries.some((x) => /\{ nestjsAnythingUnknown article/.test(x)));
  assert.ok(queries.includes('query A($slug: String!) { article(slug: $slug)  }')); // no selection set
  assert.ok(queries.some((x) => /slugX: \$slug/.test(x)));
  assert.ok(queries.some((x) => /\$nestjsAnythingUnused: Int\)/.test(x)));
  assert.ok(queries.includes('{ __schema { queryType { name } } }'));
  const vars = traps.map((t) => body(t)?.variables?.slug);
  assert.ok(vars.includes(null) && vars.includes(5) && vars.some((v) => typeof v === 'string' && v.length === 5000));
  assert.ok(traps.some((t) => t.method === 'GET' && /query=/.test(t.url)) && traps.some((t) => Array.isArray(body(t))));
  assert.ok(traps.every((t) => t.graphql.fields.includes('article') || t.graphql.fields[0]?.startsWith('__')));
  const m = tagCase(gqlCase('mutation M($input: CreateUserInput!) { createUser(input: $input) { __typename } }', { input: { email: 'a@b.c' } }));
  const safe = graphqlTraps(m, { schema });
  assert.ok(safe.some((t) => body(t)?.variables?.input?.email === null) && !safe.some((t) => Array.isArray(body(t))));
  assert.ok(graphqlTraps(m, { schema, unsafe: true }).some((t) => Array.isArray(body(t))));
  assert.ok(trapCases([q], { schema, max: 5 }).length === 5);
});

test('fuzz variants change a variable value; aliased paths map back to field names', () => {
  const c = gqlCase('query A($n: Int) { mine: articles(first: $n) { e: edges { id } } }', { n: 2 });
  const r = rng(7);
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(perturbGraphql(c, r)?.body ?? '');
  assert.ok([...seen].some((b) => /"n":3/.test(b)));
  assert.equal(fieldPath(c, '$.data.mine.e[1].id'), '$.data.articles.edges[1].id');
  assert.equal(fieldPath(c, '$.errors[0].message'), '$.errors[0].message');
});

test('lists the legacy app returns in a random order compare as sets, other lists by position', () => {
  const r = (tags) => ({ status: 200, contentType: 'application/json', headers: {}, body: JSON.stringify({ a: [{ tags }] }) });
  assert.deepEqual(listDiffs(parseJson('{"a":[{"tags":["x","y"]}],"b":[1,2]}'), parseJson('{"a":[{"tags":["y","x"]}],"b":[1,3]}')), [{ at: '$.a[0].tags', same: true, length: 2 }, { at: '$.b', same: false, length: 2 }]);
  const unordered = (at) => at.replace(/\[\d+\]/g, '[]') === '$.a[].tags';
  assert.equal(compare(r(['x', 'y']), r(['y', 'x']), { unordered }), null);
  assert.ok(compare(r(['x', 'y']), r(['y', 'z']), { unordered })); // another value is still a difference
  assert.ok(compare(r(['x', 'y']), r(['y', 'x'])));
});

test('the libraries inside a Spring Boot jar count as legacy constants', () => {
  // a jar (stored, no compression) holding one nested jar with one .class file
  const zip = (entries) => {
    const parts = [];
    const dir = [];
    let at = 0;
    for (const [name, data] of entries) {
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50);
      local.writeUInt16LE(name.length, 26);
      const head = Buffer.alloc(46);
      head.writeUInt32LE(0x02014b50);
      head.writeUInt32LE(data.length, 20);
      head.writeUInt16LE(name.length, 28);
      head.writeUInt32LE(at, 42);
      parts.push(local, Buffer.from(name), data);
      dir.push(head, Buffer.from(name));
      at += 30 + name.length + data.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(at, 16);
    return Buffer.concat([...parts, ...dir, end]);
  };
  const dir = tmp({ 'pom.xml': '<project/>' });
  fs.mkdirSync(path.join(dir, 'target'));
  fs.writeFileSync(path.join(dir, 'target', 'app.jar'), zip([['BOOT-INF/lib/graphql-java.jar', zip([['graphql/ErrorType.class', Buffer.from('\0\x0fValidationError\0')]])]]));
  assert.ok(dependencyText(dir).includes('ValidationError'));
});

test('GraphQL variables carry the ids of the app they are sent to, over POST and GET', () => {
  const b = new Bindings(['id', 'after']);
  b.map.set('abc', 'xyz');
  assert.equal(JSON.parse(b.substBody('{"query":"q","variables":{"id":"abc"}}')).variables.id, 'xyz');
  assert.match(decodeURIComponent(b.substUrl(`/graphql?query=q&variables=${encodeURIComponent('{"after":"abc"}')}`)), /"after":"xyz"/);
});

test('serve sends a GraphQL request to NestJS only when every root field it touches is ported', async () => {
  const app = (name) => new Promise((r) => { const s = http.createServer((q, res) => { q.resume(); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ from: name })); }).listen(0, '127.0.0.1', () => r(s)); });
  const [nest, legacy] = [await app('nest'), await app('legacy')];
  const dir = tmp({ '.nestjs-anything/ported.json': JSON.stringify([{ method: 'QUERY', path: 'tags' }]) });
  const url = (s) => `http://127.0.0.1:${s.address().port}`;
  const { server } = await serve({ nest: url(nest), legacy: url(legacy), port: 0, cwd: dir });
  const ask = async (query) => (await (await fetch(`${url(server)}/graphql`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query }) })).json()).from;
  try {
    assert.equal(await ask('{ tags }'), 'nest');
    assert.equal(await ask('{ tags me { email } }'), 'legacy');
    assert.equal(await ask('mutation { tags }'), 'legacy');
  } finally {
    for (const s of [server, nest, legacy]) s.close(), s.closeAllConnections?.();
  }
});

test('calibrate --fresh: a randomly ordered list is remembered, and a page that cuts one is noise as a whole', async () => {
  const answers = { '/all': { tags: ['b', 'a', 'c'] }, '/cut': { tags: ['a', 'c'] }, '/fixed': { ids: [1, 2] } };
  const app = http.createServer((q, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(answers[q.url])); });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const rec = { '/all': { tags: ['a', 'b', 'c'] }, '/cut': { tags: ['a', 'b'] }, '/fixed': { ids: [1, 2] } };
  const dir = tmp({ 'r.jsonl': Object.entries(rec).map(([url, b]) => JSON.stringify({ method: 'GET', url, headers: {}, response: { status: 200, body: JSON.stringify(b) } })).join('\n') + '\n' });
  try {
    const { noise } = await calibrateFresh({ recording: path.join(dir, 'r.jsonl'), target: `http://127.0.0.1:${app.address().port}` });
    assert.deepEqual(noise.unordered, ['$.tags']);
    assert.deepEqual(noise[2], ['$.tags.length', '$.tags[0]', '$.tags[1]']);
    assert.equal(noise[3], undefined);
  } finally {
    app.close();
    app.closeAllConnections();
  }
});
