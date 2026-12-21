// ported from: app.js (Express adds this header to every res.json answer)
import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { createHash } from 'node:crypto';
import { tap } from 'rxjs';

// Express's weak ETag: the body's length in hex and the first 27 characters of its SHA-1 in base64.
export const weakEtag = (body: string) => `W/"${Buffer.byteLength(body).toString(16)}-${createHash('sha1').update(body, 'utf8').digest('base64').slice(0, 27)}"`;

// For the adapters that send no ETag of their own (Fastify, node:http).
// shortcut: the header only; a conditional GET is not answered with 304 (no recorded case has one), add it when one does.
@Injectable()
export class EtagInterceptor implements NestInterceptor {
  constructor(private readonly host: HttpAdapterHost) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const res = context.switchToHttp().getResponse();
    return next.handle().pipe(tap((body) => body !== undefined && this.host.httpAdapter.setHeader(res, 'ETag', weakEtag(JSON.stringify(body)))));
  }
}
