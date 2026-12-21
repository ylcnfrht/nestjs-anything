import path from 'node:path';
import { closeOf, join, pyBlockEnd, rubyBlockEnd } from './text.mjs';

// Each analyzer: (sources: [absFile, text][]) -> [{ method, path, file, start, end, handler? }]
// Paths keep the framework's syntax; analyze() normalizes them. Handlers are resolved by definition().
// shortcut: pattern-based, literal paths only; see README "Limits" for what each one misses.

const strs = (s) => [...s.matchAll(/"([^"]*)"/g)].map((m) => m[1]);

// ---------- Java / Kotlin: Spring Boot ----------
function spring(sources) {
  const out = [];
  for (const [file, src] of sources) {
    const cls = src.search(/\bclass\s+\w+/);
    if (cls < 0) continue;
    let prefix = '';
    for (const m of src.matchAll(/@(Get|Post|Put|Delete|Patch|Request)Mapping\b(?:\s*\(([^)]*)\))?/g)) {
      const args = m[2] ?? '';
      // method = RequestMethod.POST, or POST with a static import, or {GET, POST}
      const methodArg = args.match(/\bmethod\s*=\s*(\{[^}]*\}|[^,]*)/)?.[1] ?? '';
      let methods = m[1] === 'Request' ? [...methodArg.matchAll(/\b(?:RequestMethod\.)?(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/g)].map((x) => x[1]) : [m[1].toUpperCase()];
      if (!methods.length) methods = ['ALL'];
      const paths = strs(args.replace(/\b(method|produces|consumes|params|headers|name)\s*=\s*(\{[^}]*\}|\[[^\]]*\]|[^,]*)/g, ''));
      if (m.index < cls) {
        if (m[1] === 'Request') prefix = paths[0] ?? '';
        continue;
      }
      const end = closeOf(src, m.index + m[0].length, '{', '}');
      for (const p of paths.length ? paths : ['']) for (const method of methods) out.push({ method, path: join(prefix, p), file, start: m.index, end });
    }
  }
  return out;
}

