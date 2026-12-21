// ported from: app/api/routes/comments.py, app/models/schemas/comments.py
import { Controller, Delete, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { CommentsService } from '../../business/comments.service';
import type { Article, Comment, User } from '../../business/models';
import { repeatedCommentIdErrors } from '../../common/known-bugs';
import { ArticleGuard, CommentAuthorGuard, CommentGuard, OptionalUserGuard, UserGuard } from '../auth/guards';
import { CurrentUser, JsonBody, LoadedArticle, LoadedComment, PathParams } from '../auth/params';
import { CommentPath, NewCommentRequest } from '../dto/articles.dto';
import { commentJson } from '../presenters';
import { validation } from '../validation/request-validation';

@Controller('api/articles/:slug/comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Get()
  @UseGuards(OptionalUserGuard, ArticleGuard)
  async list(@LoadedArticle() article: Article, @CurrentUser() user: User | undefined) {
    return { comments: (await this.comments.forArticle(article, user)).map(commentJson) };
  }

  @Post()
  @HttpCode(201)
  @UseGuards(OptionalUserGuard, ArticleGuard, UserGuard)
  async create(@LoadedArticle() article: Article, @CurrentUser() user: User, @JsonBody(validation()) { comment }: NewCommentRequest) {
    return { comment: commentJson(await this.comments.create(comment.body, article, user)) };
  }

  @Delete(':comment_id')
  @HttpCode(204)
  @UseGuards(OptionalUserGuard, ArticleGuard, CommentGuard, UserGuard, CommentAuthorGuard)
  async delete(@PathParams(validation(repeatedCommentIdErrors)) _path: CommentPath, @LoadedComment() comment: Comment) {
    await this.comments.delete(comment);
  }
}
