import crypto from 'node:crypto';

// JSON.parse loses what clients can see: key order (integer-like keys jump first), int vs float
// (`1.0` vs `1`) and integers above 2^53. This parser keeps all three.
export class JObj {
  constructor(entries) {
    this.entries = entries;
  }
  get(k) {
    return this.entries.find(([key]) => key === k)?.[1];
  }
  has(k) {
    return this.entries.some(([key]) => key === k);
  }
}
export class JNum {
  constructor(raw) {
    this.raw = raw;
  }
}

export function parseJson(text) {
  let i = 0;
  const ws = () => {
    while (i < text.length && ' \t\n\r'.includes(text[i])) i++;
  };
  const fail = () => {
    throw new SyntaxError(`bad JSON at ${i}`);
  };
  const value = () => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      const entries = [];
      ws();
      if (text[i] === '}') return i++, new JObj(entries);
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        const k = str();
        ws();
        if (text[i++] !== ':') fail();
        entries.push([k, value()]);
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === '}') return i++, new JObj(entries);
        else fail();
      }
    }
    if (c === '[') {
      i++;
      const arr = [];
      ws();
      if (text[i] === ']') return i++, arr;
      for (;;) {
        arr.push(value());
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === ']') return i++, arr;
        else fail();
      }
    }
    if (c === '"') return str();
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
    if (m && m[0]) return (i += m[0].length), new JNum(m[0]);
    for (const [lit, v] of [['true', true], ['false', false], ['null', null]]) if (text.startsWith(lit, i)) return (i += lit.length), v;
    return fail();
  };
  const str = () => {
    const start = i;
    i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (i >= text.length) fail();
    i++;
    return JSON.parse(text.slice(start, i));
  };
  const v = value();
  ws();
  if (i !== text.length) fail();
  return v;
}

export function tryParse(text) {
  try {
    return { ok: true, value: parseJson(text) };
  } catch {
    return { ok: false };
  }
}

// Back to plain JS for printing.
export const plain = (v) => (v instanceof JObj ? Object.fromEntries(v.entries.map(([k, x]) => [k, plain(x)])) : v instanceof JNum ? Number(v.raw) : Array.isArray(v) ? v.map(plain) : v);

const isInt = (raw) => /^-?\d+$/.test(raw);
const numClass = (a, b) => {
  if (a === b) return null;
  if (isInt(a) && isInt(b)) return BigInt(a) === BigInt(b) ? null : Number(a) === Number(b) ? 'number-precision' : 'value';
  if (Number(a) !== Number(b)) return 'value';
  return isInt(a) === isInt(b) ? null : 'number-format';
};
const kindOf = (v) => (v === null ? 'null' : v instanceof JObj ? 'object' : v instanceof JNum ? 'number' : Array.isArray(v) ? 'array' : typeof v);
function stringClass(a, b) {
  if (a.toLowerCase() === b.toLowerCase()) return 'letter-case';
  if (a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()) return 'whitespace';
  if (a.normalize('NFC') === b.normalize('NFC')) return 'unicode';
  return 'value';
}

// Lists of plain values that differ: [{ at, same, length }], "$.a[0].tags"; same: the same values in another order.
export function listDiffs(a, b, at = '$', out = []) {
  if (Array.isArray(a) && Array.isArray(b)) {
    const scalar = (x) => x === null || typeof x !== 'object' || x instanceof JNum;
    const [sa, sb] = [a, b].map((l) => l.map((x) => JSON.stringify(plain(x))));
    if (a.every(scalar) && b.every(scalar) && sa.join() !== sb.join()) out.push({ at, same: [...sa].sort().join() === [...sb].sort().join(), length: Math.max(a.length, b.length) });
    for (let i = 0; i < Math.min(a.length, b.length); i++) listDiffs(a[i], b[i], `${at}[${i}]`, out);
  } else if (a instanceof JObj && b instanceof JObj) for (const [k, v] of a.entries) if (b.has(k)) listDiffs(v, b.get(k), `${at}.${k}`, out);
  return out;
}

