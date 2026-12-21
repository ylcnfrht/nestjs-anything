// The legacy app's request mappings, for the answers Spring MVC gives when a path matches but the method does not:
// 405 with an Allow header, and OPTIONS with the methods a path supports. Keep in step with the controllers.
const MAPPINGS: [string, RegExp][] = [
  ['GET', /^\/tags$/],
  ['GET', /^\/articles$/],
  ['POST', /^\/articles$/],
  ['GET', /^\/articles\/feed$/],
  ['GET', /^\/articles\/[^/]+$/],
  ['PUT', /^\/articles\/[^/]+$/],
  ['DELETE', /^\/articles\/[^/]+$/],
  ['POST', /^\/articles\/[^/]+\/favorite$/],
  ['DELETE', /^\/articles\/[^/]+\/favorite$/],
  ['GET', /^\/articles\/[^/]+\/comments$/],
  ['POST', /^\/articles\/[^/]+\/comments$/],
  ['DELETE', /^\/articles\/[^/]+\/comments\/[^/]+$/],
  ['GET', /^\/profiles\/[^/]+$/],
  ['POST', /^\/profiles\/[^/]+\/follow$/],
  ['DELETE', /^\/profiles\/[^/]+\/follow$/],
  ['POST', /^\/users$/],
  ['POST', /^\/users\/login$/],
  ['GET', /^\/user$/],
  ['PUT', /^\/user$/],
];
const ENUM_ORDER = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE'];

// Methods mapped for a path ("/tags/" matches "/tags", as in Spring MVC).
export function methodsFor(path: string): string[] {
  const p = path.length > 1 ? path.replace(/\/$/, '') : path;
  return [...new Set(MAPPINGS.filter(([, re]) => re.test(p)).map(([m]) => m))];
}
// 405: in HttpMethod order. OPTIONS: sorted, HEAD with GET, OPTIONS last.
export const allow405 = (methods: string[]) => ENUM_ORDER.filter((m) => methods.includes(m)).join(',');
export const allowOptions = (methods: string[]) => [...new Set([...methods, ...(methods.includes('GET') ? ['HEAD'] : [])])].sort().concat('OPTIONS').join(',');
