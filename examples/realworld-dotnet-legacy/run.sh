#!/bin/sh
# Added for nestjs-anything (not upstream): start on $PORT with a fresh SQLite file each run, so every
# recording starts from the same empty state.
# Build first (SDK 10.0.202 is installed, global.json was changed from 10.0.403 to 10.0.202; NuGet audit is off
# because a transitive Microsoft.Bcl.Cryptography 10.0.2 advisory fails the restore with warnings-as-errors):
#   dotnet build src/Conduit/Conduit.csproj -c Release -p:NuGetAudit=false -o out
# The signing key is a local test key (Jwt:SigningKey is required and must look random); nothing else is configured.
dir=$(mktemp -d "${TMPDIR:-/tmp}/realworld-dotnet.XXXXXX")
cd "$(dirname "$0")"
export ASPNETCORE_URLS="http://127.0.0.1:${PORT:-5050}"
export ConnectionStrings__Conduit="Data Source=$dir/app.db"
export Jwt__SigningKey="${Jwt__SigningKey:-wr5BvLilnXCatSakc2q+EQ74A2BA1pBjbdHcofa8RKY=}"
export Logging__LogLevel__Default=Warning
exec dotnet out/Conduit.dll "$@"
