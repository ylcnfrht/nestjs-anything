// ported from: app/api/errors/http_error.py, app/api/errors/validation_error.py, app/main.py
// behavior of: starlette ServerErrorMiddleware
// Every error in the legacy shapes: {"errors": [detail]} for HTTP errors, {"errors": [{loc, msg, type, ctx?}]} with
// 422 for validation, and a plain-text 500 for anything else (sent outside CORS, so without its headers).
import { ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { DomainError } from '../../business/errors';
import { CORS_HEADERS } from '../http/legacy-http.middleware';
import { RequestValidationError } from '../validation/request-validation';
import { HttpError } from './http-error';
import { DOMAIN_ERRORS } from './messages';

export function answerError(err: unknown, res: Response) {
  if (err instanceof RequestValidationError) return res.status(422).json({ errors: err.errors });
  if (err instanceof HttpError) return res.status(err.status).json({ errors: [err.detail] });
  if (err instanceof DomainError) {
    const [status, detail] = DOMAIN_ERRORS[err.code];
    return res.status(status).json({ errors: [detail] });
  }
  if (process.env.LOG_ERRORS) console.error(err);
  for (const h of CORS_HEADERS) res.removeHeader(h);
  res.status(500).type('text/plain; charset=utf-8').send('Internal Server Error');
}

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    answerError(err, host.switchToHttp().getResponse<Response>());
  }
}
