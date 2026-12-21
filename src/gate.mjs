import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { REDACTED, caseMatches, decodeBody, forward, isSafeCase, isStreamCase, readJsonl, replayHeaders } from './lib.mjs';
import { caseLabel, graphqlOf } from './graphql.mjs';
import { fieldPath } from './graphql.mjs';
import { HINTS, allDiffs, graphqlClass, groupFailures, headerDiffs, tryParse } from './compare.mjs';
import { analyze } from './analyze.mjs';
import { readLock, scanNest, verifyRecording } from './integrity.mjs';
import { toCurl } from './report.mjs';
import { heldOut as runHeldOut } from './probe.mjs';
import { Bindings } from './flows.mjs';
import { LiveReplay, triggersOf } from './realtime.mjs';
import { replaySocketIo } from './socketio.mjs';

export const noiseFile = (rec) => `${rec}.noise.json`;
// Differences a person accepted, by group id (stable: kind, class and path of the difference).
export const ACCEPTED = '.nestjs-anything/accepted.json';
export const readAccepted = (cwd = '.') => {
  try {
    return JSON.parse(fs.readFileSync(`${cwd}/${ACCEPTED}`, 'utf8'));
  } catch {
    return [];
  }
};
export function acceptDifference(id, reason, cwd = '.') {
  if (!/^[0-9a-f]{6}$/.test(id ?? '')) throw new Error('accept needs the 6-character id of a difference group, as gate prints it: [3f9c1a]');
  if (!reason?.trim()) throw new Error('accept needs --reason: why clients can live with this difference');
  const list = readAccepted(cwd).filter((a) => a.id !== id);
  list.push({ id, reason: reason.trim(), at: new Date().toISOString() });
  fs.mkdirSync(`${cwd}/.nestjs-anything`, { recursive: true });
  fs.writeFileSync(`${cwd}/${ACCEPTED}`, JSON.stringify(list, null, 2) + '\n');
  return list;
}
export const bindingsFile = (rec) => `${rec}.bindings.json`;
// Bindings the last gate learned against `target`, or none (another port, or no gate run yet).
export function readBindings(rec, target) {
  const f = bindingsFile(rec);
  const saved = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  if (saved?.target !== target) return new Bindings();
  const b = new Bindings(saved.capture);
  b.map = new Map(Object.entries(saved.map));
  return b;
}
// Calibrated noise of the recorded case a fresh request was derived from, with array indices generalized: a
// timestamp noisy at items[0] and items[1] is noisy at items[2] of a longer page too.
export const noiseLike = (paths = []) => {
  const g = new Set(paths.map((p) => p.replace(/\[\d+\]/g, '[]')));
  return (at) => g.has(String(at).replace(/\[\d+\]/g, '[]'));
};
// Lists whose order calibrate --fresh found random in the legacy app (a tag list read through an index of random ids),
// on every case: by field name, indices generalized ("$.articles[].tagList").
export const unorderedIn = (noise) => {
  const s = new Set(noise.unordered ?? []);
  return (c) => (s.size ? (at) => s.has(String(graphqlOf(c) ? fieldPath(c, at) : at).replace(/\[\d+\]/g, '[]')) : undefined);
};
export const readNoise = (rec) => (fs.existsSync(noiseFile(rec)) ? JSON.parse(fs.readFileSync(noiseFile(rec), 'utf8')) : {});

export { allDiffs } from './compare.mjs';
export const firstDiff = (a, b) => allDiffs(a, b)[0] ?? null;

// --ignore matches a key name anywhere ("at") or a path with [] for array items ("items[].id").
function ignored(at, ignore) {
  if (!ignore.length) return false;
  const norm = at.replace(/^\$\.?/, '').replace(/\[\d+\]/g, '[]');
  const last = at.match(/\.([^.[\]]+)$/)?.[1];
  return ignore.includes(norm) || ignore.includes(last);
}

const mediaType = (ct) => (ct ?? '').split(';')[0].trim().toLowerCase();

