import { ArgumentMetadata, ValidationError, ValidationPipe } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { registerDecorator, ValidationArguments, ValidationOptions } from 'class-validator';
import { EmptyError, ValidationFailed } from './errors';
import { isBlank, isEmail } from './text';

// Bean Validation as the legacy app declares it, in class-validator form.

// @NotBlank: null, "" or only code units <= U+0020 (Java's trim), with the legacy message.
export function NotBlank(options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({ name: 'NotBlank', target: target.constructor, propertyName, options: { message: "can't be empty", ...options }, validator: { validate: (v: unknown) => !isBlank(v) } });
}
// Hibernate's @Email: null and "" pass (class-validator's @IsEmail rejects "" and differs on edge cases).
export function IsEmailAddress(options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({ name: 'IsEmailAddress', target: target.constructor, propertyName, options: { message: 'should be an email', ...options }, validator: { validate: (v: unknown) => isEmail(v as string | null) } });
}

// Jackson's String binding: strings as they are, numbers with their source text (7.50 -> "7.50"), booleans as
// "true"/"false", null stays null; an object or array where a string belongs is an unreadable body (400).
// (JsonRoot marks numbers as {__num: source} so the source text survives JSON.parse.)
export function asString(x: any): string | null | undefined {
  if (x === undefined || x === null || typeof x === 'string') return x;
  if (typeof x === 'boolean') return String(x);
  if (x && typeof x === 'object' && '__num' in x) return x.__num;
  throw new EmptyError(400);
}
export const AsString = () => Transform(({ obj, key }) => asString(obj[key]), { toClassOnly: true });
// List<String>: an array of such strings; a single string or number is not accepted as a list (400).
export const AsStringList = () =>
  Transform(
    ({ obj, key }) => {
      const x = obj[key];
      if (x === undefined || x === null) return x;
      if (!Array.isArray(x)) throw new EmptyError(400);
      return x.map(asString);
    },
    { toClassOnly: true },
  );

// Field errors in the order class-validator reports them; the filter writes Spring's {"errors": {...}} body.
export const toValidationFailed = (errors: ValidationError[]) => new ValidationFailed(errors.flatMap((e) => Object.values(e.constraints ?? {}).map((m) => [e.property, m] as [string, string])));

// The global pipe. A {"user": null} body reaches the handler as null, as in the legacy app (which then fails there).
export class ApiValidationPipe extends ValidationPipe {
  constructor() {
    super({ transform: true, validateCustomDecorators: true, forbidUnknownValues: false, exceptionFactory: toValidationFailed });
  }
  override async transform(value: unknown, metadata: ArgumentMetadata) {
    return value === null ? null : super.transform(value, metadata);
  }
}

export type { ValidationArguments };
