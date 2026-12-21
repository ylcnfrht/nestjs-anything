// ported from: app/api/routes/articles/articles_common.py, app/api/routes/articles/articles_resource.py, app/models/schemas/articles.py
import { Controller, Delete, Get, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { ArticlesService } from '../../business/articles.service';
import type { Article, User } from '../../business/models';
import { articlesCount } from '../../common/known-bugs';
import { ArticleAuthorGuard, ArticleGuard, OptionalUserGuard, UserGuard } from '../auth/guards';
import { CurrentUser, JsonBody, LoadedArticle, QueryParams } from '../auth/params';
import { ArticleChangesRequest, ArticlesQuery, FeedQuery, NewArticleRequest } from '../dto/articles.dto';
import { articleJson } from '../presenters';
import { validation } from '../validation/request-validation';

const page = (articles: Article[]) => ({ articles: articles.map(articleJson), articlesCount: articlesCount(articles) });

@Controller('api/articles')
export class ArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  // before /:slug, as in the legacy router
  @Get('feed')
  @UseGuards(UserGuard)
  async feed(@CurrentUser() user: User, @QueryParams(validation()) q: FeedQuery) {
    return page(await this.articles.feed(user, q.limit, q.offset));
  }

  @Post(':slug/favorite')
  @HttpCode(200)
  @UseGuards(OptionalUserGuard, ArticleGuard, UserGuard)
  async favorite(@LoadedArticle() article: Article, @CurrentUser() user: User) {
    return { article: articleJson(await this.articles.favorite(article, user)) };
  }

  @Delete(':slug/favorite')
  @UseGuards(OptionalUserGuard, ArticleGuard, UserGuard)
  async unfavorite(@LoadedArticle() article: Article, @CurrentUser() user: User) {
    return { article: articleJson(await this.articles.unfavorite(article, user)) };
  }

  @Get()
  @UseGuards(OptionalUserGuard)
  async list(@CurrentUser() user: User | undefined, @QueryParams(validation()) q: ArticlesQuery) {
    return page(await this.articles.list({ tag: q.tag, author: q.author, favorited: q.favorited, limit: q.limit, offset: q.offset }, user));
  }

  @Post()
  @HttpCode(201)
  @UseGuards(UserGuard)
  async create(@CurrentUser() user: User, @JsonBody(validation()) { article }: NewArticleRequest) {
    return { article: articleJson(await this.articles.create(user, { title: article.title, description: article.description, body: article.body, tags: article.tagList })) };
  }

  @Get(':slug')
  @UseGuards(OptionalUserGuard, ArticleGuard)
  get(@LoadedArticle() article: Article) {
    return { article: articleJson(article) };
  }

  @Put(':slug')
  @UseGuards(OptionalUserGuard, ArticleGuard, UserGuard, ArticleAuthorGuard)
  async update(@LoadedArticle() current: Article, @JsonBody(validation()) { article }: ArticleChangesRequest) {
    return { article: articleJson(await this.articles.update(current, article)) };
  }

  @Delete(':slug')
  @HttpCode(204)
  @UseGuards(OptionalUserGuard, ArticleGuard, UserGuard, ArticleAuthorGuard)
  async delete(@LoadedArticle() article: Article) {
    await this.articles.delete(article);
  }
}
