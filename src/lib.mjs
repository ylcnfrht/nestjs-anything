import fs from 'node:fs';
import path from 'node:path';
import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { graphqlOf, isGqlRoute } from './graphql.mjs';

// Stops a process started with { shell: true, detached: true } and everything it started.
// Windows cannot signal a process group, so taskkill walks the tree instead.
export function killTree(pid) {
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch {}
}

export const STATE_DIR = '.nestjs-anything';
export const PORTED_FILE = path.join(STATE_DIR, 'ported.json');

// "/users/:id" -> /^\/users\/[^/]+\/?$/ ; also ":id?" (optional) and "*" / "*splat" (wildcard)
export function routeRegex(routePath) {
  let src = '';
  for (const seg of routePath.split('/').slice(1)) {
    if (/^:\w+\?$/.test(seg)) src += '(?:/[^/]+)?';
    else src += '/' + (seg.startsWith(':') ? '[^/]+' : seg.startsWith('*') ? '.*' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  }
  return new RegExp(`^${src || '/'}/?$`);
}

export function parseRoute(spec) {
  const [method, p] = spec.trim().split(/\s+/);
  if (!method || !p) throw new Error(`route must look like "GET /users/:id", got "${spec}"`);
  return { method: method.toUpperCase(), path: p };
}

// A recorded case against a route: WebSocket connections match "WS /path" (or "GET /path").
// Streams that are not one request/response: replayed by their own code, never varied by traps or held-out.
export const isStreamCase = (c) => c.type === 'ws' || c.type === 'socketio' || !!c.response?.events;
// GraphQL routes ("QUERY article") match the cases whose operation touches that root field; a case that touches
// several root fields counts for each.
export const caseMatches = (route, c) => (isGqlRoute(route) ? gqlMatches(route, c) : c.type === 'ws' || c.type === 'socketio' ? ['WS', 'GET', 'ALL'].includes(route.method) && routeRegex(route.path).test(c.url.split('?')[0]) : route.method !== 'WS' && routeMatches(route, c.method, c.url));

function gqlMatches(route, c) {
  const g = graphqlOf(c);
  if (g?.ops) return g.ops.includes(`${route.method} ${route.path}`); // a WebSocket: any of the operations it carried
  // Subscriptions are often served on a path of their own (/subscriptions): the field alone identifies them.
  return !!g && g.op?.toUpperCase() === route.method && g.fields.includes(route.path) && (!route.endpoint || route.method === 'SUBSCRIPTION' || c.url.split('?')[0] === route.endpoint);
}
// Requests that change nothing: GET/HEAD/OPTIONS, and GraphQL queries (POST included).
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
export const isSafeCase = (c) => (graphqlOf(c) ? graphqlOf(c).op === 'query' || (!graphqlOf(c).op && SAFE.has(c.method)) : SAFE.has(c.method));

export function routeMatches(route, method, url) {
  const pathname = url.split('?')[0];
  return (route.method === 'ALL' || route.method === method) && routeRegex(route.path).test(pathname);
}

export function readJsonl(file) {
  if (!fs.existsSync(file)) throw new Error(`recording not found: ${file}`);
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((line, i) => [line, i + 1])
    .filter(([line]) => line.trim())
    .map(([line, n]) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error(`${file}:${n} is not valid JSON`);
      }
    });
}

// Secrets are not written to recordings by default; replays drop them unless --header supplies a value.
export const REDACTED = '[redacted]';
export const DEFAULT_REDACT = ['authorization', 'proxy-authorization', 'cookie', 'x-api-key', 'x-auth-token', 'x-csrf-token', 'x-xsrf-token'];
export function redactHeaders(headers, redact) {
  const out = {};
  const hit = [];
  for (const [k, v] of Object.entries(headers)) {
    if (redact.includes(k.toLowerCase())) {
      out[k] = REDACTED;
      hit.push(k.toLowerCase());
    } else out[k] = v;
  }
  return { headers: out, hit };
}
// Recorded headers + --header overrides ("Name: value"); redacted ones without an override are dropped.
export function replayHeaders(recorded = {}, extra = {}) {
  const out = {};
  for (const [k, v] of Object.entries(recorded)) if (v !== REDACTED) out[k] = v;
  for (const [k, v] of Object.entries(extra)) {
    for (const key of Object.keys(out)) if (key.toLowerCase() === k.toLowerCase()) delete out[key];
    out[k] = v;
  }
  return out;
}
export function parseHeaderArgs(list = []) {
  return Object.fromEntries(
    list.map((h) => {
      const i = h.indexOf(':');
      if (i < 1) throw new Error(`--header must look like "Name: value", got "${h}"`);
      return [h.slice(0, i).trim(), h.slice(i + 1).trim()];
    }),
  );
}

