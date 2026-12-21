// ported from: app/api/dependencies/articles.py, app/api/routes/articles/articles_common.py, app/models/schemas/articles.py
// behavior of: pydantic/validators.py (str_validator, int_validator), CPython 3.9 str.strip/repr/int(), urllib/parse.py
// Text rules the API applies to input, as the original implementation (Python 3.9 + pydantic 1.9) applied them.

// str.isspace() characters, which str.strip() removes and int() skips
export const SPACE_CLASS = '\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const STRIP = new RegExp(`^[${SPACE_CLASS}]+|[${SPACE_CLASS}]+$`, 'g');
export const strip = (s: string) => s.replace(STRIP, '');
export const codePoints = (s: string) => [...s].length;

// repr(float): shortest round-trip digits, fixed notation for exponents -4..15, at least one decimal.
export function floatRepr(x: number): string {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const [mant, e] = x.toExponential().split('e');
  const exp = Number(e);
  const neg = mant.startsWith('-');
  const digits = mant.replace(/^-/, '').replace('.', '');
  let out: string;
  if (exp >= -4 && exp < 16) {
    if (exp < 0) out = `0.${'0'.repeat(-exp - 1)}${digits}`;
    else if (digits.length <= exp + 1) out = `${digits}${'0'.repeat(exp + 1 - digits.length)}.0`;
    else out = `${digits.slice(0, exp + 1)}.${digits.slice(exp + 1)}`;
  } else out = `${digits[0]}${digits.length > 1 ? `.${digits.slice(1)}` : ''}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  return neg ? `-${out}` : out;
}

// A JSON value as a str field: numbers and booleans become their Python str(); anything else is not a string.
export function asText(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number') return floatRepr(v);
  if (typeof v === 'boolean') return v ? 'True' : 'False';
  return undefined;
}

// Unicode decimal digit value: digits come in runs of ten consecutive code points starting at zero.
function digitValue(ch: string): number {
  const cp = ch.codePointAt(0)!;
  if (cp < 128) return cp - 48;
  let start = cp;
  while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
  return (cp - start) % 10;
}

// int(text): surrounding whitespace, a sign, any Unicode decimal digits, single underscores between digits.
const INTEGER = new RegExp(`^[${SPACE_CLASS}]*([+-]?)(\\p{Nd}+(?:_\\p{Nd}+)*)[${SPACE_CLASS}]*$`, 'u');
export function parseInteger(text: string): bigint | null {
  const m = INTEGER.exec(text);
  if (!m) return null;
  const n = BigInt([...m[2].replace(/_/g, '')].map((c) => String(digitValue(c))).join(''));
  return m[1] === '-' ? -n : n;
}

// repr(str): single quotes unless the text has ' and no ", escapes for backslash, the quote and non-printables.
export function textRepr(s: string): string {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = q;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (ch === q || ch === '\\') out += `\\${ch}`;
    else if (ch === '\t') out += '\\t';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch !== ' ' && /[\p{C}\p{Z}]/u.test(ch))
      out += cp < 0x100 ? `\\x${cp.toString(16).padStart(2, '0')}` : cp < 0x10000 ? `\\u${cp.toString(16).padStart(4, '0')}` : `\\U${cp.toString(16).padStart(8, '0')}`;
    else out += ch;
  }
  return out + q;
}

// urllib.parse.unquote(s, errors='replace'): %XX in ASCII runs decoded as UTF-8, broken sequences become U+FFFD.
export function unquote(s: string): string {
  if (!s.includes('%')) return s;
  return s.replace(/[\x00-\x7f]+/g, (run) => {
    const bytes: number[] = [];
    const parts = run.split('%');
    for (const ch of parts[0]) bytes.push(ch.charCodeAt(0));
    for (const item of parts.slice(1)) {
      const hex = /^[0-9a-fA-F]{2}/.test(item);
      if (hex) bytes.push(parseInt(item.slice(0, 2), 16));
      for (const ch of hex ? item.slice(2) : `%${item}`) bytes.push(ch.charCodeAt(0));
    }
    return new TextDecoder('utf-8').decode(Uint8Array.from(bytes));
  });
}

// Starlette QueryParams: parse_qsl(keep_blank_values=True) of the raw query; with a repeated name the last value wins.
export function queryParams(rawQuery: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of rawQuery.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const [name, value] = eq < 0 ? [pair, ''] : [pair.slice(0, eq), pair.slice(eq + 1)];
    out.set(unquote(name.replace(/\+/g, ' ')), unquote(value.replace(/\+/g, ' ')));
  }
  return out;
}
