// ported from: app/models/schemas/users.py, app/models/schemas/profiles.py, app/models/schemas/articles.py, app/models/schemas/comments.py, app/models/schemas/tags.py, app/models/domain/rwmodel.py, app/models/domain/profiles.py, app/models/common.py
// behavior of: profiles, articles, comments, tags}.py (response models, camelCase aliases)
// Response bodies with the legacy field order.
import type { Article, Comment, Profile, User } from '../business/models';

export const userBody = (u: User, token: string) => ({ user: { username: u.username, email: u.email, bio: u.bio, image: u.image, token } });
export const profileJson = (p: Profile) => ({ username: p.username, bio: p.bio, image: p.image, following: p.following });
export const articleJson = (a: Article) => ({
  createdAt: a.createdAt,
  updatedAt: a.updatedAt,
  id: a.id,
  slug: a.slug,
  title: a.title,
  description: a.description,
  body: a.body,
  tagList: a.tags,
  author: profileJson(a.author),
  favorited: a.favorited,
  favoritesCount: a.favoritesCount,
});
export const commentJson = (c: Comment) => ({ createdAt: c.createdAt, updatedAt: c.updatedAt, id: c.id, body: c.body, author: profileJson(c.author) });
