import fs from 'node:fs';
import path from 'node:path';
import { walk } from './analyze.mjs';
import { targetUrl } from './lib.mjs';

// Inputs: requests to send to the legacy app while recording, one JSON object per line:
//   {"method":"POST","path":"/posts","headers":{"content-type":"application/json"},"body":"{\"title\":\"a\"}"}
// "url" works as well as "path"; "json" (any value) sets the body and the content type.
// Chained flows: "save": {"token": "user.token"} keeps a value from the JSON answer (dotted path), and "{{token}}"
// in a later path, header or body is replaced by it (login -> Authorization: Token {{token}}).
export function readInputs(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l, i) => [l.trim(), i + 1])
    .filter(([l]) => l && !l.startsWith('//') && !l.startsWith('#'))
    .map(([l, n]) => {
      let o;
      try {
        o = JSON.parse(l);
      } catch {
        throw new Error(`${file}:${n} is not valid JSON`);
      }
      return normalizeInput(o, `${file}:${n}`);
    });
}

export function normalizeInput(o, where = 'input') {
  const p = o.path ?? o.url;
  if (typeof p !== 'string') throw new Error(`${where}: needs "path" (e.g. "/users/1")`);
  const headers = { ...(o.headers ?? {}) };
  let body = o.body ?? null;
  if (o.json !== undefined) {
    body = JSON.stringify(o.json);
    if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
  }
  let pathname = p;
  if (/^https?:\/\//.test(p)) {
    const u = new URL(p);
    pathname = u.pathname + u.search;
  }
  return { method: (o.method ?? (body != null ? 'POST' : 'GET')).toUpperCase(), path: pathname, headers, ...(body != null ? { body: String(body) } : {}), ...(o.name ? { name: o.name } : {}), ...(o.save ? { save: o.save } : {}) };
}

// A shell-ish tokenizer: quotes, escapes and line continuations, as curl examples in docs use them.
function tokens(cmd) {
  const out = [];
  let cur = '';
  let q = null;
  let has = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (q) {
      if (c === q) q = null;
      else if (c === '\\' && q === '"' && i + 1 < cmd.length) cur += cmd[++i];
      else cur += c;
    } else if (c === "'" || c === '"') {
      q = c;
      has = true;
    } else if (c === '\\' && cmd[i + 1] === '\n') i++;
    else if (c === '\\' && i + 1 < cmd.length) cur += cmd[++i];
    else if (/\s/.test(c)) {
      if (cur || has) out.push(cur);
      cur = '';
      has = false;
    } else cur += c;
  }
  if (cur || has) out.push(cur);
  return out;
}

