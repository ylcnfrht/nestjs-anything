// ported from: app/models/schemas/users.py, app/models/schemas/articles.py, app/models/schemas/comments.py, app/models/schemas/rwschema.py, app/models/domain/rwmodel.py
// behavior of: pydantic 1.9 field validation as FastAPI ran it for app/models/schemas/*.py (str, EmailStr, HttpUrl
//   List[str], int Query/Path with ge=), and fastapi/dependencies/utils.py (request_body_to_args with embed=True)
// class-validator constraints that answer like the API's validation: each failing field reports
// [{loc, msg, type, ctx?}] (loc relative to the field) as its message; ValidationPipe's exceptionFactory joins them.
import { Transform, plainToInstance, type ClassConstructor } from 'class-transformer';
import { ValidateNested, ValidatorConstraint, getMetadataStorage, isEmail, registerDecorator, type ValidationArguments, type ValidatorConstraintInterface } from 'class-validator';
import { validateHttpUrl } from '../../common/http-url';
import { asText, parseInteger, strip } from '../../common/text';

export interface FieldError {
  loc: (string | number)[];
  msg: string;
  type: string;
  ctx?: Record<string, unknown>;
}
type Check = (value: unknown) => FieldError[];

export const MISSING: FieldError = { loc: [], msg: 'field required', type: 'value_error.missing' };
const NONE: FieldError = { loc: [], msg: 'none is not an allowed value', type: 'type_error.none.not_allowed' };
const NOT_STR: FieldError = { loc: [], msg: 'str type expected', type: 'type_error.str' };

// A Python attribute that is not data (str.title is a bound method): no str field accepts it.
export const NOT_DATA = Symbol('not data');
// dict(value) failed for a model without orm_mode
export const NOT_A_DICT = Symbol('not a dict');

@ValidatorConstraint({ name: 'apiField' })
class FieldConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments) {
    return (args.constraints[0] as Check)(value).length === 0;
  }
  defaultMessage(args: ValidationArguments) {
    return JSON.stringify((args.constraints[0] as Check)(args.value));
  }
}
const field = (check: Check): PropertyDecorator => (target, property) =>
  registerDecorator({ target: target.constructor, propertyName: property as string, constraints: [check], validator: FieldConstraint });
const both = (...decorators: PropertyDecorator[]): PropertyDecorator => (t, p) => decorators.forEach((d) => d(t, p));

// presence rules shared by every field: missing / null, then the field's own check
const present = (optional: boolean, check: Check): Check => (v) => (v === undefined ? (optional ? [] : [MISSING]) : v === null ? (optional ? [] : [NONE]) : check(v));
const toText = (v: unknown) => (v === undefined || v === null ? v : (asText(v) ?? v));

// str (Optional[str] with optional): numbers and booleans become text, anything else is "str type expected"
export const TextField = (o: { optional?: boolean } = {}) =>
  both(Transform(({ value }) => toText(value)), field(present(!!o.optional, (v) => (typeof v === 'string' ? [] : [NOT_STR]))));

// EmailStr (pydantic validate_email): an optional "Name <addr>" form, whitespace stripped, checked with
// class-validator's isEmail, stored with the local part as written and the rest lower-cased
const PRETTY = /^([\p{L}\p{N}_ ]*?) *<([^\n]*)> *$/u;
function normalizeEmail(input: string): string | null {
  const email = strip(PRETTY.exec(input)?.[2] ?? input);
  if (!isEmail(email)) return null;
  const at = email.indexOf('@');
  return email.slice(0, at) + email.slice(at).toLowerCase();
}
export const EmailField = (o: { optional?: boolean } = {}) =>
  both(
    Transform(({ value }) => {
      const v = toText(value);
      return typeof v === 'string' ? (normalizeEmail(v) ?? new InvalidEmail(v)) : v;
    }),
    field(present(!!o.optional, (v) => (v instanceof InvalidEmail ? [{ loc: [], msg: 'value is not a valid email address', type: 'value_error.email' }] : typeof v === 'string' ? [] : [NOT_STR]))),
  );
class InvalidEmail {
  constructor(readonly value: string) {}
}

// HttpUrl
export const UrlField = (o: { optional?: boolean } = {}) =>
  both(
    Transform(({ value }) => {
      const v = toText(value);
      if (typeof v !== 'string') return v;
      const r = validateHttpUrl(v);
      return 'value' in r ? r.value : new InvalidUrl(r.error);
    }),
    field(present(!!o.optional, (v) => (v instanceof InvalidUrl ? [{ loc: [], ...v.error }] : typeof v === 'string' ? [] : [NOT_STR]))),
  );
class InvalidUrl {
  constructor(readonly error: Omit<FieldError, 'loc'>) {}
}

// List[str] with a default of [] (give the property an initializer): every bad item is reported at its index.
// `name`: the field's own name, accepted as a key too (allow_population_by_field_name: tagList or tags).
export const TextListField = (o: { name?: string } = {}) =>
  both(
    (target, property) => {
      if (o.name) ((target.constructor as { aliases?: Record<string, string> }).aliases ??= {})[property as string] = o.name;
    },
    Transform(({ value }) => (Array.isArray(value) ? value.map(toText) : value)),
    field((v) => {
      if (v === null) return [NONE];
      if (!Array.isArray(v)) return [{ loc: [], msg: 'value is not a valid list', type: 'type_error.list' }];
      return v.flatMap((item, i) => (item === null ? [{ ...NONE, loc: [i] }] : typeof item === 'string' ? [] : [{ ...NOT_STR, loc: [i] }]));
    }),
  );

