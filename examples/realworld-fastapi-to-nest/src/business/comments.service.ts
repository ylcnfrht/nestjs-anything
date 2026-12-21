// ported from: app/services/comments.py, app/db/repositories/comments.py, app/models/domain/comments.py, app/api/routes/comments.py
import { Injectable } from '@nestjs/common';
import { CommentsRepository } from '../data-access/repositories/comments.repository';
import type { CommentRow } from '../data-access/repositories/rows';
import { DomainError } from './errors';
import { apiTime, type Article, type Comment } from './models';
import { ProfilesService } from './profiles.service';

type Requester = { username: string } | undefined;

@Injectable()
export class CommentsService {
  constructor(
    private readonly comments: CommentsRepository,
    private readonly profiles: ProfilesService,
  ) {}

  private async toComment(row: CommentRow, requester: Requester): Promise<Comment> {
    return { id: row.id, body: row.body, author: await this.profiles.get(row.author_username, requester), createdAt: apiTime(row.created_at), updatedAt: apiTime(row.updated_at) };
  }

  async forArticle(article: Article, requester: Requester): Promise<Comment[]> {
    const out: Comment[] = [];
    for (const row of await this.comments.forArticle(article.slug)) out.push(await this.toComment(row, requester));
    return out;
  }

  async byId(commentId: bigint, article: Article, requester: Requester): Promise<Comment> {
    const row = await this.comments.byIdAndSlug(String(commentId), article.slug);
    if (!row) throw new DomainError('comment-not-found');
    return this.toComment(row, requester);
  }

  async create(body: string, article: Article, user: { username: string }): Promise<Comment> {
    return this.toComment(await this.comments.create(body, article.slug, user.username), user);
  }

  delete(comment: Comment) {
    return this.comments.delete(comment.id, comment.author.username);
  }

  canModify = (comment: Comment, user: { username: string }) => comment.author.username === user.username;
}
