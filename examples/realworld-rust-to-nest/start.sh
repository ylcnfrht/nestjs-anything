#!/bin/sh
# Start the port on $PORT against a fresh copy of the legacy app's migrated empty database (template rw_template,
# made by the legacy Diesel migrations; see ../realworld-rust-legacy/run.sh), so every run starts empty.
# $DB_NAME picks the database (default: a new random one).
set -e
cd "$(dirname "$0")"
PG_CONTAINER=${PG_CONTAINER:-na-rw-rust-pg}
PG_PORT=${PG_PORT:-55433}
DB_NAME=${DB_NAME:-nest_$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')}
docker exec "$PG_CONTAINER" createdb -U postgres -T rw_template "$DB_NAME"
export DATABASE_URL="postgres://postgres:postgres@127.0.0.1:$PG_PORT/$DB_NAME"
export SECRET_KEY=${SECRET_KEY:-bG9jYWwtdGVzdC1zZWNyZXQtbm90LWZvci1wcm9kdWN0aW9uLTAx}
exec node dist/main.js
