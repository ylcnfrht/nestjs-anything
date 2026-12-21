// ported from: app/api/dependencies/authentication.py, app/api/dependencies/articles.py, app/api/dependencies/profiles.py, app/api/dependencies/comments.py, app/services/articles.py, app/services/comments.py, app/resources/strings.py, app/core/settings/app.py
//   app/api/dependencies/profiles.py, app/api/dependencies/comments.py
// FastAPI dependencies as guards, listed per endpoint in the order FastAPI solved them; each stores what it loaded
// on the request. A guard raising ends the request before the body is validated, as a raising dependency did.
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ArticlesService } from '../../business/articles.service';
import { CommentsService } from '../../business/comments.service';
import type { Article, Comment, Profile, User } from '../../business/models';
import { ProfilesService } from '../../business/profiles.service';
import { UsersService } from '../../business/users.service';
import { parseInteger } from '../../common/text';
import { HttpError } from '../errors/http-error';
import { AUTHENTICATION_REQUIRED, NOT_ARTICLE_AUTHOR, WRONG_TOKEN_PREFIX } from '../errors/messages';
import type { RoutedRequest } from '../http/legacy-http.middleware';

export interface ApiRequest extends RoutedRequest {
  currentUser?: User;
  loadedArticle?: Article;
  loadedProfile?: Profile;
  loadedComment?: Comment;
}
const request = (ctx: ExecutionContext) => ctx.switchToHttp().getRequest<ApiRequest>();

// "Token <jwt>": exactly one space, the Token prefix
function tokenOf(header: string): string {
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Token') throw new HttpError(403, WRONG_TOKEN_PREFIX);
  return parts[1];
}

// get_current_user_authorizer(required=False): no (or an empty) Authorization header is anonymous, a bad one fails
@Injectable()
export class OptionalUserGuard implements CanActivate {
  constructor(private readonly users: UsersService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = request(ctx);
    const header = req.headers.authorization;
    if (header) req.currentUser = await this.users.fromToken(tokenOf(header));
    return true;
  }
}

// get_current_user_authorizer(): the header is required
@Injectable()
export class UserGuard implements CanActivate {
  constructor(private readonly users: UsersService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = request(ctx);
    if (req.currentUser) return true;
    const header = req.headers.authorization;
    if (!header) throw new HttpError(403, AUTHENTICATION_REQUIRED);
    req.currentUser = await this.users.fromToken(tokenOf(header));
    return true;
  }
}

// get_profile_by_username_from_path
@Injectable()
export class ProfileGuard implements CanActivate {
  constructor(private readonly profiles: ProfilesService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = request(ctx);
    req.loadedProfile = await this.profiles.get(req.pathParams!.username, req.currentUser);
    return true;
  }
}

// get_article_by_slug_from_path
@Injectable()
export class ArticleGuard implements CanActivate {
  constructor(private readonly articles: ArticlesService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = request(ctx);
    req.loadedArticle = await this.articles.bySlug(req.pathParams!.slug, req.currentUser);
    return true;
  }
}

// check_article_modification_permissions
@Injectable()
export class ArticleAuthorGuard implements CanActivate {
  constructor(private readonly articles: ArticlesService) {}
  canActivate(ctx: ExecutionContext) {
    const req = request(ctx);
    if (!this.articles.canModify(req.loadedArticle!, req.currentUser!)) throw new HttpError(403, NOT_ARTICLE_AUTHOR);
    return true;
  }
}

// get_comment_by_id_from_path: with an invalid comment_id the dependency is not called (its error is reported by
// the path validation after the other dependencies ran)
@Injectable()
export class CommentGuard implements CanActivate {
  constructor(private readonly comments: CommentsService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = request(ctx);
    const id = parseInteger(req.pathParams!.comment_id);
    if (id !== null && id >= 1n) req.loadedComment = await this.comments.byId(id, req.loadedArticle!, req.currentUser);
    return true;
  }
}

// check_comment_modification_permissions (not called when the comment could not be loaded)
@Injectable()
export class CommentAuthorGuard implements CanActivate {
  constructor(private readonly comments: CommentsService) {}
  canActivate(ctx: ExecutionContext) {
    const req = request(ctx);
    if (req.loadedComment && !this.comments.canModify(req.loadedComment, req.currentUser!)) throw new HttpError(403, NOT_ARTICLE_AUTHOR);
    return true;
  }
}
