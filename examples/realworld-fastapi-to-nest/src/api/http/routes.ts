// ported from: app/api/routes/api.py, app/api/routes/articles/api.py, app/core/settings/app.py
// behavior of: starlette/routing.py (Router)
// The route table in the legacy matching order; one entry per method, as FastAPI registers them.
export interface RouteDef {
  method: string;
  path: string; // Starlette syntax, {param} matches [^/]+
  body?: boolean; // the endpoint has a body parameter (FastAPI reads and decodes the body before anything else)
}

export const ROUTES: RouteDef[] = [
  { method: 'POST', path: '/api/users/login', body: true },
  { method: 'POST', path: '/api/users', body: true },
  { method: 'GET', path: '/api/user' },
  { method: 'PUT', path: '/api/user', body: true },
  { method: 'GET', path: '/api/profiles/{username}' },
  { method: 'POST', path: '/api/profiles/{username}/follow' },
  { method: 'DELETE', path: '/api/profiles/{username}/follow' },
  { method: 'GET', path: '/api/articles/feed' },
  { method: 'POST', path: '/api/articles/{slug}/favorite' },
  { method: 'DELETE', path: '/api/articles/{slug}/favorite' },
  { method: 'GET', path: '/api/articles' },
  { method: 'POST', path: '/api/articles', body: true },
  { method: 'GET', path: '/api/articles/{slug}' },
  { method: 'PUT', path: '/api/articles/{slug}', body: true },
  { method: 'DELETE', path: '/api/articles/{slug}' },
  { method: 'GET', path: '/api/articles/{slug}/comments' },
  { method: 'POST', path: '/api/articles/{slug}/comments', body: true },
  { method: 'DELETE', path: '/api/articles/{slug}/comments/{comment_id}' },
  { method: 'GET', path: '/api/tags' },
];

const compiled = ROUTES.map((r) => ({
  ...r,
  names: [...r.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
  re: new RegExp(`^${r.path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{\w+\\?\}/g, '([^/]+)').replace(/\{\w+\}/g, '([^/]+)')}$`),
}));

export type Match = { route: RouteDef; params: Record<string, string> } | 'method-not-allowed' | null;

// Router.__call__: the first full match (path and method) wins, else a path-only match means 405
export function match(method: string, path: string): Match {
  let partial = false;
  for (const r of compiled) {
    const m = r.re.exec(path);
    if (!m) continue;
    if (r.method === method) return { route: r, params: Object.fromEntries(r.names.map((n, i) => [n, m[i + 1]])) };
    partial = true;
  }
  return partial ? 'method-not-allowed' : null;
}
