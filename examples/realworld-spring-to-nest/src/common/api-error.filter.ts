import { ArgumentsHost, Catch, ExceptionFilter, HttpException, NotFoundException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { errorTimestamp } from './text';
import { isPermitted } from '../auth/access';
import { allow405, methodsFor } from './routes';
import { EmptyError, HttpError, InvalidLogin, Unauthorized, ValidationFailed, errorsBody } from './errors';

// Error answers in the format the API's clients already handle (kept from the Spring app).
const REASONS: Record<number, string> = { 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error' };

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    if (host.getType<string>() === 'graphql') return err; // GraphQL errors are shaped by graphql/legacy-errors.ts
    const req = host.switchToHttp().getRequest<Request>();
    const res = host.switchToHttp().getResponse<Response>();
    const json = (status: number, body: unknown) => res.status(status).type('application/json').send(JSON.stringify(body));
    const errorPage = (status: number) => json(status, { timestamp: errorTimestamp(), status, error: REASONS[status], path: req.originalUrl.split('?')[0] });
    if (err instanceof Unauthorized) return res.status(401).end();
    if (err instanceof EmptyError) {
      if (err.status === 415) res.setHeader('Accept', 'application/json, application/*+json');
      return res.status(err.status).end();
    }
    if (err instanceof ValidationFailed) return json(422, errorsBody(err.errors));
    if (err instanceof InvalidLogin) return json(422, { message: 'invalid email or password' });
    if (err instanceof HttpError) return errorPage(err.status);
    // No route: Spring Security answers anonymous requests to anything it does not permit before routing.
    if (err instanceof NotFoundException && !(req as any).user && !isPermitted(req.method, req.path)) return res.status(401).end();
    // A path that is mapped for other methods: 405 and what it allows (empty body).
    if (err instanceof NotFoundException && methodsFor(req.path).length) {
      res.setHeader('Allow', allow405(methodsFor(req.path)));
      return res.status(405).end();
    }
    if (err instanceof NotFoundException) return errorPage(404);
    if (!(err instanceof HttpException)) console.error(err);
    return errorPage(500);
  }
}
