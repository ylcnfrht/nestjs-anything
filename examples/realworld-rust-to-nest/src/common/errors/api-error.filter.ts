// ported from: src/lib.rs, src/errors.rs
// Every error answer: field errors, the not_found catcher, and the standard error page for everything else
// (a guard's 403, a body that is not JSON, and 500 for any other exception: the legacy panics there).
import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { errorPage } from './error-page';
import { ErrorPage, FieldErrors, NotFound } from './http-error';
import { sortKeys } from '../http/sorted-json.interceptor';

export function answerError(err: unknown, req: Request, res: Response) {
  if (err instanceof FieldErrors) return res.status(422).json(sortKeys({ errors: err.fields }));
  // a route that did not match (Nest's own 404) and a path segment that is not valid UTF-8 (Express's 400) both
  // reach not_found
  const routing = err instanceof HttpException && !(err instanceof ErrorPage) && [400, 404].includes(err.getStatus());
  if (err instanceof NotFound || routing || err instanceof URIError)
    return res.status(404).json({ reason: 'Resource was not found.', status: 'error' });
  const status = err instanceof HttpException ? err.getStatus() : 500;
  if (status === 500) console.error(err);
  const page = errorPage(status, req.headers.accept);
  return res.status(status).type(page.contentType).send(page.body);
}

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    answerError(err, ctx.getRequest<Request>(), ctx.getResponse<Response>());
  }
}
