// ported from: app/services/articles.py, app/db/repositories/articles.py, app/models/domain/articles.py, app/api/routes/articles/articles_common.py, app/api/routes/articles/articles_resource.py
//   app/api/routes/articles/articles_common.py
import { Injectable } from '@nestjs/common';
import { newOrOld } from '../common/known-bugs';
import { ArticlesRepository } from '../data-access/repositories/articles.repository';
import type { ArticleRow } from '../data-access/repositories/rows';
import { DomainError } from './errors';
import { apiTime, type Article } from './models';
import { ProfilesService } from './profiles.service';
import { slugify } from './slug/slug';

type Requester = { username: string } | undefined;

@Injectable()
export class ArticlesService {
  constructor(
    private readonly articles: ArticlesRepository,
    private readonly profiles: ProfilesService,
  ) {}

  // _get_article_from_db_record
  private async toArticle(row: ArticleRow, requester: Requester): Promise<Article> {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      body: row.body,
      author: await this.profiles.get(row.author_username, requester),
      tags: await this.articles.tagsOf(row.slug),
      favoritesCount: await this.articles.favoritesCount(row.slug),
      favorited: requester ? await this.articles.isFavorited(row.slug, requester.username) : false,
      createdAt: apiTime(row.created_at),
      updatedAt: apiTime(row.updated_at),
    };
  }

  async bySlug(slug: string, requester?: Requester): Promise<Article> {
    const row = await this.articles.bySlug(slug);
    if (!row) throw new DomainError('article-not-found');
    return this.toArticle(row, requester);
  }

  async list(f: { tag?: string; author?: string; favorited?: string; limit: bigint; offset: bigint }, requester: Requester): Promise<Article[]> {
    const rows = await this.articles.filter({ ...f, limit: String(f.limit), offset: String(f.offset) });
    const out: Article[] = [];
    for (const row of rows) out.push(await this.toArticle(row, requester));
    return out;
  }

  async feed(user: { username: string }, limit: bigint, offset: bigint): Promise<Article[]> {
    const rows = await this.articles.feed(user.username, String(limit), String(offset));
    const out: Article[] = [];
    for (const row of rows) out.push(await this.toArticle(row, user));
    return out;
  }

  async create(author: { username: string }, a: { title: string; description: string; body: string; tags: string[] }): Promise<Article> {
    const slug = slugify(a.title);
    if (await this.articles.bySlug(slug)) throw new DomainError('article-exists');
    const row = await this.articles.create({ slug, title: a.title, description: a.description, body: a.body, authorUsername: author.username, tags: a.tags });
    return this.toArticle(row, author);
  }

  // A new title gives a new slug; empty or missing fields keep their values
  async update(article: Article, c: { title?: string | null; description?: string | null; body?: string | null }): Promise<Article> {
    const updated = {
      ...article,
      slug: newOrOld(c.title ? slugify(c.title) : null, article.slug),
      title: newOrOld(c.title, article.title),
      body: newOrOld(c.body, article.body),
      description: newOrOld(c.description, article.description),
    };
    const at = await this.articles.update(article.slug, article.author.username, { slug: updated.slug, title: updated.title, body: updated.body, description: updated.description });
    if (at === undefined) throw new Error('update-article returned no row'); // pydantic refuses None for updated_at: 500
    return { ...updated, updatedAt: apiTime(at) };
  }

  delete(article: Article) {
    return this.articles.delete(article.slug, article.author.username);
  }

  async favorite(article: Article, user: { username: string }): Promise<Article> {
    if (article.favorited) throw new DomainError('already-favorited');
    await this.articles.addFavorite(article.slug, user.username);
    return { ...article, favorited: true, favoritesCount: article.favoritesCount + 1 };
  }

  async unfavorite(article: Article, user: { username: string }): Promise<Article> {
    if (!article.favorited) throw new DomainError('not-favorited');
    await this.articles.removeFavorite(article.slug, user.username);
    return { ...article, favorited: false, favoritesCount: article.favoritesCount - 1 };
  }

  canModify = (article: Article, user: { username: string }) => article.author.username === user.username;
}