// -> null or { kind: status|content-type|header|body|error-body|graphql, class, at, expected, got }
// Headers are compared only when the case recorded them (recordings made before 0.2 did not).
export function compare(expected, got, { ignore = [], noise = [], normalize = new Set(), explains = () => false, graphql = false, unordered } = {}) {
  const skip = (d) => noise.includes(d.at) || ignored(d.at, ignore) || explains(d);
  if (expected.status !== got.status) return { kind: 'status', class: 'status', at: 'status', expected: expected.status, got: got.status };
  if (mediaType(expected.contentType) !== mediaType(got.contentType))
    return { kind: 'content-type', class: 'content-type', at: 'content-type', expected: mediaType(expected.contentType), got: mediaType(got.contentType) };
  if (expected.headers && got.headers) {
    const h = headerDiffs(expected.headers, got.headers).find((d) => !skip(d));
    if (h) return { kind: 'header', ...h };
  }
  const kind = graphql ? 'graphql' : expected.status >= 400 ? 'error-body' : 'body';
  if (expected.bodyBase64 != null || got.bodyBase64 != null) {
    const [e, g] = [decodeBody(expected), decodeBody(got)];
    return e.equals(g) ? null : { kind, class: 'bytes', at: 'body', expected: `<${e.length} bytes>`, got: `<${g.length} bytes>` };
  }
  const e = tryParse(expected.body);
  const g = tryParse(got.body);
  if (e.ok && g.ok) {
    const d = allDiffs(e.value, g.value, '$', [], { normalize, unordered }).find((d) => !skip(d));
    return d ? { kind, ...d, ...(graphql && graphqlClass(d.at, d.class) ? { class: graphqlClass(d.at, d.class) } : {}) } : null;
  }
  return expected.body === got.body ? null : { kind, class: 'text', at: 'body', expected: expected.body.slice(0, 200), got: got.body.slice(0, 200) };
}

// Database state after a write: JSON compared like a body, anything else line by line.
export function compareDb(expected, got, explains = () => false) {
  const [e, g] = [tryParse(expected), tryParse(got)];
  if (e.ok && g.ok) {
    const d = allDiffs(e.value, g.value, '$db').find((d) => !explains(d));
    return d ? { kind: 'db', ...d } : null;
  }
  const [el, gl] = [expected.trimEnd().split('\n'), got.trimEnd().split('\n')];
  const i = el.findIndex((l, i) => l !== gl[i]);
  if (i < 0 && el.length === gl.length) return null;
  const at = i < 0 ? el.length : i;
  return { kind: 'db', class: 'db-row', at: `db line ${at + 1}`, expected: el[at] ?? '<no line>', got: gl[at] ?? '<no line>' };
}

function asResult(c, target, diff) {
  const g = graphqlOf(c);
  return { line: c.line, method: c.type === 'ws' ? 'WS' : c.type === 'socketio' ? 'SOCKET.IO' : c.method, url: c.url, ...(g ? { graphql: { op: g.op, fields: g.fields, ...(g.ops ? { ops: g.ops } : {}) } } : {}), curl: toCurl(target, c), diff };
}

