// GraphQL: a small SDL and operation parser (only what nestjs-anything needs), schema and resolver discovery in a
// legacy app, case tagging (operation type, root fields, operationName) and trap / fuzz variants derived from the
// schema. Every root field is its own route: "QUERY article", "MUTATION createArticle".
import fs from 'node:fs';
import path from 'node:path';
import { closeOf, lineAt, pyBlockEnd } from './text.mjs';
import { describeSocket, streamedAnswers } from './subscriptions.mjs';

export const GQL_OPS = ['QUERY', 'MUTATION', 'SUBSCRIPTION'];
export const isGqlRoute = (route) => GQL_OPS.includes(route?.method);
export const DEFAULT_ENDPOINT = '/graphql';

// ---------- lexer ----------
export class GqlSyntaxError extends Error {
  constructor(message, at) {
    super(message);
    this.at = at;
  }
}
const PUNCT = '!$&()=:@[]{}|';
export function lex(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (' \t\n\r,\ufeff'.includes(c)) {
      i++;
      continue;
    }
    if (c === '#') {
      while (i < src.length && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }
    const s = i;
    if (c === '.') {
      if (!src.startsWith('...', i)) throw new GqlSyntaxError('Unexpected "."', i);
      toks.push({ k: 'p', v: '...', s, e: (i += 3) });
    } else if (PUNCT.includes(c)) toks.push({ k: 'p', v: c, s, e: ++i });
    else if (/[_A-Za-z]/.test(c)) {
      while (i < src.length && /\w/.test(src[i])) i++;
      toks.push({ k: 'n', v: src.slice(s, i), s, e: i });
    } else if (c === '-' || /\d/.test(c)) {
      const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(src.slice(i, i + 400));
      if (!m) throw new GqlSyntaxError('Invalid number', i);
      i += m[0].length;
      toks.push({ k: m[2] || m[3] ? 'f' : 'i', v: m[0], s, e: i });
    } else if (src.startsWith('"""', i)) {
      let j = i + 3;
      while ((j = src.indexOf('"""', j)) >= 0 && src[j - 1] === '\\') j += 3;
      if (j < 0) throw new GqlSyntaxError('Unterminated string', i);
      toks.push({ k: 's', v: src.slice(i + 3, j), s, e: (i = j + 3) });
    } else if (c === '"') {
      i++;
      while (i < src.length && src[i] !== '"' && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
      if (src[i] !== '"') throw new GqlSyntaxError('Unterminated string', s);
      i++;
      let v;
      try {
        v = JSON.parse(src.slice(s, i));
      } catch {
        v = src.slice(s + 1, i - 1);
      }
      toks.push({ k: 's', v, s, e: i });
    } else throw new GqlSyntaxError(`Unexpected character "${c}"`, i);
  }
  toks.push({ k: 'eof', v: '<EOF>', s: src.length, e: src.length });
  return toks;
}

class Parser {
  constructor(src) {
    this.src = src;
    this.toks = lex(src);
    this.i = 0;
  }
  get t() {
    return this.toks[this.i];
  }
  is(k, v) {
    return this.t.k === k && (v === undefined || this.t.v === v);
  }
  next() {
    return this.toks[this.i++];
  }
  get prevEnd() {
    return this.toks[this.i - 1]?.e ?? 0;
  }
  expect(k, v) {
    if (!this.is(k, v)) throw new GqlSyntaxError(`Expected ${v ?? (k === 'n' ? 'Name' : k)}, found ${this.t.v}`, this.t.s);
    return this.next();
  }
  typeRef() {
    const s = this.t.s;
    if (this.is('p', '[')) {
      this.next();
      this.typeRef();
      this.expect('p', ']');
    } else this.expect('n');
    if (this.is('p', '!')) this.next();
    return this.src.slice(s, this.prevEnd).replace(/\s+/g, '');
  }
  value() {
    const s = this.t.s;
    if (this.is('p', '$')) {
      this.next();
      return { kind: 'var', name: this.expect('n').v, s, e: this.prevEnd };
    }
    if (this.is('p', '[')) {
      this.next();
      while (!this.is('p', ']')) this.value();
      this.next();
      return { kind: 'list', s, e: this.prevEnd };
    }
    if (this.is('p', '{')) {
      this.next();
      while (!this.is('p', '}')) {
        this.expect('n');
        this.expect('p', ':');
        this.value();
      }
      this.next();
      return { kind: 'object', s, e: this.prevEnd };
    }
    const t = this.t;
    if (t.k === 'i' || t.k === 'f' || t.k === 's' || t.k === 'n') {
      this.next();
      return { kind: { i: 'int', f: 'float', s: 'string', n: 'name' }[t.k], v: t.v, s, e: t.e };
    }
    throw new GqlSyntaxError(`Unexpected ${t.v}`, t.s);
  }
  args() {
    const out = [];
    if (!this.is('p', '(')) return { args: out, span: null };
    const s = this.next().s;
    while (!this.is('p', ')')) {
      const n = this.expect('n');
      this.expect('p', ':');
      out.push({ name: n.v, nameS: n.s, nameE: n.e, value: this.value() });
    }
    this.next();
    return { args: out, span: [s, this.prevEnd] };
  }
  directives() {
    while (this.is('p', '@')) {
      this.next();
      this.expect('n');
      this.args();
    }
  }
  selection() {
    const s = this.expect('p', '{').s;
    const items = [];
    do {
      const is = this.t.s;
      if (this.is('p', '...')) {
        this.next();
        if (this.is('n') && this.t.v !== 'on') {
          items.push({ kind: 'spread', name: this.next().v, s: is, e: this.prevEnd });
          this.directives();
        } else {
          let on = null;
          if (this.is('n', 'on')) {
            this.next();
            on = this.expect('n').v;
          }
          this.directives();
          items.push({ kind: 'inline', on, selection: this.selection(), s: is, e: this.prevEnd });
        }
        continue;
      }
      const first = this.expect('n');
      let alias = null;
      let name = first;
      if (this.is('p', ':')) {
        this.next();
        alias = first.v;
        name = this.expect('n');
      }
      const { args, span } = this.args();
      this.directives();
      const sel = this.is('p', '{') ? this.selection() : null;
      items.push({ kind: 'field', alias, name: name.v, nameS: name.s, aliasS: first.s, args, argsSpan: span, selection: sel, s: is, e: this.prevEnd });
    } while (!this.is('p', '}'));
    this.next();
    return { s, e: this.prevEnd, items };
  }
}

// Executable document: operations (with spans, for traps that edit the text) and fragments.
export function parseDocument(src) {
  const p = new Parser(src);
  const operations = [];
  const fragments = {};
  while (!p.is('eof')) {
    const s = p.t.s;
    if (p.is('p', '{')) operations.push({ op: 'query', name: null, s, keyword: false, varDefs: [], varsSpan: null, selection: p.selection() });
    else if (p.is('n', 'query') || p.is('n', 'mutation') || p.is('n', 'subscription')) {
      const op = p.next().v;
      const name = p.is('n') ? p.next().v : null;
      const varDefs = [];
      let varsSpan = null;
      if (p.is('p', '(')) {
        const vs = p.next().s;
        while (!p.is('p', ')')) {
          const ds = p.expect('p', '$').s;
          const vn = p.expect('n').v;
          p.expect('p', ':');
          const type = p.typeRef();
          let hasDefault = false;
          if (p.is('p', '=')) {
            p.next();
            p.value();
            hasDefault = true;
          }
          p.directives();
          varDefs.push({ name: vn, type, hasDefault, s: ds, e: p.prevEnd });
        }
        p.next();
        varsSpan = [vs, p.prevEnd];
      }
      const headEnd = p.prevEnd;
      p.directives();
      operations.push({ op, name, s, keyword: true, headEnd, varDefs, varsSpan, selection: p.selection() });
    } else if (p.is('n', 'fragment')) {
      p.next();
      const name = p.expect('n').v;
      p.expect('n', 'on');
      const on = p.expect('n').v;
      p.directives();
      fragments[name] = { on, selection: p.selection(), s, e: p.prevEnd };
    } else throw new GqlSyntaxError(`Unexpected ${p.t.v}`, p.t.s);
  }
  if (!operations.length) throw new GqlSyntaxError('No operation', 0);
  return { operations, fragments };
}

// The fields an operation asks of its root type, through fragments at the root.
export function rootFields(sel, fragments = {}, seen = new Set()) {
  const out = [];
  for (const it of sel.items) {
    if (it.kind === 'field') out.push(it);
    else if (it.kind === 'inline') out.push(...rootFields(it.selection, fragments, seen));
    else if (fragments[it.name] && !seen.has(it.name)) {
      seen.add(it.name);
      out.push(...rootFields(fragments[it.name].selection, fragments, seen));
    }
  }
  return out;
}

// -> { op, fields, operation, doc } or null (syntax error). An unknown operationName falls back to the first
// operation, so a request with a wrong name still belongs to the route it was derived from.
export function describeOperation(query, operationName) {
  let doc;
  try {
    doc = parseDocument(String(query ?? ''));
  } catch {
    return null;
  }
  const operation = (operationName && doc.operations.find((o) => o.name === operationName)) || doc.operations[0];
  return { op: operation.op, fields: [...new Set(rootFields(operation.selection, doc.fragments).map((f) => f.name))], operation, doc };
}

// ---------- SDL ----------
const BUILTIN = new Set(['String', 'Int', 'Float', 'Boolean', 'ID']);
export const baseType = (t) => t.replace(/[[\]!]/g, '');

// -> { types: { Name: { kind, name, fields: [{ name, args: [{ name, type, hasDefault }], type, s, e }], values, members, s, e, src } }, roots }
export function parseSdl(src, file = null) {
  const p = new Parser(src);
  const types = {};
  const roots = {};
  const desc = () => p.is('s') && p.next();
  const fieldList = (closing, input) => {
    const fields = [];
    p.expect('p', '{');
    while (!p.is('p', closing)) {
      desc();
      const s = p.t.s;
      const name = p.expect('n').v;
      const args = [];
      if (!input && p.is('p', '(')) {
        p.next();
        while (!p.is('p', ')')) {
          desc();
          const an = p.expect('n').v;
          p.expect('p', ':');
          const type = p.typeRef();
          let hasDefault = false;
          if (p.is('p', '=')) {
            p.next();
            p.value();
            hasDefault = true;
          }
          p.directives();
          args.push({ name: an, type, hasDefault });
        }
        p.next();
      }
      p.expect('p', ':');
      const type = p.typeRef();
      let hasDefault = false;
      if (p.is('p', '=')) {
        p.next();
        p.value();
        hasDefault = true;
      }
      p.directives();
      fields.push({ name, args, type, hasDefault, s, e: p.prevEnd, line: lineAt(src, s), file });
    }
    p.next();
    return fields;
  };
  const add = (t, extend) => {
    const old = types[t.name];
    if (old && (extend || old.extend)) {
      old.fields = [...(old.fields ?? []), ...(t.fields ?? [])];
      old.values = [...(old.values ?? []), ...(t.values ?? [])];
      old.members = [...(old.members ?? []), ...(t.members ?? [])];
      old.src += `\n${t.src}`;
    } else types[t.name] = { ...t, extend };
  };
  while (!p.is('eof')) {
    desc();
    const s = p.t.s;
    let extend = false;
    if (p.is('n', 'extend')) {
      p.next();
      extend = true;
    }
    const kw = p.expect('n').v;
    if (kw === 'schema') {
      p.directives();
      if (p.is('p', '{')) {
        p.next();
        while (!p.is('p', '}')) {
          const op = p.expect('n').v;
          p.expect('p', ':');
          roots[op] = p.expect('n').v;
        }
        p.next();
      }
      continue;
    }
    if (kw === 'directive') {
      p.expect('p', '@');
      p.expect('n');
      p.args();
      if (p.is('n', 'repeatable')) p.next();
      p.expect('n', 'on');
      if (p.is('p', '|')) p.next();
      p.expect('n');
      while (p.is('p', '|')) p.next() && p.expect('n');
      continue;
    }
    const name = p.expect('n').v;
    const t = { kind: kw, name, fields: [], values: [], members: [] };
    if (kw === 'type' || kw === 'interface' || kw === 'input') {
      if (p.is('n', 'implements')) {
        p.next();
        if (p.is('p', '&')) p.next();
        p.expect('n');
        while (p.is('p', '&')) p.next() && p.expect('n');
      }
      p.directives();
      if (p.is('p', '{')) t.fields = fieldList('}', kw === 'input');
    } else if (kw === 'enum') {
      p.directives();
      if (p.is('p', '{')) {
        p.next();
        while (!p.is('p', '}')) {
          desc();
          t.values.push(p.expect('n').v);
          p.directives();
        }
        p.next();
      }
    } else if (kw === 'union') {
      p.directives();
      if (p.is('p', '=')) {
        p.next();
        if (p.is('p', '|')) p.next();
        t.members.push(p.expect('n').v);
        while (p.is('p', '|')) p.next() && t.members.push(p.expect('n').v);
      }
    } else if (kw === 'scalar') p.directives();
    else throw new GqlSyntaxError(`Unexpected ${kw}`, s);
    add({ ...t, s, e: p.prevEnd, src: src.slice(s, p.prevEnd), file, line: lineAt(src, s) }, extend);
  }
  return { types, roots };
}

export function mergeSchemas(list) {
  const types = {};
  const roots = {};
  for (const s of list) {
    Object.assign(roots, s.roots);
    for (const [n, t] of Object.entries(s.types)) {
      if (types[n]) {
        types[n] = { ...types[n], fields: [...types[n].fields, ...t.fields], values: [...types[n].values, ...t.values], members: [...types[n].members, ...t.members], src: `${types[n].src}\n${t.src}` };
      } else types[n] = { ...t };
    }
  }
  for (const [op, n] of [['query', 'Query'], ['mutation', 'Mutation'], ['subscription', 'Subscription']]) if (!roots[op] && types[n]) roots[op] = n;
  return { types, roots };
}

// The SDL a root field needs: its definition and every type it reaches through results and arguments.
export function sdlFor(schema, parent, field, max = 40) {
  return reach(schema, parent, field, max).text;
}
function reach(schema, parent, field, max = 40) {
  const f = schema.types[parent]?.fields.find((x) => x.name === field);
  if (!f) return { text: '', types: [] };
  const seen = new Set();
  const queue = [baseType(f.type), ...f.args.map((a) => baseType(a.type))];
  const out = [];
  while (queue.length && out.length < max) {
    const n = queue.shift();
    if (seen.has(n) || BUILTIN.has(n) || !schema.types[n]) continue;
    seen.add(n);
    const t = schema.types[n];
    out.push(t.src);
    for (const x of t.fields) queue.push(baseType(x.type), ...x.args.map((a) => baseType(a.type)));
    queue.push(...t.members);
  }
  const head = `type ${parent} {\n  ${schema.types[parent].src.slice(f.s - schema.types[parent].s, f.e - schema.types[parent].s).trim()}\n}`;
  return { text: [head, ...out].join('\n\n'), types: [...seen] };
}

// ---------- discovery in the legacy app ----------
const lcFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const opOfType = (name, roots) => {
  for (const [op, n] of Object.entries(roots)) if (n === name) return op;
  return /subscription/i.test(name) ? 'subscription' : /mutation/i.test(name) ? 'mutation' : /query/i.test(name) ? 'query' : null;
};
// Template literals and triple-quoted strings that hold SDL (Apollo typeDefs, Ariadne, buildSchema).
const EMBEDDED = /(`|""")([^`]*?\b(?:type|extend\s+type)\s+(?:Query|Mutation|Subscription)\b[^`]*?)\1/g;

// Resolver locations: "Query.article" -> { file, start, end }. Regexes per library, cheap and literal.
function resolvers(sources, roots, typeNames = []) {
  const found = {};
  const typeOf = (txt) => {
    // parentType = "Query", DgsConstants.QUERY_TYPE, QUERY.TYPE_NAME, typeName = "Mutation"
    const lit = txt.match(/(?:parentType|typeName)\s*=\s*"(\w+)"/)?.[1];
    if (lit) return lit;
    const c = txt.match(/(?:parentType|typeName)\s*=\s*([\w.]+)/)?.[1];
    if (!c) return null;
    // DGS codegen constants: DgsConstants.QUERY_TYPE, ARTICLEPAYLOAD.TYPE_NAME -> the schema type of that name
    const seg = (c.split('.').filter((x) => x !== 'TYPE_NAME' && x !== 'DgsConstants').at(-1) ?? '').replace(/_TYPE$/, '');
    return typeNames.find((n) => n.toUpperCase() === seg.toUpperCase()) ?? roots[seg.toLowerCase()] ?? null;
  };
  const fieldOf = (txt) => {
    const lit = txt.match(/\b(?:field|name|value)\s*=\s*"(\w+)"/)?.[1] ?? txt.match(/^\s*"(\w+)"\s*$/)?.[1];
    if (lit) return lit;
    const c = txt.match(/\bfield\s*=\s*[\w.]*\.(\w+)/)?.[1]; // DGS codegen constant QUERY.Feed -> "feed"
    return c ? lcFirst(c) : null;
  };
  const put = (type, field, file, start, end) => {
    if (type && field && !found[`${type}.${field}`]) found[`${type}.${field}`] = { file, start, end };
  };
  for (const [file, src] of sources) {
    const ext = path.extname(file);
    // Only files that use a GraphQL library: a MediatR QueryHandler or an ORM Query class is not a resolver.
    if (!/graphql|apollo|strawberry|graphene|ariadne|gqlgen|HotChocolate|mercurius|yoga|juniper|\bDgs[A-Z]/i.test(src)) continue;
    if (ext === '.java' || ext === '.kt') {
      const re = /@(DgsQuery|DgsMutation|DgsSubscription|QueryMapping|MutationMapping|SubscriptionMapping|DgsData|SchemaMapping)\b(\s*\(([^)]*)\))?/g;
      for (const m of src.matchAll(re)) {
        const args = m[3] ?? '';
        const kindType = { DgsQuery: 'query', QueryMapping: 'query', DgsMutation: 'mutation', MutationMapping: 'mutation', DgsSubscription: 'subscription', SubscriptionMapping: 'subscription' }[m[1]];
        const type = kindType ? roots[kindType] ?? kindType[0].toUpperCase() + kindType.slice(1) : typeOf(args);
        const after = src.slice(m.index + m[0].length);
        const method = after.match(/(?:fun|\w[\w<>, ?[\]]*)\s+(\w+)\s*\(/)?.[1];
        const brace = src.indexOf('{', m.index + m[0].length);
        put(type, fieldOf(args) ?? method, file, m.index, brace < 0 ? src.length : closeOf(src, brace, '{', '}'));
      }
      // graphql-java RuntimeWiring: .type("Query", b -> b.dataFetcher("article", ...))
      for (const m of src.matchAll(/\.type\(\s*"(\w+)"/g)) {
        const end = closeOf(src, m.index, '(', ')');
        for (const d of src.slice(m.index, end).matchAll(/dataFetcher\(\s*"(\w+)"/g)) put(m[1], d[1], file, m.index, end);
      }
    } else if (['.js', '.ts', '.mjs', '.cjs'].includes(ext)) {
      // resolvers = { Query: { article: (...) => ..., async feed() {...} } }
      for (const m of src.matchAll(/\b(Query|Mutation|Subscription)\s*:\s*\{/g)) {
        const end = closeOf(src, m.index + m[0].length - 1, '{', '}');
        const block = src.slice(m.index, end);
        const keys = [...block.matchAll(/^(\s*)(?:async\s+)?(\w+)\s*(?:\(|:)/gm)].slice(1);
        const indent = Math.min(...keys.map((k) => k[1].replace(/\n/g, '').length));
        for (const k of keys) if (k[1].replace(/\n/g, '').length === indent) put(roots[m[1].toLowerCase()] ?? m[1], k[2], file, m.index + k.index, end);
      }
    } else if (ext === '.py') {
      // Strawberry (@strawberry.type class Query) and Graphene (class Query(graphene.ObjectType), resolve_x)
      for (const m of src.matchAll(/^class\s+(\w*(?:Query|Mutation|Subscription)\w*)\b[^:]*:/gm)) {
        const end = pyBlockEnd(src, m.index);
        const block = src.slice(m.index, end);
        const op = opOfType(m[1], {});
        for (const d of block.matchAll(/^\s+(?:async\s+)?def\s+(resolve_)?(\w+)\s*\(/gm)) {
          if (d[2].startsWith('_')) continue;
          const start = m.index + d.index;
          put(roots[op] ?? op[0].toUpperCase() + op.slice(1), camel(d[2]), file, start, pyBlockEnd(src, start + d[0].search(/\S/)));
        }
      }
    } else if (ext === '.go') {
      // gqlgen: func (r *queryResolver) Article(ctx context.Context, ...)
      for (const m of src.matchAll(/func\s*\(\s*\w+\s+\*(query|mutation|subscription)Resolver\s*\)\s*(\w+)\s*\(/g)) {
        const brace = src.indexOf('{', m.index + m[0].length);
        put(roots[m[1]] ?? m[1][0].toUpperCase() + m[1].slice(1), lcFirst(m[2]), file, m.index, closeOf(src, brace, '{', '}'));
      }
    } else if (ext === '.rs') {
      // async-graphql: #[Object] impl QueryRoot { async fn article(&self, ...) }
      for (const m of src.matchAll(/#\[(?:async_graphql::)?Object[^\]]*\]\s*impl\s+(\w+)/g)) {
        const op = opOfType(m[1], {});
        if (!op) continue;
        const end = closeOf(src, src.indexOf('{', m.index + m[0].length), '{', '}', '"');
        for (const d of src.slice(m.index, end).matchAll(/(?:pub\s+)?async\s+fn\s+(\w+)/g)) {
          const start = m.index + d.index;
          put(roots[op] ?? op[0].toUpperCase() + op.slice(1), camel(d[1]), file, start, closeOf(src, src.indexOf('{', start), '{', '}', '"'));
        }
      }
    } else if (ext === '.cs') {
      // Hot Chocolate: public class Query { public Article GetArticle(...) } ("Get" and "Async" are dropped)
      for (const m of src.matchAll(/class\s+((?:\w*_)?(?:Query|Mutation|Subscription)(?:Type)?)\b/g)) {
        const op = opOfType(m[1], {});
        const end = closeOf(src, src.indexOf('{', m.index), '{', '}');
        for (const d of src.slice(m.index, end).matchAll(/public\s+(?:async\s+)?[\w<>[\]?, ]+\s+(\w+)\s*\(/g)) {
          const start = m.index + d.index;
          const name = lcFirst(d[1].replace(/^Get(?=[A-Z])/, '').replace(/Async$/, ''));
          put(roots[op] ?? op[0].toUpperCase() + op.slice(1), name, file, start, closeOf(src, src.indexOf('{', start), '{', '}'));
        }
      }
    } else if (ext === '.rb') {
      // graphql-ruby: class QueryType < Types::BaseObject; field :article, ...
      for (const m of src.matchAll(/class\s+(\w*(?:Query|Mutation)Type)\b/g)) {
        const op = opOfType(m[1], {});
        for (const d of src.slice(m.index).matchAll(/^\s*field\s+:(\w+)/gm)) put(roots[op] ?? op[0].toUpperCase() + op.slice(1), camel(d[1]), file, m.index + d.index, m.index + d.index + d[0].length);
      }
    }
  }
  return found;
}

// Where the GraphQL endpoint is served, when config or code says so; /graphql otherwise.
const ENDPOINT_HINTS = [
  /dgs\.graphql\.path\s*[=:]\s*["']?(\/[^\s"']*)/,
  /spring\.graphql\.path\s*[=:]\s*["']?(\/[^\s"']*)/,
  /graphql:\s*\n\s+path:\s*["']?(\/[^\s"']*)/, // application.yml: spring.graphql / dgs.graphql nested
  /MapGraphQL\(\s*"(\/[^"]*)"/,
  /\.Handle\(\s*"(\/[^"]*)"\s*,\s*(?:srv|handler\.New|playground)/,
  /\.use\(\s*['"`](\/[^'"`]*)['"`][^)]*?(?:expressMiddleware|graphqlHTTP|createHandler|createYoga|graphqlExpress|mercurius)/,
  /applyMiddleware\(\s*\{[^}]*path:\s*['"`](\/[^'"`]*)/,
  /GraphQLRouter\([^)]*?path\s*=\s*["'](\/[^"']*)/,
  /include_router\(\s*\w*graphql\w*\s*,\s*prefix\s*=\s*["'](\/[^"']*)/i,
  /add_route\(\s*["'](\/[^"']*)["']\s*,\s*GraphQL/,
  /\.route\(\s*"(\/[^"]*)"\s*,\s*(?:get|post)[^)]*graphql/i,
];

// Root fields as routes. sources: [file, text] in the app's language; extraFiles: SDL and config files.
// -> { routes: [{ method, path, endpoint, file, start, end, sdl, text, codeFirst }], schema, endpoint, files, subscriptions }
export function graphqlRoutes(root, sources, extraFiles = []) {
  const read = (f) => {
    try {
      return fs.readFileSync(f, 'utf8');
    } catch {
      return '';
    }
  };
  const parsed = [];
  const schemaFiles = [];
  for (const f of extraFiles.filter((f) => /\.(graphqls?|gql)$/.test(f))) {
    try {
      const s = parseSdl(read(f), f);
      if (Object.keys(s.types).length) parsed.push(s), schemaFiles.push(f);
    } catch {} // client operations (.graphql query files), not SDL
  }
  for (const [f, src] of sources)
    for (const m of src.matchAll(EMBEDDED)) {
      try {
        const s = parseSdl(m[2], f);
        const offset = m.index + m[1].length;
        for (const t of Object.values(s.types)) for (const x of t.fields) x.line = lineAt(src, offset + x.s);
        parsed.push(s);
        schemaFiles.push(f);
      } catch {}
    }
  const schema = mergeSchemas(parsed);
  const config = [...extraFiles.filter((f) => /\.(properties|ya?ml|json)$/.test(f)).map(read), ...sources.map(([, s]) => s)].join('\n');
  const endpoint = ENDPOINT_HINTS.map((re) => config.match(re)?.[1]).find(Boolean) ?? DEFAULT_ENDPOINT;
  const found = resolvers(sources, schema.roots, Object.keys(schema.types));
  const text = Object.fromEntries(sources);
  const routes = [];
  const seen = new Set();
  for (const [op, typeName] of Object.entries(schema.roots)) {
    for (const f of schema.types[typeName]?.fields ?? []) {
      const key = `${op.toUpperCase()} ${f.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const r = found[`${typeName}.${f.name}`];
      const { text: sdl, types } = reach(schema, typeName, f.name);
      // Field resolvers of the types this field reaches (ArticlePayload.article, Article.comments): part of its behaviour.
      const related = Object.entries(found).filter(([k]) => types.includes(k.split('.')[0])).sort(([a], [b]) => types.indexOf(a.split('.')[0]) - types.indexOf(b.split('.')[0])).slice(0, 8).map(([k, x]) => ({ field: k, file: x.file, code: text[x.file]?.slice(x.start, x.end) ?? '' }));
      routes.push({ method: op.toUpperCase(), path: f.name, endpoint, sdl, related, ...(r ? { file: r.file, start: r.start, end: r.end, text: text[r.file] } : { file: f.file, line: f.line, text: null }) });
    }
  }
  // Code first (no SDL found): the resolvers are the schema.
  if (!parsed.length)
    for (const [k, r] of Object.entries(found)) {
      const [typeName, field] = k.split('.');
      const op = opOfType(typeName, {});
      if (!op || seen.has(`${op.toUpperCase()} ${field}`)) continue;
      seen.add(`${op.toUpperCase()} ${field}`);
      routes.push({ method: op.toUpperCase(), path: field, endpoint, sdl: null, codeFirst: true, file: r.file, start: r.start, end: r.end, text: text[r.file] });
    }
  return { routes, schema, endpoint, files: [...new Set(schemaFiles)] };
}

// ---------- cases ----------
const tryJSON = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
};
// The GraphQL requests in a recorded case: POST JSON { query } (or an array of them: batching), GET ?query=,
// POST application/graphql. null: not GraphQL.
export function gqlRequests(c) {
  if (!c || c.type === 'ws' || c.type === 'socketio') return null;
  const [, qs] = String(c.url ?? '').split('?');
  if (c.method === 'GET' && qs) {
    const sp = new URLSearchParams(qs);
    if (sp.has('query')) return [{ query: sp.get('query'), variables: sp.has('variables') ? tryJSON(sp.get('variables')) : undefined, operationName: sp.get('operationName') ?? undefined }];
  }
  if (c.method !== 'POST' || c.body == null) return null;
  const ct = Object.entries(c.headers ?? {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  if (/application\/graphql/i.test(ct)) return [{ query: c.body }];
  const b = tryJSON(c.body);
  const list = Array.isArray(b) ? b : [b];
  if (!list.length || !list.every((x) => x && typeof x === 'object' && !Array.isArray(x) && typeof x.query === 'string')) return null;
  return list.map((x) => ({ query: x.query, variables: x.variables, operationName: x.operationName ?? undefined }));
}

function describeCase(c) {
  if (c.type === 'ws') return describeSocket(c);
  const reqs = gqlRequests(c);
  if (!reqs) return null;
  const ds = reqs.map((r) => describeOperation(r.query, r.operationName));
  const ok = ds.filter(Boolean);
  return {
    op: ok.some((d) => d.op === 'mutation') ? 'mutation' : ok[0]?.op ?? null,
    fields: [...new Set(ok.flatMap((d) => d.fields))],
    operationName: reqs[0].operationName ?? null,
    ...(Array.isArray(tryJSON(c.body)) ? { batch: reqs.length } : {}),
    ...(ok.length < ds.length ? { invalid: true } : {}),
  };
}
const cache = new WeakMap();
// The case's GraphQL tag ({ op, fields, operationName }), recorded or derived; null for other cases.
export function graphqlOf(c) {
  if (c?.graphql) return c.graphql;
  if (!c || typeof c !== 'object') return null;
  if (!cache.has(c)) cache.set(c, describeCase(c));
  return cache.get(c);
}
// A path in the answer ("$.data.mine.edges[0].cursor") with aliases written as field names
// ("$.data.articles.edges[0].cursor"), so noise learned on one query applies to an aliased variant of it.
const docs = new WeakMap();
export function fieldPath(c, at) {
  if (!String(at).startsWith('$.data.')) return at;
  if (!docs.has(c)) {
    const reqs = gqlRequests(c);
    docs.set(c, reqs?.length === 1 ? describeOperation(reqs[0].query, reqs[0].operationName) : null);
  }
  const d = docs.get(c);
  if (!d) return at;
  let sels = [d.operation.selection];
  let out = '$.data';
  for (const seg of at.slice('$.data'.length).match(/\.[^.[\]]+|\[\d*\]/g) ?? []) {
    if (seg[0] === '[') {
      out += seg;
      continue;
    }
    const f = sels.flatMap((s) => rootFields(s, d.doc.fragments)).filter((x) => (x.alias ?? x.name) === seg.slice(1));
    out += `.${f[0]?.name ?? seg.slice(1)}`;
    sels = f.map((x) => x.selection).filter(Boolean);
  }
  return out;
}

// Tag a case as written to a recording. A variant that no longer parses (a syntax-error trap) keeps the route of
// the case it came from.
export function tagCase(c, from = c?.graphql ? c : undefined) {
  const { graphql: _g, ...rest } = c;
  if (rest.type === 'graphql') delete rest.type;
  let g = describeCase(rest);
  const parent = from && graphqlOf(from);
  if (parent && (!g || !g.op || !g.fields.length))
    g = { op: parent.op, fields: parent.fields, operationName: g?.operationName ?? parent.operationName, ...(g?.batch ? { batch: g.batch } : {}), invalid: true };
  return g ? { type: 'graphql', ...rest, graphql: g } : rest; // a WebSocket keeps its type "ws"
}
export const caseLabel = (c) => {
  const g = graphqlOf(c);
  return g ? `${c.method} ${c.url.split('?')[0]} ${g.op ?? '?'} ${g.fields.join(',') || '?'}` : `${c.method} ${c.url}`;
};

// ---------- traps and fuzz ----------
// A variant of `c` with another GraphQL request, sent the same way (POST body keeps its key order, GET its URL).
function variant(c, req, { get = false, batch = false } = {}) {
  const [p] = c.url.split('?');
  if (get || (c.method === 'GET' && !batch)) {
    const sp = new URLSearchParams();
    sp.set('query', req.query);
    if (req.variables !== undefined) sp.set('variables', JSON.stringify(req.variables));
    if (req.operationName != null) sp.set('operationName', req.operationName);
    const { body: _b, bodyBase64: _x, ...rest } = c;
    return tagCase({ ...rest, method: 'GET', url: `${p}?${sp}` }, c);
  }
  const orig = tryJSON(c.body);
  const base = orig && !Array.isArray(orig) ? orig : {};
  const next = { ...base };
  for (const k of ['query', 'variables', 'operationName']) {
    if (req[k] === undefined) delete next[k];
    else next[k] = req[k];
  }
  if (!('query' in base)) Object.assign(next, { query: req.query }); // GET -> POST keeps a sane order
  const body = JSON.stringify(batch ? [next] : next);
  return tagCase({ ...c, method: 'POST', bodyBase64: undefined, body }, c);
}
const splice = (s, a, b, ins = '') => s.slice(0, a) + ins + s.slice(b);
export const TRAP_STRINGS = ['', 'İstanbul 👍🏽', 'x'.repeat(5000)];

// Deterministic trap variants of one recorded GraphQL case. Variants that would run a mutation (valid documents
// and variables) are made only with unsafe; invalid documents and variables fail before anything runs.
export function graphqlTraps(c, { unsafe = false, schema = null } = {}) {
  const g = graphqlOf(c);
  const reqs = gqlRequests(c);
  if (!g?.op || g.invalid || !reqs || reqs.length !== 1) return [];
  const r = reqs[0];
  const d = describeOperation(r.query, r.operationName);
  if (!d) return [];
  const q = r.query;
  const runs = d.op === 'query' || unsafe;
  const out = [];
  const push = (req, executes, how) => {
    if (executes && !runs) return;
    out.push(variant(c, { ...r, ...req }, how));
  };
  const op = d.operation;
  const rootType = schema?.roots?.[d.op] ?? d.op[0].toUpperCase() + d.op.slice(1);
  const f = op.selection.items.find((x) => x.kind === 'field');
  const fieldDef = f && schema?.types[rootType]?.fields.find((x) => x.name === f.name);
  const s0 = op.selection.s + 1;
  // Invalid documents: never executed.
  if (q.trimEnd().endsWith('}')) push({ query: q.trimEnd().slice(0, -1) }, false);
  push({ query: splice(q, s0, s0, ' nestjsAnythingUnknown') }, false);
  if (f?.selection) {
    push({ query: splice(q, f.selection.s + 1, f.selection.s + 1, ' nestjsAnythingUnknown') }, false);
    push({ query: splice(q, f.selection.s, f.selection.e) }, false);
  }
  if (f?.args.length) {
    const a = f.args[0];
    push({ query: splice(q, a.nameE, a.nameE, 'X') }, false);
    const required = fieldDef ? fieldDef.args.some((x) => x.type.endsWith('!') && !x.hasDefault) : false;
    push({ query: splice(q, f.argsSpan[0], f.argsSpan[1]) }, !required);
    const lit = f.args.find((x) => ['string', 'int'].includes(x.value.kind));
    if (lit) {
      const v = lit.value;
      if (v.kind === 'string') push({ query: splice(q, v.s, v.e, '123') }, false), push({ query: splice(q, v.s, v.e, JSON.stringify('İstanbul 👍🏽')) }, true);
      else push({ query: splice(q, v.s, v.e, '"x"') }, false), push({ query: splice(q, v.s, v.e, '2147483648') }, false);
    }
  }
  const unused = op.varsSpan ? splice(q, op.varsSpan[1] - 1, op.varsSpan[1] - 1, ', $nestjsAnythingUnused: Int') : op.keyword ? splice(q, op.headEnd, op.headEnd, '($nestjsAnythingUnused: Int)') : splice(q, op.s, op.s, 'query ($nestjsAnythingUnused: Int) ');
  push({ query: unused }, false);
  push({ operationName: 'NestjsAnythingMissing' }, false);
  push({ query: '' }, false);
  // Valid variants: the same answer is expected in another shape (or the legacy refuses them: recorded as it is).
  if (f) push({ query: splice(q, f.alias ? f.aliasS : f.nameS, f.nameS, 'nestjsAnythingAlias: ') }, true);
  const inner = q.slice(op.selection.s, op.selection.e);
  push({ query: splice(q, op.selection.s, op.selection.e, `{ ... on ${rootType} ${inner} }`) }, true);
  push({ query: `${splice(q, op.selection.s, op.selection.e, '{ ...NestjsAnythingRoot }')}\nfragment NestjsAnythingRoot on ${rootType} ${inner}` }, true);
  push({ query: splice(q, s0, s0, ' __typename') }, true);
  if (c.method === 'POST') push({}, true, { batch: true });
  if (c.method === 'POST' && d.op === 'query') push({}, false, { get: true }); // GET may not run mutations
  push({ query: '{ __typename }', variables: undefined, operationName: undefined }, false);
  push({ query: '{ __schema { queryType { name } } }', variables: undefined, operationName: undefined }, false);
  // Variables, by their declared types (and the schema for enums and input objects).
  const vars = r.variables && typeof r.variables === 'object' ? r.variables : {};
  for (const v of op.varDefs) {
    const nonNull = v.type.endsWith('!') && !v.hasDefault;
    const named = baseType(v.type);
    const list = v.type.startsWith('[');
    const set = (val, executes) => push({ variables: { ...vars, [v.name]: val } }, executes);
    const { [v.name]: _, ...without } = vars;
    push({ variables: without }, !nonNull);
    set(null, !nonNull);
    if (list) {
      set(vars[v.name]?.[0] ?? 'x', true);
      continue;
    }
    const t = schema?.types[named];
    if (named === 'Int') [['x', false], [2147483648, false], [1.5, false]].forEach(([x, e]) => set(x, e));
    else if (named === 'Float') set('x', false);
    else if (named === 'Boolean') set('x', false);
    else if (named === 'String' || named === 'ID') [5, ...TRAP_STRINGS].forEach((x) => set(x, true));
    else if (t?.kind === 'enum') set('NESTJS_ANYTHING_NOT_IN_ENUM', false);
    else if (t?.kind === 'input') {
      const val = vars[v.name] && typeof vars[v.name] === 'object' ? vars[v.name] : {};
      for (const x of t.fields) {
        const { [x.name]: __, ...rest } = val;
        if (x.type.endsWith('!') && !x.hasDefault) set(rest, false), set({ ...val, [x.name]: null }, false);
        else if (baseType(x.type) === 'String' && !x.type.startsWith('[')) set({ ...val, [x.name]: 'İstanbul 👍🏽' }, true);
      }
      set({ ...val, nestjsAnythingUnknown: 1 }, false);
    } else set('x', true), set(5, true); // custom scalar
  }
  return out;
}

const pick = (r, l) => l[Math.floor(r() * l.length)];
function nudge(v, r) {
  if (typeof v === 'number') return Number.isInteger(v) ? pick(r, [v + 1, v - 1, -v, Math.floor(r() * 1000)]) : v + 0.5;
  if (typeof v === 'boolean') return !v;
  if (typeof v === 'string') {
    // A long number in a string is a cursor or an id the app issued: its neighbour means nothing in the port (which has
    // its own), so try ones that mean the same in both.
    if (/^\d{10,}$/.test(v)) return pick(r, ['0', '-1', '99999999999999', `${v}x`]);
    if (/^-?\d+$/.test(v)) return String(BigInt(v) + 1n);
    const cs = Array.from(v);
    if (!cs.length) return pick(r, TRAP_STRINGS.slice(1, 2));
    const j = Math.floor(r() * cs.length);
    return pick(r, [cs.toSpliced(j, 1).join(''), cs.with(j, String.fromCharCode(97 + Math.floor(r() * 26))).join(''), v.toUpperCase(), v + cs[j]]);
  }
  return undefined;
}
// One random change to a GraphQL case for held-out and fuzz: a nearby variable value, an edited literal argument,
// or one of the safe trap variants. Mutations are never varied here (callers pass only safe cases).
export function perturbGraphql(c, r) {
  const reqs = gqlRequests(c);
  if (!reqs || reqs.length !== 1) return null;
  const req = reqs[0];
  const vars = req.variables && typeof req.variables === 'object' ? req.variables : {};
  const keys = Object.keys(vars).filter((k) => nudge(vars[k], r) !== undefined);
  if (keys.length && r() < 0.7) {
    const k = pick(r, keys);
    return variant(c, { ...req, variables: { ...vars, [k]: nudge(vars[k], r) } });
  }
  const d = describeOperation(req.query, req.operationName);
  const lits = d ? rootFields(d.operation.selection).flatMap((f) => f.args.map((a) => a.value)).filter((v) => v.kind === 'string' || v.kind === 'int') : [];
  if (lits.length && r() < 0.6) {
    const v = pick(r, lits);
    const next = nudge(v.kind === 'int' ? Number(v.v) : v.v, r);
    return variant(c, { ...req, query: splice(req.query, v.s, v.e, JSON.stringify(next)) });
  }
  // One synthetic document edit per request: two on top of each other only test which error an engine names first.
  if (/nestjsAnything/i.test(req.query)) return null;
  const traps = graphqlTraps(c);
  return traps.length ? pick(r, traps) : null;
}

// ---------- port task ----------
const statusesOf = (cases) => [...new Set(cases.map((c) => c.response?.status))].join(', ');
// Notes for one GraphQL route, from its recorded cases (all cases of the endpoint for transport behaviour).
export function graphqlNotes(route, forRoute, recorded, { schemaFiles = [], endpoint = DEFAULT_ENDPOINT, legacyRoot } = {}) {
  const all = recorded.filter((c) => graphqlOf(c) && c.type !== 'ws' && !c.response?.events && c.url.split('?')[0] === endpoint);
  const errors = [];
  for (const c of all) {
    const b = tryJSON(c.response?.body ?? '');
    if (b && Array.isArray(b.errors)) errors.push(...b.errors);
  }
  const keys = [...new Set(errors.map((e) => Object.keys(e).join(', ')))].slice(0, 3);
  const ext = [...new Set(errors.flatMap((e) => Object.keys(e.extensions ?? {})))];
  const firstKey = all.map((c) => tryJSON(c.response?.body ?? '')).find((b) => b && b.errors && b.data !== undefined);
  const gets = all.filter((c) => c.method === 'GET');
  const batches = all.filter((c) => graphqlOf(c)?.batch);
  const intro = all.find((c) => /__schema/.test(gqlRequests(c)?.[0]?.query ?? ''));
  const rel = (f) => (legacyRoot ? path.relative(legacyRoot, f) : f);
  const deco = { QUERY: 'Query', MUTATION: 'Mutation', SUBSCRIPTION: 'Subscription' }[route.method];
  const notes = [
    `GraphQL ${route.method.toLowerCase()} field \`${route.path}\` at \`${endpoint}\`. Use \`@nestjs/graphql\` schema-first: copy the legacy SDL${schemaFiles.length ? ` (${schemaFiles.map(rel).join(', ')})` : ''} into the Nest app as-is and load it with \`typePaths\`, so field order, nullability and descriptions stay identical (code-first only if the chosen architecture demands it). Resolvers: \`@Resolver()\` classes with \`@${deco}('${route.path}')\` and \`@ResolveField\` for nested fields that have their own legacy data fetcher; reuse the services the REST port already has.`,
    'Driver: `@nestjs/apollo` (Apollo Server, Express adapter) or `@nestjs/mercurius` (Fastify adapter). Pick the one whose output can match the recorded answers (error shape, key order of `errors` and `data`, HTTP status of invalid documents) and write the choice and the reason in DECISIONS.md.',
    `Keep the same endpoint path (\`${endpoint}\`). Answers are compared as JSON with key order: \`data\` follows the selection set (graphql-js does this), and the top-level order of \`errors\` and \`data\` must match the recording${firstKey ? ` (here: ${Object.keys(firstKey).join(' before ')})` : ''}.`,
  ];
  if (keys.length)
    notes.push(`Recorded GraphQL errors have the keys ${keys.map((k) => `{ ${k} }`).join(' or ')}${ext.length ? `; extensions: ${ext.join(', ')}` : ''}. Write a \`formatError\` that returns exactly that shape (DGS / graphql-java: message, locations, path, extensions.classification or errorType); Apollo's own \`extensions.code\` and \`stacktrace\` must not leak. Syntax and validation messages are worded by the legacy GraphQL engine (graphql-java: "Validation error of type FieldUndefined: ..."): translate the graphql-js messages in one named place.`);
  if (all.some((c) => c.response?.status !== 200)) notes.push(`HTTP statuses recorded at the endpoint: ${statusesOf(all)}. Apollo answers invalid documents with 400; set the status in a plugin (\`willSendResponse\`) when the legacy answers 200.`);
  if (gets.length) notes.push(`GET with the query in the URL: recorded ${gets.length} time(s), answered ${statusesOf(gets)}; keep the same behaviour (Apollo serves GET queries unless a middleware in front answers like the legacy).`);
  if (batches.length) notes.push(`Batched array bodies: recorded ${batches.length} time(s), answered ${statusesOf(batches)}; ${batches.every((c) => c.response?.status >= 400) ? 'the legacy refuses them, so must the port (Apollo: allowBatchedHttpRequests stays false, and the refusal body must match)' : 'the legacy accepts them (Apollo: allowBatchedHttpRequests: true)'}.`);
  if (intro) notes.push(`Introspection: \`__schema\` was answered ${intro.response?.status} ${(intro.response?.body ?? '').includes('"__schema"') ? '(enabled: set introspection: true, NODE_ENV=production disables it in Apollo)' : '(refused: set introspection: false)'}.`);
  if (forRoute.some((c) => tryJSON(c.response?.body ?? '')?.data === null)) notes.push('Some recorded answers have `"data": null` (an error before execution or a non-null field that failed): keep null vs a missing `data` key.');
  if (route.method === 'SUBSCRIPTION') notes.push(...subscriptionNotes(route, forRoute, recorded));
  return notes;
}

// What a subscription needs besides its resolver: the transports clients use, and the requests that cause its events.
function subscriptionNotes(route, forRoute, recorded) {
  const notes = [
    `Publish/subscribe: return \`pubSub.asyncIterableIterator(topic)\` from \`@Subscription('${route.path}', { filter, resolve })\` (\`graphql-subscriptions\`; a Redis or other broker version when the legacy app shares events between instances) and publish in the service the mutation calls, so REST and GraphQL writes both notify. Events are compared in order per operation, and an event the legacy app did not send counts too: put the legacy filter (room, author, owner) in \`filter\`.`,
  ];
  const sockets = forRoute.filter((c) => c.type === 'ws');
  if (sockets.length) {
    const protocols = [...new Set(sockets.map((c) => Object.entries(c.headers ?? {}).find(([k]) => k.toLowerCase() === 'sec-websocket-protocol')?.[1] ?? '(none)'))];
    const init = sockets.some((c) => c.messages.some((m) => m.dir === 'out' && Object.keys(tryJSON(m.text)?.payload ?? {}).length && tryJSON(m.text)?.type === 'connection_init'));
    notes.push(`WebSocket at \`${[...new Set(sockets.map((c) => c.url.split('?')[0]))].join('`, `')}\`, subprotocol(s) ${protocols.map((p) => `\`${p}\``).join(', ')}. \`graphql-transport-ws\` is the \`graphql-ws\` package (\`subscriptions: { 'graphql-ws': { path } }\`); \`graphql-ws\` is the older protocol of \`subscriptions-transport-ws\` (start / data / stop).${init ? ' Clients send a payload with connection_init (a token?): read it in `onConnect` and refuse like the legacy does (message, close code).' : ''} Ping, pong and keep-alive messages are not compared.`);
  }
  if (forRoute.some((c) => c.response?.events)) notes.push('GraphQL over server-sent events (Accept: text/event-stream, events `next` and `complete`): the `graphql-sse` package serves it from the same schema.');
  const during = new Set();
  recorded.forEach((c, i) => {
    if (!c.overlap || !forRoute.includes(c)) return;
    for (const x of recorded.slice(i - c.overlap, i)) if (graphqlOf(x)?.op === 'mutation') graphqlOf(x).fields.forEach((f) => during.add(`MUTATION ${f}`));
    else if (!graphqlOf(x) && !['GET', 'HEAD', 'OPTIONS'].includes(x.method)) during.add(`${x.method} ${x.url.split('?')[0]}`);
  });
  if (during.size) notes.push(`Requests recorded while clients were subscribed (they cause the events): ${[...during].slice(0, 8).map((x) => `\`${x}\``).join(', ')}. Port them first, and move them to Nest together with the subscription: an event published in one app does not reach subscribers of the other.`);
  return notes;
}

// A successful GraphQL case for a field: its value came back and no error names it (GraphQL answers 200 with errors).
export function gqlSucceeded(c, field) {
  if (c.type === 'ws' || c.response?.events) return streamedAnswers(c, field).some((b) => answered(b, field));
  if (graphqlOf(c)?.invalid) return false;
  return answered(tryJSON(c.response?.body ?? ''), field);
}
function answered(b, field) {
  if (!b || !b.data || typeof b.data !== 'object') return false;
  const errs = Array.isArray(b.errors) ? b.errors : [];
  if (errs.some((e) => !Array.isArray(e.path) || e.path[0] === field)) return false;
  return Object.values(b.data).some((v) => v !== null);
}
