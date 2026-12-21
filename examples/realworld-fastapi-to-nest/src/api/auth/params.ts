// ported from: app/api/dependencies/authentication.py, app/api/dependencies/articles.py, app/api/dependencies/profiles.py, app/api/dependencies/comments.py, app/api/dependencies/database.py
// behavior of: the Depends()/Body()/Query()/Path() parameters of app/api/routes/*.py
// Parameter decorators for what the guards loaded and for the request parts as the legacy read them.
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { queryParams } from '../../common/text';
import type { ApiRequest } from './guards';

const req = (ctx: ExecutionContext) => ctx.switchToHttp().getRequest<ApiRequest>();

export const CurrentUser = createParamDecorator((_: unknown, ctx) => req(ctx).currentUser);
export const LoadedArticle = createParamDecorator((_: unknown, ctx) => req(ctx).loadedArticle);
export const LoadedProfile = createParamDecorator((_: unknown, ctx) => req(ctx).loadedProfile);
export const LoadedComment = createParamDecorator((_: unknown, ctx) => req(ctx).loadedComment);
// the decoded JSON body; anything but an object has no embedded key (FastAPI's received_body.get fails)
export const JsonBody = createParamDecorator((_: unknown, ctx) => {
  const b = req(ctx).apiBody;
  return typeof b === 'object' && b !== null && !Array.isArray(b) ? b : {};
});
export const QueryParams = createParamDecorator((_: unknown, ctx) => Object.fromEntries(queryParams(req(ctx).rawQuery ?? '')));
export const PathParams = createParamDecorator((_: unknown, ctx) => ({ ...req(ctx).pathParams }));
