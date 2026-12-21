// ported from: app/api/errors/http_error.py
// behavior of: starlette.exceptions.HTTPException as raised by the API
// An HTTP error with the legacy detail text; answered as {"errors": [detail]}.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(detail);
  }
}
