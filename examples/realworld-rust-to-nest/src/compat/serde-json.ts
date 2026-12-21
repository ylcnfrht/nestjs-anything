// ported from: src/routes/users.rs, src/routes/articles.rs, src/database/users.rs, src/database/articles.rs
// behavior of: Rocket 0.5 Json<T> data guard = serde_json::from_str into #[derive(Deserialize)] structs
// Compat, not JSON.parse + class-transformer: the recording proves three serde rules those do not have.
// - a repeated key of a struct field is an error ("duplicate field"), JSON.parse keeps the last one
//   (recorded: POST /api/users "a repeated key" and "a repeated root key" -> 422);
// - a struct can also be read from a JSON array, one element per field in declaration order
//   (POST /api/users "user is a list of three strings" -> 200);
// - serde_json refuses lone UTF-16 surrogate escapes, JSON.parse lets them through (-> 400).
// Syntax errors throw JsonSyntaxError (400), wrong shapes throw JsonDataError (422).

export class JsonSyntaxError extends Error {}
export class JsonDataError extends Error {}

const duplicates = new WeakMap<object, Set<string>>();

// serde_json's grammar (RFC 8259, whitespace = space, tab, LF, CR), remembering repeated keys per object.
export function parseJson(text: string): unknown {
  let i = 0;
  const fail = (): never => {
    throw new JsonSyntaxError(`invalid JSON at ${i}`);
  };
  const ws = () => {
    while (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r') i++;
  };
  const hex4 = () => {
    const h = text.slice(i, i + 4);
    if (!/^[0-9a-fA-F]{4}$/.test(h)) fail();
    i += 4;
    return parseInt(h, 16);
  };
  const string = (): string => {
    i++; // opening quote
    let out = '';
    for (;;) {
      const c = text[i];
      if (c === undefined || c < ' ') fail();
      if (c === '"') return i++, out;
      if (c !== '\\') {
        out += c;
        i++;
        continue;
      }
      const e = text[++i];
      i++;
      if (e === 'u') {
        const u = hex4();
        if (u >= 0xdc00 && u <= 0xdfff) fail(); // lone trailing surrogate
        if (u >= 0xd800 && u <= 0xdbff) {
          if (text.slice(i, i + 2) !== '\\u') fail(); // lone leading surrogate
          i += 2;
          const lo = hex4();
          if (lo < 0xdc00 || lo > 0xdfff) fail();
          out += String.fromCharCode(u, lo);
        } else out += String.fromCharCode(u);
      } else {
        const m = ({ '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' } as Record<string, string>)[e];
        if (m === undefined) fail();
        out += m;
      }
    }
  };
  const value = (): unknown => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      const obj: Record<string, unknown> = {};
      const seen = new Set<string>();
      ws();
      if (text[i] === '}') return i++, obj;
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        const k = string();
        ws();
        if (text[i++] !== ':') fail();
        const v = value();
        if (seen.has(k)) duplicates.set(obj, (duplicates.get(obj) ?? new Set()).add(k));
        seen.add(k);
        Object.defineProperty(obj, k, { value: v, enumerable: true, writable: true, configurable: true });
        ws();
        if (text[i] === ',') i++;
        else if (text[i] === '}') return i++, obj;
        else fail();
      }
    }
    if (c === '[') {
      i++;
      const arr: unknown[] = [];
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
    if (c === '"') return string();
    for (const [word, v] of [['true', true], ['false', false], ['null', null]] as const) if (text.startsWith(word, i)) return (i += word.length), v;
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) fail();
    i += m![0].length;
    return Number(m![0]); // past f64 only matters for a typed number field, and no struct here has one
  };
  const v = value();
  ws();
  if (i !== text.length) fail(); // trailing characters
  return v;
}

export type FieldKind = 'string' | 'option<string>' | 'vec<string>' | 'struct';
export type StructSpec = { fields: [name: string, kind: FieldKind, inner?: StructSpec][] };

const isString = (v: unknown) => typeof v === 'string';
// One #[derive(Deserialize)] struct: from an object (unknown keys ignored, Option fields may be missing or null)
// or from an array of exactly one value per field. Returns a plain object with every field set.
export function readStruct(value: unknown, spec: StructSpec): Record<string, unknown> {
  let entries: [string, unknown, boolean][];
  if (Array.isArray(value)) {
    if (value.length !== spec.fields.length) throw new JsonDataError('invalid length');
    entries = spec.fields.map(([name], n) => [name, value[n], true]);
  } else if (value !== null && typeof value === 'object') {
    const dup = duplicates.get(value);
    const obj = value as Record<string, unknown>;
    entries = spec.fields.map(([name]) => {
      if (dup?.has(name)) throw new JsonDataError(`duplicate field ${name}`);
      return [name, obj[name], Object.prototype.hasOwnProperty.call(obj, name)];
    });
  } else throw new JsonDataError('invalid type');
  const out: Record<string, unknown> = {};
  spec.fields.forEach(([name, kind, inner], n) => {
    const [, v, present] = entries[n];
    if (kind === 'option<string>') {
      if (v != null && !isString(v)) throw new JsonDataError(`invalid type: ${name}`);
      out[name] = v ?? undefined;
      return;
    }
    if (!present) throw new JsonDataError(`missing field ${name}`);
    if (kind === 'string' && !isString(v)) throw new JsonDataError(`invalid type: ${name}`);
    if (kind === 'vec<string>' && !(Array.isArray(v) && v.every(isString))) throw new JsonDataError(`invalid type: ${name}`);
    out[name] = kind === 'struct' ? readStruct(v, inner!) : v;
  });
  return out;
}
