import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../db/prisma.service';
import { hashSetOrder } from '../common/text';

export interface ArticleRow {
  id: string;
  user_id: string;
  slug: string;
  title: string;
  description: string;
  body: string;
}

export interface ArticleView {
  id: string;
  authorId: string;
  slug: string;
  title: string;
  description: string;
  body: string;
  favorited: boolean;
  favoritesCount: number;
  createdAt: number;
  updatedAt: number;
  tagList: string[];
  author: { username: string; bio: string | null; image: string | null; following: boolean };
}

export interface Filter {
  tag?: string;
  author?: string;
  favoritedBy?: string;
}

type Article = { id: string; user_id: string | null; slug: string | null; title: string | null; description: string | null; body: string | null; created_at: Date | number | bigint; updated_at: Date | number | bigint };
const ms = (d: Date | number | bigint) => (d instanceof Date ? d.getTime() : Number(d));

@Injectable()
export class ArticlesRepository {
  constructor(private readonly db: PrismaService) {}

  bySlug(slug: string) {
    return this.db.articles.findUnique({ where: { slug } }) as Promise<ArticleRow | null>;
  }
  async viewBySlug(slug: string) {
    const a = await this.db.articles.findUnique({ where: { slug } });
    return a ? (await this.views([a]))[0] : undefined;
  }
  async viewById(id: string) {
    const a = await this.db.articles.findUnique({ where: { id } });
    return a ? (await this.views([a]))[0] : undefined;
  }

  // Articles with their author and tags. Tags come in article_tags storage order (no ORDER BY, as in the legacy
  // join), which is the java.util.HashSet order they were inserted in.
  private async views(articles: Article[]): Promise<ArticleView[]> {
    const ids = articles.map((a) => a.id);
    const links = await this.db.article_tags.findMany({ where: { article_id: { in: ids } } });
    const tags = new Map((await this.db.tags.findMany({ where: { id: { in: links.map((l) => l.tag_id) } } })).map((t) => [t.id, t.name]));
    const authors = new Map((await this.db.users.findMany({ where: { id: { in: articles.map((a) => a.user_id!) } } })).map((u) => [u.id, u]));
    return articles.map((a) => {
      const u = authors.get(a.user_id!)!;
      return {
        id: a.id,
        authorId: a.user_id!,
        slug: a.slug!,
        title: a.title!,
        description: a.description!,
        body: a.body!,
        favorited: false,
        favoritesCount: 0,
        createdAt: ms(a.created_at),
        updatedAt: ms(a.updated_at),
        tagList: links.filter((l) => l.article_id === a.id).map((l) => tags.get(l.tag_id)!),
        author: { username: u.username!, bio: u.bio, image: u.image, following: false },
      };
    });
  }

  // tag, author and favorited-by narrow the articles down (all must hold).
  private async where(f: Filter): Promise<Prisma.articlesWhereInput> {
    const and: Prisma.articlesWhereInput[] = [];
    if (f.tag != null) {
      const tagIds = (await this.db.tags.findMany({ where: { name: f.tag } })).map((t) => t.id);
      and.push({ id: { in: (await this.db.article_tags.findMany({ where: { tag_id: { in: tagIds } } })).map((l) => l.article_id) } });
    }
    if (f.author != null) and.push({ user_id: (await this.db.users.findUnique({ where: { username: f.author } }))?.id ?? { in: [] } });
    if (f.favoritedBy != null) {
      const fan = await this.db.users.findUnique({ where: { username: f.favoritedBy } });
      and.push({ id: { in: (await this.db.article_favorites.findMany({ where: { user_id: fan?.id ?? '' } })).map((x) => x.article_id) } });
    }
    return { AND: and };
  }
  async recent(f: Filter, offset: number, limit: number): Promise<ArticleView[]> {
    return this.views(await this.db.articles.findMany({ where: await this.where(f), orderBy: { created_at: 'desc' }, skip: offset, take: limit }));
  }
  async count(f: Filter): Promise<number> {
    return this.db.articles.count({ where: await this.where(f) });
  }

