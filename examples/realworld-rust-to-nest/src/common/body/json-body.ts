// ported from: src/routes/users.rs, src/routes/articles.rs
// behavior of: Rocket 0.5 `format = "json"` routes and the Json<T> data guard
// Request bodies: a route that takes JSON only matches a JSON Content-Type (else not_found, before any guard); the
// body is then read after the guards, as serde reads it: 400 when it is not JSON, 422 when it does not fit the struct.
import { ArgumentMetadata, CanActivate, ExecutionContext, Injectable, PipeTransform, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import type { Request } from 'express';
import { JsonDataError, JsonSyntaxError, parseJson, readStruct, type StructSpec } from '../../compat/serde-json';
import { ErrorPage, NotFound } from '../errors/http-error';

const JSON_BODY = 'json-body';
export const JsonBody = () => SetMetadata(JSON_BODY, true);

// only a fully specific application/json matches (case-insensitive, parameters ignored): application/* and */* do not
const isJson = (contentType: string | undefined) => /^\s*application\/json\s*(;.*)?$/i.test(contentType ?? '');

@Injectable()
export class JsonContentTypeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext) {
    if (!this.reflector.get<boolean>(JSON_BODY, ctx.getHandler())) return true;
    if (!isJson(ctx.switchToHttp().getRequest<Request>().headers['content-type'])) throw new NotFound();
    return true;
  }
}

// A body DTO names its serde struct shape in `static serde`; the pipe hands the rules pipe an instance of it.
type BodyClass = { new (): object; serde?: StructSpec };
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

@Injectable()
export class JsonBodyPipe implements PipeTransform {
  transform(value: unknown, meta: ArgumentMetadata) {
    const spec = (meta.metatype as BodyClass | undefined)?.serde;
    if (meta.type !== 'body' || !spec) return value;
    try {
      const text = Buffer.isBuffer(value) ? utf8.decode(value) : '';
      return plainToInstance(meta.metatype as BodyClass, readStruct(parseJson(text), spec));
    } catch (err) {
      if (err instanceof JsonSyntaxError || err instanceof TypeError) throw new ErrorPage(400);
      if (err instanceof JsonDataError) throw new ErrorPage(422);
      throw err;
    }
  }
}
