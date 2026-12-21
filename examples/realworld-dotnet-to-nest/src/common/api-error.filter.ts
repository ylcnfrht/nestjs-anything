// ported from: Infrastructure/Errors/ErrorHandlingMiddleware.cs, Infrastructure/ValidatorActionFilter.cs, ServicesExtensions.cs (OnChallenge)
import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { ModelStateInvalid, RestException, TokenMissing, UnsupportedMediaType, ValidationFailed, validationBody } from './errors';

// Error answers in the format the API's clients already handle (common/errors.ts lists them).
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const json = (status: number, body: unknown) => res.status(status).setHeader('Content-Type', 'application/json').end(JSON.stringify(body));
    if (err instanceof RestException) return json(err.status, { errors: { [err.field]: [err.detail] } });
    if (err instanceof ValidationFailed) return json(422, validationBody(err.failures));
    if (err instanceof ModelStateInvalid) return json(422, { errors: err.errors });
    if (err instanceof TokenMissing) return json(401, { errors: { token: ['is missing'] } });
    if (err instanceof UnsupportedMediaType) return res.status(415).setHeader('Content-Length', '0').end();
    if (!(err instanceof Error && err.message.startsWith('quirk:'))) console.error(err);
    return json(500, { errors: 'InternalServerError' });
  }
}
