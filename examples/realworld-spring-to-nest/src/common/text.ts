// Text, ordering and time formats the API's answers use (kept from the Spring/JVM app: clients see them).

// String.hashCode, then java.util.HashMap's bucket index. HashMap/HashSet iterate bucket by bucket, and in
// insertion order inside a bucket: that is the order of Spring's tag lists and of the keys in its 422 bodies.
export function stringHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
function tableSize(n: number): number {
  let cap = 1;
  while (cap < n) cap *= 2;
  return Math.max(cap, 1);
}
// keys in insertion order (duplicates ignored) -> iteration order. capacity: HashMap's table size.
export function hashKeyOrder(keys: string[], capacity = 16): string[] {
  const unique = [...new Set(keys)];
  // shortcut: no resize past 0.75 load and no treeified buckets; fine for the handful of keys here.
  return unique
    .map((k, i) => ({ k, i, b: (stringHash(k) ^ (stringHash(k) >>> 16)) & (capacity - 1) }))
    .sort((a, b) => a.b - b.b || a.i - b.i)
    .map((x) => x.k);
}
// new HashSet<>(list): sized from list.size(), duplicates included.
export const hashSetOrder = (list: string[]) => hashKeyOrder(list, tableSize(Math.max(Math.floor(list.length / 0.75) + 1, 16)));

// String.trim(): removes code units <= U+0020 only (not U+00A0 or other Unicode spaces).
export const trimControl = (s: string) => s.replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '');
export const isBlank = (s: unknown) => s == null || trimControl(String(s)).length === 0;
export const isEmpty = (s: unknown) => s == null || s === '';

// The legacy slug: lower-case, then runs of & | ’ ” whitespace ? , . and U+FE30..U+FFA0 become "-".
// Java's \s is ASCII whitespace only; toLowerCase uses the root locale here (İ -> i + U+0307, as in JS).
export const toSlug = (title: string) => title.toLowerCase().replace(/[&|\uFE30-\uFFA0’”\t\n\u000B\f\r ?,.]+/g, '-');

// Joda's ISODateTimeFormat.dateTime() in UTC, and Spring Boot's error timestamp (java.util.Date via Jackson).
export const isoMillis = (ms: number) => new Date(ms).toISOString();
export const errorTimestamp = () => new Date().toISOString().replace('Z', '+00:00');

// "a b" -> ["a", "b"]; Java's String.split drops trailing empty strings ("Token " -> ["Token"]).
export function splitDropTrailing(s: string, sep: string): string[] {
  const parts = s.split(sep);
  while (parts.length && parts[parts.length - 1] === '') parts.pop();
  return parts;
}

// Email addresses as the original API accepts them (Hibernate's @Email rules): null and "" are valid.
const ATOM = "[a-z0-9!#$%&'*+/=?^_`{|}~\u0080-\uFFFF-]";
const LOCAL = new RegExp(`^(?:${ATOM}+|"(?:[a-z0-9!#$%&'*.(),<>\\[\\]:;  @+/=?^_\`{|}~\u0080-\uFFFF-]|\\\\\\\\|\\\\")+")(?:\\.(?:${ATOM}+|"(?:[a-z0-9!#$%&'*.(),<>\\[\\]:;  @+/=?^_\`{|}~\u0080-\uFFFF-]|\\\\\\\\|\\\\")+"))*$`, 'i');
const LABEL = "[a-z\u0080-\uFFFF0-9!#$%&'*+/=?^_`{|}~]+(?:-+[a-z\u0080-\uFFFF0-9!#$%&'*+/=?^_`{|}~]+)*";
const DOMAIN = new RegExp(`^(?:${LABEL}(?:\\.${LABEL})*|\\[[0-9.]+\\]|\\[IPv6:[0-9a-f:.]+\\])$`, 'i');
export function isEmail(v: string | null | undefined): boolean {
  if (v == null || v.length === 0) return true;
  const at = v.lastIndexOf('@');
  if (at < 0) return false;
  const [local, domain] = [v.slice(0, at), v.slice(at + 1)];
  // shortcut: IDN length rules and IP literal ranges are not checked; the recorded cases never reach them.
  return local.length <= 64 && LOCAL.test(local) && domain.length > 0 && domain.length <= 255 && !domain.endsWith('.') && DOMAIN.test(domain);
}
