import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { EmptyError } from './errors';
import { allowOptions, methodsFor } from './routes';

// Tomcat rejects an encoded "/", "\" or NUL in the path before Spring sees the request, with its own HTML page.
const BAD_REQUEST_PAGE =
  '<!doctype html><html lang="en"><head><title>HTTP Status 400 – Bad Request</title><style type="text/css">body {font-family:Tahoma,Arial,sans-serif;} h1, h2, h3, b {color:white;background-color:#525D76;} h1 {font-size:22px;} h2 {font-size:16px;} h3 {font-size:14px;} p {font-size:12px;} a {color:black;} .line {height:1px;background-color:#525D76;border:none;}</style></head><body><h1>HTTP Status 400 – Bad Request</h1></body></html>';
// Then Spring Security's StrictHttpFirewall rejects paths with an encoded ".", ";" or "%", a "\\", an empty
// segment or a "."/".." segment: a bare 401 (no other headers), before any filter or route.
const MAX_HEAD = 8192; // Tomcat's limit for the request line and headers together: the same page above it
const headSize = (req: Request) => req.rawHeaders.reduce((n, s) => n + Buffer.byteLength(s, 'latin1') + 2, `${req.method} ${req.url} HTTP/1.1\r\n\r\n`.length);
const FIREWALL = /%2e|;|%3b|%25|\\|\/\/|\/\.\.?(\/|$)/i;
export function container(req: Request, res: Response, next: NextFunction) {
  const path = req.url.split('?')[0];
  if (/%2f|%5c|%00/i.test(path) || headSize(req) > MAX_HEAD) {
    res.writeHead(400, { 'Content-Type': 'text/html;charset=utf-8', 'Content-Language': 'en', Connection: 'close' });
    return res.end(req.method === 'HEAD' ? undefined : BAD_REQUEST_PAGE);
  }
  if (FIREWALL.test(path)) {
    res.writeHead(401, { 'Content-Length': '0' });
    return res.end();
  }
  next();
}

// Spring Security's default headers and the CORS filter (any origin, these methods and headers), on every answer.
const METHODS = ['HEAD', 'GET', 'POST', 'PUT', 'DELETE', 'PATCH'];
const HEADERS = ['authorization', 'cache-control', 'content-type'];
export function apiHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Cache-Control', 'no-cache, no-store, max-age=0, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-Frame-Options', 'DENY');
  const preflight = req.method === 'OPTIONS' && req.headers.origin != null && req.headers['access-control-request-method'] != null;
  if (!preflight) {
    if (req.headers.origin != null) res.setHeader('Access-Control-Allow-Origin', '*');
    // Plain OPTIONS on a mapped path: what it allows, empty body (unmapped paths go on to the 404).
    if (req.method === 'OPTIONS' && methodsFor(req.path).length) {
      res.setHeader('Allow', allowOptions(methodsFor(req.path)));
      res.setHeader('Accept-Patch', ''); // no PATCH mapping consumes anything
      return res.status(200).end();
    }
    return next();
  }
  const wanted = String(req.headers['access-control-request-method']);
  const asked = String(req.headers['access-control-request-headers'] ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  if (!METHODS.includes(wanted) || asked.some((h) => !HEADERS.includes(h.toLowerCase()))) return res.status(403).end('Invalid CORS request');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', METHODS.join(','));
  if (asked.length) res.setHeader('Access-Control-Allow-Headers', asked.join(', '));
  res.status(200).end();
}

// The raw body, read once; @JsonRoot parses it the way Jackson does in the legacy app.
export function rawBody(req: Request, _res: Response, next: NextFunction) {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    (req as any).rawBody = Buffer.concat(chunks);
    next();
  });
  req.on('error', next);
}

// Jackson with UNWRAP_ROOT_VALUE: the body must be {"<root>": {...}} (or null inside); unknown fields are ignored.
// Numbers are kept as {__num: source text} for the DTOs' @AsString() (common/validation.ts).
const JSON_TYPE = /^application\/(json|[^;]*\+json)\s*(;|$)/i;
export function readRoot(req: Request, root: string): Record<string, unknown> | null {
  const body: Buffer = (req as any).rawBody ?? Buffer.alloc(0);
  const ct = req.headers['content-type'];
  if (ct == null) throw new EmptyError(body.length ? 415 : 400);
  if (!JSON_TYPE.test(ct)) throw new EmptyError(415);
  if (!body.length) throw new EmptyError(400);
  let v: any;
  try {
    v = JSON.parse(body.toString('utf8'), (_k, val, ctx?: { source?: string }) => (typeof val === 'number' ? { __num: ctx?.source ?? String(val) } : val));
  } catch {
    throw new EmptyError(400);
  }
  if (!v || typeof v !== 'object' || Array.isArray(v) || '__num' in v) throw new EmptyError(400);
  const keys = Object.keys(v);
  if (keys.length !== 1 || keys[0] !== root) throw new EmptyError(400);
  const inner = v[root];
  if (inner === null) return null;
  if (typeof inner !== 'object' || Array.isArray(inner) || '__num' in inner) throw new EmptyError(400);
  return inner;
}
// @JsonRoot('user') dto: RegisterDto -> the global ApiValidationPipe turns it into the DTO and validates it.
export const JsonRoot = createParamDecorator((root: string, ctx: ExecutionContext) => readRoot(ctx.switchToHttp().getRequest(), root));

// Query values as Spring sees them: every value of a name, in order.
export const Query = createParamDecorator((name: string, ctx: ExecutionContext): string[] | undefined => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const q = req.originalUrl.split('?')[1];
  if (q == null) return undefined;
  const all = new URLSearchParams(q).getAll(name);
  return all.length ? all : undefined;
});
