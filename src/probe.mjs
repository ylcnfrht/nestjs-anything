import fs from 'node:fs';
import path from 'node:path';
import { decodeBody, encodeBody, forward, isSafeCase, isStreamCase, readJsonl, replayHeaders } from './lib.mjs';
import { fieldPath, graphqlOf, graphqlRoutes, graphqlTraps, perturbGraphql, tagCase } from './graphql.mjs';
import { readLock } from './integrity.mjs';
import { toCurl } from './report.mjs';
import { keptHeaders } from './compare.mjs';
import { compare, noiseLike, unorderedIn } from './gate.mjs';
import { lockRecording } from './integrity.mjs';
import { walk } from './analyze.mjs';
import { describeSocket, pairMessages, subscriptionTraps } from './subscriptions.mjs';
import { converse, textDiffs } from './realtime.mjs';

// Inputs nobody records by hand. A route that only handles the happy path breaks on these.
export const INT_TRAPS = ['0', '-1', '-7', '2147483648', '9007199254740993', '99999999999999999999', '1.5', '007', 'abc'];
export const FLOAT_TRAPS = ['-0', '0.1', '0.30000000000000004', '1e21', '1e-7', 'NaN', 'Infinity'];
export const STRING_TRAPS = ['', 'İstanbul', 'ılık ırmak', 'straße', 'ÉCOLE', 'e\u0301', '👍🏽', '\u00a0x', 'a b', "O'Reilly", '<b>x</b>', '__proto__', '..'];
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

const shape = (v) => (/^-?\d+$/.test(v) ? 'int' : /^-?\d*\.\d+(e[+-]?\d+)?$/i.test(v) ? 'float' : 'string');
const trapsOf = (v) => ({ int: INT_TRAPS, float: FLOAT_TRAPS, string: STRING_TRAPS })[shape(v)];
// Dots are encoded too: URL resolution would turn /users/.. into another route.
const enc = (s) => encodeURIComponent(s).replace(/\./g, '%2E');
const dec = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
// Segments that hold data rather than name a resource: ones with digits (ids, uuids, dates), or ones that
// vary between recorded requests of the same shape (slugs). Changing a resource name only finds unknown routes.
let varying = new Set();
const dynamic = (seg, i, segs) => /\d/.test(seg) || varying.has(`${segs.length}:${segs.filter((_, j) => j !== i).join('/')}:${i}`);
export function learnVarying(cases) {
  const values = new Map();
  for (const c of cases) {
    const { segs } = splitUrl(c.url);
    segs.forEach((seg, i) => {
      const k = `${segs.length}:${segs.filter((_, j) => j !== i).join('/')}:${i}`;
      if (!values.has(k)) values.set(k, new Set());
      values.get(k).add(seg);
    });
  }
  varying = new Set([...values].filter(([, v]) => v.size > 1).map(([k]) => k));
}

function splitUrl(url) {
  const [pathname, query = ''] = url.split('?');
  const segs = pathname.split('/').slice(1);
  const params = query ? query.split('&').map((p) => p.split('=')) : [];
  return { segs, params };
}
const joinUrl = (segs, params) => '/' + segs.join('/') + (params.length ? '?' + params.map((p) => p.join('=')).join('&') : '');
// Group key: method + path with data segments blanked.
const groupOf = (c) => (graphqlOf(c) ? `GQL ${graphqlOf(c).op} ${graphqlOf(c).fields.join(',')}` : `${c.method} ${splitUrl(c.url).segs.map((s, i, a) => (dynamic(s, i, a) ? ':' : s)).join('/')}`);

