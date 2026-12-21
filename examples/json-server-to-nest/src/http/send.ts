import { createHash } from 'node:crypto';
import type { Response } from 'express';

// json-server's res.json: pretty-printed with two spaces; a string is sent as it is; undefined, null and
// functions (GET /toString) send an empty body with the JSON content type.
export function sendJson(res: Response, status: number, data: unknown): void {
  res.status(status).setHeader('Content-Type', 'application/json');
  if ((typeof data === 'number' || typeof data === 'boolean' || typeof data === 'object') && data !== null) res.end(JSON.stringify(data, null, 2));
  else if (typeof data === 'string') res.end(data);
  else res.end();
}

// Weak ETag over the bytes: W/"<length in hex>-<first 27 chars of base64 sha1>".
export const weakEtag = (body: string) => {
  const buf = Buffer.from(body, 'utf8');
  return `W/"${buf.length.toString(16)}-${createHash('sha1').update(buf).digest('base64').slice(0, 27)}"`;
};

// Text sent like res.send(): with an ETag; status-only answers (400 Bad Request) are text/plain.
export function sendText(res: Response, status: number, body: string, type = 'text/html'): void {
  res.status(status).setHeader('Content-Type', `${type}; charset=utf-8`);
  res.setHeader('etag', weakEtag(body));
  res.end(body);
}

// Anything thrown (a JSON syntax error in the body, a bad path in ?_sort=) is a 500 whose body is the message,
// with no content type.
export const sendError = (res: Response, err: unknown) => res.writeHead(500).end(err instanceof Error ? err.message : String(err));
