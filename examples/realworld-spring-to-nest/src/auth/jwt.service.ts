import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

// HS512 JWTs with the user's id as subject and an expiry, like the legacy app's tokens (same secret and lifetime
// settings). Tokens differ byte for byte between the two apps anyway (ids, expiry): the gate binds them by name.
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');

@Injectable()
export class JwtService {
  private readonly key = Buffer.from(process.env.JWT_SECRET ?? 'nRvyYC4soFxBdZ-F-5Nnzz5USXstR1YylsTd-mA0aKtI9HUlriGrtkf-TiuDapkLiUCogO3JOK7kwZisrHp6wA');
  private readonly sessionSeconds = Number(process.env.JWT_SESSION_TIME ?? 86400);

  toToken(userId: string): string {
    const head = b64(JSON.stringify({ alg: 'HS512' })) + '.' + b64(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + this.sessionSeconds }));
    return head + '.' + this.sign(head);
  }

  // The subject of a valid, unexpired token; anything else (wrong signature, expired, garbage) is no user.
  subject(token: string): string | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      if (header.alg !== 'HS512') return null;
      const want = Buffer.from(this.sign(parts[0] + '.' + parts[1]));
      const got = Buffer.from(parts[2]);
      if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (typeof claims.exp === 'number' && claims.exp * 1000 <= Date.now()) return null;
      return typeof claims.sub === 'string' ? claims.sub : null;
    } catch {
      return null;
    }
  }

  private sign(data: string) {
    return createHmac('sha512', this.key).update(data).digest('base64url');
  }
}
