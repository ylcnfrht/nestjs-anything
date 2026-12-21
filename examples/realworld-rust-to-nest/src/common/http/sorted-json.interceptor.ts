// ported from: src/routes/users.rs, src/routes/articles.rs, src/routes/profiles.rs, src/routes/tags.rs
// Every answer is built with serde_json's json! macro: a Value whose objects keep their keys sorted (serde_json
// without preserve_order), structs inside it included. Here the same order is applied to what handlers return.
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';

export function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v === null || typeof v !== 'object') return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]));
}

@Injectable()
export class SortedJsonInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler) {
    return next.handle().pipe(map(sortKeys));
  }
}