  // Raw SQL on purpose: the legacy feed pages over article x tag rows (not articles) with no ORDER BY, so which
  // rows a page holds, and the tag order in it, are SQLite's scan order of this exact join. Prisma cannot say that.
  async feed(authorIds: string[], offset: number, limit: number): Promise<ArticleView[]> {
    const rows = await this.db.$queryRaw<{ articleId: string; tagName: string | null }[]>(Prisma.sql`
      select A.id articleId, T.name tagName
      from articles A left join article_tags AT on A.id = AT.article_id left join tags T on T.id = AT.tag_id left join users U on U.id = A.user_id
      where A.user_id in (${Prisma.join(authorIds)}) limit ${offset}, ${limit}`);
    const order = [...new Set(rows.map((r) => r.articleId))];
    const byId = new Map((await this.db.articles.findMany({ where: { id: { in: order } } })).map((a) => [a.id, a]));
    const views = await this.views(order.map((id) => byId.get(id)!));
    for (const v of views) v.tagList = [...new Set(rows.filter((r) => r.articleId === v.id && r.tagName != null).map((r) => r.tagName!))];
    return views;
  }
  // GraphQL cursor pages (ArticleReadService.findArticlesWithCursor): article ids newest first (NEXT) or oldest first
  // (PREV), created before / after the cursor time, one more than the page asks for.
  async idsWithCursor(f: Filter, cursor: number | null, next: boolean, queryLimit: number): Promise<string[]> {
    const where: Prisma.Sql[] = [];
    if (f.tag != null) where.push(Prisma.sql`T.name = ${f.tag}`);
    if (f.author != null) where.push(Prisma.sql`AU.username = ${f.author}`);
    if (f.favoritedBy != null) where.push(Prisma.sql`AFU.username = ${f.favoritedBy}`);
    if (cursor != null) where.push(next ? Prisma.sql`A.created_at < ${cursor}` : Prisma.sql`A.created_at > ${cursor}`);
    const rows = await this.db.$queryRaw<{ articleId: string }[]>(Prisma.sql`
      select DISTINCT(A.id) articleId, A.created_at from articles A
      left join article_tags AT on A.id = AT.article_id left join tags T on T.id = AT.tag_id
      left join article_favorites AF on AF.article_id = A.id left join users AU on AU.id = A.user_id left join users AFU on AFU.id = AF.user_id
      ${where.length ? Prisma.sql`where ${Prisma.join(where, ' and ')}` : Prisma.empty}
      order by A.created_at ${next ? Prisma.sql`desc` : Prisma.sql`asc`} limit ${queryLimit}`);
    return rows.map((r) => r.articleId);
  }
  // ArticleReadService.findArticles: those articles, newest first whatever order the ids came in.
  async viewsOf(ids: string[]): Promise<ArticleView[]> {
    return this.views(await this.db.articles.findMany({ where: { id: { in: ids } }, orderBy: { created_at: 'desc' } }));
  }
  // findArticlesOfAuthorsWithCursor: the limit counts article x tag rows, like the REST feed above.
  async feedWithCursor(authorIds: string[], cursor: number | null, next: boolean, queryLimit: number): Promise<ArticleView[]> {
    const rows = await this.db.$queryRaw<{ articleId: string; tagName: string | null }[]>(Prisma.sql`
      select A.id articleId, T.name tagName
      from articles A left join article_tags AT on A.id = AT.article_id left join tags T on T.id = AT.tag_id left join users U on U.id = A.user_id
      where A.user_id in (${Prisma.join(authorIds)})
      ${cursor == null ? Prisma.empty : next ? Prisma.sql`and A.created_at < ${cursor}` : Prisma.sql`and A.created_at > ${cursor}`}
      order by A.created_at ${next ? Prisma.sql`desc` : Prisma.sql`asc`} limit ${queryLimit}`);
    const order = [...new Set(rows.map((r) => r.articleId))];
    const byId = new Map((await this.db.articles.findMany({ where: { id: { in: order } } })).map((a) => [a.id, a]));
    const views = await this.views(order.map((id) => byId.get(id)!));
    // Tags in the order of the rows (SQLite's index order, by tag id), and only those the row limit let in.
    for (const v of views) v.tagList = [...new Set(rows.filter((r) => r.articleId === v.id && r.tagName != null).map((r) => r.tagName!))];
    return views;
  }
  feedCount(authorIds: string[]): Promise<number> {
    return this.db.articles.count({ where: { user_id: { in: authorIds } } });
  }

  // Tags are stored in java.util.HashSet order of the given list, reusing tags that exist by name.
  async create(userId: string, title: string, slug: string, description: string, body: string, tagList: (string | null)[]): Promise<string> {
    const id = randomUUID();
    const now = this.db.now();
    await this.db.$transaction(async (tx) => {
      for (const name of hashSetOrder(tagList as string[])) {
        const tag = (await tx.tags.findFirst({ where: { name } })) ?? (await tx.tags.create({ data: { id: randomUUID(), name } }));
        await tx.article_tags.create({ data: { article_id: id, tag_id: tag.id } });
      }
      await tx.articles.create({ data: { id, slug, title, description, body, user_id: userId, created_at: now, updated_at: now } });
    });
    return id;
  }
  // updated_at is not written: the legacy app keeps the creation time there.
  async update(a: ArticleRow) {
    await this.db.articles.update({ where: { id: a.id }, data: { title: a.title, slug: a.slug, description: a.description, body: a.body } });
  }
  // Only the article row: its tags, favorites and comments stay behind, as in the legacy app.
  async remove(id: string) {
    await this.db.articles.delete({ where: { id } });
  }
  async tagNames(): Promise<string[]> {
    return (await this.db.tags.findMany()).map((t) => t.name);
  }

  async isFavorite(userId: string, articleId: string) {
    return !!(await this.db.article_favorites.findUnique({ where: { article_id_user_id: { article_id: articleId, user_id: userId } } }));
  }
  favoriteCount(articleId: string): Promise<number> {
    return this.db.article_favorites.count({ where: { article_id: articleId } });
  }
  async favoriteCounts(ids: string[]): Promise<Map<string, number>> {
    const rows = await this.db.article_favorites.groupBy({ by: ['article_id'], where: { article_id: { in: ids } }, _count: { _all: true } });
    const counts = new Map(rows.map((r) => [r.article_id, r._count._all]));
    return new Map(ids.map((id) => [id, counts.get(id) ?? 0]));
  }
  async favoritedAmong(userId: string, ids: string[]): Promise<Set<string>> {
    return new Set((await this.db.article_favorites.findMany({ where: { user_id: userId, article_id: { in: ids } } })).map((r) => r.article_id));
  }
  async favorite(articleId: string, userId: string) {
    if (!(await this.isFavorite(userId, articleId))) await this.db.article_favorites.create({ data: { article_id: articleId, user_id: userId } });
  }
  async unfavorite(articleId: string, userId: string) {
    await this.db.article_favorites.deleteMany({ where: { article_id: articleId, user_id: userId } });
  }
}
