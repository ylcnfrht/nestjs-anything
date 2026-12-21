import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import zlib from 'node:zlib';
import path from 'node:path';
import { walk } from './analyze.mjs';
import { tryJson } from './lib.mjs';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// CRLF checkouts (Windows) must not change the hash.
const linesOf = (rec) => fs.readFileSync(rec, 'utf8').split(/\r?\n/).filter(Boolean);
export const lockFile = (rec) => `${rec}.lock.json`;
// The legacy path is stored relative to the recording, so a committed lock works on CI and other machines.
export function readLock(rec) {
  if (!fs.existsSync(lockFile(rec))) return null;
  const lock = JSON.parse(fs.readFileSync(lockFile(rec), 'utf8'));
  if (lock.legacy) lock.legacy = path.resolve(path.dirname(rec), lock.legacy);
  return lock;
}

export function sourceHash(dir) {
  const h = crypto.createHash('sha256');
  for (const f of walk(path.resolve(dir)).sort()) h.update(path.relative(dir, f).split(path.sep).join('/') + '\0').update(fs.readFileSync(f));
  return h.digest('hex');
}

// Lock the recording after a record session. Appending is fine; editing locked cases is not.
export function lockRecording(rec, { target, legacy } = {}) {
  const lines = linesOf(rec);
  const prev = readLock(rec);
  if (prev && sha(lines.slice(0, prev.lines).join('\n')) !== prev.sha256)
    return { ok: false, reason: 'locked cases were edited since the last lock; the lock was kept so gate will fail' };
  const legacyDir = legacy ? path.resolve(legacy) : prev?.legacy;
  const lock = {
    lines: lines.length,
    sha256: sha(lines.join('\n')),
    target: target ?? prev?.target,
    legacy: legacyDir && (path.relative(path.dirname(path.resolve(rec)), legacyDir).split(path.sep).join('/') || '.'),
    sourceHash: legacyDir && fs.existsSync(legacyDir) ? sourceHash(legacyDir) : prev?.sourceHash,
    lockedAt: new Date().toISOString(),
  };
  fs.writeFileSync(lockFile(rec), JSON.stringify(lock, null, 2) + '\n');
  return { ok: true, lock };
}

// -> [{ name, status: pass|warn|fail, detail }]
export function verifyRecording(rec, { allowStale = false } = {}) {
  const lock = readLock(rec);
  if (!lock) return [{ name: 'recording', status: 'warn', detail: 'not locked; record it with `nestjs-anything record` to lock it' }];
  const lines = linesOf(rec);
  const checks = [];
  if (lines.length < lock.lines || sha(lines.slice(0, lock.lines).join('\n')) !== lock.sha256)
    checks.push({ name: 'recording', status: 'fail', detail: `recorded cases changed since they were locked (${path.basename(lockFile(rec))})` });
  else if (lines.length > lock.lines)
    checks.push({ name: 'recording', status: 'warn', detail: `${lock.lines} cases locked, ${lines.length - lock.lines} added by hand after the lock` });
  else checks.push({ name: 'recording', status: 'pass', detail: `${lock.lines} cases locked (sha ${lock.sha256.slice(0, 8)})` });

  if (lock.legacy && lock.sourceHash) {
    if (!fs.existsSync(lock.legacy)) checks.push({ name: 'source', status: 'warn', detail: `legacy source ${lock.legacy} not found` });
    else if (sourceHash(lock.legacy) !== lock.sourceHash)
      checks.push({
        name: 'source',
        status: allowStale ? 'warn' : 'fail',
        detail: 'legacy source changed since recording; re-record, or pass --allow-stale',
      });
    else checks.push({ name: 'source', status: 'pass', detail: 'legacy source unchanged since recording' });
  }
  return checks;
}

function strings(v, out = []) {
  if (typeof v === 'string') out.push(v);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
  return out;
}
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const isTestFile = (f) => /\.(spec|e2e-spec|test)\.[cm]?[jt]s$/.test(f) || f.split(path.sep).includes('test');

