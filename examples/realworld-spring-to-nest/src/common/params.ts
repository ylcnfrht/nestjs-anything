// Query parameters read the way the original API reads them (clients send these exact forms).
export class BadParam extends Error {}
// An int parameter with a default (kept from the Spring app): absent or "" -> default; Spring's NumberUtils: all whitespace removed,
// hex (0x / # prefix) decoded, else Integer.valueOf (sign allowed, int range). Several values: the first.
export function intParam(values: string[] | undefined, def: number): number {
  if (!values?.length || values[0] === '') return def;
  const s = values[0].replace(/[\t\n\u000B\f\r \u001C-\u001F]/g, '');
  let n: number;
  const hex = s.match(/^(-?)(?:0x|#)([0-9a-f]+)$/i); // isHexNumber only looks past a "-", not a "+"
  const dec = s.match(/^([-+]?)(\d+)$/);
  if (hex) n = (hex[1] ? -1 : 1) * parseInt(hex[2], 16);
  else if (dec) n = (dec[1] === '-' ? -1 : 1) * Number(dec[2]);
  else throw new BadParam();
  if (!Number.isFinite(n) || n > 2147483647 || n < -2147483648) throw new BadParam();
  return n === 0 ? 0 : n;
}
// A string parameter: several values are joined with "," (as the Spring app did).
export const stringParam = (values: string[] | undefined) => (values?.length ? values.join(',') : undefined);
