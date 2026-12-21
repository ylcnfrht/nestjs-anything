// ported from: Features/Comments/CommentsController.cs
import { Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { Authorize, CurrentPersonId } from '../auth/auth';
import { JsonBody, RouteValue } from '../common/model-binding';
import { CommentShapes, CreateCommentRequest } from './comments.dto';
import { CommentsService } from './comments.service';

@Controller('api/articles/:slug/comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Post()
  @HttpCode(201)
  @Authorize()
  create(@RouteValue('slug') slug: string, @CurrentPersonId() viewer: number, @JsonBody('model', CommentShapes.create, 'Comment') body: CreateCommentRequest) {
    return this.comments.create(slug, viewer, body);
  }

  @Get()
  list(@RouteValue('slug') slug: string) {
    return this.comments.list(slug);
  }

  @Delete(':id')
  @HttpCode(204)
  @Authorize()
  async remove(@RouteValue('slug') slug: string, @RouteValue('id', 'int') id: number, @CurrentPersonId() viewer: number) {
    await this.comments.remove(slug, id, viewer);
  }
}
