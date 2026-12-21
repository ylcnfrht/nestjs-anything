// ported from: app/db/repositories/articles.py, app/db/queries/sql/articles.sql, app/db/queries/tables.py
import { Injectable } from '@nestjs/common';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { Database, type Db } from '../database';
import { articles, users } from '../schema/schema';
import type { ArticleRow } from './rows';
import { TagsRepository } from './tags.repository';

const ARTICLE_COLUMNS = sql`id, slug, title, description, body, created_at, updated_at, (SELECT username FROM users WHERE id = author_id) AS author_username`;

@Injectable()
export class ArticlesRepository {
  constructor(
    private readonly database: Database,
    private readonly tags: TagsRepository,
  ) {}

  // get-article-by-slug^
  async bySlug(slug: string): Promise<ArticleRow | undefined> {
    const r = await this.database.db.execute<ArticleRow>(sql`SELECT ${ARTICLE_COLUMNS} FROM articles WHERE slug = ${slug} LIMIT 1`);
    return r.rows[0];
  }

  // The filtered list, the SQL text pypika built for each combination of filters: no ORDER BY, so the row order is
  // PostgreSQL's, and only the same SQL gets the same plan (and the same order) on the same data.
  async filter(f: { tag?: string; author?: string; favorited?: string; limit: string; offset: string }): Promise<ArticleRow[]> {
    const q = (name: string) => `"articles"."${name}"`;
    const joined = Boolean(f.tag || f.author || f.favorited);
    const col = (name: string) => (joined ? q(name) : `"${name}"`);
    const parts: SQL[] = [
      sql.raw(`SELECT ${['id', 'slug', 'title', 'description', 'body', 'created_at', 'updated_at'].map(col).join(',')},(SELECT "users"."username" FROM "users" WHERE "users"."id"="articles"."author_id") "author_username" FROM "articles"`),
    ];
    if (f.tag) parts.push(sql.raw(` JOIN "articles_to_tags" ON "articles"."id"="articles_to_tags"."article_id" AND "articles_to_tags"."tag"=(SELECT "tag" FROM "tags" WHERE "tag"=`), sql`${f.tag}`, sql.raw(')'));
    if (f.author) parts.push(sql.raw(` JOIN "users" ON "articles"."author_id"="users"."id" AND "users"."id"=(SELECT "id" FROM "users" WHERE "username"=`), sql`${f.author}`, sql.raw(')'));
    if (f.favorited) parts.push(sql.raw(` JOIN "favorites" ON "articles"."id"="favorites"."article_id" AND "favorites"."user_id"=(SELECT "id" FROM "users" WHERE "username"=`), sql`${f.favorited}`, sql.raw(')'));
    parts.push(sql` LIMIT ${f.limit} OFFSET ${f.offset}`);
    return (await this.database.db.execute<ArticleRow>(sql.join(parts))).rows;
  }

  // get-articles-for-feed
  async feed(followerUsername: string, limit: string, offset: string): Promise<ArticleRow[]> {
    const r = await this.database.db.execute<ArticleRow>(sql`SELECT a.id, a.slug, a.title, a.description, a.body, a.created_at, a.updated_at,
        (SELECT username FROM users WHERE id = a.author_id) AS author_username
      FROM articles a INNER JOIN followers_to_followings f ON f.following_id = a.author_id
        AND f.follower_id = (SELECT id FROM users WHERE username = ${followerUsername})
      ORDER BY a.created_at LIMIT ${limit} OFFSET ${offset}`);
    return r.rows;
  }

  // get-tags-for-article-by-slug: no ORDER BY, same SQL for the same order
  async tagsOf(slug: string): Promise<string[]> {
    const r = await this.database.db.execute<{ tag: string }>(sql`SELECT t.tag FROM tags t
      INNER JOIN articles_to_tags att ON t.tag = att.tag AND att.article_id = (SELECT id FROM articles WHERE slug = ${slug})`);
    return r.rows.map((row) => row.tag);
  }

  // get-favorites-count-for-article^
  async favoritesCount(slug: string): Promise<number> {
    const r = await this.database.db.execute<{ favorites_count: number }>(sql`SELECT count(*) as favorites_count FROM favorites WHERE article_id = (SELECT id FROM articles WHERE slug = ${slug})`);
    return r.rows[0].favorites_count;
  }

  // is-article-in-favorites^
  async isFavorited(slug: string, username: string): Promise<boolean> {
    const r = await this.database.db.execute<{ favorited: boolean }>(sql`SELECT CASE WHEN count(user_id) > 0 THEN TRUE ELSE FALSE END AS favorited
      FROM favorites WHERE user_id = (SELECT id FROM users WHERE username = ${username}) AND article_id = (SELECT id FROM articles WHERE slug = ${slug})`);
    return r.rows[0].favorited;
  }

  // create-new-article<! then the tags (create-new-tags*!, add-tags-to-article*!), one transaction
  create(a: { slug: string; title: string; description: string; body: string; authorUsername: string; tags: string[] }): Promise<ArticleRow> {
    return this.database.transaction(async (tx) => {
      const r = await tx.execute<ArticleRow>(sql`WITH author_subquery AS (SELECT id, username FROM users WHERE username = ${a.authorUsername})
        INSERT INTO articles (slug, title, description, body, author_id)
        VALUES (${a.slug}, ${a.title}, ${a.description}, ${a.body}, (SELECT id FROM author_subquery))
        RETURNING id, slug, title, description, body, (SELECT username FROM author_subquery) as author_username, created_at, updated_at`);
      if (a.tags.length) {
        await this.tags.createMissing(a.tags, tx);
        for (const tag of a.tags)
          await tx.execute(sql`INSERT INTO articles_to_tags (article_id, tag) VALUES ((SELECT id FROM articles WHERE slug = ${a.slug}), (SELECT tag FROM tags WHERE tag = ${tag})) ON CONFLICT DO NOTHING`);
      }
      return r.rows[0];
    });
  }

  // update-article<!: every column is written; RETURNING updated_at
  update(slug: string, authorUsername: string, v: { slug: string; title: string; body: string; description: string }): Promise<string | undefined> {
    return this.database.transaction(async (tx) => {
      const author = sql`(SELECT id FROM users WHERE username = ${authorUsername})`;
      const r = await tx.update(articles).set(v).where(and(eq(articles.slug, slug), eq(articles.authorId, author))).returning({ updatedAt: articles.updatedAt });
      return r[0]?.updatedAt;
    });
  }

  // delete-article!
  delete(slug: string, authorUsername: string) {
    return this.database.transaction((tx: Db) => tx.delete(articles).where(and(eq(articles.slug, slug), eq(articles.authorId, sql`(SELECT id FROM ${users} WHERE ${users.username} = ${authorUsername})`))));
  }

  // add-article-to-favorites! / remove-article-from-favorites!
  addFavorite(slug: string, username: string) {
    return this.database.db.execute(sql`INSERT INTO favorites (user_id, article_id) VALUES ((SELECT id FROM users WHERE username = ${username}), (SELECT id FROM articles WHERE slug = ${slug})) ON CONFLICT DO NOTHING`);
  }

  removeFavorite(slug: string, username: string) {
    return this.database.db.execute(sql`DELETE FROM favorites WHERE user_id = (SELECT id FROM users WHERE username = ${username}) AND article_id = (SELECT id FROM articles WHERE slug = ${slug})`);
  }
}