// Replay recorded requests against `target`, compare with recorded responses, and run the integrity checks.
export async function gate({ recording, target, route, ignore = [], nest, allowStale = false, headers = {}, framework, normalize = [], legacy, heldOut = legacy ? 30 : 0, seed, capture = [], dbReset, dbDump, accepted = readAccepted(), replayWrites = false, bail = false }) {
  const norm = new Set(normalize);
  const bindings = new Bindings(capture);
  const noise = readNoise(recording);
  const unordered = unorderedIn(noise);
  // A header that changes between replays of a GET (request ids, x-runtime) changes on writes too, which
  // calibrate does not replay: header noise found on any case applies to every case.
  // After calibrate --fresh every case was replayed, writes included, so each case has its own header noise.
  const headerNoise = noise.fresh ? [] : [...new Set(Object.values(noise).flat().filter((p) => p.startsWith('header:')))];
  const all = readJsonl(recording).map((c, i) => ({ ...c, line: i + 1 }));
  const selected = route ? all.filter((c) => caseMatches(route, c)) : all;

  const checks = verifyRecording(recording, { allowStale });
  if (nest) checks.push(...scanNest({ nest, cases: selected, recording, lock: readLock(recording) }));
  else checks.push({ name: 'cheat-scan', status: 'warn', detail: 'skipped: pass --nest <dir> (or run port once) to scan the port' });

  // Apps that echo their own address (redirects, links) answer with the target's host:port;
  // compare as if it were the recorded app's address.
  const recordedHost = readLock(recording)?.target ? new URL(readLock(recording).target).host : null;
  const targetHost = new URL(target).host;
  // Routes the legacy app serves that no recorded case exercises: a pass says nothing about them.
  const lock = readLock(recording);
  if (framework && lock?.legacy && fs.existsSync(lock.legacy)) {
    const routes = analyze(lock.legacy, framework).filter((r) => !route || (r.method === route.method && r.path === route.path));
    const missing = routes.filter((r) => !all.some((c) => caseMatches(r, c))).map((r) => `${r.method} ${r.path}`);
    checks.push(
      missing.length
        ? { name: 'coverage', status: 'warn', detail: `${missing.length}/${routes.length} legacy routes have no recorded case: ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', …' : ''}` }
        : { name: 'coverage', status: 'pass', detail: `every one of ${routes.length} legacy routes has a recorded case` },
    );
  }

  // Everything that makes the comparison weaker than exact is named in the verdict.
  const noisy = selected.filter((c) => noise[c.line]?.length);
  const withoutSecrets = selected.filter((c) => Object.entries(c.headers ?? {}).some(([k, v]) => v === REDACTED && !Object.keys(headers).some((h) => h.toLowerCase() === k.toLowerCase())));
  const loosened = [
    ignore.length && `ignored fields: ${ignore.join(', ')}`,
    noisy.length && `${noisy.length} case(s) skip calibrated noise (${[...new Set(noisy.flatMap((c) => noise[c.line]))].slice(0, 4).join(', ')})`,
    noise.unordered?.length && `lists in random legacy order compared as sets: ${noise.unordered.slice(0, 4).join(', ')}`,
    withoutSecrets.length && `${withoutSecrets.length} case(s) replayed without redacted headers (pass --header)`,
    checks.some((k) => k.name === 'source' && k.status === 'warn') && 'stale recording allowed',
    norm.size && `normalized: ${[...norm].join(', ')}`,
    bindings.active && `generated values bound by name and type (--capture ${capture.join(',')})`,
    selected.some((c) => !c.response.headers) && `${selected.filter((c) => !c.response.headers).length} case(s) recorded without response headers (re-record to compare headers)`,
  ].filter(Boolean);

  // Same starting state as the recording, and the database compared after each write that recorded one.
  if (dbReset) execSync(dbReset, { stdio: 'ignore' });
  const withDb = selected.filter((c) => c.db != null).length;
  if (withDb && !dbDump) loosened.push(`${withDb} case(s) recorded the database state; pass --db-dump to compare it`);

  // --route on a stateful app: the other routes' writes still run, in recorded order and not compared, so the
  // selected cases see the same state (and the same captured ids) as when they were recorded.
  // A selected WebSocket or event stream always gets the writes sent while it was open: they cause its messages.
  const triggers = new Set(route ? triggersOf(selected, all) : []);
  const writes = route ? all.filter((c) => !selected.includes(c) && !isSafeCase(c) && !isStreamCase(c) && (replayWrites || triggers.has(c))) : [];
  const live = new LiveReplay(target, selected, { headers: (c) => bindings.substHeaders(replayHeaders(c.headers, headers)), bindings });
  const cases = [];
  for (const c of writes.length ? all.filter((x) => selected.includes(x) || writes.includes(x)) : selected) {
    await live.before(c);
    if (writes.includes(c)) {
      try {
        const up = await forward(target, c.method, bindings.substUrl(c.url), bindings.substHeaders(replayHeaders(c.headers, headers)), c.bodyBase64 == null && bindings.active ? Buffer.from(bindings.substBody(c.body ?? ''), 'utf8') : decodeBody(c));
        bindings.learn(c.response.body, up.body.toString('utf8'));
      } catch {}
      continue;
    }
    let diff;
    const skip = (d) => (noise[c.line] ?? []).includes(d.at) || headerNoise.includes(d.at) || ignored(d.at, ignore) || bindings.explains(d);
    try {
      if (c.type === 'ws' || c.type === 'socketio' || c.response?.events) {
        diff = c.type === 'socketio' ? await replaySocketIo(target, c, { headers: bindings.substHeaders(replayHeaders(c.headers, headers)), skip, bindings }) : ((await live.diffs(c)).find((d) => !skip(d)) ?? null);
        cases.push(asResult(c, target, diff));
        if (bail && diff) break;
        continue;
      }
      const url = bindings.substUrl(c.url);
      const body = c.bodyBase64 == null && bindings.active ? Buffer.from(bindings.substBody(c.body ?? ''), 'utf8') : decodeBody(c);
      const up = await forward(target, c.method, url, bindings.substHeaders(replayHeaders(c.headers, headers)), body);
      const contentType = up.headers['content-type'] ?? null;
      let got;
      const echo = (s) => (recordedHost && recordedHost !== targetHost ? String(s).replaceAll(targetHost, recordedHost) : s);
      const upHeaders = Object.fromEntries(Object.entries(up.headers).map(([k, v]) => [k, Array.isArray(v) ? v.map(echo) : echo(v)]));
      if (c.response.bodyBase64 != null) got = { status: up.status, contentType, headers: upHeaders, bodyBase64: up.body.toString('base64') };
      else got = { status: up.status, contentType, headers: upHeaders, body: echo(up.body.toString('utf8')) };
      bindings.learn(c.response.body, got.body);
      diff = compare(c.response, got, { ignore, noise: [...(noise[c.line] ?? []), ...headerNoise], normalize: norm, explains: (d) => bindings.explains(d), graphql: !!graphqlOf(c), unordered: unordered(c) });
      if (!diff && c.db != null && dbDump) diff = compareDb(c.db, execSync(dbDump, { encoding: 'utf8', maxBuffer: 1 << 26 }), (d) => bindings.explains(d) || ignored(d.at, ignore));
    } catch (err) {
      diff = { kind: 'request', at: 'request', expected: 'a response', got: err.message };
    }
    cases.push(asResult(c, target, diff));
    if (bail && diff) break; // mutate only needs to know that something differs
  }
  live.close();
  let failures = cases.filter((c) => c.diff);
  // Differences a person accepted (fidelity pragmatic): not failures, but named in the verdict.
  const acceptedIds = new Map(accepted.map((a) => [a.id, a]));
  const acceptedHits = acceptedIds.size ? groupFailures(failures).filter((g) => acceptedIds.has(g.id)) : [];
  if (acceptedHits.length) {
    const ids = new Set(acceptedHits.map((g) => g.id));
    failures = failures.filter((f) => !ids.has(groupFailures([f])[0].id));
    for (const c of cases) if (c.diff && ids.has(groupFailures([c])[0].id)) c.accepted = true;
    loosened.push(`${acceptedHits.reduce((n, g) => n + g.count, 0)} case(s) in ${acceptedHits.length} accepted difference(s): ${acceptedHits.map((g) => `[${g.id}] ${acceptedIds.get(g.id).reason}`).join('; ')}`);
  }
  let heldOutStats = null;
  // Requests nobody recorded, answered live by legacy and the port: catches ports fitted to the recording.
  if (heldOut && legacy) {
    const h = await runHeldOut({ cases: selected, legacy, target, n: heldOut, seed, headers, ignore, normalize: norm, bindings, noise });
    checks.push({
      name: 'held-out',
      status: h.failures.length ? 'fail' : h.compared ? 'pass' : 'warn',
      detail: `${h.compared - h.failures.length}/${h.compared} fresh requests match legacy (seed ${h.seed}${h.skipped ? `, ${h.skipped} skipped: legacy unstable or down` : ''})`,
    });
    failures = [...failures, ...h.failures];
    heldOutStats = { compared: h.compared, failed: h.failures.length, seed: h.seed };
  } else if (!legacy) checks.push({ name: 'held-out', status: 'warn', detail: 'skipped: pass --legacy-url <url> to compare fresh requests with the legacy app live' });
  // fuzz runs later against the same port and needs the same bindings (the port's ids and tokens).
  if (bindings.map.size && !bail) fs.writeFileSync(bindingsFile(recording), JSON.stringify({ target, capture, map: Object.fromEntries(bindings.map) }) + '\n');
  const ok = selected.length > 0 && !failures.length && !checks.some((k) => k.status === 'fail');
  return { ok, total: cases.length, passed: cases.filter((c) => !c.diff).length, heldOut: heldOutStats, failures, groups: groupFailures(failures), cases, checks, loosened };
}

