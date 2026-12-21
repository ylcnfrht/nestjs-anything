#!/bin/sh
# The app's tables as one JSON document, for `record/gate --db-dump` (database $DUMP_DB in the PostgreSQL container).
# Only what both apps must agree on: password hashes (random salts) and timestamps are left out, rows sorted by key.
exec docker exec "${PG_CONTAINER:-na-rw-rust-pg}" psql -U postgres -d "$DUMP_DB" -Atc "SELECT json_build_object(
 'users', (SELECT coalesce(json_agg(json_build_object('id', id, 'username', username, 'email', email, 'bio', bio, 'image', image) ORDER BY id), '[]') FROM users),
 'follows', (SELECT coalesce(json_agg(f ORDER BY follower, followed), '[]') FROM follows f),
 'articles', (SELECT coalesce(json_agg(json_build_object('id', id, 'slug', slug, 'title', title, 'description', description, 'body', body, 'author', author, 'tag_list', tag_list, 'favorites_count', favorites_count) ORDER BY id), '[]') FROM articles),
 'favorites', (SELECT coalesce(json_agg(f ORDER BY \"user\", article), '[]') FROM favorites f),
 'comments', (SELECT coalesce(json_agg(json_build_object('id', id, 'body', body, 'article', article, 'author', author) ORDER BY id), '[]') FROM comments)
)"
