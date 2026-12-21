// ported from: src/main/java/io/spring/graphql/ArticleMutation.java
import { Args, Context, Mutation, Resolver } from '@nestjs/graphql';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ArticlesRepository } from '../articles/articles.repository';
import { NewArticleDto } from '../articles/articles.dto';
import { canWriteArticle } from '../articles/articles.service';
import { isEmpty, toSlug } from '../common/text';
import { CTX, GqlContext } from './results';
import { Legacy } from './legacy-errors';

type Changes = { title?: string | null; body?: string | null; description?: string | null };

@Resolver()
export class ArticleMutations {
  constructor(private readonly articles: ArticlesRepository) {}

  // The payload's article is loaded by ArticlePayload.article from the id kept here.
  @Mutation('createArticle')
  async create(@Args('input') input: { title: string; description: string; body: string; tagList?: string[] | null }, @Context() ctx: GqlContext) {
    if (!ctx.user) throw Legacy.authentication();
    const dto = plainToInstance(NewArticleDto, { ...input, tagList: input.tagList ?? [] });
    const errors = await validate(dto);
    if (errors.length) throw Legacy.constraint('createArticle.newArticleParam', errors.flatMap((e) => Object.values(e.constraints ?? {}).map((m) => [e.property, m] as [string, string])));
    const id = await this.articles.create(ctx.user.id, dto.title, toSlug(dto.title), dto.description, dto.body, dto.tagList ?? []);
    return { [CTX]: { id } };
  }

  @Mutation('updateArticle')
  async update(@Args('slug') slug: string, @Args('changes') changes: Changes, @Context() ctx: GqlContext) {
    const a = await this.articles.bySlug(slug);
    if (!a) throw Legacy.notFound();
    if (!ctx.user) throw Legacy.authentication();
    if (!canWriteArticle(ctx.user, a)) throw Legacy.noAuthorization();
    const title = isEmpty(changes.title) ? {} : { title: changes.title!, slug: toSlug(changes.title!) };
    await this.articles.update({ ...a, ...title, ...(isEmpty(changes.description) ? {} : { description: changes.description! }), ...(isEmpty(changes.body) ? {} : { body: changes.body! }) });
    return { [CTX]: { id: a.id } };
  }

  @Mutation('favoriteArticle')
  async favorite(@Args('slug') slug: string, @Context() ctx: GqlContext) {
    if (!ctx.user) throw Legacy.authentication();
    const a = await this.articles.bySlug(slug);
    if (!a) throw Legacy.notFound();
    await this.articles.favorite(a.id, ctx.user.id);
    return { [CTX]: { id: a.id } };
  }

  @Mutation('unfavoriteArticle')
  async unfavorite(@Args('slug') slug: string, @Context() ctx: GqlContext) {
    if (!ctx.user) throw Legacy.authentication();
    const a = await this.articles.bySlug(slug);
    if (!a) throw Legacy.notFound();
    await this.articles.unfavorite(a.id, ctx.user.id);
    return { [CTX]: { id: a.id } };
  }

  @Mutation('deleteArticle')
  async remove(@Args('slug') slug: string, @Context() ctx: GqlContext) {
    if (!ctx.user) throw Legacy.authentication();
    const a = await this.articles.bySlug(slug);
    if (!a) throw Legacy.notFound();
    if (!canWriteArticle(ctx.user, a)) throw Legacy.noAuthorization();
    await this.articles.remove(a.id);
    return { success: true };
  }
}
