// ported from: src/models/user.rs, src/models/article.rs, src/models/comment.rs, src/config.rs (DATE_FORMAT)
// The JSON shapes of the answers (keys are sorted on the way out, see SortedJsonInterceptor).
import type { Article, Comment, User } from './entities';
import { authorJson } from '../common/known-bugs';

// DATE_FORMAT "%Y-%m-%dT%H:%M:%S%.3fZ": UTC with milliseconds
const date = (d: Date) => d.toISOString();

export const userAuthJson = (u: User, token: string) => ({ username: u.username, email: u.email, bio: u.bio, image: u.image, token });
export const profileJson = (u: User, following: boolean) => ({ username: u.username, bio: u.bio, image: u.image, following });
export const articleJson = (a: Article, author: User, favorited: boolean) => ({
  id: a.id,
  slug: a.slug,
  title: a.title,
  description: a.description,
  body: a.body,
  author: authorJson(author),
  tagList: a.tag_list,
  createdAt: date(a.created_at),
  updatedAt: date(a.updated_at),
  favoritesCount: a.favorites_count,
  favorited,
});
export const commentJson = (c: Comment, author: User) => ({ id: c.id, body: c.body, author: authorJson(author), createdAt: date(c.created_at), updatedAt: date(c.updated_at) });
