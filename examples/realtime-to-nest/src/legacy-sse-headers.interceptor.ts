import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { ServerResponse } from 'http';

// @Sse always answers with its own cache headers (Cache-Control: private, no-cache, no-store, ..., Pragma,
// Expires, X-Accel-Buffering) and lets nothing override them. The legacy app sent only these three, and the
// gate compares headers, so the head Nest writes is replaced with the legacy one.
const LEGACY = { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' };

@Injectable()
export class LegacySseHeaders implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const res = ctx.switchToHttp().getResponse<ServerResponse>();
    const writeHead = res.writeHead.bind(res);
    res.writeHead = ((status: number) => writeHead(status, LEGACY)) as typeof res.writeHead;
    return next.handle();
  }
}
