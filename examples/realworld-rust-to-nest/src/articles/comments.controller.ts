// ported from: src/routes/articles.rs (post_comment, get_comments, delete_comment)
import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard, UserId } from '../common/auth/auth.guard';
import { JsonBody } from '../common/body/json-body';
import { I32Param } from '../common/params';
import { CommentsService } from './comments.service';
import { NewCommentBody } from './dto/articles.dto';

@Controller('api/articles/:slug/comments')
export class CommentsController {
  constructor(private readonly comments: CommentsService) {}

  @Post()
  @HttpCode(200)
  @UseGuards(AuthGuard)
  @JsonBody()
  async create(@Param('slug') slug: string, @UserId() userId: number, @Body() body: NewCommentBody) {
    return { comment: await this.comments.create(userId, slug, body.comment.body!) };
  }

  @Get()
  async list(@Param('slug') slug: string) {
    return { comments: await this.comments.findBySlug(slug) };
  }

  @Delete(':id')
  @UseGuards(AuthGuard)
  async delete(@Param('id', I32Param) id: number) {
    await this.comments.delete(id);
  }
}
