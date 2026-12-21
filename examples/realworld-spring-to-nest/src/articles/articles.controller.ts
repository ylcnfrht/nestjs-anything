import { Controller, Delete, Get, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/auth';
import { JsonRoot, Query } from '../common/http';
import { BadParam, intParam, stringParam } from '../common/params';
import { EmptyError } from '../common/errors';
import { User } from '../users/users.repository';
import { ArticlesService, page } from './articles.service';
import { NewArticleDto, UpdateArticleDto } from './articles.dto';
import { ArticleOwnerGuard, OwnedArticle } from './article-owner.guard';
import type { ArticleRow } from './articles.repository';

// @RequestParam int offset/limit: a value Spring cannot convert is a 400 with an empty body.
function paging(offset?: string[], limit?: string[]) {
  try {
    return page(intParam(offset, 0), intParam(limit, 20));
  } catch (err) {
    throw err instanceof BadParam ? new EmptyError(400) : err;
  }
}

@Controller('articles')
export class ArticlesController {
  constructor(private readonly articles: ArticlesService) {}

  @Get()
  list(@Query('offset') offset: string[], @Query('limit') limit: string[], @Query('tag') tag: string[], @Query('favorited') fav: string[], @Query('author') author: string[], @CurrentUser() me?: User) {
    return this.articles.recent({ tag: stringParam(tag), author: stringParam(author), favoritedBy: stringParam(fav) }, paging(offset, limit), me);
  }

  @Get('feed')
  feed(@Query('offset') offset: string[], @Query('limit') limit: string[], @CurrentUser() me?: User) {
    return this.articles.feed(me, paging(offset, limit));
  }

  @Post()
  @HttpCode(200)
  create(@JsonRoot('article') dto: NewArticleDto, @CurrentUser() me: User) {
    return this.articles.create(me, dto);
  }

  @Get(':slug')
  get(@Param('slug') slug: string, @CurrentUser() me?: User) {
    return this.articles.bySlug(slug, me);
  }

  @Put(':slug')
  update(@Param('slug') slug: string, @CurrentUser() me: User, @JsonRoot('article') dto: UpdateArticleDto) {
    return this.articles.update(slug, me, dto);
  }

  @Delete(':slug')
  @HttpCode(204)
  @UseGuards(ArticleOwnerGuard)
  remove(@OwnedArticle() article: ArticleRow) {
    this.articles.remove(article);
  }

  @Post(':slug/favorite')
  @HttpCode(200)
  favorite(@Param('slug') slug: string, @CurrentUser() me: User) {
    return this.articles.favorite(slug, me, true);
  }

  @Delete(':slug/favorite')
  unfavorite(@Param('slug') slug: string, @CurrentUser() me: User) {
    return this.articles.favorite(slug, me, false);
  }
}
