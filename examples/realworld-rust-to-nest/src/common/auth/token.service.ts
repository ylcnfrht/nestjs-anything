// ported from: src/auth.rs, src/models/user.rs (to_user_auth), src/config.rs
// The "Token <jwt>" credential: HS256 with SECRET_KEY base64-decoded, claims {exp, id, username}, valid 60 days.
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { plainToInstance } from 'class-transformer';
import { IsInt, IsString, Max, Min, validateSync } from 'class-validator';

export const TOKEN_PREFIX = 'Token ';
const DAY = 24 * 60 * 60;

// The claims must deserialize into Auth { exp: i64, id: i32, username: String }, or the token is refused.
export class Claims {
  @IsInt() exp!: number;
  @IsInt() @Min(-2147483648) @Max(2147483647) id!: number;
  @IsString() username!: string;
}

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  issue(user: { id: number; username: string }): string {
    return this.jwt.sign({ exp: Math.floor(Date.now() / 1000) + 60 * DAY, id: user.id, username: user.username });
  }

  // The Authorization header to claims, or undefined for anything the legacy refuses.
  read(header: string | undefined): Claims | undefined {
    if (!header?.startsWith(TOKEN_PREFIX)) return undefined;
    try {
      const claims = plainToInstance(Claims, this.jwt.verify(header.slice(TOKEN_PREFIX.length), { algorithms: ['HS256'] }));
      return validateSync(claims).length ? undefined : claims;
    } catch {
      return undefined;
    }
  }
}
