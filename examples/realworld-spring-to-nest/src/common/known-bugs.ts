import { javaError } from '../graphql/legacy-errors';

// Bugs of the legacy app that clients can see, kept on purpose: each one is a recorded case the gate checks, and
// fixing it would change an answer. All in one place, so they are easy to find and to drop after the cutover.
// Each throws a plain Error, which the filter answers with Spring Boot's 500 page.
// (Quirks that are data, not errors, live with their data: see UsersRepository.update (passwords stored as typed),
// ArticlesRepository.update (updated_at not written), ArticlesService.detail (anonymous favoritesCount 0). The GraphQL
// ones live in src/graphql: Comment.article always fails (comment.resolver.ts), a comment page drops one row and keeps
// the rest (cursor.ts), numbers pass for String variables (legacy-errors.ts).)
const NEAR_GROUP = '[SQLITE_ERROR] SQL error or missing database (near "group": syntax error)';
const EMPTY_IN_REPORT = [
  '',
  `### Error querying database.  Cause: org.sqlite.SQLiteException: ${NEAR_GROUP}`,
  '### The error may exist in class path resource [mapper/ArticleFavoritesReadService.xml]',
  '### The error may involve io.spring.infrastructure.mybatis.readservice.ArticleFavoritesReadService.articlesFavoriteCount',
  '### The error occurred while executing a query',
  '### SQL: select A.id, count(AF.user_id) as favoriteCount from articles A         left join article_favorites AF on A.id = AF.article_id         where id in                   group by A.id',
  `### Cause: org.sqlite.SQLiteException: ${NEAR_GROUP}`,
  `; uncategorized SQLException; SQL state [null]; error code [1]; ${NEAR_GROUP}; nested exception is org.sqlite.SQLiteException: ${NEAR_GROUP}`,
].join('\n');

export const KnownBugs = {
  // DuplicatedArticleValidator slugs the title before @NotBlank can reject it: a missing title is a
  // NullPointerException inside validation, so POST /articles without "title" is a 500, not a 422.
  titleForSlug(title: string | null | undefined): string {
    if (title == null) throw new Error('quirk: null title in the duplicate-title check');
    return title;
  },
  // Article creation copies tagList into a HashSet: without "tagList" that is a NullPointerException (500).
  tagList<T>(tagList: T[] | null | undefined): T[] {
    if (tagList == null) throw new Error('quirk: null tagList');
    return tagList;
  },
  // "/articles/feed/" (trailing slash) is not covered by the security rule for "/articles/feed" but still reaches
  // the feed handler, which then has no user (500).
  feedUser<T>(user: T | undefined): T {
    if (!user) throw new Error('quirk: feed without a user');
    return user;
  },
  // The feed fills counts with an IN list even when the page is empty; MyBatis then writes "IN" with nothing after
  // it and SQLite rejects the query (500). Happens when the followed users have no articles on that page.
  feedPage<T>(page: T[]): T[] {
    if (!page.length) throw new Error('quirk: empty feed page');
    return page;
  },
  // The same over GraphQL (feed and Profile.feed), where the legacy answer is the exception's text: MyBatis's report
  // of the favorites query (mapper/ArticleFavoritesReadService.xml) with an empty "IN".
  graphqlFeedPage<T>(page: T[]): T[] {
    if (!page.length) throw javaError('org.springframework.jdbc.UncategorizedSQLException', EMPTY_IN_REPORT);
    return page;
  },
};
