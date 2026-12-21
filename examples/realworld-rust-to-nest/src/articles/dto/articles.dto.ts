// ported from: src/routes/articles.rs (NewArticle, UpdateArticle, NewComment), src/database/articles.rs (UpdateArticleData)
// Body DTOs: `static serde` is the shape serde reads (JsonBodyPipe), the decorators are the validator rules.
import { Type } from 'class-transformer';
import { IsDefined, MinLength, ValidateNested } from 'class-validator';
import type { StructSpec } from '../../compat/serde-json';
import { BLANK } from '../../common/body/validation';

export class NewArticleData {
  @IsDefined({ message: BLANK }) @MinLength(1, { message: 'length' }) title?: string;
  @IsDefined({ message: BLANK }) @MinLength(1, { message: 'length' }) description?: string;
  @IsDefined({ message: BLANK }) @MinLength(1, { message: 'length' }) body?: string;
  tagList!: string[]; // Vec<String>: required by serde, not validated
}
export class NewArticleBody {
  static serde: StructSpec = {
    fields: [['article', 'struct', { fields: [['title', 'option<string>'], ['description', 'option<string>'], ['body', 'option<string>'], ['tagList', 'vec<string>']] }]],
  };
  @ValidateNested() @Type(() => NewArticleData) article!: NewArticleData;
}

// UpdateArticleData: no validation; `slug` is #[serde(skip)] (a slug in the body is an unknown key) and tagList is
// required
export class UpdateArticleData {
  title?: string;
  description?: string;
  body?: string;
  tagList!: string[];
}
export class UpdateArticleBody {
  static serde: StructSpec = {
    fields: [['article', 'struct', { fields: [['title', 'option<string>'], ['description', 'option<string>'], ['body', 'option<string>'], ['tagList', 'vec<string>']] }]],
  };
  @Type(() => UpdateArticleData) article!: UpdateArticleData;
}

export class NewCommentData {
  @IsDefined({ message: BLANK }) @MinLength(1, { message: 'length' }) body?: string;
}
export class NewCommentBody {
  static serde: StructSpec = { fields: [['comment', 'struct', { fields: [['body', 'option<string>']] }]] };
  @ValidateNested() @Type(() => NewCommentData) comment!: NewCommentData;
}
