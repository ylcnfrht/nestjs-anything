// ported from: src/main/java/io/spring/graphql/ArticleDatafetcher.java, src/main/java/io/spring/graphql/CommentDatafetcher.java, src/main/java/io/spring/graphql/ProfileDatafetcher.java
// The GraphQL objects the resolvers return. Like DGS's local context, each keeps what its field resolvers need
// (the article's data, the comment row, the user) under CTX; GraphQL never sends it.
import type { Request } from 'express';
import type { ArticleView } from '../articles/articles.repository';
import { User, UsersRepository } from '../users/users.repository';
import { isoMillis } from '../common/text';
import { Legacy } from './legacy-errors';

export const CTX = '__ctx';
export interface GqlContext {
  req: Request;
  user?: User;
}

// ArticleDatafetcher.buildArticleResult
export const articleResult = (v: ArticleView) => ({
  body: v.body,
  createdAt: isoMillis(v.createdAt),
  description: v.description,
  favorited: v.favorited,
  favoritesCount: v.favoritesCount,
  slug: v.slug,
  tagList: v.tagList,
  title: v.title,
  updatedAt: isoMillis(v.updatedAt),
  [CTX]: v,
});

export interface CommentData {
  id: string;
  body: string | null;
  user_id: string | null;
  article_id: string | null;
  created_at: Date;
}
// CommentDatafetcher.buildCommentResult: updatedAt is the creation time too. `context` says what DGS's local
// context holds for this comment's field resolvers: always a map here, which is why Comment.article fails.
export const commentResult = (c: CommentData, context: 'payload' | 'connection') => ({
  id: c.id,
  body: c.body,
  updatedAt: isoMillis(c.created_at.getTime()),
  createdAt: isoMillis(c.created_at.getTime()),
  [CTX]: { comment: c, context },
});

// ProfileDatafetcher.queryProfile: the profile as the caller sees it (following), or not found.
export async function profileOf(users: UsersRepository, username: string, me?: User) {
  const u = await users.byUsername(username);
  if (!u) throw Legacy.notFound();
  return { username: u.username, bio: u.bio, image: u.image, following: !!me && (await users.isFollowing(me.id, u.id)) };
}