// One curl command -> input, or null when it is not a request we can replay (no URL, file uploads).
export function parseCurl(cmd) {
  const t = tokens(cmd.replace(/^\s*\$\s*/, ''));
  if (t[0] !== 'curl') return null;
  let method = null;
  let url = null;
  const headers = {};
  let body = null;
  let get = false;
  for (let i = 1; i < t.length; i++) {
    const a = t[i];
    const next = () => t[++i];
    if (a === '-X' || a === '--request') method = next();
    else if (a === '-H' || a === '--header') {
      const h = next() ?? '';
      const k = h.indexOf(':');
      if (k > 0) headers[h.slice(0, k).trim()] = h.slice(k + 1).trim();
    } else if (['-d', '--data', '--data-raw', '--data-binary', '--data-ascii', '--data-urlencode'].includes(a)) {
      const d = next() ?? '';
      if (d.startsWith('@') && a !== '--data-raw') return null; // body from a file we do not have
      body = body == null ? d : `${body}&${d}`;
    } else if (a === '--json') {
      body = next() ?? '';
      headers['Content-Type'] ??= 'application/json';
      headers.Accept ??= 'application/json';
    } else if (a === '-F' || a === '--form') return null; // multipart uploads: record them through the proxy instead
    else if (a === '-G' || a === '--get') get = true;
    else if (a === '-I' || a === '--head') method = 'HEAD';
    else if (a === '-u' || a === '--user' || a === '-o' || a === '--output' || a === '-A' || a === '--user-agent' || a === '-e' || a === '--referer' || a === '-b' || a === '--cookie' || a === '-w' || a === '--max-time' || a === '-m') {
      const v = next();
      if (a === '-b' || a === '--cookie') headers.Cookie = v;
      if (a === '-A' || a === '--user-agent') headers['User-Agent'] = v;
    } else if (a.startsWith('-')) continue; // -s, -i, -v, -L, -k, ...
    else url ??= a;
  }
  if (!url) return null;
  if (!/^[a-z]+:\/\//i.test(url)) url = `http://${url}`;
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (get && body != null) {
    u.search = (u.search ? `${u.search}&` : '?') + body;
    body = null;
  }
  if (body != null && !Object.keys(headers).some((h) => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  return { method: (method ?? (body != null ? 'POST' : 'GET')).toUpperCase(), path: u.pathname + u.search, headers, ...(body != null ? { body } : {}) };
}

const TEMPLATE = /\/(:\w|\{[^}]*\}|<[^>]*>|\[[^\]]*\])/;

// curl examples in a project's README and docs (Markdown, text, OpenAPI descriptions): the requests its own
// authors thought worth showing.
export function inputsFromDocs(dir) {
  const files = walk(path.resolve(dir), ['.md', '.mdx', '.markdown', '.txt', '.rst', '.adoc', '.http']).filter((f) => !f.split(path.sep).includes('node_modules'));
  const found = [];
  const skipped = [];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    const lines = text.split('\n');
    let fenced = f.endsWith('.http');
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*(```|~~~)/.test(lines[i])) fenced = !fenced;
      // "GET /posts?_sort=views" (or a full URL) on its own line inside a code block or an .http file.
      const reqLine = fenced && lines[i].match(/^\s*(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*|https?:\/\/\S+)(\s+HTTP\/[\d.]+)?\s*$/);
      if (reqLine) {
        const u = /^https?:/.test(reqLine[2]) ? new URL(reqLine[2]) : null;
        // "GET /posts/:id" in a route table is a template, not a request.
        if (TEMPLATE.test(u ? u.pathname : reqLine[2].split('?')[0])) {
          skipped.push(`${path.relative(dir, f)}:${i + 1}`);
          continue;
        }
        found.push({ method: reqLine[1], path: u ? u.pathname + u.search : reqLine[2], headers: {}, name: `${path.relative(dir, f)}:${i + 1}` });
        continue;
      }
      if (!/^\s*(\$\s*)?curl\s/.test(lines[i])) continue;
      const start = i + 1;
      let cmd = lines[i];
      while (/\\\s*$/.test(cmd) && i + 1 < lines.length) cmd = cmd.replace(/\\\s*$/, ' ') + lines[++i];
      const input = parseCurl(cmd.trim());
      const where = `${path.relative(dir, f)}:${start}`;
      if (input && !TEMPLATE.test(input.path.split('?')[0])) found.push({ ...input, name: where });
      else skipped.push(where);
    }
  }
  return { inputs: found, skipped };
}

// Send inputs through the recording proxy, in order. A slow app gets `pace` ms between requests.
export async function driveInputs(base, inputs, { pace = 0, onResult = () => {} } = {}) {
  const results = [];
  const saved = {};
  // shortcut: an unknown {{name}} stays as written, so the request still goes out and the answer shows it.
  const fill = (s) => (typeof s === 'string' ? s.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in saved ? saved[k] : m)) : s);
  for (const input of inputs) {
    let status;
    const path = fill(input.path);
    const headers = Object.fromEntries(Object.entries(input.headers ?? {}).map(([k, v]) => [k, fill(v)]));
    const body = fill(input.body);
    try {
      const res = await fetch(targetUrl(path, base), { method: input.method, headers, body: ['GET', 'HEAD'].includes(input.method) ? undefined : body, redirect: 'manual' });
      const text = await res.text();
      status = res.status;
      if (input.save) {
        let json;
        try {
          json = JSON.parse(text);
        } catch {}
        for (const [k, at] of Object.entries(input.save)) {
          const v = String(at).split('.').reduce((o, key) => (o == null ? undefined : o[key]), json);
          if (v != null && typeof v !== 'object') saved[k] = String(v);
        }
      }
    } catch (err) {
      status = `error: ${err.message}`;
    }
    results.push({ ...input, path, headers, ...(body != null ? { body } : {}), status });
    onResult(input, status);
    if (pace) await new Promise((r) => setTimeout(r, pace));
  }
  return results;
}

export const writeInputs = (file, inputs) => fs.writeFileSync(file, inputs.map((i) => JSON.stringify(i)).join('\n') + (inputs.length ? '\n' : ''));

const HOP = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'keep-alive', 'accept-encoding']);
const shapeOf = (method, url) => `${method} ${url.split('?')[0].replace(/\/[^/]*\d[^/]*/g, '/:id')}`;

// Pick `max` inputs from everything a test run sent: one per request shape first (so no route is lost), then
// uniformly at random over the whole run. Keeping the first N would take them all from the first test file.
export function sampleInputs(captured, { max = 500, seed = 1 } = {}) {
  let a = seed >>> 0;
  const rand = () => ((a = (Math.imul(a ^ (a >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296);
  const seen = new Map();
  captured.forEach((c, i) => seen.has(shapeOf(c.method, c.url)) || seen.set(shapeOf(c.method, c.url), i));
  const chosen = new Set([...seen.values()].slice(0, max));
  const rest = captured.map((_, i) => i).filter((i) => !chosen.has(i));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  for (const i of rest) {
    if (chosen.size >= max) break;
    chosen.add(i);
  }
  return [...chosen].sort((x, y) => x - y).map((i) => captured[i]); // keep the run's order: writes before reads
}

// Run the legacy project's own test command with the capture preload, and turn what it sent into inputs.
export async function inputsFromTests({ command, cwd = '.', max = 500, seed = 1 }) {
  const { spawn } = await import('node:child_process');
  const os = await import('node:os');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nestjs-anything-tests-')), 'captured.jsonl');
  const { fileURLToPath } = await import('node:url');
  const preload = fileURLToPath(new URL('./capture.cjs', import.meta.url));
  const code = await new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      stdio: 'inherit',
      env: { ...process.env, NESTJS_ANYTHING_CAPTURE: file, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(preload)}`.trim() },
    });
    child.on('error', reject);
    child.on('exit', resolve);
  });
  const captured = fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [];
  const inputs = sampleInputs(captured, { max, seed }).map((c) => {
    const headers = Object.fromEntries(Object.entries(c.headers ?? {}).filter(([k]) => !HOP.has(k.toLowerCase())));
    const body = c.bodyBase64 ? Buffer.from(c.bodyBase64, 'base64').toString('utf8') : null;
    return { method: c.method, path: c.url, headers, ...(body != null ? { body } : {}) };
  });
  return { inputs, captured: captured.length, shapes: new Set(captured.map((c) => shapeOf(c.method, c.url))).size, exitCode: code };
}
