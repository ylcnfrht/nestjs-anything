// ported from: src/main/java/io/spring/application/CursorPager.java, src/main/java/io/spring/application/CursorPageParameter.java, src/main/java/io/spring/application/DateTimeCursor.java
// Cursor paging as the legacy GraphQL API does it. A cursor is a time in epoch milliseconds (an article's update
// time, a comment's creation time); the queries compare it with created_at.
import { javaError } from './legacy-errors';

export interface PageParam {
  cursor: number | null;
  limit: number;
  next: boolean;
}
// first/after page forwards, last/before backwards; first wins when both are given. limit above 1000 is 1000, 0 or
// below keeps the default 20, and the query asks for one row more to know whether there is another page.
export function pageParam(a: { first?: number | null; after?: string | null; last?: number | null; before?: string | null }): PageParam {
  if (a.first == null && a.last == null) throw javaError('java.lang.IllegalArgumentException', 'first 和 last 必须只存在一个');
  const next = a.first != null;
  const n = (next ? a.first : a.last)!;
  return { cursor: parseCursor(next ? a.after : a.before), limit: n > 1000 ? 1000 : n > 0 ? n : 20, next };
}
export const queryLimit = (p: PageParam) => p.limit + 1;

// DateTimeCursor.parse: Long.parseLong of the cursor.
export function parseCursor(s: string | null | undefined): number | null {
  if (s == null) return null;
  if (!/^[+-]?\d+$/.test(s) || BigInt(s) > 9223372036854775807n || BigInt(s) < -9223372036854775808n) throw javaError('java.lang.NumberFormatException', `For input string: "${s}"`);
  return Number(s);
}

export interface Pager<T> {
  data: T[];
  hasNext: boolean;
  hasPrevious: boolean;
}
// CursorPager from the rows a query returned: the row at index `limit` (if any) only says there is more and is
// dropped (List.remove(int): that one row; the comments query has no LIMIT, so later rows stay), then a backwards
// page is turned around.
export function pager<T>(rows: T[], p: PageParam): Pager<T> {
  if (!rows.length) return { data: [], hasNext: false, hasPrevious: false };
  const extra = rows.length > p.limit;
  const data = extra ? [...rows.slice(0, p.limit), ...rows.slice(p.limit + 1)] : [...rows];
  if (!p.next) data.reverse();
  return { data, hasNext: p.next && extra, hasPrevious: !p.next && extra };
}

// The relay connection the schema describes.
export function connection<T>(pg: Pager<T>, cursorOf: (x: T) => number, node: (x: T) => unknown) {
  return {
    edges: pg.data.map((x) => ({ cursor: String(cursorOf(x)), node: node(x) })),
    pageInfo: {
      startCursor: pg.data.length ? String(cursorOf(pg.data[0])) : null,
      endCursor: pg.data.length ? String(cursorOf(pg.data[pg.data.length - 1])) : null,
      hasPreviousPage: pg.hasPrevious,
      hasNextPage: pg.hasNext,
    },
  };
}
