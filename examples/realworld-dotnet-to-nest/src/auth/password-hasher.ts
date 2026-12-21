// ported from: Infrastructure/Security/PasswordHasher.cs
import { createHmac, pbkdf2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

// The stored format the API's database already holds: ASP.NET Identity v3 (0x01, PBKDF2-HMAC-SHA512, iteration
// count, 16-byte salt, 32-byte subkey), 210,000 iterations; legacy 64-byte HMAC hashes are verified, never issued.
const derive = promisify(pbkdf2);
const ITERATIONS = 210_000;
const PRF_SHA512 = 2;

export async function hashPassword(password: string): Promise<Uint8Array<ArrayBuffer>> {
  const salt = randomBytes(16);
  const head = Buffer.alloc(13);
  head.writeUInt8(1, 0);
  head.writeUInt32BE(PRF_SHA512, 1);
  head.writeUInt32BE(ITERATIONS, 5);
  head.writeUInt32BE(salt.length, 9);
  return new Uint8Array(Buffer.concat([head, salt, await derive(password, salt, ITERATIONS, 32, 'sha512')]));
}

export async function verifyPassword(password: string, hash: Buffer, salt: Buffer): Promise<boolean> {
  if (hash.length === 64 && salt.length === 16) {
    const expected = createHmac('sha512', 'realworld').update(Buffer.concat([Buffer.from(password, 'utf8'), salt])).digest();
    return timingSafeEqual(hash, expected);
  }
  if (hash.length < 13 || hash[0] !== 1) return false;
  const prf = hash.readUInt32BE(1);
  const iterations = hash.readUInt32BE(5);
  const saltLength = hash.readUInt32BE(9);
  const digest = ({ 0: 'sha1', 1: 'sha256', 2: 'sha512' } as Record<number, string>)[prf];
  if (!digest || saltLength < 16 || hash.length <= 13 + saltLength) return false;
  const stored = hash.subarray(13 + saltLength);
  const actual = await derive(password, hash.subarray(13, 13 + saltLength), iterations, stored.length, digest);
  return timingSafeEqual(stored, actual);
}
