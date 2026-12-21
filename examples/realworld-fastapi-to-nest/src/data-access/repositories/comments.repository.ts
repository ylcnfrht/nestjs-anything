// ported from: app/db/repositories/comments.py, app/db/queries/sql/comments.sql
import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { Database } from '../database';
import type { CommentRow } from './rows';

@Injectable()
export class CommentsRepository {
  constructor(private readonly database: Database) {}

  // get-comments-for-article-by-slug: no ORDER BY; the same SQL keeps PostgreSQL's row order
  async forArticle(slug: string): Promise<CommentRow[]> {
    const r = await this.database.db.execute<CommentRow>(sql`SELECT c.id, c.body, c.created_at, c.updated_at,
        (SELECT username FROM users WHERE id = c.author_id) as author_username
      FROM commentaries c INNER JOIN articles a ON c.article_id = a.id AND (a.slug = ${slug})`);
    return r.rows;
  }

  // get-comment-by-id-and-slug^ (the id goes as text: past int4 PostgreSQL refuses it, as asyncpg did)
  async byIdAndSlug(commentId: string, slug: string): Promise<CommentRow | undefined> {
    const r = await this.database.db.execute<CommentRow>(sql`SELECT c.id, c.body, c.created_at, c.updated_at,
        (SELECT username FROM users WHERE id = c.author_id) as author_username
      FROM commentaries c INNER JOIN articles a ON c.article_id = a.id AND (a.slug = ${slug})
      WHERE c.id = ${commentId}`);
    return r.rows[0];
  }

  // create-new-comment<!
  async create(body: string, slug: string, authorUsername: string): Promise<CommentRow> {
    const r = await this.database.db.execute<CommentRow>(sql`WITH users_subquery AS ((SELECT id, username FROM users WHERE username = ${authorUsername}))
      INSERT INTO commentaries (body, author_id, article_id)
      VALUES (${body}, (SELECT id FROM users_subquery), (SELECT id FROM articles WHERE slug = ${slug}))
      RETURNING id, body, (SELECT username FROM users_subquery) AS author_username, created_at, updated_at`);
    return r.rows[0];
  }

  // delete-comment-by-id!
  delete(commentId: number, authorUsername: string) {
    return this.database.db.execute(sql`DELETE FROM commentaries WHERE id = ${commentId} AND author_id = (SELECT id FROM users WHERE username = ${authorUsername})`);
  }
}
