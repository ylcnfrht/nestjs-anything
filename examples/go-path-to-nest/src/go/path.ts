// Go's standard library "path" package (go1.27.4 src/path/path.go and match.go), ported line by line.
// Go strings are bytes, not UTF-16: every string here is a "byte string" (one char per byte, codes 0-255,
// what Buffer#toString('latin1') gives), so indexing and lengths match Go exactly, including invalid UTF-8.

// NEST_VARIANT=wrong: a Clean that does not collapse "..": the deliberate mistake for scripts/try-go-path.mjs.
const WRONG = process.env.NEST_VARIANT === 'wrong';

export const RUNE_ERROR = 0xfffd;

// utf8.DecodeRuneInString: [rune, size]; (RuneError, 1) for any invalid or short sequence, (RuneError, 0) at the end.
export function decodeRune(s: string, i = 0): [number, number] {
  const n = s.length - i;
  if (n < 1) return [RUNE_ERROR, 0];
  const b0 = s.charCodeAt(i);
  if (b0 < 0x80) return [b0, 1];
  const b = (k: number) => s.charCodeAt(i + k);
  // lo/hi of the second byte per first byte (Go's acceptRanges); the rest are always 0x80-0xBF.
  let size: number, lo = 0x80, hi = 0xbf;
  if (b0 >= 0xc2 && b0 <= 0xdf) size = 2;
  else if (b0 >= 0xe0 && b0 <= 0xef) (size = 3), b0 === 0xe0 ? (lo = 0xa0) : b0 === 0xed ? (hi = 0x9f) : 0;
  else if (b0 >= 0xf0 && b0 <= 0xf4) (size = 4), b0 === 0xf0 ? (lo = 0x90) : b0 === 0xf4 ? (hi = 0x8f) : 0;
  else return [RUNE_ERROR, 1];
  if (n < size) return [RUNE_ERROR, 1];
  if (b(1) < lo || b(1) > hi) return [RUNE_ERROR, 1];
  for (let k = 2; k < size; k++) if (b(k) < 0x80 || b(k) > 0xbf) return [RUNE_ERROR, 1];
  if (size === 2) return [((b0 & 0x1f) << 6) | (b(1) & 0x3f), 2];
  if (size === 3) return [((b0 & 0x0f) << 12) | ((b(1) & 0x3f) << 6) | (b(2) & 0x3f), 3];
  return [((b0 & 0x07) << 18) | ((b(1) & 0x3f) << 12) | ((b(2) & 0x3f) << 6) | (b(3) & 0x3f), 4];
}

export function Clean(path: string): string {
  if (path === '') return '.';
  const rooted = path[0] === '/';
  const n = path.length;
  // Go's lazybuf, as a plain array: out[0..w) is the result so far.
  const out: string[] = [];
  let w = 0;
  const append = (c: string) => {
    out[w++] = c;
  };
  let r = 0;
  let dotdot = 0;
  if (rooted) {
    append('/');
    r = dotdot = 1;
  }
  while (r < n) {
    if (path[r] === '/') r++;
    else if (path[r] === '.' && (r + 1 === n || path[r + 1] === '/')) r++;
    else if (!WRONG && path[r] === '.' && path[r + 1] === '.' && (r + 2 === n || path[r + 2] === '/')) {
      r += 2;
      if (w > dotdot) {
        w--;
        while (w > dotdot && out[w] !== '/') w--;
      } else if (!rooted) {
        if (w > 0) append('/');
        append('.');
        append('.');
        dotdot = w;
      }
    } else {
      if ((rooted && w !== 1) || (!rooted && w !== 0)) append('/');
      for (; r < n && path[r] !== '/'; r++) append(path[r]);
    }
  }
  if (w === 0) return '.';
  return out.slice(0, w).join('');
}

export function Split(path: string): [dir: string, file: string] {
  const i = path.lastIndexOf('/');
  return [path.slice(0, i + 1), path.slice(i + 1)];
}

export function Join(...elem: string[]): string {
  if (elem.every((e) => e === '')) return '';
  let buf = '';
  for (const e of elem) {
    if (buf.length > 0) buf += '/' + e;
    else buf = e; // Go skips empty elements until the first non-empty one
  }
  return Clean(buf);
}

export function Ext(path: string): string {
  for (let i = path.length - 1; i >= 0 && path[i] !== '/'; i--) if (path[i] === '.') return path.slice(i);
  return '';
}

export function Base(path: string): string {
  if (path === '') return '.';
  while (path.length > 0 && path[path.length - 1] === '/') path = path.slice(0, -1);
  const i = path.lastIndexOf('/');
  if (i >= 0) path = path.slice(i + 1);
  if (path === '') return '/';
  return path;
}

