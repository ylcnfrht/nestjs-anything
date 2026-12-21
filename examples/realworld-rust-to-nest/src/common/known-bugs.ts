// ported from: src/lib.rs, src/models/article.rs, src/models/comment.rs, src/database/users.rs, src/database/articles.rs, src/database/comments.rs, src/database/profiles.rs, src/database/mod.rs, src/routes/articles.rs
// Legacy behaviors clients can see that are bugs, kept on purpose (the recording proves each), all in one place.
import type { User } from '../database/entities';

// rocket_cors: an Origin header that is not a URL answers 500, with the body of the 400 error page.
export const INVALID_ORIGIN = { status: 500, page: 400 };

// ArticleJson / CommentJson embed the whole User row as the author (hash skipped): id and email are public.
export const authorJson = (u: User) => ({ id: u.id, username: u.username, email: u.email, bio: u.bio, image: u.image });

// UpdateUserData maps `password` onto the hash column and then always sets it to None: a password change is
// silently dropped (and a body with only a password is an empty changeset, so 404).
export const IGNORED_USER_FIELDS = ['password'];

// users::update answers `.ok()`: an empty changeset, a username or email that is taken, or any other database error
// all come back as None, so 404 Resource was not found.

// articles::find builds `filter(author)` then `or_filter(tag)`: author OR tag, not AND. With favorited the whole
// thing is AND-ed: (author OR tag) AND favorited.
// NEST_VARIANT=wrong "fixes" it to author AND tag: the demo in scripts/try-realworld-rust.mjs.
export const tagJoinsAuthorWith = () => (process.env.NEST_VARIANT === 'wrong' ? 'AND' : 'OR');

// load_and_count takes the total from COUNT(*) OVER () of the first row: a page past the end says articlesCount 0.
export const windowTotal = (rows: { total: string }[]) => (rows.length ? Number(rows[0].total) : 0);

// get_articles_feed answers articlesCount = the length of this page, not the number of feed articles.
export const feedCount = (page: unknown[]) => page.length;

// put_articles has "// TODO: check auth": any signed-in user can edit any article, and an unknown slug panics
// (expect "Error loading article") into a 500. ArticlesService.update has no check.

// favorite: the count goes up and the favorites row is inserted in one transaction; favoriting twice fails the insert,
// rolls the count back and answers 404. unfavorite decrements the count even when there was no favorite, so it goes
// below the real number (and below 0).

// comments::delete checks `select exists(...)` for "article by this author", which never fails with NotFound, so the
// check never stops anything: any signed-in user deletes any comment by id, whatever the slug in the path.

// articles::delete filters by slug AND author: someone else's (or an unknown) slug deletes nothing and still answers
// 200 with an empty body.

// Panics (`expect`) answer 500 Internal Server Error: following yourself (CHECK constraint), following twice
// (primary key), following or unfollowing an unknown user, an article title whose slug exists, a comment on an unknown
// article, a negative limit or offset (PostgreSQL refuses it), and writing as a user id that no longer exists.
// The database error, or a Panic for a row that is not there, is thrown and ApiErrorFilter answers 500.
export class Panic extends Error {}
