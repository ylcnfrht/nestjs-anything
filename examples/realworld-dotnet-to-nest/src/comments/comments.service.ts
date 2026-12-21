// ported from: Features/Comments/Create.cs, Features/Comments/List.cs, Features/Comments/Delete.cs
import { Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import type { Comments, Persons } from '@prisma/client';
import { PrismaService } from '../db/prisma.service';
import { forbidden, notFound } from '../common/errors';
import { toJsonTime, utcNow } from '../common/time';
import { profileJson } from '../profiles/profiles.service';
import { CommentJson, CreateCommentRequest } from './comments.dto';

@Injectable()
export class CommentsService {
  constructor(private readonly db: PrismaService) {}

  // Quirk kept: the author's "following" is always false.
  private view(c: Comments & { Persons: Persons }) {
    return plainToInstance(CommentJson, { id: c.CommentId, body: c.Body, author: profileJson(c.Persons, false), createdAt: toJsonTime(c.CreatedAt), updatedAt: toJsonTime(c.UpdatedAt) }, { excludeExtraneousValues: true });
  }

  private async article(slug: string) {
    const a = await this.db.articles.findFirst({ where: { Slug: slug } });
    if (!a) throw notFound('article');
    return a;
  }

  async create(slug: string, viewer: number, { comment }: CreateCommentRequest) {
    const a = await this.article(slug);
    const c = await this.db.comments.create({ data: { Body: comment.body ?? '', AuthorId: viewer, ArticleId: a.ArticleId, CreatedAt: utcNow(), UpdatedAt: utcNow() }, include: { Persons: true } });
    return { comment: this.view(c) };
  }

  // Oldest first.
  async list(slug: string) {
    const a = await this.article(slug);
    const comments = await this.db.comments.findMany({ where: { ArticleId: a.ArticleId }, include: { Persons: true }, orderBy: { CommentId: 'asc' } });
    return { comments: comments.map((c) => this.view(c)) };
  }

  // 404 for the article, then 404 for a comment that is not on it, then 403 for someone else's comment.
  async remove(slug: string, id: number, viewer: number) {
    const a = await this.article(slug);
    const c = await this.db.comments.findFirst({ where: { CommentId: id, ArticleId: a.ArticleId } });
    if (!c) throw notFound('comment');
    if (c.AuthorId !== viewer) throw forbidden('comment');
    await this.db.comments.delete({ where: { CommentId: id } });
  }
}
