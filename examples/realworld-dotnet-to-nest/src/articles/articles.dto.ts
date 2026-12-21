// ported from: Features/Articles/Create.cs, Features/Articles/Edit.cs, Domain/Article.cs, Features/Articles/ArticleSummary.cs
import { Expose, Type } from 'class-transformer';
import { ValidateIf, ValidateNested } from 'class-validator';
import { BLANK } from '../common/errors';
import { Shape } from '../common/json-body';
import { NotEmpty, NotNull } from '../common/validation';
import { ProfileJson } from '../profiles/profiles.service';

const text: Shape = { kind: 'string' };
const fields = { title: text, description: text, body: text, tagList: { kind: 'strings' } } satisfies Record<string, Shape>;
export const ArticleShapes = {
  create: { kind: 'object', type: 'Conduit.Features.Articles.Create+Command', positional: true, fields: { article: { kind: 'object', type: 'Conduit.Features.Articles.Create+ArticleData', fields } } },
  update: { kind: 'object', type: 'Conduit.Features.Articles.Edit+Model', positional: true, fields: { article: { kind: 'object', type: 'Conduit.Features.Articles.Edit+ArticleData', fields } } },
} satisfies Record<string, Shape>;

export class NewArticle {
  @NotEmpty(BLANK) title?: string | null;
  @NotEmpty(BLANK) description?: string | null;
  @NotEmpty(BLANK) body?: string | null;
  tagList?: (string | null)[] | null;
}
export class CreateArticleRequest {
  @ValidateNested() @Type(() => NewArticle) article!: NewArticle;
}

// Absent fields keep their values; tagList: absent keeps the tags, [] clears them, null is refused.
export class ArticleChanges {
  title?: string | null;
  description?: string | null;
  body?: string | null;
  @ValidateIf((o) => 'tagList' in o) @NotNull('Model Article Tag List') tagList?: (string | null)[] | null;
}
export class UpdateArticleRequest {
  @ValidateNested() @Type(() => ArticleChanges) article!: ArticleChanges;
}

// One article (create, read, edit, favorite): the body is left out when there is none.
export class ArticleJson {
  @Expose() slug!: string | null;
  @Expose() title!: string | null;
  @Expose() description!: string | null;
  @Expose() body?: string;
  @Expose() @Type(() => ProfileJson) author!: ProfileJson;
  @Expose() favorited!: boolean;
  @Expose() favoritesCount!: number;
  @Expose() tagList!: string[];
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
}
// A list entry: no body, fields in another order.
export class ArticleSummaryJson {
  @Expose() slug!: string | null;
  @Expose() title!: string | null;
  @Expose() description!: string | null;
  @Expose() tagList!: string[];
  @Expose() createdAt!: string;
  @Expose() updatedAt!: string;
  @Expose() favorited!: boolean;
  @Expose() favoritesCount!: number;
  @Expose() @Type(() => ProfileJson) author!: ProfileJson;
}
