// ported from: app/resources/strings.py, app/db/errors.py
import type { DomainErrorCode } from '../../business/errors';

export const AUTHENTICATION_REQUIRED = 'authentication required';
export const WRONG_TOKEN_PREFIX = 'unsupported authorization type';
export const NOT_ARTICLE_AUTHOR = 'you are not an author of this article';

export const DOMAIN_ERRORS: Record<DomainErrorCode, [number, string]> = {
  'user-not-found': [404, 'user does not exist'],
  'article-not-found': [404, 'article does not exist'],
  'article-exists': [400, 'article already exists'],
  'not-article-author': [403, NOT_ARTICLE_AUTHOR],
  'incorrect-login': [400, 'incorrect email or password'],
  'username-taken': [400, 'user with this username already exists'],
  'email-taken': [400, 'user with this email already exists'],
  'cannot-follow-self': [400, 'user can not follow him self'],
  'cannot-unfollow-self': [400, 'user can not unsubscribe from him self'],
  'not-following': [400, "you don't follow this user"],
  'already-following': [400, 'you follow this user already'],
  'already-favorited': [400, 'you are already marked this articles as favorite'],
  'not-favorited': [400, 'article is not favorited'],
  'comment-not-found': [404, 'comment does not exist'],
  'invalid-credentials': [403, 'could not validate credentials'],
};
