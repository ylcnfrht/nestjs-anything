#!/bin/sh
# The app's tables as one JSON document, for `record/gate --db-dump` (database $DUMP_DB in the PostgreSQL container).
# Only what both apps must agree on: random salts/hashes and timestamps are left out, rows sorted by key.
exec docker exec "${PG_CONTAINER:-na-rw-fastapi-pg}" psql -U postgres -d "$DUMP_DB" -Atc "SELECT json_build_object(
 'users', (SELECT coalesce(json_agg(json_build_object('id', id, 'username', username, 'email', email, 'bio', bio, 'image', image) ORDER BY id), '[]') FROM users),
 'followers_to_followings', (SELECT coalesce(json_agg(f ORDER BY follower_id, following_id), '[]') FROM followers_to_followings f),
 'articles', (SELECT coalesce(json_agg(json_build_object('id', id, 'slug', slug, 'title', title, 'description', description, 'body', body, 'author_id', author_id) ORDER BY id), '[]') FROM articles),
 'tags', (SELECT coalesce(json_agg(tag ORDER BY tag COLLATE \"C\"), '[]') FROM tags),
 'articles_to_tags', (SELECT coalesce(json_agg(t ORDER BY article_id, tag COLLATE \"C\"), '[]') FROM articles_to_tags t),
 'favorites', (SELECT coalesce(json_agg(f ORDER BY user_id, article_id), '[]') FROM favorites f),
 'commentaries', (SELECT coalesce(json_agg(json_build_object('id', id, 'body', body, 'author_id', author_id, 'article_id', article_id) ORDER BY id), '[]') FROM commentaries)
)"
