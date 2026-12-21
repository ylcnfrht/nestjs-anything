import fs from 'node:fs';
import path from 'node:path';
import { ALL_FRAMEWORKS, EXTS_OF, LANG_OF, frameworkLabel } from './stack.mjs';
import { ANALYZERS, definition, rustCallees } from './langs.mjs';
import { closeOf, join, lineAt, normalizePath } from './text.mjs';
import { graphqlRoutes } from './graphql.mjs';

// Paths in tasks and reports read the same on every system.
const rel = (root, file) => path.relative(root, file).split(path.sep).join('/');

export { closeOf };
const ALL_EXTS = Object.values(EXTS_OF).flat();
const SKIP = new Set([
  'node_modules', 'dist', 'build', '.git', 'coverage', '.nestjs-anything',
  'vendor', 'target', 'bin', 'obj', '__pycache__', '.venv', 'venv', '.gradle', '.idea', '.next', 'tmp', 'log',
]);

export function walk(dir, exts = ALL_EXTS, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (exts.includes(path.extname(e.name)) && !e.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

// ---------- JavaScript / TypeScript ----------
const JS_EXTS = EXTS_OF.js;
const Q = `['"\`]`;
const STR = `${Q}([^'"\`]+)${Q}`;
// `.get('/x'` on a name or at the end of a chain (Elysia: new Elysia().get(...).post(...))
const CALL_RE = new RegExp(`\\.\\s*(get|post|put|patch|delete|all)\\(\\s*${STR}`, 'g');
// app.use('/p', router) for Express, app.route('/p', sub) for Hono
const mountRe = (verb) => new RegExp(`\\b\\w+\\.${verb}\\(\\s*${STR}\\s*,\\s*(?:require\\(\\s*${STR}\\s*\\)|(\\w+))`, 'g');
const CROSS_FILE = { express: mountRe('use'), hono: mountRe('route') };
// new Router({ prefix: '/p' }) for Koa/Oak, new Elysia({ prefix: '/p' })
const IN_FILE_PREFIX_RE = new RegExp(`new\\s+(?:Router|Elysia)\\(\\s*\\{[^}]*?prefix:\\s*${STR}`);
const FASTIFY_REGISTER_RE = new RegExp(`\\.register\\(\\s*(?:require\\(\\s*${STR}\\s*\\)|(\\w+))\\s*,\\s*\\{[^}]*?prefix:\\s*${STR}`, 'g');
const FASTIFY_ROUTE_RE = /\.route\(\s*\{/g;
// if (req.method === 'GET' && url === '/x') and the reverse order
const NODE_RE = new RegExp(
  `[\\w.]*method\\s*===?\\s*${Q}(\\w+)${Q}\\s*&&\\s*[\\w.]*(?:url|pathname|path)\\s*===?\\s*${Q}(/[^'"\`]*)${Q}` +
    `|[\\w.]*(?:url|pathname|path)\\s*===?\\s*${Q}(/[^'"\`]*)${Q}\\s*&&\\s*[\\w.]*method\\s*===?\\s*${Q}(\\w+)${Q}`,
  'g',
);
// if (url.pathname === '/x') with no method check: any method
const NATIVE_PATH_RE = new RegExp(`\\bif\\s*\\(\\s*[\\w.]*(?:pathname|url|path)\\s*===?\\s*${Q}(/[^'"\`]*)${Q}\\s*\\)`, 'g');

function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const c of [base, ...JS_EXTS.map((x) => base + x), ...JS_EXTS.map((x) => path.join(base, 'index' + x))]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  const ts = base.replace(/\.js$/, '.ts'); // "./x.js" written in TS sources
  return fs.existsSync(ts) ? ts : null;
}

function importsOf(src) {
  const map = {}; // local name -> module spec
  for (const m of src.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*require\(\s*['"`]([^'"`]+)['"`]\s*\)/g)) map[m[1]] = m[2];
  for (const m of src.matchAll(/import\s+(\w+)(?:\s*,\s*\{[^}]*\})?\s+from\s+['"`]([^'"`]+)['"`]/g)) map[m[1]] = m[2];
  for (const m of src.matchAll(/import\s+\{([^}]+)\}\s+from\s+['"`]([^'"`]+)['"`]/g))
    for (const n of m[1].split(',')) {
      const local = n.trim().split(/\s+as\s+/).pop();
      if (local) map[local] = m[2];
    }
  return map;
}

// Route-prefix of each router/plugin file, from the file that mounts it.
// shortcut: literal prefixes only, one mount per file; fastify-autoload folder prefixes are not seen.
function mountPrefixes(framework, sources) {
  const prefixes = {};
  const re = framework === 'fastify' ? FASTIFY_REGISTER_RE : CROSS_FILE[framework];
  if (!re) return prefixes;
  for (const [file, src] of sources) {
    const imports = importsOf(src);
    for (const m of src.matchAll(re)) {
      const [prefix, spec] = framework === 'fastify' ? [m[3], m[1] ?? imports[m[2]]] : [m[1], m[2] ?? imports[m[3]]];
      const target = spec && resolveImport(file, spec);
      if (target) prefixes[target] = join(prefixes[file] ?? '', prefix);
    }
  }
  return prefixes;
}

function jsRoutesIn(framework, src) {
  const found = []; // { method, path, start, end }
  if (framework === 'native') {
    for (const m of src.matchAll(NODE_RE)) {
      const start = src.lastIndexOf('\n', m.index) + 1;
      found.push({ method: (m[1] ?? m[4]).toUpperCase(), path: m[2] ?? m[3], start, end: closeOf(src, m.index, '{', '}') });
    }
    for (const m of src.matchAll(NATIVE_PATH_RE)) {
      if (found.some((f) => m.index >= f.start && m.index < f.end)) continue;
      const start = src.lastIndexOf('\n', m.index) + 1;
      found.push({ method: 'ALL', path: m[1], start, end: closeOf(src, m.index + m[0].length, '{', '}') });
    }
    return found;
  }
  const prefix = src.match(IN_FILE_PREFIX_RE)?.[1] ?? ''; // shortcut: one prefixed router per file
  for (const m of src.matchAll(CALL_RE)) {
    if (m[2].startsWith('/')) found.push({ method: m[1].toUpperCase(), path: join(prefix, m[2]), start: m.index, end: closeOf(src, m.index, '(', ')') });
  }
  if (framework === 'fastify') {
    for (const m of src.matchAll(FASTIFY_ROUTE_RE)) {
      const end = closeOf(src, m.index, '(', ')');
      const body = src.slice(m.index, end);
      const url = body.match(new RegExp(`\\b(?:url|path):\\s*${STR}`))?.[1];
      const methods = body.match(/\bmethod:\s*(\[[^\]]*\]|['"`]\w+['"`])/)?.[1].match(/\w+/g) ?? [];
      for (const method of url ? methods : []) found.push({ method: method.toUpperCase(), path: url, start: m.index, end });
    }
  }
  return found;
}

function jsRoutes(framework, sources) {
  const prefixes = mountPrefixes(framework, sources);
  return sources.flatMap(([file, src]) => jsRoutesIn(framework, src).map((r) => ({ ...r, file, path: join(prefixes[file] ?? '', r.path) })));
}

// ---------- dispatch ----------
const IMPORT_RE = {
  java: /^import\s/gm, dotnet: /^using\s/gm, go: /^\s*(?:import\s+)?(?:\w+\s+)?"[\w./-]+"\s*$/gm, rust: /^use\s/gm,
  python: /^(?:from|import)\s/gm, php: /^use\s/gm, ruby: /^require/gm,
};
function depsOf(lang, src) {
  if (lang === 'js') return Object.values(importsOf(src)).filter((s) => s.startsWith('.')).length;
  return (src.match(IMPORT_RE[lang]) ?? []).length;
}

export function analyze(root, framework = 'express') {
  if (!ALL_FRAMEWORKS.includes(framework)) throw new Error(`unknown framework "${framework}" (use ${ALL_FRAMEWORKS.join(', ')})`);
  const lang = LANG_OF[framework];
  root = path.resolve(root);
  const sources = walk(root, EXTS_OF[lang]).map((f) => [f, fs.readFileSync(f, 'utf8')]);
  const text = Object.fromEntries(sources);
  const raw = lang === 'js' ? jsRoutes(framework, sources) : ANALYZERS[lang](framework)(sources);

  const seen = new Set();
  const routes = [];
  for (const r of raw) {
    const p = normalizePath(r.path);
    const key = `${r.method} ${p}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const src = text[r.file];
    let source = src.slice(r.start, r.end);
    const def = definition(lang, sources, r.handler);
    if (def && !source.includes(def.text)) source += `\n\n// handler: ${rel(root, def.file)}\n${def.text}`;
    if (lang === 'rust') for (const c of rustCallees(sources, source)) if (!source.includes(c.text)) source += `\n\n// called: ${rel(root, c.file)}\n${c.text}`;
    routes.push({
      method: r.method,
      path: p,
      file: rel(root, r.file),
      line: lineAt(src, r.start),
      localDeps: depsOf(lang, src),
      handlerLines: source.split('\n').length,
      source,
    });
  }
  // GraphQL: every root field is a route ("QUERY article"), located in the SDL and the resolver code.
  for (const g of graphqlRoutes(root, sources, walk(root, ['.graphqls', '.graphql', '.gql', '.properties', '.yml', '.yaml'])).routes) {
    const key = `${g.method} ${g.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const code = g.text ? g.text.slice(g.start, g.end) : '';
    const related = (g.related ?? []).filter((x) => x.code && x.code !== code).map((x) => `// field resolver ${x.field}: ${rel(root, x.file)}\n${x.code}`);
    const source = [code || `// no resolver found for ${g.method.toLowerCase()} ${g.path}`, ...related].join('\n\n');
    routes.push({
      method: g.method,
      path: g.path,
      endpoint: g.endpoint,
      graphql: true,
      file: g.file ? rel(root, g.file) : null,
      line: g.text ? lineAt(g.text, g.start) : g.line ?? null,
      localDeps: g.text ? depsOf(lang, g.text) : 0,
      handlerLines: (code || g.sdl || '').split('\n').length,
      source,
      sdl: g.sdl,
      resolver: !!code,
    });
  }
  // Fewest dependencies first, then smallest handler: the cheapest wins come first. Subscriptions last: their events
  // come from the mutations.
  routes.sort((a, b) => (a.method === 'SUBSCRIPTION') - (b.method === 'SUBSCRIPTION') || a.localDeps - b.localDeps || a.handlerLines - b.handlerLines || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  return routes;
}

export function printAnalysis(routes, framework, source, hits = {}) {
  const label = frameworkLabel(framework, source);
  if (!routes.length) {
    console.log(`No ${label} routes found. Wrong framework? Pass --source and --from.`);
    return;
  }
  console.log(`${routes.length} ${label} routes, suggested porting order:\n`);
  routes.forEach((r, i) => {
    const key = `${r.method} ${r.path}`;
    const where = r.graphql ? `${r.file ?? 'schema'}${r.line ? `:${r.line}` : ''}${r.resolver ? '' : ' (no resolver found)'}` : `${r.file}:${r.line}`;
    const h = hits[key] != null ? `  ${hits[key]} recorded` : '';
    console.log(`${String(i + 1).padStart(3)}. ${key.padEnd(40)} ${where}  deps=${r.localDeps} lines=${r.handlerLines}${h}`);
  });
}
