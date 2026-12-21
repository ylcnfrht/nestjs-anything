#!/bin/sh
# Added for nestjs-anything (not upstream): start the app on $PORT against a fresh PostgreSQL database each run,
# migrated with the app's own Diesel migrations (migrations/*/up.sql applied in order with psql, as
# `diesel migration run` would), so every recording starts from the same empty state.
# Build once (rust-toolchain asks for nightly: lib.rs uses #![feature(decl_macro)]; Cargo.lock is upstream's;
# libpq comes from Homebrew's postgresql@16). --no-default-features turns off upstream's random 6-character slug
# suffix (README "Features"), so slugs are deterministic and the gate can check them byte for byte:
#   PQ_LIB_DIR=/opt/homebrew/opt/postgresql@16/lib cargo build --release --locked --no-default-features
# PostgreSQL runs in Docker (container $PG_CONTAINER, published on 127.0.0.1:$PG_PORT):
#   docker run -d --name na-rw-rust-pg -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:55433:5432 postgres:16-alpine
# $DB_NAME picks the database (default: a new random one); it is created here and must not exist yet.
# Nothing in src/ is changed. SECRET_KEY is a local base64 test key (the app base64-decodes it for HS256).
set -e
cd "$(dirname "$0")"
PG_CONTAINER=${PG_CONTAINER:-na-rw-rust-pg}
PG_PORT=${PG_PORT:-55433}
DB_NAME=${DB_NAME:-rw_$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')}
docker exec "$PG_CONTAINER" createdb -U postgres "$DB_NAME"
for m in migrations/*/up.sql; do
  docker exec -i "$PG_CONTAINER" psql -q -U postgres -d "$DB_NAME" -v ON_ERROR_STOP=1 < "$m" >/dev/null
done
export DATABASE_URL="postgres://postgres:postgres@127.0.0.1:$PG_PORT/$DB_NAME"
export SECRET_KEY=${SECRET_KEY:-bG9jYWwtdGVzdC1zZWNyZXQtbm90LWZvci1wcm9kdWN0aW9uLTAx}
export ROCKET_CLI_COLORS=false ROCKET_LOG_LEVEL=critical
# Diesel keeps every query as a prepared statement per pooled connection; after enough runs PostgreSQL switches a
# statement to a generic plan, and GET /api/articles (no ORDER BY) then lists the same rows in another order: the app
# answers differently for the same data depending on what each connection served before. libpq's PGOPTIONS keeps
# PostgreSQL on per-execution plans, the order the app shows from a fresh start. Set PGOPTIONS= to turn it off.
export PGOPTIONS="${PGOPTIONS--c plan_cache_mode=force_custom_plan}"
exec target/release/realworld
