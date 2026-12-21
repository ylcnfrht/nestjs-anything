import { allDiffs, tryParse } from './compare.mjs';

// Generated ids: legacy answered POST /orders with {"id":17}, the port with {"id":3} or a new uuid. With
// --capture id, the two values are bound by name and JSON type (not by value), and every later request and
// expected answer uses the port's value: GET /orders/17 is sent as GET /orders/3, and an expected 17 matches 3.
const lastKey = (at) => at.match(/\.([^.[\]]+)$/)?.[1];
const dec = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export class Bindings {
  constructor(capture = []) {
    this.capture = new Set(capture);
    this.map = new Map(); // recorded value (string) -> port value (string)
  }
  get active() {
    return this.capture.size > 0;
  }
  captured(at) {
    const k = lastKey(at);
    return k != null && (this.capture.has(k) || (this.capture.has('auto') && /^(id|uuid|_id)$|[a-z](Id|_id|Uuid)$/.test(k)));
  }
  // Only whole path segments and whole query values: a recorded id 1 must not touch an unrelated 1.
  substUrl(url) {
    if (!this.map.size || typeof url !== 'string') return url;
    const m = url.match(/^([a-z]+:\/\/[^/]+)?([^?#]*)(\?[^#]*)?(.*)$/i);
    if (!m) return url;
    const [, origin = '', pathname, query = '', rest] = m;
    const swap = (v) => {
      if (this.map.has(dec(v))) return encodeURIComponent(this.map.get(dec(v)));
      const json = /^(\{|%7B)/i.test(v) ? dec(v.replace(/\+/g, ' ')) : null; // GraphQL over GET: ?variables={"id": ...}
      const s = json && this.substBody(json);
      return s === json ? v : encodeURIComponent(s);
    };
    const p = pathname.split('/').map((seg) => (seg ? swap(seg) : seg)).join('/');
    const q = query ? '?' + query.slice(1).split('&').map((kv) => { const i = kv.indexOf('='); return i < 0 ? kv : kv.slice(0, i + 1) + swap(kv.slice(i + 1)); }).join('&') : '';
    return origin + p + q + rest;
  }
  // Request headers: a bound value as the whole header value or as one token of it ("Token <jwt>", "Bearer <jwt>",
  // "sid=<id>; theme=dark"), so a token the port issued at login replaces the one the legacy app issued.
  substHeaders(headers = {}) {
    if (!this.map.size) return headers;
    const swap = (v) => (typeof v === 'string' ? v.replace(/[^\s,;=]+/g, (t) => (this.map.has(t) ? this.map.get(t) : t)) : v);
    return Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, swap(v)]));
  }
  // JSON request bodies: only fields with a captured name.
  substBody(text) {
    if (!this.map.size || !text) return text;
    let v;
    try {
      v = JSON.parse(text);
    } catch {
      return text;
    }
    let changed = false;
    const walk = (x) => {
      if (Array.isArray(x)) return x.map(walk);
      if (!x || typeof x !== 'object') return x;
      return Object.fromEntries(Object.entries(x).map(([k, val]) => {
        if (val != null && typeof val !== 'object' && this.captured(`$.${k}`) && this.map.has(String(val))) {
          changed = true;
          const to = this.map.get(String(val));
          return [k, typeof val === 'number' && /^-?\d+(\.\d+)?$/.test(to) ? Number(to) : to];
        }
        return [k, walk(val)];
      }));
    };
    const out = walk(v);
    return changed ? JSON.stringify(out) : text;
  }
  // From one pair of answers: bind captured fields whose values differ but have the same JSON type.
  learn(expectedBody, gotBody) {
    if (!this.active) return;
    const e = tryParse(expectedBody ?? '');
    const g = tryParse(gotBody ?? '');
    if (!e.ok || !g.ok) return;
    for (const d of allDiffs(e.value, g.value)) {
      if (!this.captured(d.at) || !['value', 'type'].includes(d.class)) continue;
      if (d.class === 'type' || d.expected == null || d.got == null || typeof d.expected === 'object') continue;
      if (/^-?\d+$/.test(String(d.expected)) !== /^-?\d+$/.test(String(d.got))) continue; // int id vs uuid: a real difference
      this.map.set(String(d.expected), String(d.got));
    }
  }
  // A difference explained by a binding: a captured field holding the port's value for a bound recorded one,
  // or a URL (Location, self links) that differs only in bound segments.
  explains(d) {
    if (!this.map.size || d.expected == null || d.got == null || typeof d.expected === 'object') return false;
    const [e, g] = [String(d.expected), String(d.got)];
    if (this.captured(d.at) && this.map.get(e) === g) return true;
    return /^(\/|[a-z]+:\/\/)/i.test(e) && this.substUrl(e) === g;
  }
}