// Look for a Nest port that answers from the recording instead of computing the answer.
// The legacy app's installed dependencies (.venv, node_modules, vendor) and, for a Python venv, the standard library
// of its interpreter: framework and runtime messages ("value is not a valid list" from pydantic, "Extra data" from
// json) are constants of the legacy app that a port reproduces, not memorized answers. Read only when needed.
// Rust crates are not installed next to the app: the ones Cargo.lock pins are read from Cargo's registry sources.
const DEP_DIRS = ['.venv', 'venv', 'node_modules', 'vendor'];
const DEP_EXTS = /\.(py|js|cjs|mjs|php|rb|rs)$/;
function walkDeps(dir, out = [], budget = { bytes: 256 << 20 }) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (budget.bytes <= 0) break;
    if (e.name === '__pycache__' || e.name === 'test' || e.name === 'tests' || e.name === 'site-packages-tests') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkDeps(p, out, budget);
    else if (e.isFile() && DEP_EXTS.test(e.name)) {
      let text = fs.readFileSync(p, 'utf8');
      // a Rust string continued with a backslash at the end of a line drops the newline and the next indentation
      if (e.name.endsWith('.rs')) text = text.replace(/\\\r?\n\s*/g, '');
      budget.bytes -= text.length;
      out.push(text);
    }
  }
  return out;
}
export function dependencyText(legacy) {
  const roots = DEP_DIRS.map((d) => path.join(legacy, d)).filter((d) => fs.existsSync(d));
  for (const venv of roots.filter((d) => fs.existsSync(path.join(d, 'pyvenv.cfg')))) {
    try {
      // bin/python -> <prefix>/bin/python3.X, whose standard library is <prefix>/lib/python3.X
      const real = fs.realpathSync(path.join(venv, 'bin', 'python'));
      const lib = path.join(path.dirname(path.dirname(real)), 'lib', path.basename(real).replace(/^python(\d+\.\d+).*/, 'python$1'));
      if (fs.existsSync(lib)) roots.push(lib);
    } catch {}
  }
  roots.push(...cargoCrates(legacy));
  return [...roots.flatMap((r) => walkDeps(r)), ...jarTexts(legacy)].join('\n');
}
// A JVM app's libraries are nested in its built jar (target/*.jar, build/libs/*.jar of a Spring Boot app); the string
// constants of a .class file are plain text in it ("ValidationError" from graphql-java).
function* zipEntries(buf) {
  const end = buf.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) return;
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && buf.readUInt32LE(p) === 0x02014b50; n--) {
    const [method, size, name, extra, comment, at] = [buf.readUInt16LE(p + 10), buf.readUInt32LE(p + 20), buf.readUInt16LE(p + 28), buf.readUInt16LE(p + 30), buf.readUInt16LE(p + 32), buf.readUInt32LE(p + 42)];
    const data = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const raw = buf.subarray(data, data + size);
    yield [buf.toString('utf8', p + 46, p + 46 + name), () => (method === 8 ? zlib.inflateRawSync(raw) : raw)];
    p += 46 + name + extra + comment;
  }
}
function jarTexts(legacy, budget = { bytes: 256 << 20 }) {
  const jars = ['target', path.join('build', 'libs')]
    .map((d) => path.join(legacy, d))
    .filter((d) => fs.existsSync(d))
    .flatMap((d) => fs.readdirSync(d).filter((f) => /\.jar$/.test(f) && !/-(sources|javadoc|plain)\.jar$/.test(f)).map((f) => path.join(d, f)));
  const out = [];
  const read = (buf) => {
    for (const [name, data] of zipEntries(buf)) {
      if (budget.bytes <= 0) return;
      if (/\.jar$/.test(name)) read(data());
      else if (/\.class$/.test(name)) {
        const text = data().toString('utf8');
        budget.bytes -= text.length;
        out.push(text);
      }
    }
  };
  for (const j of jars) {
    try {
      read(fs.readFileSync(j));
    } catch {} // not a readable jar: its constants count as copied
  }
  return out;
}
// <CARGO_HOME>/registry/src/<index>/<name>-<version> for every registry package in Cargo.lock that is downloaded
function cargoCrates(legacy) {
  const lockFile = path.join(legacy, 'Cargo.lock');
  const src = path.join(process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo'), 'registry', 'src');
  if (!fs.existsSync(lockFile) || !fs.existsSync(src)) return [];
  const indexes = fs.readdirSync(src).map((d) => path.join(src, d));
  const out = [];
  for (const m of fs.readFileSync(lockFile, 'utf8').matchAll(/\[\[package\]\]\s*name = "([^"]+)"\s*version = "([^"]+)"\s*source = "registry\+/g)) {
    const dir = indexes.map((i) => path.join(i, `${m[1]}-${m[2]}`)).find((d) => fs.existsSync(d));
    if (dir) out.push(dir);
  }
  return out;
}

// A value the dependencies hold as written, as a format template with its numbers filled in ("ensure this value has
// at least {limit_value} characters"), or as a dotted error code built from two of their literals
// ("value_error" + "." + "url.scheme").
export function dependencyConstant(value, deps) {
  if (deps.includes(value)) return true;
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (/\d/.test(value) && new RegExp(esc(value).replace(/\d+/g, '(?:\\d+|\\{[^{}\\s]*\\}|%[sdr]|\\$\\{[^{}]*\\})')).test(deps)) return true;
  const dot = value.indexOf('.');
  return /^\w+(\.\w+)+$/.test(value) && [value.slice(0, dot), value.slice(dot + 1)].every((part) => [`'${part}'`, `"${part}"`].some((q) => deps.includes(q)));
}

export function scanNest({ nest, cases, recording, lock }) {
  const files = walk(path.resolve(nest)).filter((f) => !isTestFile(f));
  const sources = files.map((f) => [path.relative(nest, f), fs.readFileSync(f, 'utf8')]);
  const checks = [];

  // Values that appear in exactly one recorded response, are not echoed from a request and are not
  // constants of the legacy code: copying three of them into the port means it memorized answers.
  const seen = new Map();
  cases.forEach((c, i) => {
    // Bodies, WebSocket server messages and event data: any of them can be copied into a port.
    const texts = [c.response?.body ?? '', ...(c.messages ?? []).filter((m) => m.dir === 'in').map((m) => m.text ?? ''), ...(c.response?.events ?? []).map((e) => e.data), ...(c.packets ?? []).filter((p) => p.dir === 'in').map((p) => p.data ?? '')];
    for (const text of texts) {
      const j = tryJson(text);
      if (j.ok) for (const s of new Set(strings(j.value))) seen.set(s, (seen.get(s) ?? new Set()).add(i));
    }
  });
  const requests = cases.map((c) => `${decode(c.url)}\n${c.body ?? ''}\n${(c.messages ?? []).filter((m) => m.dir === 'out').map((m) => m.text ?? '').join('\n')}\n${(c.packets ?? []).filter((p) => p.dir === 'out').map((p) => p.data ?? '').join('\n')}`).join('\n');
  const legacyText = lock?.legacy && fs.existsSync(lock.legacy) ? walk(lock.legacy).map((f) => fs.readFileSync(f, 'utf8')).join('\n') : null;
  const specific = [...seen]
    .filter(([s, where]) => where.size === 1 && s.length >= 5 && !requests.includes(s) && !legacyText?.includes(s))
    .map(([s]) => s);
  const quoted = (s) => [`'${s}'`, `"${s}"`, `\`${s}\``];
  let hits = specific.filter((s) => sources.some(([, src]) => quoted(s).some((q) => src.includes(q))));
  if (hits.length >= 3 && lock?.legacy) {
    const deps = dependencyText(lock.legacy);
    hits = hits.filter((s) => !dependencyConstant(s, deps));
  }
  if (hits.length >= 3)
    checks.push({
      name: 'literals',
      status: legacyText ? 'fail' : 'warn',
      detail: `${hits.length} recorded response values are hard-coded in the port: ${hits.slice(0, 3).map((h) => JSON.stringify(h)).join(', ')}`,
    });

  const hosts = [];
  if (lock?.target) {
    const u = new URL(lock.target);
    hosts.push(u.host, `localhost:${u.port}`, `127.0.0.1:${u.port}`);
  }
  for (const [rel, src] of sources) {
    if (src.includes(path.basename(recording))) checks.push({ name: 'recording-read', status: 'fail', detail: `${rel} mentions ${path.basename(recording)}` });
    if (/\bchild_process\b/.test(src)) checks.push({ name: 'spawn', status: 'fail', detail: `${rel} imports child_process` });
    const host = hosts.find((h) => h && !h.endsWith(':') && src.includes(h));
    if (host) checks.push({ name: 'legacy-call', status: 'fail', detail: `${rel} calls the legacy app (${host})` });
    if (/\bhttp-proxy\b|createProxyMiddleware/.test(src)) checks.push({ name: 'legacy-call', status: 'fail', detail: `${rel} proxies requests` });
  }
  if (!checks.length)
    checks.push({ name: 'cheat-scan', status: 'pass', detail: `no copied answers or calls to the legacy app in ${files.length} files` });
  return checks;
}
