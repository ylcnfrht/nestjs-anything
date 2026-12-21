// ported from: the legacy GraphQL endpoint's HTTP handling (Netflix DGS's DgsRestController behind /graphql)
// What the legacy endpoint does before the GraphQL engine sees a request, in front of Apollo:
// - every method is served the same way, from the body (a query in the URL is ignored);
// - no body: 400 with a plain-text message (sent as application/json); unreadable JSON or a batched array: 400 too;
// - no query (or not a string): 200 with one BAD_REQUEST error and no data;
// - "variables" that is not an object: Spring Boot's 500 error page;
// - application/graphql bodies are the query itself.
// The request then goes to Apollo as a plain JSON POST.
import type { NextFunction, Request, Response } from 'express';
import { errorTimestamp } from '../common/text';

const text = (res: Response, status: number, body: string) => res.status(status).type('application/json').send(body);

export function graphqlTransport(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Accept-Patch', '');
    return res.status(200).end();
  }
  const raw: Buffer = (req as any).rawBody ?? Buffer.alloc(0);
  if (!raw.length) return text(res, 400, 'Invalid GraphQL request - no request body was provided');
  let body: any;
  if (/application\/graphql/i.test(req.headers['content-type'] ?? '')) body = { query: raw.toString('utf8') };
  else
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch (e) {
      // shortcut: Jackson's own parser message is not reproduced; the status and the prefix are.
      return text(res, 400, `Invalid query - ${(e as Error).message}`);
    }
  if (Array.isArray(body) || body === null || typeof body !== 'object') return text(res, 400, 'Invalid query - No content to map to input.');
  if (typeof body.query !== 'string' || !body.query) {
    return res.status(200).type('application/json').send(JSON.stringify({ errors: [{ message: 'The query is null or empty.', locations: [], extensions: { errorType: 'BAD_REQUEST' } }] }));
  }
  if (body.variables != null && (typeof body.variables !== 'object' || Array.isArray(body.variables))) {
    return res.status(500).type('application/json').send(JSON.stringify({ timestamp: errorTimestamp(), status: 500, error: 'Internal Server Error', path: req.originalUrl.split('?')[0] }));
  }
  req.method = 'POST';
  req.headers['content-type'] = 'application/json';
  (req as any).body = { query: body.query, ...(body.variables != null ? { variables: body.variables } : {}), ...(typeof body.operationName === 'string' ? { operationName: body.operationName } : {}) };
  (req as any)._body = true; // body-parser in front of Apollo must not read the stream again
  next();
}
