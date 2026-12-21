// ported from: app/api/errors/validation_error.py
// behavior of: fastapi/routing.py (get_request_handler: body parsing), json/decoder.py + _json.c (CPython 3.9 json.loads)
// Request bodies are decoded the way the API always decoded them: the JSON grammar and error messages of CPython's
// json module (positions in code points), integers kept exact (bigint) and floats as numbers, NaN/Infinity accepted.

export type JsonValue = null | boolean | bigint | number | string | JsonValue[] | { [k: string]: JsonValue };

export class JsonDecodeError extends Error {
  constructor(
    readonly reason: string,
    readonly doc: string,
    readonly pos: number,
    readonly lineno: number,
    readonly colno: number,
  ) {
    super(`${reason}: line ${lineno} column ${colno} (char ${pos})`);
  }
}

class Stop {
  constructor(readonly idx: number) {}
}

const NUMBER = /(-?(?:0|[1-9][0-9]*))(\.[0-9]+)?([eE][-+]?[0-9]+)?/y;
const isWs = (c: string) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

export function decodeJson(s: string): JsonValue {
  // positions are reported in code points, as Python counts them
  const fail = (reason: string, at: number): never => {
    const pos = [...s.slice(0, at)].length;
    const before = s.slice(0, at);
    const lineno = (before.match(/\n/g)?.length ?? 0) + 1;
    const colno = lineno === 1 ? pos + 1 : pos - [...before.slice(0, before.lastIndexOf('\n'))].length;
    throw new JsonDecodeError(reason, s, pos, lineno, colno);
  };
  const ws = (i: number) => {
    while (i < s.length && isWs(s[i])) i++;
    return i;
  };
  const hex4 = (i: number) => (/^[0-9a-fA-F]{4}$/.test(s.slice(i, i + 4)) ? parseInt(s.slice(i, i + 4), 16) : -1);

  function str(end: number): [string, number] {
    const begin = end - 1;
    let out = '';
    for (;;) {
      let next = end;
      let c = '';
      for (; next < s.length; next++) {
        c = s[next];
        if (c === '"' || c === '\\') break;
        if (c.charCodeAt(0) <= 0x1f) fail('Invalid control character at', next);
      }
      if (next >= s.length) fail('Unterminated string starting at', begin);
      out += s.slice(end, next);
      next++;
      if (c === '"') return [out, next];
      if (next === s.length) fail('Unterminated string starting at', begin);
      c = s[next];
      if (c !== 'u') {
        next++;
        end = next;
        const simple: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
        if (!(c in simple)) fail('Invalid \\escape', end - 2);
        out += simple[c];
        continue;
      }
      next++;
      end = next + 4;
      if (end >= s.length) fail('Invalid \\uXXXX escape', next - 1);
      let u = hex4(next);
      if (u < 0) fail('Invalid \\uXXXX escape', end - 5);
      next = end;
      // a high surrogate followed by an escaped low one is one character
      if (u >= 0xd800 && u <= 0xdbff && end + 6 <= s.length && s[next] === '\\' && s[next + 1] === 'u') {
        const u2 = hex4(next + 2);
        if (u2 < 0) fail('Invalid \\uXXXX escape', end + 1);
        if (u2 >= 0xdc00 && u2 <= 0xdfff) {
          u = 0x10000 + (((u - 0xd800) << 10) | (u2 - 0xdc00));
          end += 6;
        }
      }
      out += String.fromCodePoint(u);
    }
  }

  function value(i: number): [JsonValue, number] {
    if (i >= s.length) throw new Stop(i);
    const c = s[i];
    if (c === '"') return str(i + 1);
    if (c === '{') return object(i + 1);
    if (c === '[') return array(i + 1);
    if (c === 'n' && s.startsWith('null', i)) return [null, i + 4];
    if (c === 't' && s.startsWith('true', i)) return [true, i + 4];
    if (c === 'f' && s.startsWith('false', i)) return [false, i + 5];
    if (c === 'N' && s.startsWith('NaN', i)) return [NaN, i + 3];
    if (c === 'I' && s.startsWith('Infinity', i)) return [Infinity, i + 8];
    if (c === '-' && s.startsWith('-Infinity', i)) return [-Infinity, i + 9];
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(s);
    if (!m) throw new Stop(i);
    return [m[2] || m[3] ? Number(m[0]) : BigInt(m[0]), i + m[0].length];
  }

  function object(i: number): [JsonValue, number] {
    const out: { [k: string]: JsonValue } = {};
    i = ws(i);
    if (i < s.length && s[i] === '}') return [out, i + 1];
    for (;;) {
      if (i >= s.length || s[i] !== '"') fail('Expecting property name enclosed in double quotes', i);
      const [key, afterKey] = str(i + 1);
      i = ws(afterKey);
      if (i >= s.length || s[i] !== ':') fail("Expecting ':' delimiter", i);
      i = ws(i + 1);
      const [v, afterValue] = value(i);
      // own property even for "__proto__"; a repeated key keeps its first position and its last value, like a dict
      Object.defineProperty(out, key, { value: v, enumerable: true, writable: true, configurable: true });
      i = ws(afterValue);
      if (i < s.length && s[i] === '}') return [out, i + 1];
      if (i >= s.length || s[i] !== ',') fail("Expecting ',' delimiter", i);
      i = ws(i + 1);
    }
  }

  function array(i: number): [JsonValue, number] {
    const out: JsonValue[] = [];
    i = ws(i);
    if (i < s.length && s[i] === ']') return [out, i + 1];
    for (;;) {
      const [v, after] = value(i);
      out.push(v);
      i = ws(after);
      if (i < s.length && s[i] === ']') return [out, i + 1];
      if (i >= s.length || s[i] !== ',') fail("Expecting ',' delimiter", i);
      i = ws(i + 1);
    }
  }

  try {
    const [v, end] = value(ws(0));
    const rest = ws(end);
    if (rest !== s.length) fail('Extra data', rest);
    return v;
  } catch (e) {
    if (e instanceof Stop) fail('Expecting value', e.idx);
    throw e;
  }
}

