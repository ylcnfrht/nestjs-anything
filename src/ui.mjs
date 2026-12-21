import { KINDS, KIND_LABEL, kindOf as fileKind } from './kinds.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { STATE_DIR, caseMatches, readJsonl, readPorted } from './lib.mjs';
import { graphqlOf } from './graphql.mjs';
import { analyze } from './analyze.mjs';
import { EXTS_OF, LANG_OF } from './stack.mjs';
import { readLock } from './integrity.mjs';
import { AUDIT, EVENTS, appendAudit, confidence, fingerprints, gateSummary, readWaivers } from './confidence.mjs';
import { gate } from './gate.mjs';
import { PAGE } from './ui-page.mjs';
import { stackMap } from './stackmap.mjs';
// The stack rows read manifests of both apps: cached for a few seconds, the dashboard refreshes often.
let stackCache = { key: '', at: 0, rows: [] };
const stackOf = (a) => {
  const key = JSON.stringify([a.cfg, a.legacyDir, a.nestDir]);
  if (stackCache.key !== key || Date.now() - stackCache.at > 5000) stackCache = { key, at: Date.now(), rows: stackMap(a) };
  return stackCache.rows;
};

const readLines = (f) => {
  try {
    return fs.existsSync(f) ? readJsonl(f) : [];
  } catch {
    return [];
  }
};
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const kindOf = (c) => (graphqlOf(c) ? 'graphql' : c.type === 'ws' ? 'ws' : c.type === 'socketio' ? 'socketio' : c.response?.events ? 'sse' : 'http');

// One file of either app for the code viewer. Only files the tree would list: inside the app folder, not in a
// skipped folder, not a dot-env file, not over 1 MB, not binary. Anything else is refused.
export function readProjectFile(root, rel) {
  if (!root || typeof rel !== 'string' || !rel) return { error: 'no such file' };
  const base = path.resolve(root);
  const abs = path.resolve(base, rel);
  if (!abs.startsWith(base + path.sep)) return { error: 'outside the project folder' };
  const parts = path.relative(base, abs).split(path.sep);
  if (parts.some((p) => TREE_SKIP.has(p) || p.startsWith('.env')) || /\.jsonl/.test(abs)) return { error: 'not shown' };
  let st;
  try {
    st = fs.lstatSync(abs);
  } catch {
    return { error: 'no such file' };
  }
  if (!st.isFile()) return { error: 'not a file' }; // symlinks too: they could point anywhere
  if (st.size > MAX_BYTES) return { error: 'larger than 1 MB' };
  const buf = fs.readFileSync(abs);
  if (buf.includes(0)) return { error: 'binary file' };
  return { path: parts.join('/'), content: buf.toString('utf8'), mtime: st.mtimeMs, size: st.size };
}

