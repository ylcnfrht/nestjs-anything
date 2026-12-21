// ported from: src/routes/articles.rs, src/database/articles.rs (FindArticles, FeedArticles)
// behavior of: Rocket 0.5 FromParam for i32 and FromForm for Option<T> query fields
import { PipeTransform } from '@nestjs/common';
import { NotFound } from './errors/http-error';

const inRange = (s: string, bits: number) => /^[+-]?\d+$/.test(s) && BigInt(s) >= -(2n ** BigInt(bits - 1)) && BigInt(s) < 2n ** BigInt(bits - 1);

// `<id>: i32`: Rust's str::parse (an optional sign, digits, in range); anything else matches no route (not_found)
export class I32Param implements PipeTransform<string, number> {
  transform(value: string) {
    if (!inRange(value, 32)) throw new NotFound();
    return Number(value);
  }
}

// An Option<T> query field is None when it is missing, repeated or does not parse.
export const optionString = (v: unknown) => (typeof v === 'string' ? v : undefined);
// Option<i64>, kept as text: PostgreSQL gets the 64-bit value as it is
export const optionI64 = (v: unknown) => (typeof v === 'string' && inRange(v, 64) ? v.replace(/^\+/, '') : undefined);
