// ported from: src/database/users.rs (create, login)
// behavior of: scrypt 0.8 PasswordHasher defaults (log_n 15, r 8, p 1, 32-byte output, 16-byte random salt) as a PHC
// string "$scrypt$ln=15,r=8,p=1$<salt>$<hash>" (unpadded base64) - node:crypto's scrypt, so existing hashes verify.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const run = promisify(scrypt) as (pw: Buffer, salt: Buffer, len: number, o: object) => Promise<Buffer>;
const b64 = (b: Buffer) => b.toString('base64').replace(/=+$/, '');
const opts = (ln: number, r: number, p: number) => ({ N: 2 ** ln, r, p, maxmem: 256 * 2 ** ln * r + 1024 * 1024 });

export async function hashPassword(password: string): Promise<string> {
  // SaltString::generate: 16 random bytes, base64 without padding; the hash is computed over the decoded bytes
  const salt = randomBytes(16);
  const hash = await run(Buffer.from(password, 'utf8'), salt, 32, opts(15, 8, 1));
  return `$scrypt$ln=15,r=8,p=1$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password: string, phc: string): Promise<boolean> {
  const m = /^\$scrypt\$ln=(\d+),r=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(phc);
  if (!m) return false;
  const expected = Buffer.from(m[5], 'base64');
  const got = await run(Buffer.from(password, 'utf8'), Buffer.from(m[4], 'base64'), expected.length, opts(+m[1], +m[2], +m[3]));
  return timingSafeEqual(got, expected);
}
