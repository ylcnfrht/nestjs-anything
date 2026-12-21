// ported from: src/errors.rs, src/lib.rs
// The three error answers clients see, as exceptions services and guards throw.
import { HttpException } from '@nestjs/common';

// No catcher of its own: the standard error page for the status (HTML, or JSON when Accept prefers it).
export class ErrorPage extends HttpException {
  constructor(status: number) {
    super('error page', status);
  }
}

// The not_found catcher: every 404, including an Option that came back None and a path that matched no route.
export class NotFound extends HttpException {
  constructor() {
    super('not found', 404);
  }
}

// Errors (errors.rs): 422 {"errors": {"<field>": ["<code>", ...]}}, fields in key order.
export class FieldErrors extends HttpException {
  constructor(readonly fields: Record<string, string[]>) {
    super('field errors', 422);
  }
}
