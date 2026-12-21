// ported from: src/database/articles.rs, src/database/mod.rs (OffsetLimit, load_and_count)
import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { Article, Favorite, User } from '../database/entities';
import { articleJson } from '../database/json';
import { Panic, feedCount, tagJoinsAuthorWith, windowTotal } from '../common/known-bugs';
import { slugify } from '../compat/slug';
import type { UpdateArticleData } from './dto/articles.dto';

const DEFAULT_LIMIT = '20';
export type FindArticles = { tag?: string; author?: string; favorited?: string; limit?: string; offset?: string };

// One row of articles INNER JOIN users LEFT JOIN favorites: the article, its author and whether the user favorited it
type Row = Article & { [k: `author_${string}`]: unknown; favorited: boolean };
const USER_COLUMNS = ['id', 'username', 'email', 'bio', 'image', 'hash'];
const toJson = (r: Row) => {
  const author = Object.fromEntries(USER_COLUMNS.map((c) => [c, r[`author_${c}`]])) as unknown as User;
  return articleJson(r, author, r.favorited);
};

class Rollback extends Error {}

@Injectable()
export class ArticlesService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(Article) private readonly articles: Repository<Article>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Favorite) private readonly favorites: Repository<Favorite>,
  ) {}

  private async author(id: number, m: EntityManager = this.db.manager) {
    const user = await m.findOneBy(User, { id });
    if (!user) throw new Panic('Error loading author');
    return user;
  }

  private async populate(article: Article, favorited: boolean, m?: EntityManager) {
    return articleJson(article, await this.author(article.author, m), favorited);
  }

  private isFavorite(article: Article, userId: number) {
    return this.favorites.existsBy({ user: userId, article: article.id });
  }

  async create(authorId: number, title: string, description: string, body: string, tagList: string[]) {
    const slug = slugify(title);
    const author = await this.author(authorId);
    const res = await this.articles.createQueryBuilder().insert().values({ title, description, body, slug, author: authorId, tag_list: tagList }).returning('*').execute();
    return articleJson(res.raw[0], author, false);
  }

  // articles INNER JOIN users LEFT JOIN favorites (of this user, or of nobody), as articles::find and feed select it
  private joined(userId: number | undefined): SelectQueryBuilder<Article> {
    return this.articles
      .createQueryBuilder('articles')
      .innerJoin(User, 'users', 'articles.author = users.id')
      .leftJoin(Favorite, 'favorites', 'articles.id = favorites.article AND favorites."user" = :me', { me: userId ?? 0 })
      .select('articles.*')
      .addSelect(USER_COLUMNS.map((c) => `users.${c} AS author_${c}`))
      .addSelect('favorites."user" IS NOT NULL', 'favorited');
  }

  async find(params: FindArticles, userId?: number): Promise<{ articles: unknown[]; count: number }> {
    const qb = this.joined(userId);
    let where: string | undefined;
    if (params.author !== undefined) where = 'users.username = :author';
    if (params.tag !== undefined) where = where ? `(${where} ${tagJoinsAuthorWith()} articles.tag_list @> :tags)` : 'articles.tag_list @> :tags';
    if (params.favorited !== undefined) {
      const fan = await this.users.findOneBy({ username: params.favorited });
      if (!fan) return { articles: [], count: 0 };
      const cond = `articles.id IN (SELECT favorites.article FROM favorites WHERE favorites."user" = ${fan.id})`;
      where = where ? `${where} AND ${cond}` : cond;
    }
    if (where) qb.where(where, { author: params.author, tags: [params.tag] });
    // OffsetLimited: the whole query wrapped to count every match next to each row of the page (a raw query in this
    // one place: TypeORM has no window wrapper, and limit/offset are 64-bit values kept as text)
    const [sql, args] = qb.getQueryAndParameters();
    const rows: (Row & { total: string })[] = await this.db.query(`SELECT *, COUNT(*) OVER () AS total FROM (${sql}) t LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [
      ...args,
      params.limit ?? DEFAULT_LIMIT,
      params.offset ?? '0',
    ]);
    return { articles: rows.map(toJson), count: windowTotal(rows) };
  }

  async feed(limit: string | undefined, offset: string | undefined, userId: number) {
    const qb = this.joined(userId).where('articles.author IN (SELECT follows.followed FROM follows WHERE follows.follower = :me)');
    const [sql, args] = qb.getQueryAndParameters();
    const rows: Row[] = await this.db.query(`${sql} LIMIT $${args.length + 1} OFFSET $${args.length + 2}`, [...args, limit ?? DEFAULT_LIMIT, offset ?? '0']);
    const articles = rows.map(toJson);
    return { articles, count: feedCount(articles) };
  }

  async findOne(slug: string, userId?: number) {
    const article = await this.articles.findOneBy({ slug });
    if (!article) return null;
    return this.populate(article, userId !== undefined && (await this.isFavorite(article, userId)));
  }

  // favorites_count changes and the favorites row is written in one transaction; any failure (no such slug, already
  // favorited, a gone user) rolls back and answers None
  private async setFavorite(slug: string, userId: number, on: boolean) {
    try {
      return await this.db.transaction(async (m) => {
        const res = await m
          .createQueryBuilder()
          .update(Article)
          .set({ favorites_count: () => `favorites_count ${on ? '+' : '-'} 1` })
          .where('slug = :slug', { slug })
          .returning('*')
          .execute();
        const article: Article | undefined = res.raw[0];
        if (!article) throw new Rollback();
        if (on) await m.insert(Favorite, { user: userId, article: article.id });
        else await m.delete(Favorite, { user: userId, article: article.id });
        return this.populate(article, on, m);
      });
    } catch (err) {
      if (err instanceof Panic) throw err;
      return null;
    }
  }

  favorite(slug: string, userId: number) {
    return this.setFavorite(slug, userId, true);
  }

  unfavorite(slug: string, userId: number) {
    return this.setFavorite(slug, userId, false);
  }

  // known-bugs: no author check; an unknown slug or a taken slug fails the update and panics (500)
  async update(slug: string, userId: number, data: UpdateArticleData) {
    const changes: Partial<Article> = { tag_list: data.tagList };
    for (const k of ['title', 'description', 'body'] as const) if (data[k] !== undefined) changes[k] = data[k];
    if (data.title !== undefined) changes.slug = slugify(data.title);
    const res = await this.articles.createQueryBuilder().update().set(changes).where('slug = :slug', { slug }).returning('*').execute();
    const article: Article | undefined = res.raw[0];
    if (!article) throw new Panic('Error loading article');
    return this.populate(article, await this.isFavorite(article, userId));
  }

  // known-bugs: only the author's own article is deleted; anything else does nothing, and errors are only logged
  async delete(slug: string, userId: number) {
    try {
      await this.articles.delete({ slug, author: userId });
    } catch (err) {
      console.error('articles::delete:', err);
    }
  }
}
