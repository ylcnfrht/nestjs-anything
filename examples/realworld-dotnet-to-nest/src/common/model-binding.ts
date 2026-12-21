// ported from: Infrastructure/ValidatorActionFilter.cs
// Request binding before any rule or handler runs: route values, query values and the JSON body. A value that cannot be
// bound answers 422 with every bound key (keys without errors too: {"slug":[],"id":["The value 'x' is not valid."]});
// a body that is not JSON answers 415. Runs after the auth guard, before the validation pipe.
import { CallHandler, createParamDecorator, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import type { Request } from 'express';
import { ModelStateInvalid, UnsupportedMediaType } from './errors';
import { JsonBodyError, readJsonBody, Shape } from './json-body';

type Spec =
  | { from: 'route' | 'query'; name: string; type: 'string' | 'int' }
  | { from: 'body'; name: string; shape: Shape & { kind: 'object' }; required: string };

const bound = createParamDecorator((spec: Spec, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().bound?.[spec.name]);
// @RouteValue('slug') slug: string, @RouteValue('id', 'int') id: number
export const RouteValue = (name: string, type: 'string' | 'int' = 'string') => bound({ from: 'route', name, type } satisfies Spec);
// @QueryValue('limit', 'int') limit?: number
export const QueryValue = (name: string, type: 'string' | 'int' = 'string') => bound({ from: 'query', name, type } satisfies Spec);
// @JsonBody('command', UserShapes.create, 'User') body: RegisterRequest: the envelope property must not be null.
export const JsonBody = (name: string, shape: Shape & { kind: 'object' }, required: string) => bound({ from: 'body', name, shape, required } satisfies Spec);

// An int as the API reads it from the URL: trimmed; "0x"/"&h"/"#" means hex (32-bit, wraps, a second "0x" and a "+"
// allowed); else an optional sign and digits within the int range. A value it cannot read is 'invalid' ("The value
// 'x' is not valid."); an empty hex number or a hex minus sign is 'unreadable' (an error with an empty message).
export function parseInt32(text: string): number | 'invalid' | 'unreadable' {
  const t = text.trim();
  const prefix = t.match(/^(?:0x|&h|#)/i);
  if (prefix) {
    let h = t.slice(prefix[0].length);
    if (h === '' || h.startsWith('-')) return 'unreadable';
    if (h.startsWith('+')) h = h.slice(1);
    if (/^0x/i.test(h)) h = h.slice(2);
    if (!/^[0-9a-f]+$/i.test(h) || parseInt(h, 16) > 0xffffffff) return 'invalid';
    return parseInt(h, 16) | 0;
  }
  if (!/^[+-]?\d+$/.test(t)) return 'invalid';
  const n = Number(t);
  return n >= -2147483648 && n <= 2147483647 ? n : 'invalid';
}

// Route values decode like the API's router: everything but an encoded "/" (http.ts keeps it as "%2F").
function routeValue(req: Request, name: string): string | undefined {
  const v = req.params?.[name];
  return typeof v === 'string' ? v : undefined;
}
// Query values: names match case-insensitively; every value of a name, in order.
function queryValues(req: Request, name: string): string[] | undefined {
  const q = req.originalUrl.split('?').slice(1).join('?');
  const all = [...new URLSearchParams(q)].filter(([k]) => k.toLowerCase() === name.toLowerCase()).map(([, v]) => v);
  return all.length ? all : undefined;
}

const JSON_TYPE = /^\s*(application\/json|text\/json|application\/[^;\s]+\+json)\s*(;|$)/i;

@Injectable()
export class ModelBindingInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest<Request & { bound?: Record<string, unknown>; rawBody?: Buffer }>();
    const args: Record<string, { index: number; data: Spec }> = Reflect.getMetadata(ROUTE_ARGS_METADATA, ctx.getClass(), ctx.getHandler().name) ?? {};
    const specs = Object.values(args).sort((a, b) => a.index - b.index).map((a) => a.data).filter((d): d is Spec => !!d && typeof d === 'object' && 'from' in d);
    const values: Record<string, unknown> = {};
    const state = new ModelState();
    for (const spec of specs) {
      if (spec.from === 'body') {
        if (!JSON_TYPE.test(req.headers['content-type'] ?? '')) throw new UnsupportedMediaType();
        bindBody(req.rawBody ?? Buffer.alloc(0), spec, state, values);
        continue;
      }
      const raw = spec.from === 'route' ? [routeValue(req, spec.name)].filter((v): v is string => v !== undefined) : queryValues(req, spec.name);
      if (!raw?.length) continue;
      state.add(spec.name);
      const first = raw[0];
      if (spec.type === 'int') {
        if (first.trim() === '') continue; // empty: no value, no error
        const n = parseInt32(first);
        if (n === 'invalid') state.add(spec.name, `The value '${raw.join(',')}' is not valid.`);
        else if (n === 'unreadable') state.add(spec.name, '');
        else values[spec.name] = n;
      } else if (first.trim() === '') {
        // whitespace binds as null; the route values are required
        if (spec.from === 'route') state.add(spec.name, `The ${spec.name} field is required.`);
      } else values[spec.name] = first;
    }
    if (state.invalid) throw new ModelStateInvalid(state.toJSON());
    req.bound = values;
    return next.handle();
  }
}

function bindBody(body: Buffer, spec: Spec & { from: 'body' }, state: ModelState, values: Record<string, unknown>) {
  const required = () => state.add(spec.name, `The ${spec.name} field is required.`);
  if (!body.length) return state.add('', 'A non-empty request body is required.'), required();
  let value: Record<string, unknown> | null;
  try {
    value = readJsonBody(body.toString('utf8'), spec.shape);
  } catch (err) {
    if (!(err instanceof JsonBodyError)) throw err;
    return state.add(err.path, err.detail), required();
  }
  if (value === null) return state.add('', 'A non-empty request body is required.'), required();
  const envelope = Object.keys(spec.shape.fields)[0];
  if (value[envelope] == null) return state.add(spec.required, `The ${spec.required} field is required.`);
  values[spec.name] = value;
}

// The bound keys and their errors. Listed level by level ("a" before "a.b"), and within a level shorter keys first,
// then case-insensitively: {"tag":[],"limit":[...],"author":[],"offset":[...],"favorited":[]}.
export class ModelState {
  private readonly entries = new Map<string, string[]>();
  add(key: string, error?: string) {
    const list = this.entries.get(key) ?? [];
    if (error !== undefined) list.push(error);
    this.entries.set(key, list);
  }
  get invalid() {
    return [...this.entries.values()].some((e) => e.length);
  }
  toJSON(): Record<string, string[]> {
    type Node = { seg: string; key?: string; children: Node[] };
    const root: Node = { seg: '', children: [] };
    for (const key of this.entries.keys()) {
      if (key === '') {
        root.key = key;
        continue;
      }
      let node = root;
      for (const seg of key.split(/\.|(?=\[)/)) {
        let child = node.children.find((c) => c.seg.toLowerCase() === seg.toLowerCase());
        if (!child) node.children.push((child = { seg, children: [] }));
        node = child;
      }
      node.key = key;
    }
    const order = (a: Node, b: Node) => a.seg.length - b.seg.length || (a.seg.toLowerCase() < b.seg.toLowerCase() ? -1 : a.seg.toLowerCase() > b.seg.toLowerCase() ? 1 : 0);
    const out: Record<string, string[]> = {};
    if (root.key !== undefined) out[''] = this.entries.get('')!;
    for (let level = [...root.children].sort(order); level.length; ) {
      const next: Node[] = [];
      for (const n of level) {
        if (n.key !== undefined) out[n.key] = this.entries.get(n.key)!;
        next.push(...[...n.children].sort(order));
      }
      level = next;
    }
    return out;
  }
}
