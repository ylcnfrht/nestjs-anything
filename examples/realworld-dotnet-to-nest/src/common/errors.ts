// ported from: Infrastructure/Errors/RestException.cs, Infrastructure/Errors/Constants.cs, Infrastructure/Errors/ErrorHandlingMiddleware.cs
// The API's error answers, by where they come from (ApiErrorFilter writes them):
// - RestException: {"errors":{field:[message]}} with its status (404, 403, 409, 401).
// - ValidationFailed (request rules): 422 {"errors":{field:[messages]}}, fields in rule order.
// - ModelStateInvalid (a request the API could not bind): 422 {"errors":{key:[messages]}} incl. keys without errors.
// - TokenMissing: 401 {"errors":{"token":["is missing"]}}.
// - UnsupportedMediaType: 415, empty body.
// - anything else: 500 {"errors":"InternalServerError"}.
export const NOT_FOUND = 'not found';
export const IN_USE = 'has already been taken';
export const BLANK = "can't be blank";
export const INVALID = 'is invalid';
export const FORBIDDEN = 'forbidden';
export const PASSWORD_TOO_SHORT = 'is too short (minimum is 8 characters)';

export class RestException extends Error {
  constructor(
    readonly status: number,
    readonly field: string,
    readonly detail: string,
  ) {
    super(`${status} ${field} ${detail}`);
  }
}
export const notFound = (field: string) => new RestException(404, field, NOT_FOUND);
export const forbidden = (field: string) => new RestException(403, field, FORBIDDEN);
export const taken = (field: string) => new RestException(409, field, IN_USE);

export class ValidationFailed extends Error {
  // [field, message] in the order the rules report them
  constructor(readonly failures: [string, string][]) {
    super('validation');
  }
}

export class ModelStateInvalid extends Error {
  constructor(readonly errors: Record<string, string[]>) {
    super('model state');
  }
}

export class TokenMissing extends Error {}
export class UnsupportedMediaType extends Error {}

// Grouped by field in first-seen order, each message once.
export function validationBody(failures: [string, string][]) {
  const errors: Record<string, string[]> = {};
  for (const [field, message] of failures) if (!(errors[field] ??= []).includes(message)) errors[field].push(message);
  return { errors };
}