// Deterministic trap requests derived from one recorded case.
// limit: stop adding once that many are made (a URL with thousands of params would make millions).
export function trapsFor(c, { unsafe = false, limit = Infinity, schema = null } = {}) {
  if (isStreamCase(c)) return []; // streams: replayed as recorded, not varied
  if (graphqlOf(c)) return graphqlTraps(c, { unsafe, schema }); // variables and documents, by the schema's types
  if (!SAFE.has(c.method) && !unsafe) return [];
  const { segs, params } = splitUrl(c.url);
  const out = [];
  segs.forEach((seg, i) => {
    if (!dynamic(seg, i, segs)) return;
    // '' and '..' in a path test the HTTP stack's URL normalization (Express 4 vs 5 differ), not the handler.
    for (const t of trapsOf(dec(seg))) if (t !== '' && t !== '..') out.push({ ...c, url: joinUrl(segs.with(i, enc(t)), params) });
  });
  for (const [i, [k, v = '']] of params.entries()) {
    if (out.length >= limit) break;
    for (const t of trapsOf(dec(v))) out.push({ ...c, url: joinUrl(segs, params.with(i, [k, enc(t)])) });
    out.push({ ...c, url: joinUrl(segs, params.toSpliced(i, 1)) });
    out.push({ ...c, url: joinUrl(segs, [...params, [k, v]]) }); // ?a=1&a=1: arrays or last-wins?
  }
  if (unsafe && c.body && /json/i.test(c.headers?.['content-type'] ?? '')) {
    let obj;
    try {
      obj = JSON.parse(c.body);
    } catch {}
    if (obj && typeof obj === 'object' && !Array.isArray(obj))
      for (const k of Object.keys(obj)) {
        const { [k]: _, ...without } = obj;
        for (const v of [without, { ...obj, [k]: null }, { ...obj, [k]: typeof obj[k] === 'number' ? 'x' : 0 }, { ...obj, [k]: 'İstanbul 👍🏽' }])
          out.push({ ...c, bodyBase64: undefined, body: JSON.stringify(v) });
      }
    for (const body of ['{', '{"a":1,}', '[]', '']) out.push({ ...c, bodyBase64: undefined, body });
  }
  return out;
}

const key = (c) => `${c.method} ${c.url} ${c.body ?? ''}`;

// Round-robin across route groups so one route with many params does not take the whole budget.
export function trapCases(cases, { unsafe = false, max = 300, unknownRoute = false, schema = null } = {}) {
  learnVarying(cases);
  const seen = new Set(cases.map(key));
  const groups = new Map();
  for (const c of cases) {
    if (isStreamCase(c)) continue;
    const g = groupOf(c);
    if (!groups.has(g)) groups.set(g, []);
    for (const t of trapsFor(c, { unsafe, limit: max, schema })) groups.get(g).push(t); // a spread push overflows the stack
  }
  const first = cases.find((c) => c.method === 'GET' && !isStreamCase(c)) ?? cases[0];
  const lists = [...groups.values()];
  // Unknown paths: under the strangler (`serve`) they go to legacy, so Nest never answers them. Probe them only
  // when Nest will run alone.
  if (first && unknownRoute) lists.push([{ ...first, method: 'GET', url: '/__nestjs-anything-missing', body: undefined }, { ...first, method: 'GET', url: '/__proto__', body: undefined }]);
  const out = [];
  for (let i = 0; out.length < max && lists.some((l) => i < l.length); i++)
    for (const l of lists) {
      const t = l[i];
      if (t && !seen.has(key(t)) && out.length < max) {
        seen.add(key(t));
        out.push(t);
      }
    }
  return out;
}

// bindings: the port's generated values (ids, tokens) in place of the recorded ones, for requests to the port.
export async function ask(target, c, headers, bindings) {
  const h = replayHeaders(c.headers, headers);
  // GraphQL variables are in the body (and ids in them belong to the legacy app), as in gate.
  const body = bindings && c.bodyBase64 == null && c.body ? Buffer.from(bindings.substBody(c.body), 'utf8') : decodeBody(c);
  const up = await forward(target, c.method, bindings ? bindings.substUrl(c.url) : c.url, bindings ? bindings.substHeaders(h) : h, body);
  return { status: up.status, contentType: up.headers['content-type'] ?? null, headers: keptHeaders(up.headers), ...encodeBody(up.body) };
}

// The port's answer with its own address written as the legacy app's (a redirect's absolute Location names the
// server that answered), so the two compare like gate compares the port with the recording.
export function asLegacyHost(answer, target, legacy) {
  const [from, to] = [new URL(target).host, new URL(legacy).host];
  if (from === to) return answer;
  const swap = (v) => (Array.isArray(v) ? v.map(swap) : typeof v === 'string' ? v.replaceAll(from, to) : v);
  return { ...answer, headers: Object.fromEntries(Object.entries(answer.headers ?? {}).map(([k, v]) => [k, swap(v)])), ...(answer.body != null ? { body: swap(answer.body) } : {}) };
}

// Ask the legacy app twice; keep the answer only if it is stable (a trap the app answers randomly says nothing).
// isNoise: fields known to be noise for this kind of request (an error timestamp) do not make it unstable.
export async function stableAnswer(target, c, headers, isNoise = () => false) {
  const a = await ask(target, c, headers);
  const b = await ask(target, c, headers);
  return compare(a, b, { explains: (d) => isNoise(d.at) }) ? null : a;
}

