// ported from: Infrastructure/ValidatorActionFilter.cs (the JSON errors it lists come from System.Text.Json via MVC's input formatter)
// Reads a JSON request body the way the API always has, so clients get the same 422 answers for bodies it cannot read:
// one pass, first error wins, syntax errors at the offending byte, type errors after the token, paths like
// "$.user.email", case-insensitive property names, unknown properties skipped, the last duplicate wins.

// What a body may contain. `type` is the name clients see in "could not be converted to ..." messages.
// `positional`: the type is built from its constructor (a record), and then a wrong scalar inside it reports the
// record's own type instead of System.String.
export type Shape =
  | { kind: 'object'; type: string; positional?: boolean; fields: Record<string, Shape> }
  | { kind: 'string' }
  | { kind: 'strings' };

export class JsonBodyError extends Error {
  constructor(
    readonly path: string,
    readonly detail: string,
  ) {
    super(detail);
  }
}

const SPECIAL = new Set(['.', ' ', "'", '/', '"', '[', ']', '(', ')', '\t', '\n', '\r', '\f', '\b', '\\', '\u0085', '\u2028', '\u2029']);
const seg = (name: string) => ([...name].some((c) => SPECIAL.has(c)) ? `['${name}']` : `.${name}`);
const WS = ' \t\n\r';
const DELIM = ' \t\n\r,}]';