// Every differing path between two parsed values. opts.normalize: Set of 'key-order' | 'numbers'.
// opts.unordered(at): this list's order is known to be random in the legacy app; its values are compared as a set.
export function allDiffs(a, b, at = '$', out = [], opts = {}) {
  const norm = opts.normalize ?? new Set();
  const push = (cls, expected, got) => out.push({ at, class: cls, expected: plain(expected), got: plain(got) });
  const [ka, kb] = [kindOf(a), kindOf(b)];
  if (ka !== kb) return push(a === null || b === null ? 'null-vs-value' : 'type', a, b), out;
  if (ka === 'number') {
    const c = numClass(a.raw, b.raw);
    // Raw text where the difference is in how the number is written; a plain number otherwise.
    const show = (raw) => (c === 'value' && Number.isSafeInteger(Number(raw)) || (c === 'value' && !/^-?\d+$/.test(raw)) ? Number(raw) : raw);
    if (c && !(norm.has('numbers') && c === 'number-format')) out.push({ at, class: c, expected: show(a.raw), got: show(b.raw) });
    return out;
  }
  if (ka === 'string') {
    if (a !== b) push(stringClass(a, b), a, b);
    return out;
  }
  if (ka === 'array') {
    if (opts.unordered?.(at)) [a, b] = [a, b].map((l) => [...l].sort((x, y) => (JSON.stringify(plain(x)) < JSON.stringify(plain(y)) ? -1 : 1)));
    if (a.length !== b.length) out.push({ at: `${at}.length`, class: 'length', expected: a.length, got: b.length });
    for (let i = 0; i < Math.min(a.length, b.length); i++) allDiffs(a[i], b[i], `${at}[${i}]`, out, opts);
    return out;
  }
  if (ka === 'object') {
    const keysA = a.entries.map(([k]) => k);
    const keysB = b.entries.map(([k]) => k);
    for (const k of keysA) {
      const p = `${at}.${k}`;
      if (!b.has(k)) out.push({ at: p, class: a.get(k) === null ? 'null-vs-missing' : 'missing-field', expected: plain(a.get(k)), got: undefined });
      else allDiffs(a.get(k), b.get(k), p, out, opts);
    }
    for (const k of keysB) if (!a.has(k)) out.push({ at: `${at}.${k}`, class: b.get(k) === null ? 'null-vs-missing' : 'extra-field', expected: undefined, got: plain(b.get(k)) });
    const common = keysA.filter((k) => b.has(k));
    if (!norm.has('key-order') && common.join('\0') !== keysB.filter((k) => a.has(k)).join('\0'))
      out.push({ at, class: 'key-order', expected: keysA, got: keysB });
    return out;
  }
  if (a !== b) push('value', a, b);
  return out;
}