// int Query/Path parameter with ge= (a default is the property's initializer): Python int() of the text
export const IntegerField = (o: { ge: number }) =>
  both(
    Transform(({ value }) => (typeof value === 'string' ? (parseInteger(value) ?? value) : value)),
    field((v) => {
      if (v === undefined) return [MISSING];
      if (typeof v !== 'bigint') return [{ loc: [], msg: 'value is not a valid integer', type: 'type_error.integer' }];
      return v < BigInt(o.ge) ? [{ loc: [], msg: `ensure this value is greater than or equal to ${o.ge}`, type: 'value_error.number.not_ge', ctx: { limit_value: o.ge } }] : [];
    }),
  );

// Optional[str] query parameter (query values are always text)
export const OptionalQueryText = () => field(() => []);

// Python attributes of the JSON value types, for models read with orm_mode (getattr on a non-dict body)
const ATTRIBUTES: Record<string, string[]> = {
  string: ['capitalize', 'casefold', 'center', 'count', 'encode', 'endswith', 'expandtabs', 'find', 'format', 'format_map', 'index', 'isalnum', 'isalpha', 'isascii', 'isdecimal', 'isdigit', 'isidentifier', 'islower', 'isnumeric', 'isprintable', 'isspace', 'istitle', 'isupper', 'join', 'ljust', 'lower', 'lstrip', 'maketrans', 'partition', 'removeprefix', 'removesuffix', 'replace', 'rfind', 'rindex', 'rjust', 'rpartition', 'rsplit', 'rstrip', 'split', 'splitlines', 'startswith', 'strip', 'swapcase', 'title', 'translate', 'upper', 'zfill'],
  array: ['append', 'clear', 'copy', 'count', 'extend', 'index', 'insert', 'pop', 'remove', 'reverse', 'sort'],
  integer: ['as_integer_ratio', 'bit_length', 'conjugate', 'denominator', 'from_bytes', 'imag', 'numerator', 'real', 'to_bytes'],
  number: ['as_integer_ratio', 'conjugate', 'fromhex', 'hex', 'imag', 'is_integer', 'real'],
};
const pyType = (v: unknown) => (typeof v === 'string' ? 'string' : Array.isArray(v) ? 'array' : typeof v === 'bigint' || typeof v === 'boolean' ? 'integer' : typeof v === 'number' ? 'number' : 'other');
const isDict = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fieldsOf = (model: ClassConstructor<object>) => [...new Set(getMetadataStorage().getTargetValidationMetadatas(model, '', true, false).map((m) => m.propertyName))];

// dict(value) in Python: pairs from a list of 2-item lists, 2-character strings or 2-key objects
function asDict(v: unknown): Record<string, unknown> | typeof NOT_A_DICT {
  if (isDict(v)) return v;
  if (typeof v === 'string' && v === '') return {};
  if (!Array.isArray(v)) return NOT_A_DICT;
  const out: Record<string, unknown> = {};
  for (const item of v) {
    const pair = typeof item === 'string' ? [...item] : Array.isArray(item) ? item : isDict(item) ? Object.keys(item) : null;
    if (!pair || pair.length !== 2 || isDict(pair[0]) || Array.isArray(pair[0])) return NOT_A_DICT;
    if (typeof pair[0] === 'string') out[pair[0]] = pair[1];
  }
  return out;
}

// a field missing under its alias is read under its name
function withAliases(model: ClassConstructor<object>, d: Record<string, unknown>) {
  const aliases = (model as { aliases?: Record<string, string> }).aliases ?? {};
  const out = { ...d };
  for (const [alias, name] of Object.entries(aliases)) if (!(alias in out) && name in out) out[alias] = out[name];
  return out;
}

// The embedded body key (Body(..., embed=True, alias=...)): required; a dict is validated as the model; with
// orm_mode any other value is read by attribute (str.title exists, everything else is missing); without orm_mode it
// must convert with dict().
export const EmbeddedModel = (model: ClassConstructor<object>, o: { ormMode: boolean }) =>
  both(
    Transform(({ value }) => {
      if (value === undefined || value === null) return undefined;
      if (isDict(value)) return plainToInstance(model, withAliases(model, value));
      if (!o.ormMode) {
        const d = asDict(value);
        return d === NOT_A_DICT ? NOT_A_DICT : plainToInstance(model, withAliases(model, d));
      }
      const attrs = ATTRIBUTES[pyType(value)] ?? [];
      return plainToInstance(model, Object.fromEntries(fieldsOf(model).filter((f) => attrs.includes(f)).map((f) => [f, NOT_DATA])));
    }),
    field((v) => (v === undefined ? [MISSING] : v === NOT_A_DICT ? [{ loc: [], msg: 'value is not a valid dict', type: 'type_error.dict' }] : [])),
    ValidateNested(),
  );

// Where a DTO's values come from, the first item of every loc
export const From = (location: 'body' | 'query' | 'path'): ClassDecorator => (target) => {
  (target as unknown as { location: string }).location = location;
};
