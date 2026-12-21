// ported from: src/auth.rs (impl FromRequest for Auth)
// `auth: Auth` refuses the request with 403 without a valid token; `Option<Auth>` lets it through anonymously.
import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import { ErrorPage } from '../errors/http-error';
import { type Claims, TokenService } from './token.service';

type AuthedRequest = Request & { auth?: Claims };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    req.auth = this.tokens.read(req.headers.authorization);
    if (!req.auth) throw new ErrorPage(403);
    return true;
  }
}

@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    req.auth = this.tokens.read(req.headers.authorization);
    return true;
  }
}

// The signed-in user's id (undefined when anonymous)
export const UserId = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().auth?.id);