// ---------- Project tree: the files of both apps, for the Project panel ----------
const TREE_SKIP = new Set(['node_modules', 'dist', 'target', 'build', 'bin', 'obj', '.git', '.nestjs-anything', '.venv', 'venv', '__pycache__', 'vendor', 'coverage', '.gradle', '.idea', '.next']);
const NEST_EXTS = new Set(['.ts', '.js', '.mjs', '.cjs', '.json', '.md', '.yml', '.yaml', '.html', '.css', '.prisma', '.sql', '.graphql', '.gql', '.txt']);
const TREE_CAP = 500;
const MAX_BYTES = 1024 * 1024;
const lineCache = new Map(); // abs path -> { mtimeMs, size, lines, kind }
const lineCount = (f, st) => {
  const hit = lineCache.get(f);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit;
  let lines = 0;
  let head = '';
  try {
    const t = fs.readFileSync(f, 'utf8');
    lines = t ? t.split('\n').length - (t.endsWith('\n') ? 1 : 0) : 0;
    head = t.slice(0, 4096);
  } catch {}
  const entry = { mtimeMs: st.mtimeMs, size: st.size, lines, head };
  lineCache.set(f, entry);
  return entry;
};
// Files under dir with one of exts, capped, skipping build output, dot-env files and anything over 1 MB.
export function listFiles(dir, exts, cap = TREE_CAP) {
  const out = [];
  const go = (d) => {
    let ents = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const e of ents) {
      if (out.length >= cap) return;
      if (TREE_SKIP.has(e.name) || e.name.startsWith('.env') || e.name === 'package-lock.json' || e.name.includes('.jsonl')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) go(p);
      else if (e.isFile() && exts.has(path.extname(e.name)) && !e.name.endsWith('.d.ts')) {
        let st;
        try {
          st = fs.statSync(p);
        } catch {
          continue;
        }
        if (st.size > MAX_BYTES) continue;
        const rel = path.relative(dir, p).split(path.sep).join('/');
        const { lines, head } = lineCount(p, st);
        out.push({ abs: p, path: rel, size: st.size, mtime: st.mtimeMs, birth: st.birthtimeMs || st.ctimeMs, lines, kind: fileKind(rel, head) });
      }
    }
  };
  if (dir && fs.existsSync(dir)) go(dir);
  return out;
}
// The resource a file is about: UserController.java, users.controller.ts, UsersController.cs -> "user";
// users/views.py -> "user" (generic names fall back to the folder).
const GENERIC = new Set(['controller', 'controllers', 'service', 'services', 'module', 'dto', 'dtos', 'entity', 'entities', 'repository', 'repo', 'impl', 'handler', 'handlers', 'view', 'views', 'route', 'routes', 'router', 'api', 'resource', 'resources', 'model', 'models', 'spec', 'test', 'tests', 'index', 'main', 'rest', 'endpoint', 'endpoints', 'serializer', 'serializers', 'schema', 'schemas', 'urls', 'mod', 'lib', 'src', 'http', 'web', 'request', 'response', 'data', 'mapper', 'type', 'types', 'interface', 'i']);
const sing = (w) => (w.length > 3 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 2 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const words = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(sing).filter((w) => !GENERIC.has(w));
export function resourceOf(rel) {
  const parts = rel.split('/');
  const own = words(parts.at(-1).replace(/\.[^.]+$/, ''));
  if (own.length) return own.join(' ');
  for (let i = parts.length - 2; i >= 0; i--) {
    const w = words(parts[i]);
    if (w.length) return w.join(' ');
  }
  return null;
}
function fileStatus(rs) {
  if (!rs.length) return 'neutral';
  const n = (st) => rs.filter((r) => r.status === st).length;
  if (n('ported') === rs.length) return 'ported';
  if (n('failing')) return 'failing';
  if (n('ported') || n('passing')) return 'partial';
  if (n('recorded')) return 'recorded';
  return 'untouched';
}
const portedCache = new Map(); // abs -> { mtimeMs, from }
function portedFrom(abs) {
  let st;
  try {
    st = fs.statSync(abs);
  } catch {
    return [];
  }
  const hit = portedCache.get(abs);
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.from;
  let from = [];
  try {
    const head = fs.readFileSync(abs, 'utf8').slice(0, 2000).split('\n').slice(0, 8).join('\n');
    const m = head.match(/ported from:\s*([^\n*]+)/i);
    if (m) from = m[1].split(',').map((x) => x.trim().replace(/[`'"]/g, '').replace(/\\/g, '/')).filter(Boolean);
  } catch {}
  portedCache.set(abs, { mtimeMs: st.mtimeMs, from });
  return from;
}
function projectTree({ nestDir, legacyDir, lang, routes, startedAt }) {
  const fresh = startedAt ?? Date.now() - 10 * 60 * 1000;
  const nestFiles = nestDir ? listFiles(nestDir, NEST_EXTS) : [];
  const legacyFiles = legacyDir ? listFiles(legacyDir, new Set(lang ? EXTS_OF[lang] : Object.values(EXTS_OF).flat())) : [];
  // The Nest app may sit inside the legacy folder or the other way round: do not list a file on both sides.
  const nestAbs = new Set(nestFiles.map((f) => f.abs));
  const nest = nestFiles.map((f) => ({ path: f.path, lines: f.lines, size: f.size, mtime: f.mtime, isNew: f.birth >= fresh, kind: f.kind }));
  const legacy = legacyFiles
    .filter((f) => !nestAbs.has(f.abs))
    .map((f) => {
      const rs = routes.filter((r) => r.file && r.file.split(path.sep).join('/') === f.path).map((r) => ({ method: r.method, path: r.path, status: r.status }));
      return { path: f.path, lines: f.lines, size: f.size, mtime: f.mtime, routes: rs, status: fileStatus(rs), kind: f.kind };
    });
  const byRes = new Map();
  for (const f of nest) {
    const k = resourceOf(f.path);
    if (k) byRes.set(k, [...(byRes.get(k) ?? []), f.path]);
  }
  const links = [];
  const isTest = (p) => /(^|[/._-])(tests?|specs?|__tests__)([/._-]|$)/i.test(p) || /(Tests?|Spec)\.[a-z]+$/.test(p);
  // A Nest file that says where it came from ("// ported from: a/B.java, c/D.java" in its first lines) is linked
  // exactly to those files; the others fall back to matching resource names.
  const declared = new Set();
  for (const f of nestFiles) {
    const from = portedFrom(f.abs);
    if (!from.length) continue;
    declared.add(f.path);
    for (const want of from) {
      const hit = legacy.find((l) => l.path === want || l.path.endsWith('/' + want));
      if (hit) links.push({ legacy: hit.path, nest: f.path, declared: true });
    }
  }
  for (const f of legacy) if (!isTest(f.path)) for (const n of byRes.get(resourceOf(f.path)) ?? []) if (!isTest(n) && !declared.has(n)) links.push({ legacy: f.path, nest: n });
  return { nestDir: nestDir ?? null, legacyDir: legacyDir ?? null, nest, legacy, links: links.slice(0, 2000), kinds: KINDS.map((id) => ({ id, label: KIND_LABEL[id] })), truncated: { nest: nestFiles.length >= TREE_CAP, legacy: legacyFiles.length >= TREE_CAP } };
}

// One snapshot of everything the UI shows, built from the files the other commands write.
export function snapshot({ recording, nest, framework, cwd = '.', activity = [], watch = [], startedAt }) {
  const cfg = readJson(path.join(cwd, STATE_DIR, 'config.json')) ?? {};
  framework ??= cfg.framework;
  nest ??= cfg.nest;
  const cases = recording && fs.existsSync(recording) ? readLines(recording).map((c, i) => ({ ...c, line: i + 1 })) : [];
  const lock = recording ? readLock(recording) : null;
  const audit = readLines(path.join(cwd, AUDIT)).filter((a) => !recording || a.recordingPath === path.resolve(recording));
  const fp = recording ? fingerprints({ recording, nest }) : {};
  const current = (a) => a && a.fingerprints?.recording === fp.recording && (!fp.nest || a.fingerprints?.nest === fp.nest);
  const lastGate = audit.filter((a) => a.cmd === 'gate' && !a.route).at(-1) ?? null;
  const ported = readPorted(cwd);
  const waivers = readWaivers(cwd);

  // Routes: what the legacy source declares, plus WebSocket/socket.io endpoints seen in the recording.
  // The legacy app: from the recording's lock, the config, or the first --watch folder.
  const legacyDir = lock?.legacy ?? (cfg.legacy && path.resolve(cwd, cfg.legacy)) ?? (watch[0] && path.resolve(cwd, watch[0])) ?? null;
  let routes = [];
  try {
    routes = framework && legacyDir && fs.existsSync(legacyDir) ? analyze(legacyDir, framework).map((r) => ({ method: r.method, path: r.path, file: r.file, line: r.line })) : [];
  } catch {}
  // A GraphQL socket counts for its subscriptions instead.
  for (const c of cases.filter((c) => (c.type === 'ws' && !(graphqlOf(c) && routes.some((r) => r.method === 'SUBSCRIPTION'))) || c.type === 'socketio')) {
    const p = c.url.split('?')[0];
    if (!routes.some((r) => r.method === 'WS' && r.path === p)) routes.push({ method: 'WS', path: p, file: null, line: null });
  }
  const failures = lastGate?.failures ?? [];
  // A failure as a case, so the same matching decides which route it belongs to.
  const asCase = (f) => ({ method: f.method, url: f.url, type: f.method === 'WS' ? 'ws' : f.method === 'SOCKET.IO' ? 'socketio' : undefined, ...(f.graphql ? { graphql: f.graphql } : {}) });
  const routeRows = routes.map((r) => {
    const key = `${r.method} ${r.path}`;
    const hits = cases.filter((c) => caseMatches(r, c));
    let status = hits.length ? 'recorded' : 'no-case';
    if (!hits.length && waivers.some((w) => w.route === key)) status = 'waived';
    if (hits.length && lastGate) status = failures.some((f) => caseMatches(r, asCase(f))) ? 'failing' : 'passing';
    // A later gate of just this route (gate --route) says more than the last full one.
    const own = audit.filter((a) => a.cmd === 'gate' && a.route === key).at(-1);
    if (own && (!lastGate || own.at > lastGate.at)) status = own.ok ? 'passing' : 'failing';
    if (status !== 'failing' && ported.some((p) => p.method === r.method && p.path === r.path && !p.disabled)) status = 'ported';
    // Why: the gate result the status comes from and this route's failures in it.
    const source = own && (!lastGate || own.at > lastGate.at) ? own : lastGate;
    const why = source
      ? { from: source === own ? `gate --route "${key}"` : 'full gate', at: source.at, passed: source.passed, total: source.total, failures: (source.failures ?? []).filter((f) => source === own || caseMatches(r, asCase(f))).slice(0, 12) }
      : null;
    return { ...r, key, cases: hits.length, kinds: [...new Set(hits.map(kindOf))], status, why };
  });

  const counts = { http: 0, ws: 0, socketio: 0, sse: 0, graphql: 0, trap: 0 };
  for (const c of cases) {
    counts[kindOf(c)]++;
    if (c.source === 'trap') counts.trap++;
  }
  const feed = cases.slice(-60).reverse().map((c) => ({
    line: c.line,
    kind: kindOf(c),
    method: graphqlOf(c) ? 'GQL' : c.type === 'ws' ? 'WS' : c.type === 'socketio' ? 'SIO' : c.method,
    // GraphQL: the endpoint and the operation it ran ("/graphql · query article").
    url: graphqlOf(c) ? `${c.url.split('?')[0]} · ${graphqlOf(c).op ?? 'invalid'} ${graphqlOf(c).fields.join(', ')}` : c.url,
    status: c.response?.status ?? null,
    trap: c.source === 'trap',
    preview:
      c.type === 'ws' ? `${c.messages.length} messages` : c.type === 'socketio' ? `${c.packets.length} packets` : c.response?.events ? `${c.response.events.length} events` : (c.response?.body ?? '').slice(0, 140),
    detail: c.type === 'ws' ? c.messages.slice(0, 30) : c.type === 'socketio' ? c.packets.slice(0, 30) : c.response?.events ? c.response.events.slice(0, 30) : { request: c.body ?? '', response: (c.response?.body ?? '').slice(0, 4000), headers: c.response?.headers ?? {} },
  }));

  const events = readLines(path.join(cwd, EVENTS));
  const runs = [];
  for (const e of events) {
    if (!e.run) continue; // notes are not agent runs
    let r = runs.find((x) => x.run === e.run);
    if (!r) runs.push((r = { run: e.run, route: e.route, agent: e.agent, model: e.model, rounds: e.rounds, started: e.at, steps: [], status: 'running' }));
    if (e.type === 'round') r.steps.push({ round: e.round, phase: e.phase, at: e.at });
    if (e.type === 'gate') r.steps.push({ round: e.round, phase: 'result', at: e.at, ok: e.ok, passed: e.passed, total: e.total, failures: (e.failures ?? []).slice(0, 5), feedback: e.feedback });
    if (e.type === 'done') Object.assign(r, { status: e.status, ended: e.at, reason: e.reason });
  }

  // How far along: routes by status, the last gate's share of matching cases, held-out, mutate, front door,
  // and the pass rate of every full gate so far (the trend line).
  const by = (st) => routeRows.filter((r) => r.status === st).length;
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const lastMutate = audit.filter((a) => a.cmd === 'mutate').at(-1);
  const doorNow = readJson(path.join(cwd, STATE_DIR, 'door.json'));
  const fullGates = audit.filter((a) => a.cmd === 'gate' && !a.route);
  const progress = {
    routes: { total: routeRows.length, ported: by('ported'), passing: by('passing'), failing: by('failing'), recorded: by('recorded'), noCase: by('no-case'), waived: by('waived') },
    migrated: pct(by('ported'), routeRows.length - by('waived')),
    ready: pct(by('ported') + by('passing'), routeRows.length - by('waived')),
    covered: pct(routeRows.filter((r) => r.cases).length + by('waived'), routeRows.length),
    cases: lastGate ? { passed: lastGate.passed, total: lastGate.total, pct: pct(lastGate.passed, lastGate.total) } : null,
    heldOut: lastGate?.heldOut ? { ok: lastGate.heldOut.compared - lastGate.heldOut.failed, total: lastGate.heldOut.compared, pct: pct(lastGate.heldOut.compared - lastGate.heldOut.failed, lastGate.heldOut.compared) } : null,
    mutate: lastMutate ? { detected: lastMutate.detected, total: lastMutate.tried - lastMutate.invalid, pct: pct(lastMutate.detected, lastMutate.tried - lastMutate.invalid) } : null,
    door: doorNow && doorNow.nest + doorNow.fallback ? { nest: doorNow.nest, total: doorNow.nest + doorNow.fallback, pct: pct(doorNow.nest, doorNow.nest + doorNow.fallback) } : null,
    trend: fullGates.slice(-30).map((a) => ({ at: a.at, pct: pct(a.passed, a.total), ok: a.ok })),
    gates: fullGates.length,
    firstAt: audit[0]?.at ?? null,
  };

  let conf = null;
  try {
    conf = recording && fs.existsSync(recording) ? confidence({ recording, nest, framework, cwd }) : null;
  } catch {}
  return {
    project: path.basename(path.resolve(cwd)),
    recording: recording ? { path: recording, cases: cases.length, locked: lock ? lock.lines : null, counts } : null,
    routes: routeRows,
    feed,
    lastGate: lastGate && { ...lastGate, current: current(lastGate) },
    history: audit.slice(-40).reverse(),
    runs: runs.slice(-10).reverse(),
    door: readJson(path.join(cwd, STATE_DIR, 'door.json')),
    shadow: readLines(path.join(cwd, STATE_DIR, 'shadow-mismatches.jsonl')).slice(-20).reverse().map((m) => ({ method: m.method, url: m.url, diff: m.diff })),
    confidence: conf && { verdict: conf.verdict, next: conf.next, evidence: conf.evidence },
    progress,
    stack: stackOf({ cfg, legacyDir, nestDir: nest && path.resolve(cwd, nest) }),
    tree: projectTree({ nestDir: nest && path.resolve(cwd, nest), legacyDir, lang: LANG_OF[framework], routes: routeRows, startedAt }),
    // Where the migration is, for an idle-looking screen: what happens next.
    stage: !cases.length ? 'setting up: no recording yet' : lock == null ? 'recording' : !lastGate ? 'porting: no gate yet' : !lastGate.ok ? 'fixing differences' : by('ported') === routeRows.length && routeRows.length ? 'all routes ported' : 'porting',
    // What is happening right now: files the agent (or you) changed in the Nest app, and notes from `note`.
    activity: [...activity, ...events.filter((e) => e.type === 'note').map((e) => ({ at: e.at, kind: 'note', text: e.text })), ...events.filter((e) => e.type === 'round').map((e) => ({ at: e.at, kind: 'note', text: `${e.route}: round ${e.round}, ${e.phase === 'agent' ? 'agent writing' : 'gating'}` }))]
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .slice(0, 60),
  };
}

// Local only: bound to 127.0.0.1, and every API call needs the token printed at start (so another site in the
// browser cannot drive it).
export function serveUi({ port = 4800, recording, nest, framework, cwd = '.', watch = [], token = crypto.randomBytes(12).toString('hex') }) {
  const clients = new Set();
  // File changes in the Nest app (sources, not build output): proof of life while an agent writes code.
  const activity = [];
  const nestDir = nest ?? readJson(path.join(cwd, STATE_DIR, 'config.json'))?.nest;
  const startedAt = Date.now();
  const state = () => snapshot({ recording, nest, framework, cwd, activity, watch, startedAt });
  let timer = null;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const res of clients) res.write(`event: change\ndata: ${Date.now()}\n\n`);
    }, 150);
  };
  const watched = [path.join(cwd, STATE_DIR), recording && path.dirname(path.resolve(recording))].filter(Boolean);
  fs.mkdirSync(path.join(cwd, STATE_DIR), { recursive: true });
  const watchers = watched.map((d) => {
    try {
      return fs.watch(d, changed);
    } catch {
      return null;
    }
  });
  // Watched: the Nest app, the legacy app (from the recording's lock or config.legacy, attached as soon as it
  // exists, e.g. while it is being cloned) and --watch folders. Build output is folded into one line.
  const BUILD = /(^|[/\\])(node_modules|dist|target|build|bin|obj|\.gradle|\.venv|__pycache__|vendor|\.next)([/\\]|$)/;
  const watching = new Set();
  const note = (label, file) => {
    const at = new Date().toISOString();
    const built = BUILD.test(file);
    const key = built ? `${label}build` : `${label}${file}`;
    const last = activity.find((a) => a.key === key);
    if (last && Date.now() - Date.parse(last.at) < (built ? 5000 : 2000)) {
      last.at = at;
      if (built) last.file = `${label}build output (${++last.count} files)`;
      activity.splice(activity.indexOf(last), 1);
      activity.unshift(last);
    } else activity.unshift({ at, kind: 'file', key, count: 1, file: built ? `${label}build output (1 file)` : `${label}${file}` });
    activity.length = Math.min(activity.length, 80);
    changed();
  };
  const attach = (dir, label) => {
    const abs = dir && path.resolve(cwd, dir);
    if (!abs || watching.has(abs) || !fs.existsSync(abs)) return;
    watching.add(abs);
    try {
      watchers.push(
        fs.watch(abs, { recursive: true }, (_, file) => {
          if (!file || /(^|[/\\])(\.git|\.nestjs-anything)([/\\]|$)/.test(file) || /recordings\.jsonl/.test(file)) return;
          note(label, String(file));
        }),
      );
    } catch {}
  };
  const candidates = () => {
    const cfg = readJson(path.join(cwd, STATE_DIR, 'config.json')) ?? {};
    const lock = recording ? readLock(recording) : null;
    return [[nestDir, ''], [lock?.legacy ?? cfg.legacy, 'legacy: '], ...watch.map((w) => [w, `${path.basename(path.resolve(cwd, w))}: `])];
  };
  const attachAll = () => candidates().forEach(([d, l]) => attach(d, l));
  attachAll();
  const reattach = setInterval(attachAll, 3000);
  // fs.watch misses some changes on some systems: a slow poll as a fallback.
  const poll = setInterval(changed, 3000);

  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:" });
      return res.end(PAGE);
    }
    if ((req.headers['x-token'] ?? u.searchParams.get('t')) !== token) return json(res, 403, { error: 'open the URL printed by `nestjs-anything ui`' });
    try {
      if (u.pathname === '/api/state') return json(res, 200, state());
      if (u.pathname === '/api/file') {
        const t = state().tree ?? {};
        const side = u.searchParams.get('side');
        const root = side === 'nest' ? t.nestDir : side === 'legacy' ? t.legacyDir : null;
        const r = readProjectFile(root, u.searchParams.get('path'));
        return json(res, r.error ? 404 : 200, r.error ? r : { side, ...r });
      }
      if (u.pathname === '/api/live') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('retry: 1000\n\n');
        clients.add(res);
        return req.on('close', () => clients.delete(res));
      }
      if (u.pathname === '/api/gate' && req.method === 'POST') {
        if (!recording) return json(res, 400, { error: 'start the UI with --recording' });
        let body = '';
        for await (const c of req) body += c;
        const a = JSON.parse(body || '{}');
        if (!/^https?:\/\//.test(a.target ?? '')) return json(res, 400, { error: 'target must be an http(s) URL' });
        if (a.legacyUrl && !/^https?:\/\//.test(a.legacyUrl)) return json(res, 400, { error: 'legacy URL must be an http(s) URL' });
        const result = await gate({ recording, target: a.target, nest, framework, legacy: a.legacyUrl || undefined });
        appendAudit({ cmd: 'gate', recordingPath: path.resolve(recording), route: null, ...gateSummary(result), fingerprints: fingerprints({ recording, nest }) }, cwd);
        return json(res, 200, {
          ...gateSummary(result),
          groups: result.groups.slice(0, 30).map((g) => ({ id: g.id, kind: g.kind, class: g.class, at: g.at, count: g.count, method: g.example.method, url: g.example.url, expected: g.example.diff.expected, got: g.example.diff.got, curl: g.example.curl })),
        });
      }
      json(res, 404, { error: 'not found' });
    } catch (err) {
      json(res, 500, { error: err.message });
    }
  });
  const close = () => {
    clearInterval(poll);
    clearInterval(reattach);
    watchers.forEach((w) => w?.close());
    for (const c of clients) c.end();
    server.close();
  };
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, token, url: `http://127.0.0.1:${server.address().port}/?t=${token}`, close })));
}
