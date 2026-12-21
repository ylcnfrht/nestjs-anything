// ported from: Infrastructure/ValidationPipelineBehavior.cs, Infrastructure/Errors/ErrorHandlingMiddleware.cs
// The request rules (not-empty, length, email shape) in class-validator form, with the API's messages, and the
// global pipe that answers a broken rule with 422 {"errors":{"username":["can't be blank"], ...}}.
import { ValidationError, ValidationPipe } from '@nestjs/common';
import { registerDecorator, ValidationArguments, ValidationOptions } from 'class-validator';
import { ValidationFailed } from './errors';

// Each rule remembers where it stands on its property (decorator expressions run top to bottom), so messages come
// out in the order the rules are written. `stop`: the property's first failing rule is its only message.
let seq = 0;
type RuleOptions = ValidationOptions & { stop?: boolean };
function rule(name: string, validate: (v: unknown) => boolean, message: string | ((a: ValidationArguments) => string), options: RuleOptions = {}) {
  const context = { seq: seq++, stop: !!options.stop };
  return (target: object, propertyName: string) =>
    registerDecorator({ name, target: target.constructor, propertyName, options: { message, ...options, context }, validator: { validate } });
}

// .NET's char.IsWhiteSpace
const WHITESPACE = /^[\t\n\u000B\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]*$/;
const isEmpty = (v: unknown) => v == null || (typeof v === 'string' && WHITESPACE.test(v)) || (Array.isArray(v) && v.length === 0);

// null, "", whitespace only or an empty list
export const NotEmpty = (message: string, options?: RuleOptions) => rule('notEmpty', (v) => !isEmpty(v), message, options);
export const NotNull = (displayName: string, options?: RuleOptions) => rule('notNull', (v) => v != null, `'${displayName}' must not be empty.`, options);
// lengths in UTF-16 code units; null passes
export const MaxLength = (max: number, displayName: string, options?: RuleOptions) =>
  rule('maxLength', (v) => typeof v !== 'string' || v.length <= max, (a) => `The length of '${displayName}' must be ${max} characters or fewer. You entered ${String(a.value).length} characters.`, options);
export const MinLength = (min: number, message: string, options?: RuleOptions) => rule('minLength', (v) => typeof v !== 'string' || v.length >= min, message, options);
// exactly one "@", neither first nor last; null passes
export const EmailAddress = (message: string, options?: RuleOptions) =>
  rule('email', (v) => v == null || (typeof v === 'string' && v.indexOf('@') > 0 && v.indexOf('@') !== v.length - 1 && v.indexOf('@') === v.lastIndexOf('@')), message, options);

// Broken rules as [field, message], fields named by their last segment ("user.username" -> "username").
export function toValidationFailed(errors: ValidationError[]) {
  const out: [string, string][] = [];
  const walk = (list: ValidationError[]) => {
    for (const e of list) {
      const rules = Object.entries(e.constraints ?? {}).map(([name, message]) => ({ message, ...(e.contexts?.[name] as { seq: number; stop: boolean }) }));
      rules.sort((a, b) => a.seq - b.seq);
      const kept = rules.some((r) => r.stop) ? rules.slice(0, 1) : rules;
      for (const r of kept) out.push([e.property, r.message]);
      walk(e.children ?? []);
    }
  };
  walk(errors);
  return new ValidationFailed(out);
}

export class ApiValidationPipe extends ValidationPipe {
  constructor() {
    super({ transform: true, validateCustomDecorators: true, forbidUnknownValues: false, exceptionFactory: toValidationFailed });
  }
}
