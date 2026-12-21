// ported from: src/lib.rs
// behavior of: rocket 0.5.0-rc.1 catcher/catcher.rs default_handler and rocket_http header/accept.rs preferred()
// The standard error page of a status: JSON when the request's preferred Accept type is application/json, else HTML.
const PAGES: Record<number, [string, string]> = {
  400: ['Bad Request', 'The request could not be understood by the server due to malformed syntax.'],
  403: ['Forbidden', 'The server refused to authorize the request.'],
  404: ['Not Found', 'The requested resource could not be found.'],
  422: ['Unprocessable Entity', 'The request was well-formed but was unable to be followed due to semantic errors.'],
  500: ['Internal Server Error', 'The server encountered an internal error while processing this request.'],
};

type MediaRange = { type: string; sub: string; q?: number; params: number };
function parseAccept(header: string): MediaRange[] | null {
  const out: MediaRange[] = [];
  for (const part of header.split(',')) {
    const [range, ...params] = part.split(';').map((s) => s.trim());
    const m = /^([^\s/]+)\/([^\s/]+)$/.exec(range);
    if (!m) return null;
    const q = params.map((p) => /^q=([\d.]+)$/i.exec(p)?.[1]).find((x) => x !== undefined);
    out.push({ type: m[1].toLowerCase(), sub: m[2].toLowerCase(), q: q === undefined ? undefined : Number(q), params: params.length });
  }
  return out;
}

// RFC 7231 preference as the legacy computes it: an entry without q wins over one with q, then a greater q, then a
// more specific type, then more parameters; otherwise the earlier entry stays.
export function prefersJson(accept: string | undefined): boolean {
  const all = accept === undefined ? null : parseAccept(accept);
  if (!all?.length) return false;
  const spec = (m: MediaRange) => Number(m.type !== '*') + Number(m.sub !== '*');
  let best = all[0];
  for (const m of all.slice(1)) {
    if (m.q === undefined && best.q !== undefined) best = m;
    else if ((m.q ?? 0) > (best.q ?? 1)) best = m;
    else if (spec(m) > spec(best)) best = m;
    else if (m.type === best.type && m.sub === best.sub && m.params > best.params) best = m;
  }
  return best.type === 'application' && best.sub === 'json';
}

export function errorPage(status: number, accept: string | undefined): { contentType: string; body: string } {
  const [reason, description] = PAGES[status] ?? ['Unknown Error', 'An unknown error has occurred.'];
  if (prefersJson(accept))
    return { contentType: 'application/json', body: `{\n  "error": {\n    "code": ${status},\n    "reason": "${reason}",\n    "description": "${description}"\n  }\n}` };
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>${status} ${reason}</title>
</head>
<body align="center">
    <div role="main" align="center">
        <h1>${status}: ${reason}</h1>
        <p>${description}</p>
        <hr />
    </div>
    <div role="contentinfo" align="center">
        <small>Rocket</small>
    </div>
</body>
</html>`;
  return { contentType: 'text/html; charset=utf-8', body: html };
}
