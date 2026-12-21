#!/bin/sh
# Builds a real Laravel app in ../.laravel-skeleton (git-ignored) and copies this example's routes and controllers into it.
set -e
SK="$(cd .. && pwd)/.laravel-skeleton"
if [ ! -f "$SK/artisan" ]; then
  docker run --rm -v "$(cd .. && pwd)":/work -w /work composer:2 create-project --quiet --no-interaction laravel/laravel .laravel-skeleton
fi
cp routes/api.php "$SK/routes/api.php"
cp app/Http/Controllers/*.php "$SK/app/Http/Controllers/"
grep -q "routes/api.php" "$SK/bootstrap/app.php" || sed -i.bak "s#web: __DIR__.'/../routes/web.php',#web: __DIR__.'/../routes/web.php',\n        api: __DIR__.'/../routes/api.php',#" "$SK/bootstrap/app.php"
docker run --rm -v "$SK":/app -w /app php:8.4-cli sh -c "touch database/database.sqlite && php artisan migrate --force -q && php artisan tinker --execute=\"App\\Models\\User::query()->delete(); App\\Models\\User::forceCreate(['id' => 1, 'name' => 'Ada', 'email' => 'ada@example.com', 'password' => 'x']);\""
