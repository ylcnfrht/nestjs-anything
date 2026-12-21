// ported from: src/database/articles.rs
// behavior of: slug 0.1.4 slugify() with deunicode 0.4.3 deunicode_char() (data files in ./deunicode, BSD-3-Clause)
// Compat, not the npm `slugify` package: it transliterates differently and the recording proves it on slugs clients
// keep in URLs: "日本語" -> "ri-ben-yu" here, dropped there; "🦀" -> "crab" here, "&" -> "and" there; "It's" -> "it-s"
// here, "its" there (recorded cases: the unicode, emoji and punctuation title cases of POST /api/articles).
import fs from 'node:fs';
import path from 'node:path';

const MAPPING = fs.readFileSync(path.join(__dirname, 'deunicode', 'mapping.txt'), 'latin1');
const POINTERS = fs.readFileSync(path.join(__dirname, 'deunicode', 'pointers.bin'));

// deunicode_char: 3 bytes per code point; length <= 2 stores the ASCII text inline, otherwise a u16 offset into
// MAPPING. Code points past the table, and out-of-range offsets (unknown characters), are None.
function deunicodeChar(cp: number): string | undefined {
  if (cp * 3 + 3 > POINTERS.length) return undefined;
  const [a, b, len] = [POINTERS[cp * 3], POINTERS[cp * 3 + 1], POINTERS[cp * 3 + 2]];
  if (len <= 2) return String.fromCharCode(a, b).slice(0, len);
  const pos = a | (b << 8);
  return pos + len <= MAPPING.length ? MAPPING.slice(pos, pos + len) : undefined;
}

// slug::slugify: a-z and 0-9 kept, A-Z lowered (ASCII only), anything else one '-', never leading, doubled or trailing
export function slugify(title: string): string {
  let out = '';
  let prevDash = true;
  const push = (c: string) => {
    if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) (out += c), (prevDash = false);
    else if (c >= 'A' && c <= 'Z') (out += c.toLowerCase()), (prevDash = false);
    else if (!prevDash) (out += '-'), (prevDash = true);
  };
  for (const ch of title) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) push(ch);
    else for (const c of deunicodeChar(cp) ?? '-') push(c);
  }
  return out.endsWith('-') ? out.slice(0, -1) : out;
}