// Noise for fresh requests (held-out, fuzz): the calibrated noise of every recorded case of the same route, array
// indices generalized. A varied slug that hits a 404 gets the timestamp noise calibrated on a recorded 404 of that
// route; a longer page gets items[2].createdAt. Route: method, depth, and the positions that hold data
// in any recorded case of that shape (per case, "data" depends on its neighbours, so it is pooled here).
// Cases need their recording line (`line`).
export function routeNoise(cases, noise = {}) {
  learnVarying(cases);
  const headerNoise = noise.fresh ? [] : Object.values(noise).flat().filter((p) => p.startsWith('header:'));
  // The path as fetch sends it: "/a/b/%2E%2E" goes out as "/a/", and answers as that route.
  const sent = (url) => {
    try {
      return new URL(url, 'http://x').pathname.replace(/(.)\/$/, '$1'); // "/a/" answers as "/a" on most stacks
    } catch {
      return url;
    }
  };
  const shape = (c) => {
    const { segs } = splitUrl(sent(c.url));
    return [`${c.method} ${segs.length}`, segs];
  };
  const dataAt = new Map();
  for (const c of cases) {
    const [k, segs] = shape(c);
    if (!dataAt.has(k)) dataAt.set(k, new Set());
    segs.forEach((seg, i) => dynamic(seg, i, segs) && dataAt.get(k).add(i));
  }
  const route = (c) => {
    const [k, segs] = shape(c);
    return `${k} ${segs.map((seg, i) => (dataAt.get(k)?.has(i) ? ':' : seg)).join('/')}`;
  };
  // GraphQL: every operation shares the endpoint's route; paths are compared by field name, not alias.
  const named = (c, p) => (graphqlOf(c) ? fieldPath(c, p) : p);
  const byRoute = new Map();
  for (const c of cases) if (noise[c.line]?.length) byRoute.set(route(c), [...(byRoute.get(route(c)) ?? []), ...noise[c.line].map((p) => named(c, p))]);
  // Fields noisy in every recorded answer that has them (an error page's timestamp, a createdAt): noise on any route,
  // so a varied request that reaches an error page no recorded case of its route reached is not failed on its clock.
  const gen = (p) => p.replace(/\[\d+\]/g, '[]');
  const seen = new Map();
  const noisy = new Map();
  for (const c of cases) {
    const body = tryJson(c.response?.body);
    const flagged = new Set((noise[c.line] ?? []).map((p) => gen(named(c, p))));
    for (const p of new Set(leafPaths(body).map((p) => named(c, p)))) {
      seen.set(p, (seen.get(p) ?? 0) + 1);
      if (flagged.has(p)) noisy.set(p, (noisy.get(p) ?? 0) + 1);
    }
  }
  const always = [...seen].filter(([p, n]) => n >= 2 && noisy.get(p) === n).map(([p]) => p);
  return (v) => {
    const like = noiseLike([...(byRoute.get(route(v)) ?? []), ...headerNoise, ...always]);
    return (at) => like(named(v, at));
  };
}

// The legacy GraphQL schema (types for variable traps), from the folder the recording was made from.
export function legacySchema(recording) {
  const dir = readLock(recording)?.legacy;
  if (!dir || !fs.existsSync(dir)) return null;
  const files = walk(dir, ['.graphqls', '.graphql', '.gql']);
  return files.length ? graphqlRoutes(dir, [], files).schema : null;
}

const sameMessages = (a, b) => {
  const [x, y] = [a, b].map((c) => c.messages.filter((m) => m.dir === 'in'));
  return pairMessages(a, x, y).every(({ at, e, g }) => e?.text != null && g?.text != null && !textDiffs(e.text, g.text, at).length);
};

// `traps`: record legacy answers to generated trap requests and append them to the recording.
export async function recordTraps({ recording, target, unsafe = false, max = 300, unknownRoute = false, headers = {} }) {
  const cases = readJsonl(recording);
  const schema = legacySchema(recording);
  const candidates = trapCases(cases, { unsafe, max, unknownRoute, schema });
  let kept = 0;
  let unstable = 0;
  const lines = [];
  for (const c of candidates) {
    let response;
    try {
      response = await stableAnswer(target, c, headers);
    } catch {
      response = null;
    }
    if (!response) {
      unstable++;
      continue;
    }
    const { response: _, line: __, ...req } = c;
    lines.push(JSON.stringify({ ...tagCase(req), source: 'trap', response }));
    kept++;
  }
  // Subscriptions over WebSocket: documents and variables the schema refuses, each on a connection of its own.
  const seen = new Set();
  const sockets = cases.filter((c) => c.type === 'ws' && describeSocket(c)).flatMap((c) => subscriptionTraps(c, { schema })).filter((c) => {
    const k = `${c.headers?.['sec-websocket-protocol'] ?? ''} ${c.messages.at(-1).text}`;
    return !seen.has(k) && seen.add(k);
  }).slice(0, max);
  for (const c of sockets) {
    const [a, b] = await Promise.all([0, 1].map(() => converse(target, c, replayHeaders(c.headers, headers)).catch(() => null)));
    const same = a && b && a.response.status === b.response.status && a.close?.code === b.close?.code && sameMessages(a, b);
    if (!same) {
      unstable++;
      continue;
    }
    lines.push(JSON.stringify({ ...tagCase(a), source: 'trap' }));
    kept++;
  }
  if (lines.length) fs.appendFileSync(recording, lines.join('\n') + '\n');
  const locked = lockRecording(recording, {});
  return { candidates: candidates.length + sockets.length, kept, unstable, locked };
}

