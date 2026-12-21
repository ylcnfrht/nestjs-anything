#!/bin/sh
# Start the port on $PORT against a fresh copy of the legacy app's migrated empty database (template rw_template,
# made by the legacy alembic migrations; see ../realworld-fastapi-legacy/run.sh), so every run starts empty.
# $DB_NAME picks the database (default: a new random one).
set -e
cd "$(dirname "$0")"
PG_CONTAINER=${PG_CONTAINER:-na-rw-fastapi-pg}
PG_PORT=${PG_PORT:-55432}
DB_NAME=${DB_NAME:-nest_$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')}
docker exec "$PG_CONTAINER" createdb -U postgres -T rw_template "$DB_NAME"
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$PG_PORT/$DB_NAME"
export SECRET_KEY=${SECRET_KEY:-local-test-secret-not-for-production}
exec node dist/main.js
