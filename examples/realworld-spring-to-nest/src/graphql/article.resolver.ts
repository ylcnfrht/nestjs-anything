// ported from: src/main/java/io/spring/graphql/ArticleDatafetcher.java
import { Args, Context, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { ArticlesRepository, ArticleView, Filter } from '../articles/articles.repository';
import { ArticlesService } from '../articles/articles.service';
import { User, UsersRepository } from '../users/users.repository';
import { connection, pageParam, pager, queryLimit, type PageParam } from './cursor';
import { CTX, GqlContext, articleResult, profileOf } from './results';
import { Legacy, javaError } from './legacy-errors';
import { KnownBugs } from '../common/known-bugs';

type PageArgs = { first?: number | null; after?: string | null; last?: number | null; before?: string | null };

@Resolver()
export class ArticleQueries {
  constructor(
    private readonly articles: ArticlesRepository,
    private readonly service: ArticlesService,
    private readonly users: UsersRepository,
  ) {}

  // ArticleQueryService.findRecentArticlesWithCursor: page the ids, then load those articles newest first.
  async recent(f: Filter, p: PageParam, me?: User) {
    const pg = pager(await this.articles.idsWithCursor(f, p.cursor, p.next, queryLimit(p)), p);
    const views = pg.data.length ? await this.service.enrich(await this.articles.viewsOf(pg.data), me) : [];
    return articlesConnection({ ...pg, data: views });
  }
  // ArticleQueryService.findUserFeedWithCursor: articles of the people `user` follows.
  async feedOf(user: User, p: PageParam) {
    const authors = await this.users.followedIds(user.id);
    if (!authors.length) return articlesConnection(pager([], p));
    const pg = pager(KnownBugs.graphqlFeedPage(await this.articles.feedWithCursor(authors, p.cursor, p.next, queryLimit(p))), p);
    return articlesConnection({ ...pg, data: await this.service.enrich(pg.data, user) });
  }

  @Query('feed')
  feed(@Args() a: PageArgs, @Context() ctx: GqlContext) {
    const p = pageParam(a);
    // The legacy feed asks for the caller's follows without checking there is a caller.
    if (!ctx.user) throw javaError('java.lang.NullPointerException', 'Cannot invoke "io.spring.core.user.User.getId()" because "user" is null');
    return this.feedOf(ctx.user, p);
  }

  @Query('articles')
  list(@Args() a: PageArgs & { authoredBy?: string | null; favoritedBy?: string | null; withTag?: string | null }, @Context() ctx: GqlContext) {
    return this.recent({ tag: a.withTag ?? undefined, author: a.authoredBy ?? undefined, favoritedBy: a.favoritedBy ?? undefined }, pageParam(a), ctx.user);
  }

  @Query('article')
  async article(@Args('slug') slug: string, @Context() ctx: GqlContext) {
    const v = await this.articles.viewBySlug(slug);
    if (!v) throw Legacy.notFound();
    return articleResult(await this.service.detail(v, ctx.user));
  }
}

export const articlesConnection = (pg: { data: ArticleView[]; hasNext: boolean; hasPrevious: boolean }) => connection(pg, (v) => v.updatedAt, articleResult);

// Profile.articles / favorites / feed: the profile's own lists, as the caller sees them.
@Resolver('Profile')
export class ProfileArticles {
  constructor(
    private readonly queries: ArticleQueries,
    private readonly users: UsersRepository,
  ) {}

  @ResolveField('feed')
  async feed(@Parent() profile: { username: string }, @Args() a: PageArgs) {
    const p = pageParam(a);
    const target = await this.users.byUsername(profile.username);
    if (!target) throw Legacy.notFound();
    return this.queries.feedOf(target, p);
  }
  @ResolveField('favorites')
  favorites(@Parent() profile: { username: string }, @Args() a: PageArgs, @Context() ctx: GqlContext) {
    return this.queries.recent({ favoritedBy: profile.username }, pageParam(a), ctx.user);
  }
  @ResolveField('articles')
  articles(@Parent() profile: { username: string }, @Args() a: PageArgs, @Context() ctx: GqlContext) {
    return this.queries.recent({ author: profile.username }, pageParam(a), ctx.user);
  }
}

// ArticlePayload.article (after a mutation) and Article.author.
@Resolver('ArticlePayload')
export class ArticlePayloadFields {
  constructor(
    private readonly articles: ArticlesRepository,
    private readonly service: ArticlesService,
  ) {}
  @ResolveField('article')
  async article(@Parent() payload: { [CTX]: { id: string } }, @Context() ctx: GqlContext) {
    const v = await this.articles.viewById(payload[CTX].id);
    if (!v) throw Legacy.notFound();
    return articleResult(await this.service.detail(v, ctx.user));
  }
}

@Resolver('Article')
export class ArticleFields {
  constructor(private readonly users: UsersRepository) {}
  // ProfileDatafetcher.getAuthor: the author's profile, queried again for the caller.
  @ResolveField('author')
  author(@Parent() a: { [CTX]: ArticleView }, @Context() ctx: GqlContext) {
    return profileOf(this.users, a[CTX].author.username, ctx.user);
  }
}
