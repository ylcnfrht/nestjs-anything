// ported from: app/db/repositories/users.py, app/db/repositories/articles.py, app/api/routes/articles/articles_common.py, app/api/routes/articles/articles_resource.py, app/api/dependencies/comments.py, app/services/security.py
//   app/api/dependencies/comments.py, passlib/handlers/bcrypt.py
// Legacy behaviors clients can see that are bugs, kept on purpose (the recording proves each), all in one place.

// update_user / update_article assign `new or old`: an empty string (or null) never clears a field, it keeps the old
// value - a bio can never be emptied again.
// NEST_VARIANT=wrong "fixes" it (an empty string is stored): the demo in scripts/try-realworld-fastapi.mjs.
export const newOrOld = <T>(value: string | null | undefined, old: T): string | T => (process.env.NEST_VARIANT === 'wrong' ? (value ?? old) : value || old);

// list_articles / get_articles_for_user_feed answer articlesCount = len(articles): the length of this page, not the
// number of matching articles.
export const articlesCount = (page: unknown[]) => page.length;

// passlib's bcrypt refuses a NUL character in the password with an exception nobody catches: register, login and a
// password change answer 500 Internal Server Error.
export function refuseNulPassword(secret: string) {
  if (secret.includes('\x00')) throw new Error('bcrypt does not allow NUL bytes in the password');
}

// DELETE /articles/{slug}/comments/{comment_id}: the comment dependency is declared twice (by the permission check
// and by the endpoint); after a failed comment_id it is solved again, so every comment_id error is reported twice.
export const repeatedCommentIdErrors = <T>(errors: T[]) => [...errors, ...errors];

// Writes that break a unique index are not checked first: PUT /articles/{slug} with the title of another article
// tries to store a slug that exists and answers 500 (same for limits past bigint and comment ids past integer:
// PostgreSQL refuses the value). These need no code here: the database error is answered as a 500 by ApiErrorFilter.