// Parses `text`; returns the bound value, or `null` for a JSON null. Throws JsonBodyError.
export function readJsonBody(text: string, root: Shape & { kind: 'object' }): Record<string, unknown> | null {
  let i = 0;
  const path: string[] = [];
  let skipping = 0; // inside an unknown property's value the path stays at that property
  const where = (at: number) => {
    const lineStart = text.lastIndexOf('\n', at - 1) + 1;
    const line = (text.slice(0, lineStart).match(/\n/g) ?? []).length;
    return `Path: $${path.join('')} | LineNumber: ${line} | BytePositionInLine: ${Buffer.byteLength(text.slice(lineStart, at))}.`;
  };
  const fail = (message: string, at: number): never => {
    throw new JsonBodyError(`$${path.join('')}`, `${message} ${where(at)}`);
  };
  const ws = () => {
    while (i < text.length && WS.includes(text[i])) i++;
  };
  const DEPTH = 'Expected depth to be zero at the end of the JSON payload. There is an open JSON object or array that should be closed.';
  const notConvertible = (type: string) => fail(`The JSON value could not be converted to ${type}.`, i);

  function str(): string {
    i++; // opening quote
    let out = '';
    for (;;) {
      if (i >= text.length) fail('Expected end of string, but instead reached end of data.', i);
      const c = text[i];
      if (c === '"') {
        i++;
        return out;
      }
      if (c.charCodeAt(0) < 0x20) fail(`'0x${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}' is invalid within a JSON string. The string should be correctly escaped.`, i);
      if (c === '\\') {
        i++;
        if (i >= text.length) fail('Expected end of string, but instead reached end of data.', i);
        const e = text[i];
        const simple: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
        if (e in simple) out += simple[e];
        else if (e === 'u') {
          for (let k = 1; k <= 4; k++) {
            if (i + k >= text.length) fail('Expected end of string, but instead reached end of data.', i + k);
            if (!/[0-9a-fA-F]/.test(text[i + k])) fail(`'${text[i + k]}' is not a hex digit following '\\u' within a JSON string. The string should be correctly escaped.`, i + k);
          }
          out += String.fromCharCode(parseInt(text.slice(i + 1, i + 5), 16));
          i += 4;
        } else fail(`'${e}' is an invalid escapable character within a JSON string. The string should be correctly escaped.`, i);
        i++;
        continue;
      }
      out += c;
      i++;
    }
  }

  function num() {
    const digit = () => i < text.length && text[i] >= '0' && text[i] <= '9';
    const need = (after: string) => {
      if (i >= text.length) fail("Expected a digit ('0'-'9'), but instead reached end of data.", i);
      if (!digit()) fail(`'${text[i]}' is invalid within a number, immediately after ${after}. Expected a digit ('0'-'9').`, i);
    };
    if (text[i] === '-') {
      i++;
      need("a sign character ('+' or '-')");
    }
    if (text[i] === '0') {
      i++;
      if (digit()) fail(`Invalid leading zero before '${text[i]}'.`, i);
    } else while (digit()) i++;
    if (text[i] === '.') {
      i++;
      need("a decimal point ('.')");
      while (digit()) i++;
    }
    if (text[i] === 'e' || text[i] === 'E') {
      i++;
      if (text[i] === '+' || text[i] === '-') {
        i++;
        need("a sign character ('+' or '-')");
      } else need("a sign character ('+' or '-')"); // sic: the API says "sign" here too
      while (digit()) i++;
    }
    if (i < text.length && !DELIM.includes(text[i])) fail(`'${text[i]}' is an invalid end of a number. Expected a delimiter.`, i);
  }

  function literal(word: 'true' | 'false' | 'null') {
    const start = i;
    for (let k = 0; k < word.length; k++, i++)
      if (text[i] !== word[k]) fail(`'${text.slice(start)}' is an invalid JSON literal. Expected the literal '${word}'.`, i);
  }

  // A value with its shape (undefined: an unknown property, read and dropped). `owner`: the object it belongs to.
  function value(shape: Shape | undefined, owner: (Shape & { kind: 'object' }) | undefined, atEnd: string): unknown {
    ws();
    if (i >= text.length) fail(atEnd, i);
    const c = text[i];
    const scalarType = shape?.kind === 'string' ? 'System.String' : 'System.String[]';
    const wrongScalar = () => notConvertible(owner?.positional ? owner.type : scalarType);
    if (c === '{') {
      i++;
      if (shape && shape.kind !== 'object') wrongScalar();
      return object(shape as (Shape & { kind: 'object' }) | undefined);
    }
    if (c === '[') {
      i++;
      if (shape?.kind === 'object') notConvertible(shape.type);
      if (shape?.kind === 'string') wrongScalar();
      return array(shape?.kind === 'strings');
    }
    if (c === '"') {
      const s = str();
      if (shape?.kind === 'object') notConvertible(shape.type);
      if (shape?.kind === 'strings') wrongScalar();
      return s;
    }
    if (c === 'n') return literal('null'), null;
    if (c === 't' || c === 'f') literal(c === 't' ? 'true' : 'false');
    else if (c === '-' || (c >= '0' && c <= '9')) num();
    else fail(`'${c}' is an invalid start of a value.`, i);
    if (shape?.kind === 'object') notConvertible(shape.type);
    if (shape) wrongScalar();
    return undefined;
  }

  function object(shape: (Shape & { kind: 'object' }) | undefined) {
    const out: Record<string, unknown> = {};
    ws();
    if (text[i] === '}') return i++, out;
    for (;;) {
      ws();
      if (i >= text.length) fail(DEPTH, i);
      if (text[i] !== '"') fail(`'${text[i]}' is an invalid start of a property name. Expected a '"'.`, i);
      const name = str();
      ws();
      if (i >= text.length) fail(DEPTH, i);
      if (text[i] !== ':') fail(`'${text[i]}' is invalid after a property name. Expected a ':'.`, i);
      i++;
      const key = shape ? Object.keys(shape.fields).find((k) => k.toLowerCase() === name.toLowerCase()) : undefined;
      if (!skipping) path.push(seg(name));
      if (!key) skipping++;
      const v = value(key ? shape!.fields[key] : undefined, shape, DEPTH);
      if (!key) skipping--;
      if (!skipping) path.pop();
      if (key) out[key] = v;
      ws();
      if (i >= text.length) fail(DEPTH, i);
      if (text[i] === '}') return i++, out;
      if (text[i] === ']') fail(`']' is invalid without a matching open.`, i);
      if (text[i] !== ',') fail(`'${text[i]}' is invalid after a value. Expected either ',', '}', or ']'.`, i);
      const comma = i++;
      ws();
      if (i >= text.length) fail('Expected start of a property name or value, but instead reached end of data.', comma);
      if (text[i] === '}') fail('The JSON object contains a trailing comma at the end which is not supported in this mode. Change the reader options.', i);
    }
  }

  function array(ofStrings: boolean) {
    const out: unknown[] = [];
    ws();
    if (i >= text.length) fail(DEPTH, i);
    if (text[i] === ']') return i++, out;
    for (let n = 0; ; n++) {
      if (!skipping) path.push(`[${n}]`);
      out.push(ofStrings ? element() : value(undefined, undefined, DEPTH));
      if (!skipping) path.pop();
      ws();
      if (i >= text.length) fail(DEPTH, i);
      if (text[i] === ']') return i++, out;
      if (text[i] === '}') fail(`'}' is invalid without a matching open.`, i);
      if (text[i] !== ',') fail(`'${text[i]}' is invalid after a value. Expected either ',', '}', or ']'.`, i);
      const comma = i++;
      ws();
      if (i >= text.length) fail('Expected start of a property name or value, but instead reached end of data.', comma);
      if (text[i] === ']') fail('The JSON array contains a trailing comma at the end which is not supported in this mode. Change the reader options.', i);
    }
  }
  // An item of a string list: a string or null; anything else names System.String.
  function element() {
    ws();
    if (text[i] === '{' || text[i] === '[') {
      i++;
      notConvertible('System.String');
    }
    const v = value(undefined, undefined, DEPTH);
    if (v !== null && typeof v !== 'string') {
      // value() read a number or literal without a shape: report it as the list's item type
      notConvertible('System.String');
    }
    return v;
  }

  ws();
  if (i >= text.length) fail('The input does not contain any JSON tokens. Expected the input to start with a valid JSON token, when isFinalBlock is true.', i);
  const result = value(root, undefined, DEPTH) as Record<string, unknown> | null;
  ws();
  if (i < text.length) fail(`'${text[i]}' is invalid after a single JSON value. Expected end of data.`, i);
  return result;
}
