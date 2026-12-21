// ported from: src/lib.rs (cors_fairing: rocket_cors CorsOptions::default(); Rocket's Shield fairing and router)
// behavior of: rocket_cors 0.6.0-alpha1 (all origins, all methods, any requested header, no credentials),
//   rocket 0.5.0-rc.1 Shield defaults and URI normalization (empty path segments are ignored)
// What the API does around every request before a route runs.
import type { NextFunction, Request, Response } from 'express';
import { errorPage } from '../errors/error-page';
import { INVALID_ORIGIN } from '../known-bugs';

// Shield: on every answer, errors included
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('permissions-policy', 'interest-cohort=()');
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'SAMEORIGIN');
  next();
}

// "/api//tags" and "/api/tags/" are "/api/tags": empty segments do not count
export function normalizePath(req: Request, _res: Response, next: NextFunction) {
  const q = req.url.indexOf('?');
  const [p, rest] = q < 0 ? [req.url, ''] : [req.url.slice(0, q), req.url.slice(q)];
  const clean = '/' + p.split('/').filter(Boolean).join('/');
  if (clean !== p) req.url = clean + rest;
  next();
}

const METHODS = ['GET', 'POST', 'PUT', 'HEAD', 'OPTIONS', 'PATCH', 'DELETE'];
const page = (status: number, req: Request, res: Response, sent = status) => {
  const p = errorPage(status, req.headers.accept);
  res.status(sent).type(p.contentType).send(p.body);
};
// the Origin as a URL origin ("null" stays itself); undefined when it is not one
function parseOrigin(origin: string): string | undefined {
  if (origin === 'null') return origin;
  try {
    return new URL(origin).origin;
  } catch {
    return undefined;
  }
}

export function cors(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.origin;
  if (header === undefined) return next();
  const origin = parseOrigin(header);
  if (origin === undefined) return page(INVALID_ORIGIN.page, req, res, INVALID_ORIGIN.status);
  const requested = req.headers['access-control-request-method'];
  if (req.method === 'OPTIONS') {
    if (requested === undefined || !METHODS.includes(String(requested))) return page(400, req, res);
    // preflight, for any path: every method, the requested headers back
    res.setHeader('access-control-allow-methods', METHODS.join(', '));
    const headers = req.headers['access-control-request-headers'];
    if (headers !== undefined) res.setHeader('access-control-allow-headers', String(headers).split(',').map((h) => h.trim()).join(', '));
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
    return res.status(204).type('application/json').end();
  }
  res.setHeader('access-control-allow-origin', origin);
  res.setHeader('vary', 'Origin');
  next();
}
