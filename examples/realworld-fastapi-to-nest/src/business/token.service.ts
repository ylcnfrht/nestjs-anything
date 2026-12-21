// ported from: app/services/jwt.py, app/models/schemas/jwt.py, app/core/settings/app.py, app/core/config.py
// Access tokens: HS256 signed with SECRET_KEY, payload {"username", "exp" (one week), "sub": "access"} as the API
// issued them (no "iat"); a token names a user through its username claim (a str field: numbers become text).
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { asText } from '../common/text';

const WEEK_SECONDS = 60 * 60 * 24 * 7;

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  forUser(username: string): string {
    return this.jwt.sign({ username, exp: Math.floor(Date.now() / 1000) + WEEK_SECONDS, sub: 'access' }, { noTimestamp: true });
  }

  // -> the username of a valid token, or null
  username(token: string): string | null {
    try {
      const payload = this.jwt.verify<Record<string, unknown>>(token, { algorithms: ['HS256'] });
      return asText(payload.username) ?? null;
    } catch {
      return null;
    }
  }
}
