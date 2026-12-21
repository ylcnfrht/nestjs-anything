// What the legacy service gets from Go's net/http and encoding/json for free, done by hand:
// url.ParseQuery (byte-exact), json.Encoder output (HTML escaping, invalid UTF-8, trailing newline),
// and ServeMux's answers for unknown paths and methods.
import type { NextFunction, Request, Response } from 'express';
import { Clean, decodeRune, RUNE_ERROR } from './path';

// url.QueryUnescape on a byte string; null where Go returns an error.
function unescape(s: string): string | null {
  if (/%(?![0-9a-fA-F]{2})/.test(s)) return null; // every % needs two hex digits
  return s.replace(/%([0-9a-fA-F]{2})|\+/g, (m, h) => (h ? String.fromCharCode(parseInt(h, 16)) : ' '));
}

// url.ParseQuery as r.URL.Query() uses it: errors are dropped, the bad pair is skipped.
export function parseQuery(rawQuery: string): Map<string, string[]> {
  const m = new Map<string, string[]>();
  if (rawQuery.split('&').length > 10000) return m; // defaultMaxParams: Query() is then empty
  for (const pair of rawQuery === '' ? [] : rawQuery.split('&')) {
    if (pair.includes(';') || pair === '') continue;
    const eq = pair.indexOf('=');
    const key = unescape(eq < 0 ? pair : pair.slice(0, eq));
    if (key === null) continue;
    const value = unescape(eq < 0 ? '' : pair.slice(eq + 1));
    if (value === null) continue;
    if (!m.has(key)) m.set(key, []);
    m.get(key)!.push(value);
  }
  return m;
}

// The raw query of the request line (Node keeps its bytes as latin1 chars; Express does not decode originalUrl).
export function query(req: Request): Map<string, string[]> {
  const q = req.originalUrl.indexOf('?');
  return parseQuery(q === -1 ? '' : req.originalUrl.slice(q + 1));
}
export const get = (q: Map<string, string[]>, k: string) => q.get(k)?.[0] ?? '';

const SHORT: Record<string, string> = { '"': '\\"', '\\': '\\\\', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t' };
const hex4 = (c: number) => '\\u' + c.toString(16).padStart(4, '0');

// encoding/json string encoding of a Go string (bytes in, bytes out). Go 1.27's encoder writes each invalid
// UTF-8 byte as a raw U+FFFD, escapes < > & and U+2028/U+2029, and control bytes as \u00XX unless they
// have a short form.
export function jsonString(s: string): string {
  let out = '"';
  for (let i = 0; i < s.length; ) {
    const b = s.charCodeAt(i);
    if (b < 0x80) {
      const c = s[i];
      out += SHORT[c] ?? (b < 0x20 || c === '<' || c === '>' || c === '&' ? hex4(b) : c);
      i++;
      continue;
    }
    const [r, size] = decodeRune(s, i);
    if (r === RUNE_ERROR && size === 1) out += '\xef\xbf\xbd';
    else if (r === 0x2028 || r === 0x2029) out += hex4(r);
    else out += s.slice(i, i + size);
    i += size;
  }
  return out + '"';
}

// json.NewEncoder(w).Encode(v) for the flat objects the legacy service answers with.
export function reply(res: Response, status: number, fields: Record<string, string | boolean>) {
  const body = '{' + Object.entries(fields).map(([k, v]) => `${jsonString(k)}:${typeof v === 'boolean' ? v : jsonString(v)}`).join(',') + '}\n';
  res.status(status).setHeader('Content-Type', 'application/json');
  res.end(Buffer.from(body, 'latin1'));
}

// net/http's cleanPath: ServeMux runs path.Clean on every request path and redirects if it changed.
function cleanPath(p: string): string {
  if (p === '') return '/';
  if (p[0] !== '/') p = '/' + p;
  let np = Clean(p);
  if (p[p.length - 1] === '/' && np !== '/') np += '/';
  return np;
}
const HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&#34;', "'": '&#39;' };

// ServeMux with "GET /clean"-style patterns: a path that Clean changes gets a 307 to the clean one (any method),
// then an exact, case-sensitive match on the unescaped segments (Express matches /CLEAN and /clean/ too),
// 405 with Allow for other methods (GET patterns also answer HEAD), 404 for everything else.
export function serveMux(paths: string[]) {
  const known = new Set(paths);
  return (req: Request, res: Response, next: NextFunction) => {
    const q = req.originalUrl.indexOf('?');
    const escaped = q < 0 ? req.originalUrl : req.originalUrl.slice(0, q);
    const rawQuery = q < 0 ? '' : req.originalUrl.slice(q + 1);
    const plain = (status: number, text: string) => {
      res.status(status).setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end(text + '\n');
    };
    const path = cleanPath(escaped);
    if (path !== escaped) {
      // http.RedirectHandler(url, 307)
      const url = path + (rawQuery ? '?' + rawQuery : '');
      res.status(307).setHeader('Location', url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.end();
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(`<a href="${url.replace(/[&<>"']/g, (c) => HTML[c])}">Temporary Redirect</a>.\n\n`);
    }
    const unescaped = path.split('/').map((seg) => seg.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))));
    if (unescaped.length !== 2 || !known.has('/' + unescaped[1])) return plain(404, '404 page not found');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD');
      return plain(405, 'Method Not Allowed');
    }
    req.url = '/' + unescaped[1] + (q < 0 ? '' : '?' + rawQuery); // /cl%65an reaches CleanController; query() reads originalUrl
    next();
  };
}
