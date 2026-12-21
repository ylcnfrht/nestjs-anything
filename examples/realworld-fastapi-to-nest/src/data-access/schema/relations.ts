// ported from: app/db/migrations/versions/fdf8821871d7_main_tables.py
import { relations } from "drizzle-orm/relations";
import { users, articles, commentaries, followersToFollowings, articlesToTags, tags, favorites } from "./schema";

export const articlesRelations = relations(articles, ({one, many}) => ({
	user: one(users, {
		fields: [articles.authorId],
		references: [users.id]
	}),
	commentaries: many(commentaries),
	articlesToTags: many(articlesToTags),
	favorites: many(favorites),
}));

export const usersRelations = relations(users, ({many}) => ({
	articles: many(articles),
	commentaries: many(commentaries),
	followersToFollowings_followerId: many(followersToFollowings, {
		relationName: "followersToFollowings_followerId_users_id"
	}),
	followersToFollowings_followingId: many(followersToFollowings, {
		relationName: "followersToFollowings_followingId_users_id"
	}),
	favorites: many(favorites),
}));

export const commentariesRelations = relations(commentaries, ({one}) => ({
	user: one(users, {
		fields: [commentaries.authorId],
		references: [users.id]
	}),
	article: one(articles, {
		fields: [commentaries.articleId],
		references: [articles.id]
	}),
}));

export const followersToFollowingsRelations = relations(followersToFollowings, ({one}) => ({
	user_followerId: one(users, {
		fields: [followersToFollowings.followerId],
		references: [users.id],
		relationName: "followersToFollowings_followerId_users_id"
	}),
	user_followingId: one(users, {
		fields: [followersToFollowings.followingId],
		references: [users.id],
		relationName: "followersToFollowings_followingId_users_id"
	}),
}));

export const articlesToTagsRelations = relations(articlesToTags, ({one}) => ({
	article: one(articles, {
		fields: [articlesToTags.articleId],
		references: [articles.id]
	}),
	tag: one(tags, {
		fields: [articlesToTags.tag],
		references: [tags.tag]
	}),
}));

export const tagsRelations = relations(tags, ({many}) => ({
	articlesToTags: many(articlesToTags),
}));

export const favoritesRelations = relations(favorites, ({one}) => ({
	user: one(users, {
		fields: [favorites.userId],
		references: [users.id]
	}),
	article: one(articles, {
		fields: [favorites.articleId],
		references: [articles.id]
	}),
}));