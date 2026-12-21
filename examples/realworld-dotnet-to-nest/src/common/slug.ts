// ported from: Infrastructure/Slug.cs
// lowercase (1:1 per character, "İ" stays), drop all but a-z, 0-9, white space and "-", collapse white space, trim,
// cut at 45, trim, white space -> "-". Can be "" (a title of only other characters).
const SPACE = '\\t\\n\\u000B\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';
const lower = (s: string) => [...s].map((c) => (c.toLowerCase().length === 1 ? c.toLowerCase() : c)).join('');
const trim = (s: string) => s.replace(new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, 'g'), '');

export function generateSlug(title: string): string {
  let s = lower(title).replace(new RegExp(`[^a-z0-9${SPACE}-]`, 'g'), '');
  s = trim(s.replace(new RegExp(`[${SPACE}]+`, 'g'), ' '));
  s = trim(s.slice(0, 45));
  return s.replace(new RegExp(`[${SPACE}]`, 'g'), '-');
}
