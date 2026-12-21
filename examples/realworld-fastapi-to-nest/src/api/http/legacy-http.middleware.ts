// ported from: app/main.py, app/core/settings/app.py, app/api/routes/api.py
// behavior of: starlette/middleware/cors.py (CORSMiddleware, allow_origins=["*"], allow_credentials, all methods and
//   headers), starlette/routing.py (Router: 404, 405, redirect_slashes), uvicorn (percent-decoded path),
//   fastapi/routing.py (get_request_handler: the body is read and decoded before any dependency runs)
// Everything the API does before an endpoint runs, in the legacy order: CORS, routing, body decoding.
import type { NextFunction, Request, Response } from 'express';
import { JsonDecodeError, decodeBodyText, decodeJson, isJsonContentType } from '../../common/json-body';
import { unquote } from '../../common/text';
import { HttpError } from '../errors/http-error';
import { RequestValidationError } from '../validation/request-validation';
import { match, type RouteDef } from './routes';

export interface RoutedRequest extends Request {
  apiRoute?: RouteDef;
  pathParams?: Record<string, string>;
  rawQuery?: string;
  apiBody?: unknown; // the decoded JSON value, undefined for no/unparsed body
}

const METHODS = 'DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT';
export const CORS_HEADERS = ['access-control-allow-origin', 'access-control-allow-credentials', 'vary'];

export function cors(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (!origin) return next();
  if (req.method === 'OPTIONS' && req.headers['access-control-request-method'] !== undefined) {
    // preflight: answered here for any path
    const requested = String(req.headers['access-control-request-method']);
    res.setHeader('access-control-allow-methods', METHODS);
    res.setHeader('access-control-max-age', '600');
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
    const headers = req.headers['access-control-request-headers'];
    if (headers !== undefined) res.setHeader('access-control-allow-headers', String(headers));
    const ok = METHODS.split(', ').includes(requested);
    res.status(ok ? 200 : 400).type('text/plain; charset=utf-8').send(ok ? 'OK' : 'Disallowed CORS method');
    return;
  }
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-credentials', 'true');
  // a request with cookies gets its own origin back instead of "*"
  if (req.headers.cookie !== undefined) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
  }
  next();
}

// urllib.parse.quote(url, safe=":/%#?=@[]!$&'()*+,;") as RedirectResponse applies it to the Location
const quoteUrl = (u: string) => Buffer.from(u, 'utf8').toString('latin1').replace(/[^A-Za-z0-9_.\-~:/%#?=@[\]!$&'()*+,;]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);

export function routing(req: RoutedRequest, res: Response, next: NextFunction) {
  const url = req.originalUrl ?? req.url;
  const q = url.indexOf('?');
  const rawPath = q < 0 ? url : url.slice(0, q);
  req.rawQuery = q < 0 ? '' : url.slice(q + 1);
  const path = unquote(rawPath);
  const m = match(req.method, path);
  if (m === 'method-not-allowed') return next(new HttpError(405, 'Method Not Allowed'));
  if (m === null) {
    // redirect_slashes: the same path with the trailing slashes removed (or one added), if any route has it
    if (path !== '/') {
      const other = path.endsWith('/') ? path.replace(/\/+$/, '') : `${path}/`;
      if (match(req.method, other) !== null) {
        const host = req.headers.host;
        const target = `${host !== undefined ? `http://${host}` : ''}${other}${req.rawQuery ? `?${req.rawQuery}` : ''}`;
        res.status(307).setHeader('location', quoteUrl(target));
        return res.end();
      }
    }
    return next(new HttpError(404, 'Not Found'));
  }
  req.apiRoute = m.route;
  req.pathParams = Object.fromEntries(Object.entries(m.params).map(([k, v]) => [k, v]));
  // hand Nest a canonical URL for the matched route; endpoints read pathParams and rawQuery
  req.url = m.route.path.replace(/\{(\w+)\}/g, (_, n: string) => encodeURIComponent(m.params[n]));
  next();
}

export function body(req: RoutedRequest, res: Response, next: NextFunction) {
  if (!req.apiRoute?.body) return next();
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('error', next);
  req.on('end', () => {
    const bytes = Buffer.concat(chunks);
    if (!bytes.length || !isJsonContentType(req.headers['content-type'])) return next(); // no body, or not JSON: no key is found in it
    let text: string;
    try {
      text = decodeBodyText(bytes);
      req.apiBody = decodeJson(text);
    } catch (e) {
      if (e instanceof JsonDecodeError)
        return next(new RequestValidationError([{ loc: ['body', e.pos], msg: e.message, type: 'value_error.jsondecode', ctx: { msg: e.reason, doc: e.doc, pos: e.pos, lineno: e.lineno, colno: e.colno } }]));
      return next(new HttpError(400, 'There was an error parsing the body'));
    }
    next();
  });
}
