// ported from: src/errors.rs (Errors, FieldValidator)
// behavior of: validator 0.14 (#[derive(Validate)]) + FieldValidator::extract
// The validation answer: 422 {"errors": {"<field>": [<codes>]}}. A field that is missing or null is not validated
// (Option::None), it is only reported as "can't be blank" by extract.
import { ValidationError, ValidationPipe } from '@nestjs/common';
import { FieldErrors } from '../errors/http-error';

export const BLANK = "can't be blank";

function fields(errors: ValidationError[], out: Record<string, string[]> = {}) {
  for (const e of errors) {
    if (e.children?.length) fields(e.children, out);
    if (!e.constraints) continue;
    out[e.property] = e.constraints.isDefined ? [BLANK] : Object.values(e.constraints);
  }
  return out;
}

export const rulesPipe = () =>
  new ValidationPipe({ forbidUnknownValues: false, validationError: { target: false }, exceptionFactory: (errors) => new FieldErrors(fields(errors)) });
