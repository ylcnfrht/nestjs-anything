import { CanActivate, createParamDecorator, ExecutionContext, Injectable } from '@nestjs/common';
import { ArticlesRepository } from './articles.repository';
import { NoAuthorization, ResourceNotFound } from '../common/errors';
import { canWriteArticle } from './articles.service';

// DELETE /articles/:slug: the article must exist (404) and be the caller's (403). Routes with a body check
// ownership in the service instead, after the body (the legacy order).
@Injectable()
export class ArticleOwnerGuard implements CanActivate {
  constructor(private readonly articles: ArticlesRepository) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const article = await this.articles.bySlug(req.params.slug);
    if (!article) throw new ResourceNotFound();
    if (!canWriteArticle(req.user, article)) throw new NoAuthorization();
    req.article = article;
    return true;
  }
}
export const OwnedArticle = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().article);
