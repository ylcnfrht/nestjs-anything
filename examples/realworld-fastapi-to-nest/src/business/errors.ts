// ported from: app/db/errors.py, app/resources/strings.py
// What can go wrong in a use case, without HTTP: the API layer turns each into the legacy status and message.
export type DomainErrorCode =
  | 'user-not-found'
  | 'article-not-found'
  | 'article-exists'
  | 'not-article-author'
  | 'incorrect-login'
  | 'username-taken'
  | 'email-taken'
  | 'cannot-follow-self'
  | 'cannot-unfollow-self'
  | 'already-following'
  | 'not-following'
  | 'already-favorited'
  | 'not-favorited'
  | 'comment-not-found'
  | 'invalid-credentials';

export class DomainError extends Error {
  constructor(readonly code: DomainErrorCode) {
    super(code);
  }
}
