// ported from: ServicesExtensions.cs (AddJwt: OnMessageReceived, OnTokenValidated, OnChallenge), Infrastructure/CurrentUserAccessor.cs
import { CanActivate, createParamDecorator, ExecutionContext, Injectable, NestMiddleware, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { NextFunction, Request, Response } from 'express';
import { JwtService } from './jwt.service';
import { PrismaService } from '../db/prisma.service';
import { TokenMissing } from '../common/errors';

// C#'s Trim(): char.IsWhiteSpace at both ends
const trim = (s: string) => s.replace(/^[\t\n\u000B\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+|[\t\n\u000B\f\r \u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+$/g, '');

// "Token <jwt>" (any case), else "Bearer <jwt>" (any case).
export function tokenOf(header: string | undefined): string | null {
  if (!header) return null;
  const token = /^token /i.test(header) ? trim(header.slice(6)) : '';
  if (token) return token;
  return /^bearer /i.test(header) ? trim(header.slice(7)) || null : null;
}

// Who is calling: the person of a valid token who still exists, or no one. Never an error by itself.
@Injectable()
export class AuthenticationMiddleware implements NestMiddleware {
  constructor(
    private readonly jwt: JwtService,
    private readonly db: PrismaService,
  ) {}
  async use(req: Request, _res: Response, next: NextFunction) {
    try {
      const token = tokenOf(req.headers.authorization);
      const id = token ? this.jwt.personId(token) : null;
      if (id && (await this.db.persons.count({ where: { PersonId: id } }))) (req as any).personId = id;
      next();
    } catch (err) {
      next(err);
    }
  }
}

// @Authorize(): the route needs a signed-in person; otherwise 401 {"errors":{"token":["is missing"]}}.
const AUTHORIZE = 'authorize';
export const Authorize = () => SetMetadata(AUTHORIZE, true);

@Injectable()
export class AuthorizeGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext) {
    const needed = this.reflector.getAllAndOverride<boolean>(AUTHORIZE, [ctx.getHandler(), ctx.getClass()]);
    if (needed && !ctx.switchToHttp().getRequest().personId) throw new TokenMissing();
    return true;
  }
}

// The signed-in person's id, or undefined.
export const CurrentPersonId = createParamDecorator((_: unknown, ctx: ExecutionContext): number | undefined => ctx.switchToHttp().getRequest().personId);
