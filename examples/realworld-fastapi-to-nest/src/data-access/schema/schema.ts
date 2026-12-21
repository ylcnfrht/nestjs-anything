// ported from: app/db/migrations/versions/fdf8821871d7_main_tables.py, app/db/migrations/env.py, app/db/queries/tables.py
import { pgTable, uniqueIndex, serial, text, timestamp, foreignKey, integer, primaryKey } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"



export const users = pgTable("users", {
	id: serial().primaryKey().notNull(),
	username: text().notNull(),
	email: text().notNull(),
	salt: text().notNull(),
	hashedPassword: text("hashed_password"),
	bio: text().default('').notNull(), // drizzle-kit pull printed server_default "" as default(') - fixed by hand
	image: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("ix_users_email").using("btree", table.email.asc().nullsLast().op("text_ops")),
	uniqueIndex("ix_users_username").using("btree", table.username.asc().nullsLast().op("text_ops")),
]);

export const articles = pgTable("articles", {
	id: serial().primaryKey().notNull(),
	slug: text().notNull(),
	title: text().notNull(),
	description: text().notNull(),
	body: text().notNull(),
	authorId: integer("author_id"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("ix_articles_slug").using("btree", table.slug.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.authorId],
			foreignColumns: [users.id],
			name: "articles_author_id_fkey"
		}).onDelete("set null"),
]);

export const tags = pgTable("tags", {
	tag: text().primaryKey().notNull(),
});

export const commentaries = pgTable("commentaries", {
	id: serial().primaryKey().notNull(),
	body: text().notNull(),
	authorId: integer("author_id").notNull(),
	articleId: integer("article_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.authorId],
			foreignColumns: [users.id],
			name: "commentaries_author_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.articleId],
			foreignColumns: [articles.id],
			name: "commentaries_article_id_fkey"
		}).onDelete("cascade"),
]);

export const followersToFollowings = pgTable("followers_to_followings", {
	followerId: integer("follower_id").notNull(),
	followingId: integer("following_id").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.followerId],
			foreignColumns: [users.id],
			name: "followers_to_followings_follower_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.followingId],
			foreignColumns: [users.id],
			name: "followers_to_followings_following_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.followerId, table.followingId], name: "pk_followers_to_followings"}),
]);

export const articlesToTags = pgTable("articles_to_tags", {
	articleId: integer("article_id").notNull(),
	tag: text().notNull(),
}, (table) => [
	foreignKey({
			columns: [table.articleId],
			foreignColumns: [articles.id],
			name: "articles_to_tags_article_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.tag],
			foreignColumns: [tags.tag],
			name: "articles_to_tags_tag_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.articleId, table.tag], name: "pk_articles_to_tags"}),
]);

export const favorites = pgTable("favorites", {
	userId: integer("user_id").notNull(),
	articleId: integer("article_id").notNull(),
}, (table) => [
	foreignKey({
			columns: [table.userId],
			foreignColumns: [users.id],
			name: "favorites_user_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.articleId],
			foreignColumns: [articles.id],
			name: "favorites_article_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.userId, table.articleId], name: "pk_favorites"}),
]);
