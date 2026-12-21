import { parse as parseQueryString } from 'node:querystring';
import { setProperty } from 'dot-prop';

// The query language of json-server v1: `views:gt=100`, `title:contains=x`, the v0.17 style `views_gt=100`,
// `_where={json}`, `_sort=-views,title`, `_page`/`_per_page` and `_embed`.
const OPERATORS = ['lt', 'lte', 'gt', 'gte', 'eq', 'ne', 'in', 'contains', 'startsWith', 'endsWith'] as const;
type Operator = (typeof OPERATORS)[number];
const isOperator = (s: string | undefined): s is Operator => (OPERATORS as readonly string[]).includes(s as string);
const RESERVED = new Set(['_sort', '_page', '_per_page', '_embed', '_where']);

export type Where = Record<string, any>;
export interface ListParams {
  where: Where;
  sort?: string;
  page?: number;
  perPage?: number;
  embed?: string | string[];
}

// "views:gt" -> views / gt, "views_gt" -> views / gt, "views" -> views / eq, "views:nope" -> skipped (null).
function fieldAndOperator(key: string): { field: string; op: Operator | null } {
  const colon = key.lastIndexOf(':');
  if (colon !== -1) {
    const op = key.slice(colon + 1);
    if (op === '') return { field: key, op: 'eq' };
    return { field: key.slice(0, colon), op: isOperator(op) ? op : null };
  }
  const old = /^(.*)_([a-z]+)$/.exec(key);
  if (old && old[1] && isOperator(old[2])) return { field: old[1], op: old[2] };
  return { field: key, op: 'eq' };
}

// Query values are text; "true", "false", "null" and finite numbers become JSON values.
function coerce(value: string): string | number | boolean | null {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (value.trim() === '') return value;
  const n = Number(value);
  return Number.isFinite(n) ? n : value;
}

export function parseWhere(query: string): Where {
  const where: Where = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const { field, op } = fieldAndOperator(key);
    if (op === null) continue;
    // Paths with dots reach into nested objects (author.name), as dot-prop reads them.
    setProperty(where, `${field}.${op}`, op === 'in' ? value.split(',').map((v) => coerce(v.trim())) : coerce(value));
  }
  return where;
}

export function listParams(url: string): ListParams {
  // Only the text between the first and the second "?" is the query, as in json-server.
  const params = new URLSearchParams(url.split('?')[1] ?? '');
  const filters = new URLSearchParams();
  for (const [key, value] of params) if (!RESERVED.has(key)) filters.append(key, value);
  let where = parseWhere(filters.toString());
  const raw = params.get('_where');
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null) where = parsed;
    } catch {
      // not JSON: the other query parameters still filter
    }
  }
  const int = (name: string) => {
    const v = params.get(name);
    const n = v === null ? NaN : Number.parseInt(v, 10);
    return Number.isNaN(n) ? undefined : n;
  };
  return { where, sort: params.get('_sort') ?? undefined, page: int('_page'), perPage: int('_per_page'), embed: queryOf(url)['_embed'] };
}

// The other parser json-server uses (node:querystring): `_embed` and `_dependent` come from here.
export const queryOf = (url: string) => parseQueryString(url.slice(url.includes('?') ? url.indexOf('?') + 1 : url.length));

const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function matchesWhere(item: Record<string, any>, where: Where): boolean {
  for (const [key, condition] of Object.entries(where)) {
    if (key === 'or') {
      if (!Array.isArray(condition) || condition.length === 0) return false;
      if (!condition.some((sub) => isObject(sub) && matchesWhere(item, sub))) return false;
      continue;
    }
    const field = item[key];
    // A plain value (not an operator object) never matches: `?title=x` always arrives as { title: { eq: 'x' } }.
    if (!isObject(condition)) return false;
    const ops = OPERATORS.filter((op) => op in condition);
    if (ops.length === 0) {
      if (isObject(field) && !matchesWhere(field, condition)) return false;
      continue;
    }
    if (field === undefined) return false;
    for (const op of ops) if (!test(op, field, condition[op])) return false;
  }
  return true;
}

// JavaScript's own comparison rules, as json-server applies them: 100 > "50" is true, "1" === 1 is false.
function test(op: Operator, field: any, expected: any): boolean {
  switch (op) {
    case 'lt':
      return field < expected;
    case 'lte':
      return field <= expected;
    case 'gt':
      return field > expected;
    case 'gte':
      return field >= expected;
    case 'eq':
      return field === expected;
    case 'ne':
      return field !== expected;
    case 'in':
      return (Array.isArray(expected) ? expected : [expected]).some((v) => field === v);
    default: {
      if (typeof field !== 'string') return false;
      const [text, part] = [field.toLowerCase(), String(expected).toLowerCase()];
      return op === 'contains' ? text.includes(part) : op === 'startsWith' ? text.startsWith(part) : text.endsWith(part);
    }
  }
}

export interface Page<T> {
  first: number;
  prev: number | null;
  next: number | null;
  last: number;
  pages: number;
  items: number;
  data: T[];
}

// Out-of-range pages are clamped; a page size below 1 counts as 1.
export function paginate<T>(items: T[], page: number, perPage: number): Page<T> {
  const size = Number.isFinite(perPage) && perPage > 0 ? Math.floor(perPage) : 1;
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.max(1, Math.min(Number.isFinite(page) ? Math.floor(page) : 1, pages));
  return {
    first: 1,
    prev: current > 1 ? current - 1 : null,
    next: current < pages ? current + 1 : null,
    last: pages,
    pages,
    items: items.length,
    data: items.slice((current - 1) * size, current * size),
  };
}
