import { Injectable } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { ArticlesRepository, ArticleRow, ArticleView, Filter } from './articles.repository';
import { ArticleJson, NewArticleDto, UpdateArticleDto } from './articles.dto';
import { User, UsersRepository } from '../users/users.repository';
import { NoAuthorization, ResourceNotFound } from '../common/errors';
import { isEmpty, toSlug } from '../common/text';
import { KnownBugs } from '../common/known-bugs';

// offset below 1 -> 0; limit above 100 -> 100, below 1 -> 20.
export const page = (offset: number, limit: number) => ({ offset: Math.max(offset, 0), limit: limit > 100 ? 100 : limit > 0 ? limit : 20 });
export const canWriteArticle = (user: User, article: ArticleRow) => user.id === article.user_id;
const json = (a: ArticleView) => plainToInstance(ArticleJson, a, { excludeExtraneousValues: true });

@Injectable()
export class ArticlesService {
  constructor(
    private readonly articles: ArticlesRepository,
    private readonly users: UsersRepository,
  ) {}

  // One article: counts, favorited and following only for a signed-in reader; anonymous readers get
  // favoritesCount 0, as from the legacy app (NEST_VARIANT=wrong "fixes" that, and the gate refuses it).
  private async one(view: ArticleView | undefined, me?: User) {
    if (!view) throw new ResourceNotFound();
    return { article: json(await this.detail(view, me)) };
  }
  // ArticleQueryService.findById / findBySlug, shared with GraphQL.
  async detail(view: ArticleView, me?: User) {
    if (me || process.env.NEST_VARIANT === 'wrong') view.favoritesCount = await this.articles.favoriteCount(view.id);
    if (me) {
      view.favorited = await this.articles.isFavorite(me.id, view.id);
      view.author.following = await this.users.isFollowing(me.id, view.authorId);
    }
    return view;
  }
  async bySlug(slug: string, me?: User) {
    return this.one(await this.articles.viewBySlug(slug), me);
  }

  // Lists: counts always, favorited and following for a signed-in reader.
  private async fill(list: ArticleView[], me?: User) {
    return (await this.enrich(list, me)).map(json);
  }
  // ArticleQueryService.fillExtraInfo, shared with GraphQL.
  async enrich(list: ArticleView[], me?: User) {
    const ids = list.map((a) => a.id);
    const counts = await this.articles.favoriteCounts(ids);
    const favs = me ? await this.articles.favoritedAmong(me.id, ids) : new Set<string>();
    const follows = me ? await this.users.followingAmong(me.id, list.map((a) => a.authorId)) : new Set<string>();
    for (const a of list) Object.assign(a, { favoritesCount: counts.get(a.id), favorited: favs.has(a.id) }), (a.author.following = follows.has(a.authorId));
    return list;
  }

  async recent(f: Filter, p: { offset: number; limit: number }, me?: User) {
    return { articles: await this.fill(await this.articles.recent(f, p.offset, p.limit), me), articlesCount: await this.articles.count(f) };
  }

  async feed(user: User | undefined, p: { offset: number; limit: number }) {
    const me = KnownBugs.feedUser(user);
    const authors = await this.users.followedIds(me.id);
    if (!authors.length) return { articles: [], articlesCount: 0 };
    const page = KnownBugs.feedPage(await this.articles.feed(authors, p.offset, p.limit));
    return { articles: await this.fill(page, me), articlesCount: await this.articles.feedCount(authors) };
  }

  async create(me: User, dto: NewArticleDto) {
    const id = await this.articles.create(me.id, dto.title, toSlug(dto.title), dto.description, dto.body, KnownBugs.tagList(dto.tagList));
    return this.one(await this.articles.viewById(id), me);
  }

  // Ownership is checked here, not in a guard: the legacy app reads and validates the body first (400 before 404/403).
  async update(slug: string, me: User, dto: UpdateArticleDto) {
    const a = await this.articles.bySlug(slug);
    if (!a) throw new ResourceNotFound();
    if (!canWriteArticle(me, a)) throw new NoAuthorization();
    const title = isEmpty(dto.title) ? {} : { title: dto.title!, slug: toSlug(dto.title!) };
    const changed = { ...a, ...title, ...(isEmpty(dto.description) ? {} : { description: dto.description! }), ...(isEmpty(dto.body) ? {} : { body: dto.body! }) };
    await this.articles.update(changed); // a slug another article has: UNIQUE fails -> 500, as in the legacy app
    return this.bySlug(changed.slug, me);
  }

  remove(article: ArticleRow) {
    return this.articles.remove(article.id);
  }

  async favorite(slug: string, me: User, on: boolean) {
    const a = await this.articles.bySlug(slug);
    if (!a) throw new ResourceNotFound();
    await (on ? this.articles.favorite(a.id, me.id) : this.articles.unfavorite(a.id, me.id));
    return this.bySlug(slug, me);
  }
}
