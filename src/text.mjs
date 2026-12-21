// Small source-text helpers shared by the analyzers.

export const join = (...parts) => '/' + parts.map((s) => (s ?? '').replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');
export const lineAt = (src, i) => src.slice(0, i).split('\n').length;

// Index just past the bracket that closes the first `open` at or after `from`.
// Skips strings (`quotes`) and // or /* */ comments. Rust passes '"' only, because of 'a lifetimes.
export function closeOf(src, from, open, close, quotes = `"'\``) {
  let depth = 0;
  let quote = null;
  for (let i = from; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
    } else if (ch === '/' && src[i + 1] === '/') i = (src.indexOf('\n', i) + 1 || src.length) - 1;
    else if (ch === '/' && src[i + 1] === '*') i = (src.indexOf('*/', i + 2) + 2 || src.length) - 1;
    else if (quotes.includes(ch)) quote = ch;
    else if (ch === open) depth++;
    else if (ch === close && depth > 0 && --depth === 0) return i + 1;
  }
  return Math.min(src.length, from + 2000);
}

const indentOf = (line) => line.match(/^\s*/)[0].replace(/\t/g, '    ').length;
const lineStart = (src, i) => src.lastIndexOf('\n', i - 1) + 1;

// Python: from a decorator or def at `start`, through the indented body of the def/class.
export function pyBlockEnd(src, start) {
  let pos = lineStart(src, start);
  let defIndent = null;
  let end = src.indexOf('\n', pos) < 0 ? src.length : src.indexOf('\n', pos);
  while (pos < src.length) {
    const nl = src.indexOf('\n', pos);
    const lineEnd = nl < 0 ? src.length : nl;
    const line = src.slice(pos, lineEnd);
    if (defIndent === null) {
      if (/^\s*(async\s+)?def\s|^\s*class\s/.test(line)) defIndent = indentOf(line);
      end = lineEnd;
    } else if (!line.trim()) {
      // blank lines belong to the body only if more body follows
    } else if (indentOf(line) > defIndent) end = lineEnd;
    else break;
    pos = lineEnd + 1;
  }
  return end;
}

// Ruby: from a line opening a block (def ... / ... do) at `start`, through its matching `end`.
export function rubyBlockEnd(src, start) {
  const first = lineStart(src, start);
  const firstEnd = src.indexOf('\n', first) < 0 ? src.length : src.indexOf('\n', first);
  const indent = indentOf(src.slice(first, firstEnd));
  let pos = firstEnd + 1;
  while (pos < src.length) {
    const nl = src.indexOf('\n', pos);
    const lineEnd = nl < 0 ? src.length : nl;
    const line = src.slice(pos, lineEnd);
    if (/^\s*end\b/.test(line) && indentOf(line) === indent) return lineEnd;
    pos = lineEnd + 1;
  }
  return firstEnd;
}

// Every framework's parameter syntax -> ":id" (optional ":id?", wildcard "*name"), leading slash, no trailing slash.
export function normalizePath(p) {
  const s = p
    .replace(/\?<.*$/, '') // Rocket query part "/x?<q>"; keeps Express ":id?"
    .replace(/\{\*{1,2}(\w+)[^}]*\}/g, '*$1') // {*rest} {**slug}
    .replace(/\{(\w+)\.\.\.\}/g, '*$1') // Go {rest...}
    .replace(/\{(\w+)(?::[^}]*?)?\?\}/g, ':$1?') // {id?} {id:int?}
    .replace(/\{(\w+)(?::[^}]*)?\}/g, ':$1') // {id} {id:int} {id:[0-9]+}
    .replace(/<path:(\w+)>/g, '*$1') // Flask/Django <path:p>
    .replace(/<(\w+)\.\.>/g, '*$1') // Rocket <rest..>
    .replace(/<(?:\w+:)?(\w+)>/g, ':$1'); // <int:id> <id>
  return join(s);
}
