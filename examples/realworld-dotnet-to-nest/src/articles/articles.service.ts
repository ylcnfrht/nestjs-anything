// ported from: Features/Articles/List.cs, Features/Articles/Details.cs, Features/Articles/Create.cs, Features/Articles/Edit.cs, Features/Articles/Delete.cs, Features/Articles/ArticleExtensions.cs, Features/Articles/ArticleViewerExtensions.cs, Features/Favorites/Add.cs, Features/Favorites/Delete.cs
import { Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../db/prisma.service';
import { forbidden, notFound } from '../common/errors';
import { generateSlug } from '../common/slug';
import { toJsonTime, utcNow } from '../common/time';
import { KnownBugs } from '../common/known-bugs';
import { profileJson } from '../profiles/profiles.service';
import { ArticleJson, ArticleSummaryJson, CreateArticleRequest, UpdateArticleRequest } from './articles.dto';

const WITH_ALL = { Persons: true, ArticleFavorites: true, ArticleTags: { orderBy: { TagId: 'asc' } } } satisfies Prisma.ArticlesInclude;
type Loaded = Prisma.ArticlesGetPayload<{ include: typeof WITH_ALL }>;

export interface ListQuery {
  tag?: string;
  author?: string;
  favorited?: string;
  limit?: number;
  offset?: number;
}

@Injectable()
export class ArticlesService {
  constructor(private readonly db: PrismaService) {}

  // One article. Quirk kept: author.following is always false here, even for a follower (only lists fill it).
  private view(a: Loaded, viewer: number | undefined, tagList = a.ArticleTags.map((t) => t.TagId)) {
    const article = plainToInstance(
      ArticleJson,
      {
        slug: a.Slug,
        title: a.Title,
        description: a.Description,
        body: a.Body ?? undefined,
        author: profileJson(a.Persons!, false),
        favorited: !!viewer && a.ArticleFavorites.some((f) => f.PersonId === viewer),
        favoritesCount: a.ArticleFavorites.length,
        tagList,
        createdAt: toJsonTime(a.CreatedAt),
        updatedAt: toJsonTime(a.UpdatedAt),
      },
      { excludeExtraneousValues: true },
    );
    return { article };
  }

  private load(where: Prisma.ArticlesWhereInput) {
    return this.db.articles.findFirst({ where, include: WITH_ALL });
  }

  // Newest first (then highest id). Quirks kept: the feed also honors tag/author/favorited; limit < 0 means no
  // limit, offset < 0 means 0; blank filters are ignored.
  async list(q: ListQuery, viewer: number | undefined, feed = false) {
    const where: Prisma.ArticlesWhereInput = {
      ...(feed ? { Persons: { FollowedPeople_FollowedPeople_TargetIdToPersons: { some: { ObserverId: viewer } } } } : {}),
      ...(q.tag?.trim() ? { ArticleTags: { some: { TagId: q.tag } } } : {}),
      ...(q.author?.trim() ? { AND: [{ Persons: { Username: q.author } }] } : {}),
      ...(q.favorited?.trim() ? { ArticleFavorites: { some: { Persons: { Username: q.favorited } } } } : {}),
    };
    const limit = q.limit ?? 20;
    const [count, rows] = await Promise.all([
      this.db.articles.count({ where }),
      limit === 0
        ? Promise.resolve([] as Loaded[])
        : this.db.articles.findMany({ where, include: WITH_ALL, orderBy: [{ CreatedAt: 'desc' }, { ArticleId: 'desc' }], skip: Math.max(0, q.offset ?? 0), ...(limit > 0 ? { take: limit } : {}) }),
    ]);
    const followed = new Set(
      viewer ? (await this.db.followedPeople.findMany({ where: { ObserverId: viewer, TargetId: { in: rows.map((r) => r.AuthorPersonId!).filter(Boolean) } } })).map((f) => f.TargetId) : [],
    );
    const articles = rows.map((a) =>
      plainToInstance(
        ArticleSummaryJson,
        {
          slug: a.Slug,
          title: a.Title,
          description: a.Description,
          tagList: a.ArticleTags.map((t) => t.TagId),
          createdAt: toJsonTime(a.CreatedAt),
          updatedAt: toJsonTime(a.UpdatedAt),
          favorited: !!viewer && a.ArticleFavorites.some((f) => f.PersonId === viewer),
          favoritesCount: a.ArticleFavorites.length,
          author: profileJson(a.Persons!, followed.has(a.AuthorPersonId!)),
        },
        { excludeExtraneousValues: true },
      ),
    );
    return { articles, articlesCount: count };
  }

  async get(slug: string, viewer: number | undefined) {
    const a = await this.load({ Slug: slug });
    if (!a) throw notFound('article');
    return this.view(a, viewer);
  }

  // A slug free for this article: the title's slug, else "<slug>-1", "<slug>-2", ...
  private async freeSlug(title: string, self?: number) {
    const base = generateSlug(title);
    let slug = base;
    for (let i = 1; await this.db.articles.findFirst({ where: { Slug: slug, ...(self ? { NOT: { ArticleId: self } } : {}) } }); i++) slug = `${base}-${i}`;
    return slug;
  }

  // The answer lists the tags in the order given (first of each); reads list them sorted.
  async create(viewer: number, { article: data }: CreateArticleRequest) {
    const tags = [...new Set(KnownBugs.tagList(data.tagList) ?? [])];
    const slug = await this.freeSlug(data.title!);
    const created = await this.db.$transaction(async (tx) => {
      for (const TagId of tags) await tx.tags.upsert({ where: { TagId }, create: { TagId }, update: {} });
      const a = await tx.articles.create({ data: { Slug: slug, Title: data.title, Description: data.description, Body: data.body, AuthorPersonId: viewer, CreatedAt: utcNow(), UpdatedAt: utcNow() } });
      await tx.articleTags.createMany({ data: tags.map((TagId) => ({ ArticleId: a.ArticleId, TagId })) });
      return a.ArticleId;
    });
    return this.view((await this.load({ ArticleId: created }))!, viewer, tags);
  }

  // The author only (404 before 403). A non-empty new title changes the slug; null fields keep their values;
  // updatedAt moves only when something changed.
  async update(slug: string, viewer: number, { article: data }: UpdateArticleRequest) {
    const a = await this.load({ Slug: slug });
    if (!a) throw notFound('article');
    if (a.AuthorPersonId !== viewer) throw forbidden('article');
    const changes: Prisma.ArticlesUpdateInput = {};
    if (data.description != null && data.description !== a.Description) changes.Description = data.description;
    if (data.body != null && data.body !== a.Body) changes.Body = data.body;
    if (data.title && data.title !== a.Title) {
      changes.Title = data.title;
      const newSlug = await this.freeSlug(data.title, a.ArticleId);
      if (newSlug !== a.Slug) changes.Slug = newSlug;
    }
    const current = a.ArticleTags.map((t) => t.TagId);
    const wanted = 'tagList' in data ? [...new Set(KnownBugs.tagList(data.tagList) ?? [])] : current;
    const add = wanted.filter((t) => !current.includes(t));
    const remove = current.filter((t) => !wanted.includes(t));
    if (Object.keys(changes).length || add.length || remove.length) changes.UpdatedAt = utcNow();
    await this.db.$transaction(async (tx) => {
      for (const TagId of add) await tx.tags.upsert({ where: { TagId }, create: { TagId }, update: {} });
      await tx.articleTags.createMany({ data: add.map((TagId) => ({ ArticleId: a.ArticleId, TagId })) });
      await tx.articleTags.deleteMany({ where: { ArticleId: a.ArticleId, TagId: { in: remove } } });
      await tx.articles.update({ where: { ArticleId: a.ArticleId }, data: changes });
    });
    return this.view((await this.load({ ArticleId: a.ArticleId }))!, viewer);
  }

  async remove(slug: string, viewer: number) {
    const a = await this.db.articles.findFirst({ where: { Slug: slug } });
    if (!a) throw notFound('article');
    if (a.AuthorPersonId !== viewer) throw forbidden('article');
    await this.db.articles.delete({ where: { ArticleId: a.ArticleId } });
  }

  async favorite(slug: string, viewer: number) {
    const a = await this.db.articles.findFirst({ where: { Slug: slug } });
    if (!a) throw notFound('article');
    const key = { ArticleId: a.ArticleId, PersonId: viewer };
    await this.db.articleFavorites.upsert({ where: { ArticleId_PersonId: key }, create: key, update: {} });
    return this.view((await this.load({ ArticleId: a.ArticleId }))!, viewer);
  }

  async unfavorite(slug: string, viewer: number) {
    const a = await this.db.articles.findFirst({ where: { Slug: slug } });
    if (!a) throw notFound('article');
    await this.db.articleFavorites.deleteMany({ where: { ArticleId: a.ArticleId, PersonId: viewer } });
    return this.view((await this.load({ ArticleId: a.ArticleId }))!, viewer);
  }
}
