// ported from: app/api/errors/validation_error.py
// behavior of: fastapi.exceptions.RequestValidationError
// The 422 answer: {"errors": [{loc, msg, type, ctx?}]} in the order the fields are declared.
import { ValidationPipe, type ValidationError } from '@nestjs/common';
import type { FieldError } from './fields';

export class RequestValidationError extends Error {
  constructor(readonly errors: FieldError[]) {
    super('request validation failed');
  }
}

export function toFieldErrors(errors: ValidationError[], prefix?: (string | number)[]): FieldError[] {
  const out: FieldError[] = [];
  for (const e of errors) {
    const base = [...(prefix ?? [(e.target?.constructor as { location?: string }).location ?? 'body']), e.property];
    const own = e.constraints?.apiField;
    if (own) for (const f of JSON.parse(own) as FieldError[]) out.push({ loc: [...base, ...f.loc], msg: f.msg, type: f.type, ...(f.ctx ? { ctx: f.ctx } : {}) });
    else if (e.children?.length) out.push(...toFieldErrors(e.children, base));
  }
  return out;
}

export const validation = (shape: (errors: FieldError[]) => FieldError[] = (x) => x) =>
  new ValidationPipe({
    transform: true,
    validateCustomDecorators: true,
    stopAtFirstError: true,
    forbidUnknownValues: false,
    validationError: { target: true, value: false },
    exceptionFactory: (errors) => new RequestValidationError(shape(toFieldErrors(errors))),
  });
