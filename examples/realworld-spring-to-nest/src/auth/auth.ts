import { CanActivate, createParamDecorator, ExecutionContext, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { JwtService } from './jwt.service';
import { User, UsersRepository } from '../users/users.repository';
import { isPermitted } from './access';
import { Unauthorized } from '../common/errors';
import { splitDropTrailing } from '../common/text';

// The second word of the Authorization header, whatever the scheme ("Token x" and "Bearer x" both work).
export const tokenOf = (header: string | undefined) => (header == null ? undefined : splitDropTrailing(header, ' ')[1]);

// Who is calling: a valid token for an existing user, or nobody. Never an error by itself.
@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    private readonly jwt: JwtService,
    private readonly users: UsersRepository,
  ) {}
  async use(req: Request, _res: Response, next: NextFunction) {
    const token = tokenOf(req.headers.authorization);
    const id = token ? this.jwt.subject(token) : null;
    const user = id ? await this.users.byId(id) : null;
    if (user) (req as any).user = user;
    next();
  }
}

// The legacy access rules (auth/access.ts) for every matched route; unmatched routes: ApiErrorFilter.
@Injectable()
export class AccessGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    if (ctx.getType<string>() === 'graphql') return true; // the legacy security rules permit /graphql to anyone
    const req = ctx.switchToHttp().getRequest<Request>();
    if ((req as any).user || isPermitted(req.method, req.path)) return true;
    throw new Unauthorized();
  }
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): User | undefined => ctx.switchToHttp().getRequest().user);
