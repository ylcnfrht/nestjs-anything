// ported from: app/models/schemas/users.py
// behavior of: pydantic/networks.py (AnyUrl.validate, HttpUrl) and pydantic/validators.py (constr_length_validator)
// An image URL as the API validates it: http/https, a host with a top level domain, a port up to 65535, nothing after
// the URL; the stored value is the URL as sent (stripped) unless an international host forces a rebuild.
import { domainToASCII } from 'node:url';
import { SPACE_CLASS, codePoints, parseInteger, strip, textRepr } from './text';

export interface FieldError {
  msg: string;
  type: string;
  ctx?: Record<string, unknown>;
}

const S = SPACE_CLASS;
const URL_RE = new RegExp(
  `^(?:(?<scheme>[a-z][a-z0-9+\\-.]+)://)?` +
    `(?:(?<user>[^${S}:/]*)(?::(?<password>[^${S}/]*))?@)?` +
    `(?:(?<ipv4>(?:\\p{Nd}{1,3}\\.){3}\\p{Nd}{1,3})(?=$|[/:#?])|(?<ipv6>\\[[A-F0-9]*:[A-F0-9:]+\\])(?=$|[/:#?])|(?<domain>[^${S}/:?#]+))?` +
    `(?::(?<port>\\p{Nd}+))?` +
    `(?<path>/[^${S}?#]*)?` +
    `(?:\\?(?<query>[^${S}#]*))?` +
    `(?:#(?<fragment>[^${S}#]*))?`,
  'iu',
);
const ASCII_CHUNK = '[_0-9a-z](?:[-_0-9a-z]{0,61}[_0-9a-z])?';
const ASCII_DOMAIN = new RegExp(`^(?:${ASCII_CHUNK}\\.)*?${ASCII_CHUNK}(?<tld>\\.[a-z]{2,63})?\\.?$`, 'i');
const INT_CHUNK = '[_0-9a-\\u{40000}](?:[-_0-9a-\\u{40000}]{0,61}[_0-9a-\\u{40000}])?';
const INT_DOMAIN = new RegExp(`^(?:${INT_CHUNK}\\.)*?${INT_CHUNK}(?<tld>(\\.[\\p{L}]{2,63})|(\\.(?:xn--)[_0-9a-z-]{2,63}))?\\.?$`, 'iu');

export function validateHttpUrl(value: string): { value: string } | { error: FieldError } {
  const url = strip(value);
  if (codePoints(url) < 1) return { error: { msg: 'ensure this value has at least 1 characters', type: 'value_error.any_str.min_length', ctx: { limit_value: 1 } } };
  if (codePoints(url) > 2083) return { error: { msg: 'ensure this value has at most 2083 characters', type: 'value_error.any_str.max_length', ctx: { limit_value: 2083 } } };
  const m = URL_RE.exec(url)!;
  const g = { ...m.groups } as Record<string, string | undefined>;
  if (!g.scheme) return { error: { msg: 'invalid or missing URL scheme', type: 'value_error.url.scheme' } };
  const port = g.port ?? (g.scheme === 'http' ? '80' : '443'); // HttpUrl's default parts
  if (!['http', 'https'].includes(g.scheme.toLowerCase()))
    // shortcut: Python prints this set in a per-process hash order; http, https is one of the two orders
    return { error: { msg: 'URL scheme not permitted', type: 'value_error.url.scheme', ctx: { allowed_schemes: ['http', 'https'] } } };
  if (parseInteger(port)! > 65535n) return { error: { msg: 'URL port invalid, port cannot exceed 65535', type: 'value_error.url.port' } };
  let host = g.domain || g.ipv4 || g.ipv6;
  let rebuild = false;
  if (!host) return { error: { msg: 'URL host invalid', type: 'value_error.url.host' } };
  if (g.domain) {
    let d = ASCII_DOMAIN.exec(host);
    let international = false;
    if (!d) {
      d = INT_DOMAIN.exec(host);
      if (!d) return { error: { msg: 'URL host invalid', type: 'value_error.url.host' } };
      international = true;
    }
    let tld = d.groups?.tld;
    if (tld == null && !international) {
      tld = INT_DOMAIN.exec(host)?.groups?.tld;
      international = true;
    }
    if (tld == null) return { error: { msg: 'URL host invalid, top level domain required', type: 'value_error.url.host' } };
    if (international) {
      rebuild = true;
      // shortcut: Python's IDNA 2003 codec approximated by WHATWG domainToASCII
      host = domainToASCII(host) || host;
    }
  }
  if (m[0].length !== url.length) {
    const extra = url.slice(m[0].length);
    return { error: { msg: `URL invalid, extra characters found after valid URL: ${textRepr(extra)}`, type: 'value_error.url.extra', ctx: { extra } } };
  }
  if (!rebuild) return { value: url };
  let built = `${g.scheme}://`;
  if (g.user) built += g.user;
  if (g.password) built += `:${g.password}`;
  if (g.user || g.password) built += '@';
  built += host;
  if (port !== (g.scheme === 'http' ? '80' : '443')) built += `:${port}`;
  if (g.path) built += g.path;
  if (g.query) built += `?${g.query}`;
  if (g.fragment) built += `#${g.fragment}`;
  return { value: built };
}