// Text bodies are stored as text, anything else (images, gzip, protobuf) as base64.
export const encodeBody = (buf) => (isUtf8(buf) ? { body: buf.toString('utf8') } : { bodyBase64: buf.toString('base64') });
export const decodeBody = (o) => (o?.bodyBase64 != null ? Buffer.from(o.bodyBase64, 'base64') : Buffer.from(o?.body ?? '', 'utf8'));

export function readPorted(cwd = '.') {
  const f = path.join(cwd, PORTED_FILE);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
}

export function addPorted(route, cwd = '.') {
  const list = readPorted(cwd);
  if (!list.some((r) => r.method === route.method && r.path === route.path)) list.push(route);
  fs.mkdirSync(path.join(cwd, STATE_DIR), { recursive: true });
  fs.writeFileSync(path.join(cwd, PORTED_FILE), JSON.stringify(list, null, 2) + '\n');
  return list;
}

// Hop-by-hop and recomputed headers must not be forwarded as-is.
const DROP_HEADERS = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'content-encoding', 'keep-alive']);
export function forwardHeaders(headers) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) if (!DROP_HEADERS.has(k.toLowerCase()) && v != null) out[k] = Array.isArray(v) ? v.join(', ') : v;
  return out;
}

export function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// A request target is a path, never a URL: new URL('//posts', base) would make "posts" the host.
export const targetUrl = (url, base) => (url.startsWith('//') ? new URL(base).origin + url : new URL(url, base));

const timeoutMs = () => Number(process.env.NESTJS_ANYTHING_TIMEOUT_MS) || 30_000;
// stream: resolve once headers arrive and hand over the fetch Response (for event streams that never end);
// the timeout then covers only the wait for headers, and `abort()` stops the stream.
// A server may close a kept-alive connection right after answering (uvicorn does after a 500 from an unhandled
// exception); the next request on that socket then fails before any answer. Idempotent methods are sent once more.
const IDEMPOTENT = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
const socketClosed = (err) => ['UND_ERR_SOCKET', 'ECONNRESET', 'EPIPE'].includes(err?.cause?.code ?? err?.code);

export async function forward(base, method, url, headers, body, { stream = false } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(new Error(`no answer within ${timeoutMs() / 1000}s`)), timeoutMs());
  let res;
  const send = () =>
    fetch(targetUrl(url, base), {
      method,
      headers: forwardHeaders(headers),
      body: method === 'GET' || method === 'HEAD' || !body?.length ? undefined : body,
      redirect: 'manual',
      signal: ctl.signal,
    });
  try {
    res = await send().catch((err) => (IDEMPOTENT.has(method) && socketClosed(err) && !ctl.signal.aborted ? send() : Promise.reject(err)));
  } catch (err) {
    clearTimeout(timer);
    throw ctl.signal.aborted ? ctl.signal.reason : err;
  }
  const out = Object.fromEntries(res.headers);
  // Several Set-Cookie headers must stay separate; Headers would join them with ", ".
  const cookies = res.headers.getSetCookie?.() ?? [];
  if (cookies.length) out['set-cookie'] = cookies.length === 1 ? cookies[0] : cookies;
  if (stream) {
    clearTimeout(timer);
    return { status: res.status, headers: out, res, abort: () => ctl.abort() };
  }
  try {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, headers: out, body: buf };
  } finally {
    clearTimeout(timer);
  }
}

export function sendResponse(res, upstream) {
  const headers = {};
  for (const [k, v] of Object.entries(upstream.headers)) if (!DROP_HEADERS.has(k.toLowerCase()) && v != null) headers[k] = v;
  res.writeHead(upstream.status, headers);
  res.end(upstream.body);
}

export function tryJson(text) {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}