export function printGate(result) {
  console.log(result.loosened?.length ? `comparison loosened: ${result.loosened.join('; ')}` : 'comparison: exact');
  console.log('\nchecks');
  for (const k of result.checks) console.log(`  ${k.status.padEnd(5)} ${k.name.padEnd(14)} ${k.detail}`);
  console.log(`\n${result.passed}/${result.total} cases match`);
  const groups = result.groups ?? groupFailures(result.failures);
  if (groups.length) console.log(`${groups.length} distinct difference(s):`);
  for (const g of groups.slice(0, 15)) {
    const f = g.example;
    console.log(`- [${g.id}] ${g.kind}${g.class && g.class !== g.kind ? `/${g.class}` : ''} at ${g.at}  (${g.count} case${g.count > 1 ? 's' : ''}, e.g. ${f.graphql ? caseLabel(f) : `${f.method} ${f.url}`})`);
    console.log(`    expected ${JSON.stringify(f.diff.expected)}, got ${JSON.stringify(f.diff.got)}`);
    if (HINTS[g.class]) console.log(`    ${HINTS[g.class]}`);
    if (f.heldOut && f.graphql) console.log(`    fresh request: ${f.curl}`);
  }
  if (groups.length > 15) console.log(`  ... ${groups.length - 15} more`);
  const errorBody = result.failures.filter((f) => f.diff.kind === 'error-body').length;
  if (errorBody)
    console.log(`\n${errorBody} failure(s) differ only in the error body. \`nestjs-anything filter\` generates an exception filter that answers in the legacy error format.`);
}