// Headers that differ on every response or are recomputed by any server.
export const HEADER_SKIP = new Set(['date', 'server', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-encoding', 'content-type', 'x-powered-by', 'server-timing', 'via', 'age', 'upgrade', 'sec-websocket-accept']);
// Present with any value.
export const HEADER_PRESENCE = new Set(['etag', 'last-modified']);
// Token lists whose order means nothing (Fetch/HTTP): compared as sets, since servers often build them from hash
// sets (rocket_cors lists the allowed methods in another order in every process).
const LIST_HEADERS = new Set(['access-control-allow-methods', 'access-control-allow-headers', 'access-control-expose-headers', 'allow', 'vary']);
const sameList = (a, b) => {
  const set = (v) => String(v).split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).sort().join(',');
  return set(a) === set(b);
};
export const keptHeaders = (headers = {}) => Object.fromEntries(Object.entries(headers).filter(([k]) => !HEADER_SKIP.has(k.toLowerCase())).map(([k, v]) => [k.toLowerCase(), v]));

// -> [{ at: 'header:<name>', class, expected, got }]
export function headerDiffs(expected, got) {
  const out = [];
  const e = keptHeaders(expected);
  const g = keptHeaders(got);
  for (const [k, v] of Object.entries(e)) {
    if (!(k in g)) out.push({ at: `header:${k}`, class: 'missing-header', expected: v, got: undefined });
    else if (!HEADER_PRESENCE.has(k) && String(v) !== String(g[k]) && !(LIST_HEADERS.has(k) && sameList(v, g[k]))) out.push({ at: `header:${k}`, class: 'header-value', expected: v, got: g[k] });
  }
  for (const k of Object.keys(g)) if (!(k in e)) out.push({ at: `header:${k}`, class: 'extra-header', expected: undefined, got: g[k] });
  return out;
}

// One line per distinct difference: 40 failures from one bug read as one group.
export function groupFailures(failures) {
  const groups = new Map();
  for (const f of failures) {
    const at = String(f.diff.at).replace(/\[\d+\]/g, '[]');
    const key = `${f.diff.kind}|${f.diff.class ?? ''}|${at}`;
    if (!groups.has(key))
      groups.set(key, { id: crypto.createHash('sha1').update(key).digest('hex').slice(0, 6), kind: f.diff.kind, class: f.diff.class, at, count: 0, example: f });
    groups.get(key).count++;
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
}

// GraphQL answers are JSON, compared strictly; these name what a difference means in GraphQL terms.
export function graphqlClass(at, cls) {
  if (at === '$' && cls === 'key-order') return 'gql-key-order';
  if (at === '$.errors') return ['missing-field', 'extra-field', 'null-vs-missing'].includes(cls) ? 'gql-errors-presence' : null;
  if (at === '$.errors.length') return 'gql-error-count';
  if (at === '$.data') return cls === 'null-vs-missing' || cls === 'null-vs-value' ? 'gql-data-null' : cls === 'missing-field' || cls === 'extra-field' ? 'gql-data-presence' : null;
  const m = /^\$\.errors\[\d+\](?:\.(message|path|locations|extensions)(.*))?$/.exec(at);
  if (m && !m[1]) return cls === 'key-order' ? 'gql-error-shape' : null;
  if (m) return m[1] === 'extensions' ? (/^\.(classification|code|errorType)$/.test(m[2]) && !/field|missing/.test(cls) ? 'gql-error-code' : 'gql-error-shape') : { message: 'gql-error-message', path: 'gql-error-path', locations: 'gql-error-locations' }[m[1]];
  if (at.startsWith('$.data.') && cls === 'key-order') return 'gql-selection-order';
  return null;
}

// What to do about a class of difference, for people and agents.
export const HINTS = {
  'key-order': 'Build the response object with keys in the legacy order (or pass --normalize key-order if clients do not care).',
  'number-format': 'The legacy app writes this number differently (e.g. 1.0 vs 1, 1e21). Match it, or pass --normalize numbers.',
  'number-precision': 'Integer above 2^53 lost precision: keep it as a string or BigInt and serialize it exactly.',
  'null-vs-missing': 'One side sends null, the other omits the field. Clients treat these differently.',
  'missing-field': 'The port omits a field the legacy app sends.',
  'extra-field': 'The port sends a field the legacy app does not (Nest DTO/entity leaking?).',
  'letter-case': 'Same text, different letter case.',
  whitespace: 'Same text, different whitespace.',
  unicode: 'Same text in a different Unicode normalization form.',
  'missing-header': 'The legacy app sends this header; set it with @Header() or res.setHeader().',
  'extra-header': "The port sends a header the legacy app does not. Express adds ETag by default: app.set('etag', false) if legacy has none.",
  'header-value': 'Header value differs.',
  'gql-errors-presence': 'One side answers with "errors", the other without: the port resolves (or fails) where the legacy does not. Compare the resolver and the validation of this operation.',
  'gql-data-presence': 'One side sends "data", the other does not. graphql-js and graphql-java leave "data" out when the document fails validation, and send "data": null when the operation cannot start (unknown operationName).',
  'gql-data-null': '"data": null on one side, missing or an object on the other: an error before execution vs during it, or a non-null field that failed and nulled its parent.',
  'gql-error-count': 'A different number of GraphQL errors: the engines run different validation rules, or one stops at the first error.',
  'gql-error-message': 'The GraphQL error message differs. graphql-js words syntax and validation errors differently from graphql-java/DGS: translate them in formatError, in one named place.',
  'gql-error-path': 'The error "path" differs: the error is raised in another resolver (a field resolver vs the root one), or the list index is different.',
  'gql-error-locations': 'The error "locations" differ: present vs missing ([] in DGS for resolver errors), or another line/column in the document.',
  'gql-error-code': 'extensions.classification / errorType / code differs: map the error kinds in formatError the way the legacy does (DGS: ValidationError, InvalidSyntax, INTERNAL, UNAUTHENTICATED, BAD_REQUEST).',
  'gql-error-shape': 'The GraphQL error object has other keys or another key order (message, locations, path, extensions); Apollo adds extensions.code and stacktrace unless formatError replaces the object.',
  'gql-key-order': 'Top-level key order differs: DGS/graphql-java and Apollo write "errors" before "data"; match the recording.',
  'missing-message': 'The legacy app sent a message here, the port did not: the event is not published, is filtered out, or comes later than the next request.',
  'extra-message': 'The port sent a message the legacy app did not: a missing filter, or the subscription went on after the client ended it.',
  'gql-selection-order': 'Keys must follow the selection set of the query: return the fields the query asks for, in its order (the GraphQL engine does this unless the answer is built by hand).',
};
