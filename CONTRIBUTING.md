# Contributing

Thanks for helping. nestjs-anything has **no runtime dependencies** and needs only Node 20+; please keep it that way.

## Run the tests

```sh
npm test                       # node --test test/*.test.mjs, takes under a second
node src/cli.mjs --help        # smoke test the CLI
```

## Run the example apps for real

`scripts/try-examples.mjs` starts each app in `examples/`, records traffic through the proxy, locks and calibrates the recording, gates the app against itself and checks that `analyze` routes every request.

```sh
node scripts/try-examples.mjs express fastify koa node-native   # Node + npm only
node scripts/try-examples.mjs go-gin                            # needs the Go toolchain
node scripts/try-examples.mjs --skip-setup                      # all examples, skip install/build steps
```

Arguments filter example directories by substring. Each example needs its own toolchain (JDK, .NET SDK, Go, Rust, Python, Ruby, Docker for Laravel). The script uses `sh` and process groups, so run it on macOS or Linux. A failing example's log is in your temp directory (`try-<name>.log`).

## Add a framework

1. **Register it** in `src/stack.mjs`: add the framework to its source's `frameworks` list (a new language also needs a `SOURCES` entry, file extensions, a label, code fence and `TRANSLATION_NOTES`).
2. **Find routes**:
   - JS/TS frameworks: `src/analyze.mjs` (route calls, mount prefixes).
   - Other languages: `src/langs.mjs`, add a function that returns `{ method, path, file, start, end }` per route and wire it in `ANALYZERS`. If handlers live in another function, add a `DEF` pattern so their source is pulled into the port task.
   - Paths must come out in Express syntax; extend `normalizePath` in `src/text.mjs` for new parameter syntaxes.
3. **Add an example** in `examples/<lang>-<framework>/`: a small runnable app with a prefix/group, a path parameter, a 404 and a POST, plus a `try.json`:

   ```json
   { "framework": "gin", "setup": ["go build -o demo-bin ."], "start": "./demo-bin", "timeout": 30,
     "requests": [["GET", "/health"], ["GET", "/api/users/1"], ["POST", "/api/users", { "name": "Grace" }], ["GET", "/nope", null, "unrouted"]] }
   ```

   `${PORT}` in `start` and `env` is replaced with a free port; the app must also honor the `PORT` environment variable. Build outputs and lockfiles belong in `.gitignore`.
4. **Test it** in `test/langs.test.mjs`: add an `EXPECTED` entry (`'<dir> <framework>': [routes]`) and, where handlers are resolved, an assertion on the extracted source.
5. Run `npm test` and `node scripts/try-examples.mjs <dir>`, then update the framework tables in `README.md`.

## Pull requests

- Keep changes small and focused; one framework per PR.
- Add a line under `Unreleased` in `CHANGELOG.md`.
- Never commit real recordings: they can contain tokens, cookies and personal data. Use synthetic data.
