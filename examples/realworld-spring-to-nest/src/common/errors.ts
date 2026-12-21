import { hashKeyOrder } from './text';

// The legacy app's error answers, by where they come from:
// - Spring Security's entry point: 401, empty body.
// - Spring MVC's default handlers (unreadable body, bad query int, wrong content type): 400/415, empty body.
// - Bean validation: 422 {"errors":{field:[messages]}}, keys in java.util.HashMap order.
// - Bad login: 422 {"message":"invalid email or password"}.
// - @ResponseStatus exceptions (403, 404) and anything unexpected (500): Spring Boot's error page as JSON.
export class HttpError extends Error {
  constructor(readonly status: 403 | 404 | 500) {
    super(String(status));
  }
}
// The legacy exception names: thrown by services and guards, answered with Spring Boot's error page.
export class ResourceNotFound extends HttpError {
  constructor() {
    super(404);
  }
}
export class NoAuthorization extends HttpError {
  constructor() {
    super(403);
  }
}
export class Unauthorized extends Error {}
export class EmptyError extends Error {
  constructor(readonly status: 400 | 415) {
    super(String(status));
  }
}
export class ValidationFailed extends Error {
  // [field, message] in the order the validator reports them
  constructor(readonly errors: [string, string][]) {
    super('validation');
  }
}
export class InvalidLogin extends Error {}

export function errorsBody(errors: [string, string][]) {
  const byField = new Map<string, string[]>();
  for (const [f, m] of errors) byField.set(f, [...(byField.get(f) ?? []), m]);
  return { errors: Object.fromEntries(hashKeyOrder([...byField.keys()]).map((f) => [f, byField.get(f)])) };
}
