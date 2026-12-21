// ported from: src/routes/articles.rs
import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard, OptionalAuthGuard, UserId } from '../common/auth/auth.guard';
import { JsonBody } from '../common/body/json-body';
import { NotFound } from '../common/errors/http-error';
import { optionI64, optionString } from '../common/params';
import { ArticlesService } from './articles.service';
import { NewArticleBody, UpdateArticleBody } from './dto/articles.dto';

@Controller('api/articles')
export class ArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  private static found<T>(article: T | null) {
    if (!article) throw new NotFound();
    return { article };
  }

  @Post()
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @JsonBody()
  async create(@UserId() userId: number, @Body() body: NewArticleBody) {
    const a = body.article;
    return { article: await this.articles.create(userId, a.title!, a.description!, a.body!, a.tagList) };
  }

  // most recent first, says the legacy comment; the query has no ORDER BY
  @Get()
  @UseGuards(OptionalAuthGuard)
  async list(@Query() q: Record<string, unknown>, @UserId() userId?: number) {
    const params = { tag: optionString(q.tag), author: optionString(q.author), favorited: optionString(q.favorited), limit: optionI64(q.limit), offset: optionI64(q.offset) };
    const { articles, count } = await this.articles.find(params, userId);
    return { articles, articlesCount: count };
  }

  @Get('feed')
  @UseGuards(AuthGuard)
  async feed(@Query() q: Record<string, unknown>, @UserId() userId: number) {
    const { articles, count } = await this.articles.feed(optionI64(q.limit), optionI64(q.offset), userId);
    return { articles, articlesCount: count };
  }

  @Get(':slug')
  @UseGuards(OptionalAuthGuard)
  async get(@Param('slug') slug: string, @UserId() userId?: number) {
    return ArticlesController.found(await this.articles.findOne(slug, userId));
  }

  @Put(':slug')
  @UseGuards(AuthGuard)
  @JsonBody()
  async update(@Param('slug') slug: string, @UserId() userId: number, @Body() body: UpdateArticleBody) {
    return { article: await this.articles.update(slug, userId, body.article) };
  }

  @Delete(':slug')
  @UseGuards(AuthGuard)
  async delete(@Param('slug') slug: string, @UserId() userId: number) {
    await this.articles.delete(slug, userId);
  }

  @Post(':slug/favorite')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async favorite(@Param('slug') slug: string, @UserId() userId: number) {
    return ArticlesController.found(await this.articles.favorite(slug, userId));
  }

  @Delete(':slug/favorite')
  @UseGuards(AuthGuard)
  async unfavorite(@Param('slug') slug: string, @UserId() userId: number) {
    return ArticlesController.found(await this.articles.unfavorite(slug, userId));
  }
}
