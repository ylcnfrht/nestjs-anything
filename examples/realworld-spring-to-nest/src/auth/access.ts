// The legacy security rules, in order (first match wins). Paths match exactly as written: "/tags/" is not "/tags".
export function isPermitted(method: string, path: string): boolean {
  if (method === 'OPTIONS') return true;
  if (path === '/graphiql' || path === '/graphql') return true;
  if (method === 'GET' && path === '/articles/feed') return false;
  if (method === 'POST' && (path === '/users' || path === '/users/login')) return true;
  const under = (p: string) => path === p || path.startsWith(p + '/');
  if (method === 'GET' && (under('/articles') || under('/profiles') || path === '/tags')) return true;
  return false;
}
