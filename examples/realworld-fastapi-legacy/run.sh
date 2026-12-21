#!/bin/sh
# Added for nestjs-anything (not upstream): start the app on $PORT against a fresh PostgreSQL database each run,
# migrated with the app's own alembic migrations, so every recording starts from the same empty state.
# Setup once (Python 3.9 venv from poetry.lock's main packages, see requirements.lock.txt):
#   uv venv --python 3.9 .venv && uv pip install --python .venv/bin/python -r requirements.lock.txt
# PostgreSQL runs in Docker (container $PG_CONTAINER, published on 127.0.0.1:$PG_PORT):
#   docker run -d --name na-rw-fastapi-pg -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55432:5432 postgres:16-alpine
# $DB_NAME picks the database (default: a new random one); it is created here and must not exist yet.
# Nothing in app/ is changed. SECRET_KEY is a local test key; APP_ENV stays prod (debug off), as upstream's default.
set -e
cd "$(dirname "$0")"
PG_CONTAINER=${PG_CONTAINER:-na-rw-fastapi-pg}
PG_PORT=${PG_PORT:-55432}
DB_NAME=${DB_NAME:-rw_$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')}
docker exec "$PG_CONTAINER" createdb -U postgres "$DB_NAME"
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$PG_PORT/$DB_NAME"
export SECRET_KEY=${SECRET_KEY:-local-test-secret-not-for-production}
.venv/bin/alembic upgrade head >/dev/null 2>&1
exec .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "${PORT:-8000}" --no-access-log --log-level warning
