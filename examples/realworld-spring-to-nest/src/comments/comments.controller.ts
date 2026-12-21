import { CanActivate, Controller, Delete, ExecutionContext, Get, HttpCode, Injectable, Param, Post, UseGuards } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { CurrentUser } from '../auth/auth';
import { JsonRoot } from '../common/http';
import { NoAuthorization, ResourceNotFound } from '../common/errors';
import { PrismaService } from '../db/prisma.service';
import { ArticlesRepository } from '../articles/articles.repository';
import { User, UsersRepository } from '../users/users.repository';
import { CommentJson, NewCommentDto } from './comments.dto';

type CommentRow = { id: string; body: string | null; user_id: string | null; created_at: Date };
const json = (c: CommentRow, author: User, following: boolean) =>
  plainToInstance(CommentJson, { ...c, created_at: c.created_at.getTime(), author: { ...author, following } }, { excludeExtraneousValues: true });

@Injectable()
export class CommentsRepository {
  constructor(private readonly db: PrismaService) {}
  async create(body: string, userId: string, articleId: string) {
    const now = this.db.now();
    return (await this.db.comments.create({ data: { id: randomUUID(), body, user_id: userId, article_id: articleId, created_at: now, updated_at: now } })) as CommentRow;
  }
  // In storage order: the legacy query has no ORDER BY.
  ofArticle(articleId: string) {
    return this.db.comments.findMany({ where: { article_id: articleId } }) as Promise<CommentRow[]>;
  }
  find(articleId: string, id: string) {
    return this.db.comments.findFirst({ where: { id, article_id: articleId } });
  }
  async remove(id: string) {
    await this.db.comments.delete({ where: { id } });
  }
}

// DELETE a comment: the article (404) and the comment on it (404) must exist; the article's author or the
// comment's author may delete it (403).
@Injectable()
export class CommentDeleteGuard implements CanActivate {
  constructor(
    private readonly articles: ArticlesRepository,
    private readonly comments: CommentsRepository,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const article = await this.articles.bySlug(req.params.slug);
    const comment = article && (await this.comments.find(article.id, req.params.id));
    if (!comment) throw new ResourceNotFound();
    if (req.user.id !== article!.user_id && req.user.id !== comment.user_id) throw new NoAuthorization();
    return true;
  }
}

@Controller('articles/:slug/comments')
export class CommentsController {
  constructor(
    private readonly comments: CommentsRepository,
    private readonly articles: ArticlesRepository,
    private readonly users: UsersRepository,
  ) {}

  private async article(slug: string) {
    const a = await this.articles.bySlug(slug);
    if (!a) throw new ResourceNotFound();
    return a;
  }

  @Post()
  @HttpCode(201)
  async create(@Param('slug') slug: string, @CurrentUser() me: User, @JsonRoot('comment') dto: NewCommentDto) {
    const c = await this.comments.create(dto.body, me.id, (await this.article(slug)).id);
    return { comment: json(c, me, await this.users.isFollowing(me.id, me.id)) };
  }

  @Get()
  async list(@Param('slug') slug: string, @CurrentUser() me?: User) {
    const rows = await this.comments.ofArticle((await this.article(slug)).id);
    const authors = new Map((await this.users.byIds(rows.map((r) => r.user_id!))).map((u) => [u.id, u]));
    const follows = me ? await this.users.followingAmong(me.id, rows.map((r) => r.user_id!)) : new Set<string>();
    return { comments: rows.map((r) => json(r, authors.get(r.user_id!)!, follows.has(r.user_id!))) };
  }

  @Delete(':id')
  @HttpCode(204)
  @UseGuards(CommentDeleteGuard)
  remove(@Param('id') id: string) {
    return this.comments.remove(id);
  }
}
