import { Injectable } from '@nestjs/common';
import { Expose, Transform, Type } from 'class-transformer';
import { registerDecorator, ValidationOptions, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { AsString, AsStringList, NotBlank } from '../common/validation';
import { isoMillis, toSlug } from '../common/text';
import { KnownBugs } from '../common/known-bugs';
import { ArticlesRepository } from './articles.repository';

// @DuplicatedArticleConstraint: no article has this title's slug yet.
@ValidatorConstraint({ name: 'DuplicatedArticle', async: true })
@Injectable()
export class TitleFreeConstraint implements ValidatorConstraintInterface {
  constructor(private readonly articles: ArticlesRepository) {}
  async validate(title: string | null) {
    return !(await this.articles.bySlug(toSlug(KnownBugs.titleForSlug(title))));
  }
}
const TitleFree = (options?: ValidationOptions) => (target: object, propertyName: string) =>
  registerDecorator({ target: target.constructor, propertyName, options: { message: 'article name exists', ...options }, validator: TitleFreeConstraint });

export class NewArticleDto {
  @AsString() @NotBlank() @TitleFree() title!: string;
  @AsString() @NotBlank() description!: string;
  @AsString() @NotBlank() body!: string;
  @AsStringList() tagList!: string[] | null;
}

// No checks: empty or absent fields leave the article as it is.
export class UpdateArticleDto {
  @AsString() title: string | null = '';
  @AsString() body: string | null = '';
  @AsString() description: string | null = '';
}

const iso = () => Transform(({ value }) => isoMillis(value), { toClassOnly: true });

export class ProfileJson {
  @Expose() username!: string;
  @Expose() bio!: string | null;
  @Expose() image!: string | null;
  @Expose() following!: boolean;
}

// The legacy JSON for an article, key for key; it also leaks its paging cursor (the update time).
export class ArticleJson {
  @Expose() id!: string;
  @Expose() slug!: string;
  @Expose() title!: string;
  @Expose() description!: string;
  @Expose() body!: string;
  @Expose() favorited!: boolean;
  @Expose() favoritesCount!: number;
  @Expose() @iso() createdAt!: string;
  @Expose() @iso() updatedAt!: string;
  @Expose() tagList!: string[];
  @Expose() @Transform(({ obj }) => ({ data: isoMillis(obj.updatedAt) }), { toClassOnly: true }) cursor!: { data: string };
  @Expose() @Type(() => ProfileJson) author!: ProfileJson;
}
