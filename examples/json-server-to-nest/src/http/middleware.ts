import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, resolve, sep } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { sendError, sendText } from './send';

// Express middleware, registered in main.ts in json-server's order: URL, static files, CORS, body, URL params.
type Req = Request & { skipCorsAndBody?: boolean; onlySlashes?: boolean };

// A path that starts with "//" reaches json-server's routes with one slash less, but skips its CORS headers and
// its body parser (tinyhttp matches those two before it rewrites the URL).
export function doubleSlash(req: Req, _res: Response, next: NextFunction) {
  if (req.url.startsWith('//')) {
    req.skipCorsAndBody = true;
    // json-server's separate options('*', cors()) route still matches a path made only of slashes ("//", "///").
    req.onlySlashes = /^\/+$/.test(req.url.split('?')[0]);
    req.url = req.url.slice(1);
  }
  next();
}

// ./public of the working directory, for every method, before anything else: /test, /test.html and /test.html/
// all serve test.html. No caching (json-server runs sirv in dev mode), byte ranges supported.
// shortcut: only .html/.htm get a content type; add a mime table if public/ serves other files.
export function publicFiles(dir = resolve('public')) {
  const root = dir + sep;
  const find = (pathname: string) => {
    const base = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    const candidates: string[] = [];
    for (const ext of ['', '.html', '.htm']) {
      if (base) candidates.push(base + ext);
      candidates.push(`${base}/index${ext}`);
    }
    for (const name of candidates) {
      const abs = normalize(join(root, name));
      if (abs.startsWith(root) && existsSync(abs) && !statSync(abs).isDirectory()) return { abs, name, stats: statSync(abs) };
    }
    return undefined;
  };
  return (req: Request, res: Response, next: NextFunction) => {
    let pathname = req.url.split('?')[0];
    if (pathname.includes('%')) {
      try {
        pathname = decodeURI(pathname);
      } catch {
        // malformed: looked up as it is
      }
    }
    const file = find(pathname);
    if (!file) return next();
    const { size } = file.stats;
    const headers: Record<string, string | number> = {
      'Content-Length': size,
      'Content-Type': /\.html?$/i.test(file.name) ? 'text/html;charset=utf-8' : '',
      'Last-Modified': file.stats.mtime.toUTCString(),
      'Cache-Control': 'no-store',
    };
    let range: { start: number; end: number } | undefined;
    if (req.headers.range) {
      const [from, to] = req.headers.range.replace('bytes=', '').split('-');
      const start = parseInt(from, 10) || 0;
      const end = Math.min(parseInt(to, 10) || size - 1, size - 1);
      if (start >= size) {
        res.setHeader('Content-Range', `bytes */${size}`);
        res.statusCode = 416;
        return res.end();
      }
      range = { start, end };
      Object.assign(headers, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
    }
    res.writeHead(range ? 206 : 200, headers);
    createReadStream(file.abs, range).pipe(res);
  };
}

// Every other answer allows any origin. A preflight (OPTIONS) is answered here with 204 for any path, and echoes
// the requested headers one by one.
export function cors(req: Req, res: Response, next: NextFunction) {
  if (req.skipCorsAndBody && !(req.method === 'OPTIONS' && req.onlySlashes)) return next();
  const requested = req.headers['access-control-request-headers'];
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, PUT, PATCH, POST, DELETE');
  res.setHeader('Access-Control-Allow-Headers', requested === undefined ? ['content-type'] : requested.split(',').map((h) => h.trim()));
  if (req.method !== 'OPTIONS') return next();
  res.statusCode = 204;
  res.setHeader('Content-Length', '0');
  res.end();
}

const PAYLOAD_LIMIT = 102400;
const decoder = new TextDecoder();

// Bodies of POST, PUT, PATCH and DELETE are JSON whatever their content type; an empty body is {}. A syntax error
// becomes a 500 with V8's message.
// shortcut: the 100 KiB limit is checked on the whole body; json-server checks before each chunk.
export function jsonBody(req: Req, res: Response, next: NextFunction) {
  if (req.skipCorsAndBody || !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('error', (err) => sendError(res, err));
  req.on('end', () => {
    try {
      const buf = Buffer.concat(chunks);
      if (buf.length > PAYLOAD_LIMIT) throw new Error(`Payload too large. Limit: ${PAYLOAD_LIMIT} bytes`);
      const text = decoder.decode(buf);
      req.body = text ? JSON.parse(text) : {};
      next();
    } catch (err) {
      sendError(res, err);
    }
  });
}

// URL parameters are percent-decoded: /posts/%E0 is a 400. Which segments are parameters depends on the route
// that answers: /:name/:id for two segments (POST has no such route), /:name otherwise.
export function decodableParams(req: Request, res: Response, next: NextFunction) {
  const segments = req.url.split('?')[0].split('/').slice(1);
  if (segments.at(-1) === '') segments.pop();
  const params = segments.length === 2 && req.method !== 'POST' ? segments : segments.slice(0, 1);
  try {
    params.forEach((p) => decodeURIComponent(p));
  } catch {
    return sendText(res, 400, 'Bad Request', 'text/plain');
  }
  next();
}
