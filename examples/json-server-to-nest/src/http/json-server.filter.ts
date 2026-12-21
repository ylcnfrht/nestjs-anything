import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Response } from 'express';
import { sendError, sendJson } from './send';

// Errors in json-server's shape: { "error": "Not Found" } for 404s and bad bodies, a plain 500 for the rest.
@Catch()
export class JsonServerExceptionFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (err instanceof HttpException) return sendJson(res, err.getStatus(), { error: err.message });
    sendError(res, err);
  }
}