export const IsAbs = (path: string): boolean => path.length > 0 && path[0] === '/';

export const Dir = (path: string): string => Clean(Split(path)[0]);

// --- match.go ---

export class BadPattern extends Error {
  constructor() {
    super('syntax error in pattern'); // path.ErrBadPattern
  }
}

export function Match(pattern: string, name: string): boolean {
  Pattern: while (pattern.length > 0) {
    let star: boolean, chunk: string;
    [star, chunk, pattern] = scanChunk(pattern);
    if (star && chunk === '') return name.indexOf('/') < 0;
    const [t, ok, err] = matchChunk(chunk, name);
    if (ok && (t.length === 0 || pattern.length > 0)) {
      name = t;
      continue;
    }
    if (err) throw err;
    if (star) {
      for (let i = 0; i < name.length && name[i] !== '/'; i++) {
        const [t, ok, err] = matchChunk(chunk, name.slice(i + 1));
        if (ok) {
          if (pattern.length === 0 && t.length > 0) continue;
          name = t;
          continue Pattern;
        }
        if (err) throw err;
      }
    }
    // Before returning false with no error, check that the remainder of the pattern is syntactically valid.
    while (pattern.length > 0) {
      [, chunk, pattern] = scanChunk(pattern);
      const [, , err] = matchChunk(chunk, '');
      if (err) throw err;
    }
    return false;
  }
  return name.length === 0;
}

function scanChunk(pattern: string): [star: boolean, chunk: string, rest: string] {
  let star = false;
  while (pattern.length > 0 && pattern[0] === '*') {
    pattern = pattern.slice(1);
    star = true;
  }
  let inrange = false;
  for (let i = 0; i < pattern.length; i++) {
    switch (pattern[i]) {
      case '\\':
        if (i + 1 < pattern.length) i++;
        break;
      case '[':
        inrange = true;
        break;
      case ']':
        inrange = false;
        break;
      case '*':
        if (!inrange) return [star, pattern.slice(0, i), pattern.slice(i)];
    }
  }
  return [star, pattern, ''];
}

function matchChunk(chunk: string, s: string): [rest: string, ok: boolean, err: BadPattern | null] {
  let failed = false;
  while (chunk.length > 0) {
    failed = failed || s.length === 0;
    switch (chunk[0]) {
      case '[': {
        let r = 0;
        if (!failed) {
          const [rr, n] = decodeRune(s);
          r = rr;
          s = s.slice(n);
        }
        chunk = chunk.slice(1);
        let negated = false;
        if (chunk.length > 0 && chunk[0] === '^') {
          negated = true;
          chunk = chunk.slice(1);
        }
        let match = false;
        let nrange = 0;
        for (;;) {
          if (chunk[0] === ']' && nrange > 0) {
            chunk = chunk.slice(1);
            break;
          }
          const lo = getEsc(chunk);
          if (lo instanceof BadPattern) return ['', false, lo];
          let hi = lo[0];
          chunk = lo[1];
          if (chunk[0] === '-') {
            const h = getEsc(chunk.slice(1));
            if (h instanceof BadPattern) return ['', false, h];
            [hi, chunk] = h;
          }
          match = match || (lo[0] <= r && r <= hi);
          nrange++;
        }
        failed = failed || match === negated;
        break;
      }
      case '?':
        if (!failed) {
          failed = s[0] === '/';
          s = s.slice(decodeRune(s)[1]);
        }
        chunk = chunk.slice(1);
        break;
      case '\\':
        chunk = chunk.slice(1);
        if (chunk.length === 0) return ['', false, new BadPattern()];
      // fallthrough
      default:
        if (!failed) {
          failed = chunk[0] !== s[0];
          s = s.slice(1);
        }
        chunk = chunk.slice(1);
    }
  }
  if (failed) return ['', false, null];
  return [s, true, null];
}

// [rune, rest of chunk], or BadPattern.
function getEsc(chunk: string): [number, string] | BadPattern {
  if (chunk.length === 0 || chunk[0] === '-' || chunk[0] === ']') return new BadPattern();
  if (chunk[0] === '\\') {
    chunk = chunk.slice(1);
    if (chunk.length === 0) return new BadPattern();
  }
  const [r, n] = decodeRune(chunk);
  const nchunk = chunk.slice(n);
  if ((r === RUNE_ERROR && n === 1) || nchunk.length === 0) return new BadPattern();
  return [r, nchunk];
}