// ---------- C#: ASP.NET Core (controllers + minimal APIs) ----------
// An MVC convention that roots every controller route under a prefix: options.Conventions.Add(new
// ApiRoutePrefixConvention(config["ApiPrefix"] ?? "api")) -> "api" (the literal default is what runs).
const conventionPrefix = (sources) => {
  for (const [, src] of sources) {
    const m = src.match(/Conventions\.Add\(\s*new\s+\w*(?:Route|Prefix)\w*Convention\(([^;]*?)\)\s*\)/);
    if (m) return strs(m[1]).pop() ?? '';
  }
  return '';
};
// An action ends at its block, or at the ";" of an expression body (=> mediator.Send(...);).
function actionEnd(src, from) {
  const sig = src.slice(from).match(/\b(?:public|private|protected|internal)\b[^(]*?\b\w+\s*\(/);
  if (!sig) return closeOf(src, from, '{', '}');
  const params = closeOf(src, from + sig.index + sig[0].length - 1, '(', ')');
  if (!/^\s*=>/.test(src.slice(params))) return closeOf(src, from, '{', '}');
  let depth = 0;
  for (let i = params; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"') i = src.indexOf('"', i + 1);
    else if ('({['.includes(ch)) depth++;
    else if (')}]'.includes(ch)) depth--;
    else if (ch === ';' && depth === 0) return i + 1;
  }
  return src.length;
}
function aspnet(sources) {
  const out = [];
  const global = conventionPrefix(sources);
  for (const [file, src] of sources) {
    const cm = src.match(/class\s+(\w+?)Controller\b/);
    if (cm) {
      const classRoute = [...src.slice(0, cm.index).matchAll(/\[Route\(\s*"([^"]*)"\s*\)\]/g)].pop()?.[1] ?? '';
      for (const m of src.matchAll(/\[Http(Get|Post|Put|Delete|Patch)(?:\(\s*"([^"]*)"[^)]*\))?\]/g)) {
        if (m.index < cm.index) continue;
        const p = m[2] ?? '';
        const action = src.slice(m.index).match(/\b(?:public|private|protected|internal)\b[^(]*?\b(\w+)\s*\(/)?.[1] ?? '';
        const full = (p.startsWith('/') || p.startsWith('~/') ? join(p.replace(/^~/, '')) : join(global, classRoute, p))
          .replace(/\[controller\]/gi, cm[1].toLowerCase())
          .replace(/\[action\]/gi, action.toLowerCase());
        const end = actionEnd(src, m.index + m[0].length);
        // MediatR / Mediator feature folders: mediator.Send(new Details.Query(...)) -> class Details next to the controller
        const body = src.slice(m.index, end);
        const sent = (body.match(/\.Send\(\s*new\s+(\w+)\.\w+\b/) ?? body.match(/\[FromBody\]\s*(\w+)\.\w+\s+\w+/))?.[1];
        out.push({ method: m[1].toUpperCase(), path: full, file, start: m.index, end, handler: sent ? { cls: sent, method: sent, dir: path.dirname(file) } : undefined });
      }
    }
    const groups = {};
    for (const g of src.matchAll(/(?:var\s+)?(\w+)\s*=\s*(\w+)\.MapGroup\(\s*"([^"]*)"\s*\)/g)) groups[g[1]] = join(groups[g[2]] ?? '', g[3]);
    for (const m of src.matchAll(/\b(\w+)\.Map(Get|Post|Put|Delete|Patch)\(\s*"([^"]*)"/g))
      out.push({ method: m[2].toUpperCase(), path: join(groups[m[1]] ?? '', m[3]), file, start: m.index, end: closeOf(src, m.index, '(', ')') });
  }
  return out;
}

// ---------- Go: net/http (1.22 patterns), Gin, Echo, chi, Fiber ----------
const lastIdent = (args) => {
  const last = args.split(',').pop().trim();
  if (/^func\b/.test(last)) return null;
  return last.match(/^([\w.]+)$/)?.[1].split('.').pop() ?? null;
};
function goRoutes(sources) {
  const out = [];
  const Q = '"`';
  for (const [file, src] of sources) {
    const groups = {};
    for (const g of src.matchAll(/(\w+)\s*:?=\s*(\w+)\.Group\(\s*"([^"]*)"/g)) groups[g[1]] = join(groups[g[2]] ?? '', g[3]);
    // chi/fiber: r.Route("/p", func(r chi.Router) { ... })
    const regions = [...src.matchAll(/\.Route\(\s*"([^"]*)"\s*,\s*func\b/g)].map((m) => ({ start: m.index + m[0].length, end: closeOf(src, m.index, '(', ')', Q), prefix: m[1] }));
    const pre = (i) => join(...regions.filter((r) => i > r.start && i < r.end).sort((a, b) => a.start - b.start).map((r) => r.prefix));
    for (const m of src.matchAll(/\b(\w+)\.(GET|POST|PUT|DELETE|PATCH|HEAD|Any|Get|Post|Put|Delete|Patch|Head|All)\(\s*"(\/[^"]*|)"\s*,/g)) {
      const end = closeOf(src, m.index, '(', ')', Q);
      const method = /^(any|all)$/i.test(m[2]) ? 'ALL' : m[2].toUpperCase();
      out.push({ method, path: join(pre(m.index), groups[m[1]] ?? '', m[3]), file, start: m.index, end, handler: lastIdent(src.slice(m.index + m[0].length, end - 1)) });
    }
    for (const m of src.matchAll(/\.(?:HandleFunc|Handle)\(\s*"(?:(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+)?(\/[^"]*)"\s*,/g)) {
      const end = closeOf(src, m.index, '(', ')', Q);
      out.push({ method: m[1] ?? 'ALL', path: join(pre(m.index), m[2]), file, start: m.index, end, handler: lastIdent(src.slice(m.index + m[0].length, end - 1)) });
    }
  }
  return out;
}

// ---------- Rust: Axum, Actix Web, Rocket ----------
function rustRoutes(sources) {
  const out = [];
  const mounts = {}; // rocket fn -> prefix
  const nests = []; // axum .nest("/p", module::router()) or .nest("/p", fn())
  for (const [, src] of sources) {
    for (const m of src.matchAll(/\.mount\(\s*"([^"]*)"\s*,\s*routes!\[([^\]]*)\]/g))
      for (const n of m[2].split(',')) if (n.trim()) mounts[n.trim().split('::').pop()] = m[1];
    for (const m of src.matchAll(/\.nest\(\s*"([^"]*)"\s*,\s*([\w:]+)\s*\(/g)) {
      const parts = m[2].split('::');
      nests.push(parts.length > 1 ? { mod: parts[parts.length - 2], prefix: m[1] } : { fn: parts[0], prefix: m[1] });
    }
  }
  for (const [file, src] of sources) {
    const base = path.basename(file, '.rs');
    const mod = base === 'mod' ? path.basename(path.dirname(file)) : base;
    const filePrefix = nests.find((n) => n.mod === mod)?.prefix ?? '';
    const fnRegions = nests
      .filter((n) => n.fn)
      .map((n) => {
        const m = src.match(new RegExp(`\\bfn\\s+${n.fn}\\b`));
        return m && { start: m.index, end: closeOf(src, m.index, '{', '}', '"'), prefix: n.prefix };
      })
      .filter(Boolean);
    const pre = (i) => join(filePrefix, ...fnRegions.filter((r) => i > r.start && i < r.end).map((r) => r.prefix));
    for (const m of src.matchAll(/#\[(get|post|put|delete|patch)\(\s*"([^"]*)"/g)) {
      const fn = src.slice(m.index).match(/\bfn\s+(\w+)/)?.[1];
      out.push({ method: m[1].toUpperCase(), path: join(pre(m.index), mounts[fn] ?? '', m[2]), file, start: m.index, end: closeOf(src, m.index + m[0].length, '{', '}', '"') });
    }
    for (const m of src.matchAll(/\.route\(\s*"([^"]*)"\s*,/g)) {
      const end = closeOf(src, m.index, '(', ')', '"');
      const args = src.slice(m.index + m[0].length, end - 1);
      const p = join(pre(m.index), m[1]);
      for (const h of args.matchAll(/(?<![\w:])(get|post|put|delete|patch|any)\s*\(\s*([\w:]+)\s*\)/g))
        out.push({ method: h[1] === 'any' ? 'ALL' : h[1].toUpperCase(), path: p, file, start: m.index, end, handler: h[2].split('::').pop() });
      for (const h of args.matchAll(/web::(get|post|put|delete|patch)\(\)\s*\.to\(\s*([\w:]+)\s*\)/g))
        out.push({ method: h[1].toUpperCase(), path: p, file, start: m.index, end, handler: h[2].split('::').pop() });
    }
  }
  return out;
}

// ---------- Python: FastAPI, Flask, Django (+ DRF routers) ----------
function pyImports(src) {
  const map = {}; // local name -> module candidates
  for (const m of src.matchAll(/^\s*from\s+([.\w]+)\s+import\s+\(?([^)\n]+)\)?/gm))
    for (const n of m[2].split(',')) {
      const [name, alias] = n.trim().split(/\s+as\s+/);
      if (name) map[alias ?? name] = [`${m[1]}${m[1].endsWith('.') ? '' : '.'}${name}`, m[1]];
    }
  for (const m of src.matchAll(/^\s*import\s+([\w.]+)(?:\s+as\s+(\w+))?/gm)) map[m[2] ?? m[1].split('.').pop()] = [m[1]];
  return map;
}
function pyModuleFile(sources, fromFile, mod) {
  let rel;
  if (mod.startsWith('.')) {
    const dots = mod.match(/^\.+/)[0].length;
    let dir = path.dirname(fromFile);
    for (let i = 1; i < dots; i++) dir = path.dirname(dir);
    rel = path.join(dir, ...mod.slice(dots).split('.').filter(Boolean));
    return sources.find(([f]) => f === `${rel}.py` || f === path.join(rel, '__init__.py'))?.[0];
  }
  rel = mod.split('.').join(path.sep);
  return sources.find(([f]) => f.endsWith(`${path.sep}${rel}.py`) || f.endsWith(`${path.sep}${rel}${path.sep}__init__.py`))?.[0];
}
const kwarg = (args, name) => args.match(new RegExp(`\\b${name}\\s*=\\s*r?["']([^"']*)["']`))?.[1];

// prefix=settings.api_prefix: the default of a settings field `api_prefix: str = "/api"` somewhere in the app.
function pyNamedPrefix(sources, args) {
  const name = args.match(/\b(?:url_)?prefix\s*=\s*[\w.]*?(\w+)\s*[,)]/)?.[1];
  if (!name) return undefined;
  const re = new RegExp(`^\\s*${name}\\s*(?::\\s*[\\w\\[\\]]+)?\\s*=\\s*["']([^"']*)["']`, 'm');
  for (const [, src] of sources) { const m = src.match(re); if (m) return m[1]; }
  return undefined;
}
// Routes declared in the test suite (tests/test_errors.py adding a /wrong_path route to the app) are not the API.
const PY_TEST_FILE = /(^|[\\/])(tests?)[\\/]|(^|[\\/])(test_[^\\/]*|[^\\/]*_test|conftest)\.py$/;

function pyWeb(allSources, framework) {
  // tested relative to the sources' common folder, so an app that itself lives under a tests/ folder keeps its routes
  let base = path.dirname(allSources[0]?.[0] ?? '');
  while (!allSources.every(([f]) => f.startsWith(base + path.sep)) && base !== path.dirname(base)) base = path.dirname(base);
  const sources = allSources.filter(([file]) => !PY_TEST_FILE.test(path.relative(base, file)));
  const out = [];
  const cross = {}; // file -> prefix from include_router / register_blueprint
  for (let pass = 0; pass < 3; pass++)
    for (const [file, src] of sources) {
      const imports = pyImports(src);
      for (const m of src.matchAll(/\.(?:include_router|register_blueprint)\(\s*([\w.]+)/g)) {
        const args = src.slice(m.index, closeOf(src, m.index, '(', ')'));
        const prefix = kwarg(args, 'prefix') ?? kwarg(args, 'url_prefix') ?? pyNamedPrefix(sources, args) ?? '';
        const [head] = m[1].split('.');
        const target = (imports[head] ?? []).map((mod) => pyModuleFile(sources, file, mod)).find(Boolean);
        if (target && target !== file) cross[target] = join(cross[file] ?? '', prefix);
      }
    }
  for (const [file, src] of sources) {
    const routers = {}; // var -> own prefix
    for (const m of src.matchAll(/\b(\w+)\s*=\s*(APIRouter|Blueprint)\(/g)) {
      const args = src.slice(m.index, closeOf(src, m.index, '(', ')'));
      routers[m[1]] = kwarg(args, 'prefix') ?? kwarg(args, 'url_prefix') ?? '';
    }
    for (const m of src.matchAll(/@(\w+)\.(get|post|put|delete|patch|route|api_route)\(\s*(?:path\s*=\s*|rule\s*=\s*)?["']([^"']*)["']/g)) {
      const args = src.slice(m.index, closeOf(src, m.index, '(', ')'));
      const methods = /route/.test(m[2]) ? (args.match(/methods\s*=\s*\[([^\]]*)\]/)?.[1].match(/\w+/g) ?? ['GET']) : [m[2]];
      // Flask: register_blueprint(url_prefix=) replaces the blueprint's own; FastAPI: prefixes add up.
      const own = routers[m[1]] ?? '';
      const prefix = framework === 'flask' && cross[file] ? cross[file] : join(cross[file] ?? '', own);
      for (const method of methods) out.push({ method: method.toUpperCase(), path: join(prefix, m[3]), file, start: m.index, end: pyBlockEnd(src, m.index) });
    }
  }
  return out;
}

function django(sources) {
  const out = [];
  const urls = sources.filter(([, src]) => /\burlpatterns\b/.test(src));
  const prefixOf = {};
  const PATH_RE = /\b(?:path)\(\s*r?["']([^"']*)["']\s*,\s*(include\(\s*(?:["']([^"']+)["']|([\w.]+))[^)]*\)|[\w.]+(?:\.as_view\(\s*\))?)/g;
  for (let pass = 0; pass < 3; pass++)
    for (const [file, src] of urls)
      for (const m of src.matchAll(PATH_RE)) if (m[3]) {
        const target = pyModuleFile(sources, file, m[3]);
        if (target) prefixOf[target] = join(prefixOf[file] ?? '', m[1]);
      }
  for (const [file, src] of urls) {
    const own = prefixOf[file] ?? '';
    let routerPrefix = '';
    for (const m of src.matchAll(PATH_RE)) {
      if (m[4]?.endsWith('.urls')) routerPrefix = m[1]; // path("api/", include(router.urls))
      if (m[2].startsWith('include')) continue;
      const handler = m[2].replace(/\.as_view(\(\s*\))?$/, '').split('.').pop();
      out.push({ method: 'ALL', path: join(own, m[1]), file, start: m.index, end: closeOf(src, m.index, '(', ')'), handler });
    }
    for (const m of src.matchAll(/\.register\(\s*r?["']([^"']+)["']\s*,\s*([\w.]+)/g)) {
      const base = join(own, routerPrefix, m[1]);
      const end = closeOf(src, m.index, '(', ')');
      const handler = m[2].split('.').pop();
      out.push({ method: 'ALL', path: base, file, start: m.index, end, handler });
      out.push({ method: 'ALL', path: join(base, ':pk'), file, start: m.index, end, handler });
    }
  }
  return out;
}

// ---------- PHP: Laravel ----------
const singular = (w) => w.replace(/ies$/, 'y').replace(/s$/, '');
function laravel(sources) {
  const out = [];
  for (const [file, src] of sources) {
    if (!src.includes('Route::')) continue;
    const base = /routes[/\\]api\.php$/.test(file) ? '/api' : ''; // Laravel prefixes routes/api.php with /api
    const regions = [];
    for (const m of src.matchAll(/Route::prefix\(\s*['"]([^'"]*)['"]\s*\)[^;]*?->group\(/g))
      regions.push({ start: m.index, end: closeOf(src, m.index + m[0].length - 1, '(', ')'), prefix: m[1] });
    for (const m of src.matchAll(/Route::group\(\s*\[[^\]]*['"]prefix['"]\s*=>\s*['"]([^'"]*)['"][^\]]*\]\s*,/g))
      regions.push({ start: m.index, end: closeOf(src, m.index, '(', ')'), prefix: m[1] });
    const pre = (i) => join(base, ...regions.filter((r) => i > r.start && i < r.end).sort((a, b) => a.start - b.start).map((r) => r.prefix));
    const handlerOf = (args) => {
      const a = args.match(/\[\s*\\?([\w\\]+)::class\s*,\s*['"](\w+)['"]\s*\]/) ?? args.match(/['"]([\w\\]+)@(\w+)['"]/);
      return a ? { cls: a[1].split('\\').pop(), method: a[2] } : null;
    };
    for (const m of src.matchAll(/Route::(get|post|put|patch|delete|any|options)\(\s*['"]([^'"]*)['"]\s*,/g)) {
      const end = closeOf(src, m.index, '(', ')');
      out.push({ method: m[1] === 'any' ? 'ALL' : m[1].toUpperCase(), path: join(pre(m.index), m[2]), file, start: m.index, end, handler: handlerOf(src.slice(m.index, end)) });
    }
    for (const m of src.matchAll(/Route::match\(\s*\[([^\]]*)\]\s*,\s*['"]([^'"]*)['"]/g)) {
      const end = closeOf(src, m.index, '(', ')');
      for (const method of m[1].match(/\w+/g) ?? []) out.push({ method: method.toUpperCase(), path: join(pre(m.index), m[2]), file, start: m.index, end, handler: handlerOf(src.slice(m.index, end)) });
    }
    for (const m of src.matchAll(/Route::(apiResource|resource)\(\s*['"]([^'"]+)['"]\s*,\s*\\?([\w\\]+)::class/g)) {
      const stmtEnd = src.indexOf(';', m.index);
      const chain = src.slice(m.index, stmtEnd);
      const only = chain.match(/->only\(\s*\[([^\]]*)\]/)?.[1].match(/\w+/g);
      const except = chain.match(/->except\(\s*\[([^\]]*)\]/)?.[1].match(/\w+/g) ?? [];
      const name = m[2];
      const param = `{${singular(name.split('/').pop())}}`;
      const actions = [
        ['index', 'GET', ''], ['store', 'POST', ''], ['show', 'GET', param], ['update', 'PUT', param], ['update', 'PATCH', param], ['destroy', 'DELETE', param],
        ...(m[1] === 'resource' ? [['create', 'GET', 'create'], ['edit', 'GET', `${param}/edit`]] : []),
      ];
      const cls = m[3].split('\\').pop();
      for (const [action, method, tail] of actions)
        if ((!only || only.includes(action)) && !except.includes(action))
          out.push({ method, path: join(pre(m.index), name, tail), file, start: m.index, end: stmtEnd + 1, handler: { cls, method: action } });
    }
  }
  return out;
}

// ---------- Ruby: Rails routes.rb, Sinatra ----------
const RAILS_ACTIONS = [
  ['index', 'GET', ''], ['create', 'POST', ''], ['new', 'GET', 'new'], ['show', 'GET', ':id'],
  ['edit', 'GET', ':id/edit'], ['update', 'PATCH', ':id'], ['update', 'PUT', ':id'], ['destroy', 'DELETE', ':id'],
];
const symList = (opts, key) => opts.match(new RegExp(`${key}:\\s*\\[([^\\]]*)\\]`))?.[1].match(/\w+/g) ?? opts.match(new RegExp(`${key}:\\s*:(\\w+)`))?.slice(1);

function rails(sources) {
  const out = [];
  for (const [file, src] of sources.filter(([f]) => /config[/\\]routes\.rb$/.test(f))) {
    const stack = []; // { indent, prefix, module?, member?, collection?, controller? }
    let pos = 0;
    for (const line of src.split('\n')) {
      const start = pos;
      pos += line.length + 1;
      const indent = line.match(/^\s*/)[0].length;
      const t = line.trim();
      if (/^end\b/.test(t)) {
        if (stack.length && stack.at(-1).indent === indent) stack.pop();
        continue;
      }
      const cur = stack.reduce((acc, f) => (f.abs ? f.abs : join(acc, f.prefix)), '/');
      const mods = stack.map((f) => f.module).filter(Boolean);
      const top = stack.at(-1);
      const opensBlock = /\bdo(\s*\|[^|]*\|)?\s*$/.test(t);
      let m;
      if ((m = t.match(/^(namespace|scope)\s+(?::(\w+)|['"]([^'"]+)['"])/))) {
        stack.push({ indent, prefix: m[2] ?? m[3], module: m[1] === 'namespace' ? m[2] : undefined });
      } else if ((m = t.match(/^(member|collection)\s+do\b/)) && top?.member) {
        stack.push({ indent, abs: m[1] === 'member' ? top.member : top.collection, controller: top.controller });
      } else if ((m = t.match(/^(resources?)\s+:(\w+)(.*)$/))) {
        const name = m[2];
        const plural = m[1] === 'resources';
        const opts = m[3];
        const only = symList(opts, 'only');
        const except = symList(opts, 'except') ?? [];
        for (const [action, method, tail] of RAILS_ACTIONS) {
          if (!plural && action === 'index') continue;
          if ((only && !only.includes(action)) || except.includes(action)) continue;
          const t2 = plural ? tail : tail.replace(/^:id\/?/, '');
          out.push({ method, path: join(cur, name, t2), file, start, end: start + line.length, handler: { controller: plural ? name : `${name}s`, action, mods } });
        }
        if (opensBlock)
          stack.push({ indent, prefix: plural ? `${name}/:${singular(name)}_id` : name, member: join(cur, name, plural ? ':id' : ''), collection: join(cur, name), controller: name });
      } else if ((m = t.match(/^(get|post|put|patch|delete|match)\s+(?:['"]([^'"]+)['"]|:(\w+))(.*)$/))) {
        const opts = m[4];
        const to = opts.match(/(?:to:|=>)\s*['"](\w+(?:\/\w+)*)#(\w+)['"]/);
        const p = m[2] ?? m[3];
        const controller = to?.[1] ?? top?.controller;
        const action = to?.[2] ?? m[3] ?? p.split('/').pop();
        const methods = m[1] === 'match' ? (symList(opts, 'via') ?? ['all']) : [m[1]];
        for (const method of methods)
          out.push({ method: method === 'all' ? 'ALL' : method.toUpperCase(), path: join(cur, p), file, start, end: start + line.length, handler: controller ? { controller, action, mods } : null });
      } else if ((m = t.match(/^root\s+(?:to:\s*)?['"](\w+)#(\w+)['"]/))) {
        out.push({ method: 'GET', path: join(cur), file, start, end: start + line.length, handler: { controller: m[1], action: m[2], mods } });
      } else if (opensBlock) stack.push({ indent, prefix: '' }); // unknown block: keep `end` balanced
    }
  }
  return out;
}

function sinatra(sources) {
  const out = [];
  for (const [file, src] of sources)
    for (const m of src.matchAll(/^[ \t]*(get|post|put|patch|delete)\s+['"]([^'"]+)['"][^\n]*\bdo\b/gm))
      out.push({ method: m[1].toUpperCase(), path: m[2], file, start: m.index, end: rubyBlockEnd(src, m.index) });
  return out;
}

export const ANALYZERS = {
  java: () => spring,
  dotnet: () => aspnet,
  go: () => goRoutes,
  rust: () => rustRoutes,
  python: (fw) => (fw === 'django' ? django : (s) => pyWeb(s, fw)),
  php: () => laravel,
  ruby: (fw) => (fw === 'sinatra' ? sinatra : rails),
};

// Source of the function a route points to (Go/Rust/Python/PHP/Ruby handlers live elsewhere).
const DEF = {
  go: (n) => new RegExp(`^func\\s+(?:\\([^)]*\\)\\s*)?${n}\\s*\\(`, 'm'),
  rust: (n) => new RegExp(`(?:pub(?:\\([^)]*\\))?\\s+)?(?:async\\s+)?\\bfn\\s+${n}\\b`),
  python: (n) => new RegExp(`^[ \\t]*(?:async\\s+)?def\\s+${n}\\s*\\(|^[ \\t]*class\\s+${n}\\b`, 'm'),
  php: (n) => new RegExp(`function\\s+${n}\\s*\\(`),
  ruby: (n) => new RegExp(`^[ \\t]*def\\s+${n}\\b`, 'm'),
  dotnet: (n) => new RegExp(`\\b(?:class|record)\\s+${n}\\b`),
};
function bodyAt(lang, src, start) {
  if (lang === 'python') return src.slice(start, pyBlockEnd(src, start));
  if (lang === 'ruby') return src.slice(start, rubyBlockEnd(src, start));
  return src.slice(start, closeOf(src, start, '{', '}', lang === 'rust' ? '"' : `"'\``));
}

export function definition(lang, sources, handler) {
  if (!handler) return null;
  let candidates = sources;
  let name = handler;
  if (typeof handler === 'object' && handler.cls) {
    candidates = sources.filter(([f, src]) => (!handler.dir || path.dirname(f) === handler.dir) && new RegExp(`\\bclass\\s+${handler.cls}\\b`).test(src));
    name = handler.method;
  } else if (typeof handler === 'object' && handler.controller) {
    const rel = [...handler.mods, `${handler.controller}_controller.rb`].join('/');
    candidates = sources.filter(([f]) => f.split(path.sep).join('/').endsWith(`controllers/${rel}`));
    name = handler.action;
  }
  const re = DEF[lang]?.(name);
  if (!re) return null;
  for (const [file, src] of candidates) {
    const m = src.match(re);
    if (m) return { file, text: bodyAt(lang, src, m.index + (m[0].match(/^\s*/)[0].length || 0)) };
  }
  return null;
}

// Rust handlers call into the app's own modules by path (`database::articles::find(conn, ..)`): the logic that
// decides the answer (filters, counts, constraint panics) lives there, so the task gets those functions too.
// Only paths that resolve to a source file of the app (`a::b::f` -> a/b.rs or a/b/mod.rs); crates are skipped.
export function rustCallees(sources, text) {
  const out = [];
  const seen = new Set();
  for (const m of text.matchAll(/(?<![\w:])((?:[a-z_]\w*::)+)([a-z_]\w*)\s*\(/g)) {
    const mods = m[1].split('::').filter((p) => p && !['crate', 'self', 'super'].includes(p));
    if (!mods.length || seen.has(m[0])) continue;
    seen.add(m[0]);
    const rel = mods.join(path.sep);
    const hit = sources.find(([f]) => f.endsWith(`${path.sep}${rel}.rs`) || f.endsWith(`${path.sep}${rel}${path.sep}mod.rs`));
    const def = hit && hit[1].match(DEF.rust(m[2]));
    if (def) out.push({ file: hit[0], text: bodyAt('rust', hit[1], def.index + (def[0].match(/^\s*/)[0].length || 0)) });
  }
  return out;
}
