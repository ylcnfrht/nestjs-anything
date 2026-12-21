// ported from: app/services/articles.py
// behavior of: python-slugify 6.1.2 slugify(), text-unidecode 1.3
// An article's slug from its title: quotes become dashes, characters transliterated to ASCII with the same table
// (transliteration.bin, text-unidecode's data), HTML entities decoded, NFKD, lower case, the rest joined with "-".
// Not the npm slugify package: the recording proves different slugs ("It's" -> "it-s" here, "its" there;
// "&amp;" decoded here, "andamp" there), and slugs are URLs clients keep.
import fs from 'node:fs';
import path from 'node:path';
import entities from './html-entities.json';

const table = fs.readFileSync(path.join(__dirname, 'transliteration.bin'), 'utf8').split('\x00');
const ENTITY = new RegExp(`&(${Object.keys(entities).join('|')});`, 'g');

// text_unidecode.unidecode: one table entry per code point, code points past the table are dropped
const transliterate = (text: string) => [...text].map((ch) => (ch === '\x00' ? '\x00' : (table[ch.codePointAt(0)! - 1] ?? ''))).join('');

// re.sub inside try/except in slugify: one out-of-range number cancels every replacement of that kind
function replaceNumbers(text: string, re: RegExp, radix: number) {
  try {
    return text.replace(re, (_, n: string) => {
      const cp = parseInt(n, radix);
      if (cp > 0x10ffff) throw new Error('chr() arg not in range');
      return String.fromCodePoint(cp);
    });
  } catch {
    return text;
  }
}

export function slugify(title: string): string {
  let text = title.replace(/'+/g, '-');
  text = transliterate(text);
  text = text.replace(ENTITY, (_, name: string) => String.fromCodePoint((entities as Record<string, number>)[name]));
  text = replaceNumbers(text, /&#(\d+);/g, 10);
  text = replaceNumbers(text, /&#x([\da-fA-F]+);/g, 16);
  text = text.normalize('NFKD').toLowerCase();
  text = text.replace(/'+/g, '').replace(/(?<=\d),(?=\d)/g, '');
  text = text.replace(/[^-a-zA-Z0-9]+/g, '-');
  return text.replace(/-{2,}/g, '-').replace(/^-+|-+$/g, '');
}
