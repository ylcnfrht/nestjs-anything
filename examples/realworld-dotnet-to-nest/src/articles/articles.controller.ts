// ported from: Features/Articles/ArticlesController.cs, Features/Favorites/FavoritesController.cs
import { Controller, Delete, Get, HttpCode, Post, Put } from '@nestjs/common';
import { Authorize, CurrentPersonId } from '../auth/auth';
import { JsonBody, QueryValue, RouteValue } from '../common/model-binding';
import { ArticleShapes, CreateArticleRequest, UpdateArticleRequest } from './articles.dto';
import { ArticlesService } from './articles.service';

@Controller('api/articles')
export class ArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  @Get()
  list(
    @QueryValue('tag') tag: string | undefined,
    @QueryValue('author') author: string | undefined,
    @QueryValue('favorited') favorited: string | undefined,
    @QueryValue('limit', 'int') limit: number | undefined,
    @QueryValue('offset', 'int') offset: number | undefined,
    @CurrentPersonId() viewer?: number,
  ) {
    return this.articles.list({ tag, author, favorited, limit, offset }, viewer);
  }

  @Get('feed')
  @Authorize()
  feed(
    @QueryValue('tag') tag: string | undefined,
    @QueryValue('author') author: string | undefined,
    @QueryValue('favorited') favorited: string | undefined,
    @QueryValue('limit', 'int') limit: number | undefined,
    @QueryValue('offset', 'int') offset: number | undefined,
    @CurrentPersonId() viewer: number,
  ) {
    return this.articles.list({ tag, author, favorited, limit, offset }, viewer, true);
  }

  @Get(':slug')
  get(@RouteValue('slug') slug: string, @CurrentPersonId() viewer?: number) {
    return this.articles.get(slug, viewer);
  }

  @Post()
  @HttpCode(201)
  @Authorize()
  create(@CurrentPersonId() viewer: number, @JsonBody('command', ArticleShapes.create, 'Article') body: CreateArticleRequest) {
    return this.articles.create(viewer, body);
  }

  @Put(':slug')
  @Authorize()
  update(@RouteValue('slug') slug: string, @CurrentPersonId() viewer: number, @JsonBody('model', ArticleShapes.update, 'Article') body: UpdateArticleRequest) {
    return this.articles.update(slug, viewer, body);
  }

  @Delete(':slug')
  @HttpCode(204)
  @Authorize()
  async remove(@RouteValue('slug') slug: string, @CurrentPersonId() viewer: number) {
    await this.articles.remove(slug, viewer);
  }

  @Post(':slug/favorite')
  @HttpCode(200)
  @Authorize()
  favorite(@RouteValue('slug') slug: string, @CurrentPersonId() viewer: number) {
    return this.articles.favorite(slug, viewer);
  }

  @Delete(':slug/favorite')
  @Authorize()
  unfavorite(@RouteValue('slug') slug: string, @CurrentPersonId() viewer: number) {
    return this.articles.unfavorite(slug, viewer);
  }
}
