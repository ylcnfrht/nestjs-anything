// ported from: app/models/schemas/articles.py, app/models/schemas/comments.py, app/models/schemas/rwschema.py, app/api/dependencies/articles.py, app/api/dependencies/comments.py, app/api/routes/articles/articles_common.py
// behavior of: ArticleInUpdate, ArticlesFilters)
//   app/api/dependencies/articles.py (get_articles_filters), app/api/routes/articles/articles_common.py (feed query),
//   app/api/dependencies/comments.py (comment_id path parameter)
import { EmbeddedModel, From, IntegerField, OptionalQueryText, TextField, TextListField } from '../validation/fields';

export class NewArticle {
  @TextField() title!: string;
  @TextField() description!: string;
  @TextField() body!: string;
  @TextListField({ name: 'tags' }) tagList: string[] = [];
}

export class ArticleChanges {
  @TextField({ optional: true }) title?: string | null;
  @TextField({ optional: true }) description?: string | null;
  @TextField({ optional: true }) body?: string | null;
}

export class NewComment {
  @TextField() body!: string;
}

@From('body')
export class NewArticleRequest {
  @EmbeddedModel(NewArticle, { ormMode: true }) article!: NewArticle;
}

@From('body')
export class ArticleChangesRequest {
  @EmbeddedModel(ArticleChanges, { ormMode: true }) article!: ArticleChanges;
}

@From('body')
export class NewCommentRequest {
  @EmbeddedModel(NewComment, { ormMode: true }) comment!: NewComment;
}

@From('query')
export class ArticlesQuery {
  @OptionalQueryText() tag?: string;
  @OptionalQueryText() author?: string;
  @OptionalQueryText() favorited?: string;
  @IntegerField({ ge: 1 }) limit: bigint = 20n;
  @IntegerField({ ge: 0 }) offset: bigint = 0n;
}

@From('query')
export class FeedQuery {
  @IntegerField({ ge: 1 }) limit: bigint = 20n;
  @IntegerField({ ge: 0 }) offset: bigint = 0n;
}

@From('path')
export class CommentPath {
  @IntegerField({ ge: 1 }) comment_id!: bigint;
}
