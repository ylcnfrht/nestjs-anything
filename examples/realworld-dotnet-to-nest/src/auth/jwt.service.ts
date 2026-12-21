// ported from: Infrastructure/Security/JwtTokenGenerator.cs, Infrastructure/Security/JwtIssuerOptions.cs, ServicesExtensions.cs (AddJwt)
import { Injectable } from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

// HS256 tokens valid for 5 minutes: {"conduit_token_version":"2","sub":"user:<id>","jti",iat,nbf,exp,iss,aud}.
// Tokens differ byte for byte between deployments anyway (key, jti, times); clients only send them back.
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url');
const ISSUER = 'issuer';
const AUDIENCE = 'audience';
const LIFETIME_SECONDS = 300;

@Injectable()
export class JwtService {
  private readonly key = Buffer.from(process.env.JWT_SIGNING_KEY ?? 'Qm9NHqk1gKpW4u7v8yXzC3dEfR6tYhJ2LmN5oP0sTwU=', 'base64');

  createToken(personId: number): string {
    const now = Math.floor(Date.now() / 1000);
    const payload = { conduit_token_version: '2', sub: `user:${personId}`, jti: randomUUID(), iat: now, nbf: now, exp: now + LIFETIME_SECONDS, iss: ISSUER, aud: AUDIENCE };
    const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' })) + '.' + b64(JSON.stringify(payload));
    return head + '.' + this.sign(head);
  }

  // The person id of a valid token (signature, HS256, issuer, audience, nbf/exp without clock skew, one
  // "sub" of the form user:<positive int>, token version 2); anything else is no one.
  personId(token: string): number | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    try {
      const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
      if (header.alg !== 'HS256') return null;
      const want = Buffer.from(this.sign(parts[0] + '.' + parts[1]));
      const got = Buffer.from(parts[2]);
      if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
      const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      const now = Date.now() / 1000;
      if (typeof c.exp !== 'number' || c.exp <= now || (typeof c.nbf === 'number' && c.nbf > now)) return null;
      if (c.iss !== ISSUER || ![c.aud].flat().includes(AUDIENCE) || c.conduit_token_version !== '2') return null;
      const m = typeof c.sub === 'string' ? c.sub.match(/^user:(\d+)$/) : null;
      const id = m ? Number(m[1]) : 0;
      return id > 0 && id <= 2147483647 ? id : null;
    } catch {
      return null;
    }
  }

  private sign(data: string) {
    return createHmac('sha256', this.key).update(data).digest('base64url');
  }
}
