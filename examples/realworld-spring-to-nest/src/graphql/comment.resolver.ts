// ported from: src/main/java/io/spring/graphql/CommentDatafetcher.java, src/main/java/io/spring/graphql/CommentMutation.java
import { Args, Context, Mutation, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../db/prisma.service';
import { ArticlesRepository, ArticleView } from '../articles/articles.repository';
import { CommentsRepository } from '../comments/comments.controller';
import { UsersRepository } from '../users/users.repository';
import { connection, pageParam, pager } from './cursor';
import { CTX, CommentData, GqlContext, commentResult, profileOf } from './results';
import { Legacy, javaError } from './legacy-errors';

type CommentCtx = { [CTX]: { comment: CommentData; context: 'payload' | 'connection' } };

@Resolver('Article')
export class ArticleComments {
  constructor(private readonly db: PrismaService) {}
  // CommentQueryService.findByArticleIdWithCursor: every comment of the article (the query has no LIMIT).
  @ResolveField('comments')
  async comments(@Parent() a: { [CTX]: ArticleView }, @Args() args: { first?: number | null; after?: string | null; last?: number | null; before?: string | null }) {
    const p = pageParam(args);
    const where = { article_id: a[CTX].id, ...(p.cursor == null ? {} : { created_at: p.next ? { lt: new Date(p.cursor) } : { gt: new Date(p.cursor) } }) };
    const rows = (await this.db.comments.findMany({ where, orderBy: { created_at: p.next ? 'desc' : 'asc' } })) as CommentData[];
    return connection(pager(rows, p), (c) => c.created_at.getTime(), (c) => commentResult(c, 'connection'));
  }
}

@Resolver('CommentPayload')
export class CommentPayloadFields {
  @ResolveField('comment')
  comment(@Parent() payload: { [CTX]: CommentData }) {
    return commentResult(payload[CTX], 'payload');
  }
}

// What the JVM writes for the failed cast in Comment.article (the loader's identity hash changes every run).
const loader = `org.springframework.boot.loader.LaunchedURLClassLoader @${randomBytes(4).toString('hex').replace(/^0+/, '')}`;
@Resolver('Comment')
export class CommentFields {
  constructor(private readonly users: UsersRepository) {}
  @ResolveField('author')
  async author(@Parent() c: CommentCtx, @Context() ctx: GqlContext) {
    const u = await this.users.byId(c[CTX].comment.user_id!);
    return profileOf(this.users, u!.username, ctx.user);
  }
  // Known bug, kept: the legacy resolver reads its local context as one comment, but DGS hands it the map of
  // comments its parent built, so asking for a comment's article always fails with a ClassCastException.
  @ResolveField('article')
  article(@Parent() c: CommentCtx) {
    throw c[CTX].context === 'payload'
      ? javaError('java.lang.ClassCastException', `class io.spring.graphql.CommentDatafetcher$1 cannot be cast to class io.spring.application.data.CommentData (io.spring.graphql.CommentDatafetcher$1 and io.spring.application.data.CommentData are in unnamed module of loader ${loader})`)
      : javaError('java.lang.ClassCastException', `class java.util.HashMap cannot be cast to class io.spring.application.data.CommentData (java.util.HashMap is in module java.base of loader 'bootstrap'; io.spring.application.data.CommentData is in unnamed module of loader ${loader})`);
  }
}

@Resolver()
export class CommentMutations {
  constructor(
    private readonly articles: ArticlesRepository,
    private readonly comments: CommentsRepository,
  ) {}

  @Mutation('addComment')
  async add(@Args('slug') slug: string, @Args('body') body: string, @Context() ctx: GqlContext) {
    if (!ctx.user) throw Legacy.authentication();
    const article = await this.articles.bySlug(slug);
    if (!article) throw Legacy.notFound();
    return { [CTX]: (await this.comments.create(body, ctx.user.id, article.id)) as CommentData };
  }

  // The article's author or the comment's author may delete it.
  @Mutation('deleteComment')
  async remove(@Args('slug') slug: string, @Args('id') id: string, @Context() ctx: GqlContext) {
    if (!ctx.user) throw Legacy.authentication();
    const article = await this.articles.bySlug(slug);
    if (!article) throw Legacy.notFound();
    const comment = await this.comments.find(article.id, id);
    if (!comment) throw Legacy.notFound();
    if (ctx.user.id !== article.user_id && ctx.user.id !== comment.user_id) throw Legacy.noAuthorization();
    await this.comments.remove(comment.id);
    return { success: true };
  }
}
