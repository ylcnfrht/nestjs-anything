#!/bin/sh
# Added for nestjs-anything (not upstream): start on $PORT with a fresh SQLite file each run, so every
# recording starts from the same empty state. Build first: mvn -Dmaven.test.skip=true package
dir=$(mktemp -d "${TMPDIR:-/tmp}/realworld-spring.XXXXXX")
cd "$(dirname "$0")"
exec java -jar target/spring-boot-realworld-example-app-0.0.1-SNAPSHOT.jar --server.port="${PORT:-8080}" --spring.datasource.url="jdbc:sqlite:$dir/app.db" "$@"