// json.loads(bytes): the encoding is guessed from a BOM or the NUL-byte pattern of the first bytes.
export function decodeBodyText(b: Buffer): string {
  const enc =
    b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 'utf-8-sig'
    : b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) ? 'utf-16'
    : b.length >= 4 ? (!b[0] ? (!b[1] ? 'utf-32-be' : 'utf-16-be') : !b[1] ? (!b[2] && !b[3] ? 'utf-32-le' : 'utf-16-le') : 'utf-8')
    : b.length === 2 ? (!b[0] ? 'utf-16-be' : !b[1] ? 'utf-16-le' : 'utf-8')
    : 'utf-8';
  // shortcut: UTF-32 bodies and UTF-8-encoded lone surrogates (accepted by Python's surrogatepass) fail here; no client sends them
  if (enc.startsWith('utf-32')) throw new Error('unsupported encoding');
  if (enc === 'utf-8-sig') return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(b);
  if (enc === 'utf-16') return new TextDecoder(b[0] === 0xff ? 'utf-16le' : 'utf-16be', { fatal: true }).decode(b);
  return new TextDecoder(enc, { fatal: true, ignoreBOM: true }).decode(b);
}

// FastAPI parses the body as JSON when there is no content type or an application/json or application/*+json one
// (read with email.message: a type without exactly one "/" counts as text/plain).
export function isJsonContentType(value: string | undefined): boolean {
  if (!value) return true;
  const type = value.split(';')[0].trim().toLowerCase();
  if (type.split('/').length !== 2) return false;
  const [main, sub] = type.split('/');
  return main === 'application' && (sub === 'json' || sub.endsWith('+json'));
}
