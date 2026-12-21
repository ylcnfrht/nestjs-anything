// ported from: Program.cs, Infrastructure/ApiRoutePrefixConvention.cs
// The HTTP layer in front of the controllers, as clients know it: paths under /api matched case-insensitively with an
// optional trailing slash, "." and ".." segments resolved, 404 (empty) for unknown paths, 405 (empty, Allow header) for
// a known path with another method (HEAD included), CORS for any origin, and the raw body for JSON binding.
import type { NextFunction, Request, Response } from 'express';

// Every route the controllers serve. Keep in step with them.
const ROUTES: [string, string][] = [
  ['GET', '/api/tags'],
  ['GET', '/api/articles'],
  ['POST', '/api/articles'],
  ['GET', '/api/articles/feed'],
  ['GET', '/api/articles/{slug}'],
  ['PUT', '/api/articles/{slug}'],
  ['DELETE', '/api/articles/{slug}'],
  ['POST', '/api/articles/{slug}/favorite'],
  ['DELETE', '/api/articles/{slug}/favorite'],
  ['GET', '/api/articles/{slug}/comments'],
  ['POST', '/api/articles/{slug}/comments'],
  ['DELETE', '/api/articles/{slug}/comments/{id}'],
  ['GET', '/api/profiles/{username}'],
  ['POST', '/api/profiles/{username}/follow'],
  ['DELETE', '/api/profiles/{username}/follow'],
  ['POST', '/api/users'],
  ['POST', '/api/users/login'],
  ['GET', '/api/user'],
  ['PUT', '/api/user'],
];

const segments = (p: string) => (p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p).split('/').slice(1);
function matches(template: string, path: string) {
  const want = segments(template);
  const got = segments(path);
  return want.length === got.length && want.every((w, k) => got[k] !== '' && (w.startsWith('{') || w.toLowerCase() === got[k].toLowerCase()));
}
export const methodsFor = (path: string) => [...new Set(ROUTES.filter(([, t]) => matches(t, path)).map(([m]) => m))].sort();

// "." and ".." segments go away (also when percent-encoded); an encoded "/" stays encoded in route values; a "%"
// that starts no escape is a literal "%".
export function normalizeUrl(req: Request, _res: Response, next: NextFunction) {
  const [rawPath, ...q] = req.url.split('?');
  const out: string[] = [];
  const parts = rawPath.split('/');
  parts.forEach((s, k) => {
    const d = s.replace(/%2e/gi, '.');
    if (d === '.' || d === '..') {
      if (d === '..' && out.length > 1) out.pop();
      if (k === parts.length - 1) out.push('');
      return;
    }
    out.push(s.replace(/%(?![0-9a-f]{2})/gi, '%25').replace(/%2f/gi, '%252F'));
  });
  req.url = (out.join('/') || '/') + (q.length ? '?' + q.join('?') : '');
  next();
}

// Any origin, method and header. A preflight (OPTIONS with Origin and Access-Control-Request-Method) is answered 204
// for every path; other requests from an origin get Access-Control-Allow-Origin: * on whatever they are answered.
export function cors(req: Request, res: Response, next: NextFunction) {
  if (req.headers.origin == null) return next();
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'OPTIONS' || req.headers['access-control-request-method'] == null) return next();
  const headers = String(req.headers['access-control-request-headers'] ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  if (headers.length) res.setHeader('Access-Control-Allow-Headers', headers.join(','));
  res.setHeader('Access-Control-Allow-Methods', String(req.headers['access-control-request-method']));
  res.status(204).end();
}

// No route for the path: 404; a route for other methods: 405 with what it allows. Both with an empty body.
export function routeMatch(req: Request, res: Response, next: NextFunction) {
  const allowed = methodsFor(req.path);
  if (!allowed.length) return res.status(404).setHeader('Content-Length', '0').end();
  if (!allowed.includes(req.method)) return res.status(405).setHeader('Allow', allowed.join(', ')).setHeader('Content-Length', '0').end();
  next();
}

// The raw body, read once; JSON binding (common/model-binding.ts) reads it the way the API always has.
export function rawBody(req: Request, _res: Response, next: NextFunction) {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    (req as any).rawBody = Buffer.concat(chunks);
    next();
  });
  req.on('error', next);
}