const tryJson = (t) => {
  try {
    return JSON.parse(t ?? '');
  } catch {
    return undefined;
  }
};
// "$.a[].b" for every scalar in a JSON value (array indices generalized).
function leafPaths(v, at = '$', out = []) {
  if (Array.isArray(v)) v.forEach((x) => leafPaths(x, `${at}[]`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) leafPaths(x, `${at}.${k}`, out);
  else if (v !== undefined) out.push(at);
  return out;
}

// mulberry32: small, seeded, reproducible.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One random change to a recorded safe request: a nearby id, a flipped character, a dropped parameter.
export function perturb(c, r) {
  if (graphqlOf(c)) return perturbGraphql(c, r);
  const { segs, params } = splitUrl(c.url);
  const spots = [...segs.map((s, i) => (dynamic(s, i, segs) ? ['seg', i] : null)), ...params.map((_, i) => ['param', i])].filter(Boolean);
  if (!spots.length) return null;
  const [where, i] = spots[Math.floor(r() * spots.length)];
  const val = dec(where === 'seg' ? segs[i] : params[i][1] ?? '');
  const pick = (l) => l[Math.floor(r() * l.length)];
  let next;
  if (where === 'param' && r() < 0.2) return { ...c, url: joinUrl(segs, params.toSpliced(i, 1)) };
  if (shape(val) === 'int') next = pick([String(BigInt(val) + 1n), String(BigInt(val) - 1n), String(-BigInt(val)), String(Math.floor(r() * 1000))]);
  else if (val.length) {
    // By code point, so an emoji is never split into a lone surrogate.
    const cs = Array.from(val);
    const j = Math.floor(r() * cs.length);
    next = pick([cs.toSpliced(j, 1).join(''), cs.with(j, String.fromCharCode(97 + Math.floor(r() * 26))).join(''), val.toUpperCase(), val + cs[j]]);
  } else next = pick(STRING_TRAPS);
  return where === 'seg' ? { ...c, url: joinUrl(segs.with(i, enc(next)), params) } : { ...c, url: joinUrl(segs, params.with(i, [params[i][0], enc(next)])) };
}

// Held-out: fresh requests the port has never seen, answered live by legacy and by the port.
// Nothing is saved; the seed is printed so a failure can be reproduced.
// bindings and noise come from the gate: requests to the port carry the port's ids and tokens, and fields calibrated
// as noise in the recorded case a request was derived from (timestamps) are skipped there too.
export async function heldOut({ cases, legacy, target, n = 30, seed = Date.now() % 1e9, headers = {}, ignore = [], normalize = new Set(), bindings, noise = {} }) {
  const noiseOf = routeNoise(cases, noise);
  const unordered = unorderedIn(noise);
  const r = rng(seed);
  const safe = cases.filter((c) => isSafeCase(c) && !isStreamCase(c));
  const seen = new Set(cases.map(key));
  const failures = [];
  let compared = 0;
  let skipped = 0;
  for (let tries = 0; compared + skipped < n && tries < n * 10 && safe.length; tries++) {
    const v = perturb(safe[Math.floor(r() * safe.length)], r);
    if (!v || seen.has(key(v))) continue;
    seen.add(key(v));
    try {
      const isNoise = noiseOf(v);
      const expected = await stableAnswer(legacy, v, headers, isNoise);
      if (!expected) {
        skipped++;
        continue;
      }
      const got = asLegacyHost(await ask(target, v, headers, bindings), target, legacy);
      compared++;
      const diff = compare(expected, got, { ignore, normalize, explains: (d) => isNoise(d.at) || !!bindings?.explains(d), graphql: !!graphqlOf(v), unordered: unordered(v) });
      if (diff) failures.push({ line: null, heldOut: true, method: v.method, url: v.url, ...(graphqlOf(v) ? { graphql: graphqlOf(v) } : {}), curl: toCurl(target, v), diff });
    } catch {
      skipped++;
    }
  }
  return { seed, compared, skipped, failures };
}
