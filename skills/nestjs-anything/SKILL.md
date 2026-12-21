---
name: nestjs-anything
description: Migrate a backend in JS/TS, Java (Spring Boot), C# (ASP.NET Core), Go, Rust, Python, PHP (Laravel) or Ruby (Rails, Sinatra) to NestJS route by route with nestjs-anything, verifying each route against recorded traffic. Use when the user wants to port, migrate or rewrite a backend written in another framework or language in NestJS.
---

# Porting Express to NestJS with nestjs-anything

Loop, one route at a time:

0. Find the stack from the legacy repo: language/runtime (package.json → node, deno.json → deno, bun.lock → bun, pom.xml/build.gradle → java, *.csproj → dotnet, go.mod → go, Cargo.toml → rust, pyproject/requirements → python, composer.json → php, Gemfile → ruby) and the framework from its dependencies. For the NestJS app pick runtime and package manager (defaults node, npm). Pass `--source <s> --from <fw> --runtime <rt> --pm <pm>`; ask the user if unsure.
1. `nestjs-anything analyze <legacy dir> --source <s> --from <fw>` and pick the top unported route.
2. If there is no recording yet, ask the user to run `nestjs-anything record --target <url> --legacy <dir> --calibrate` and drive traffic (synthetic data only). Never invent, edit or read recordings from Nest code: the file is locked and gate fails.
2a. No traffic yet? `nestjs-anything inputs --from-docs <legacy dir>` and/or `inputs --from-tests "<test cmd>" --cwd <legacy dir>`, review the inputs file with the user, then `record --target <url> --inputs <file> --legacy <dir>`.
2b. Run `nestjs-anything traps --recording <file> --target <legacy url>` once: it adds trap inputs (Unicode, huge ids, repeated params) answered by the legacy app.
3. `nestjs-anything port "<METHOD> <path>" --legacy <dir> --nest <dir> --recording <file> --source <s> --from <fw> --runtime <rt> --pm <pm>` and follow the translation notes in the task and follow the task it writes.
4. Start the Nest app, then `nestjs-anything gate --recording <file> --target <nest url> --route "<METHOD> <path>"`, adding `--legacy-url <legacy url>` when the legacy app is running (held-out requests). Differences are grouped and labelled (`key-order`, `number-format`, `null-vs-missing`, `extra-header`, ...) with a hint each: fix the cause in the Nest code. Key order and headers count; do not use `--normalize` unless the user says clients do not care.
5. On failure fix the Nest code, not the recording. Failures labelled `error-body` mean the error format differs: run `nestjs-anything filter --recording <file> --nest <dir>` once and register the filter. Never hard-code recorded values or call the legacy app; gate scans for both. Use `--ignore` only for truly volatile fields (timestamps, generated ids) and tell the user which ones.
6. On pass rerun with `--mark`, then move to the next route. Before cutover, `nestjs-anything mutate --nest <dir> --recording <file> --start "<build and start cmd>"`: surviving mutants mean the recording needs more cases.
   Use `nestjs-anything confidence --recording <file> --nest <dir>` to see what is missing and the next step. Never run `waive`: it is the user's decision.
   If responses contain generated ids, gate with `--capture id` (or `auto`); if the user gives a database dump command, add `--db-dump`.
   socket.io apps are routes like `WS /socket.io/` (cases of type socketio); port them to a Nest gateway on `@nestjs/platform-socket.io` with the same namespaces, events and ack answers.
   WebSocket endpoints are routes like `WS /chat` (port and gate them with that name); server-sent events are ordinary GET routes whose recorded cases hold events. Use Nest's `WsAdapter` (`@nestjs/platform-ws`) for plain WebSocket and `@Sse()` for event streams, and send exactly the messages the legacy app sends, in the same order.
   Before cutover: `nestjs-anything fuzz --recording <file> --target <nest url> --legacy-url <legacy url> --time 60` and fix what it finds (add `--keep` to record the findings). After the migration: `nestjs-anything export-tests --recording <file> --nest <dir>` so the behavior stays tested.
7. When the user corrects you, offer to save it with `nestjs-anything rules --add "..."` so every later task includes it.

Rules: never copy recorded values into code; keep status codes, content types and error bodies identical; one feature module per resource.

Tools: if the MCP server is connected (`nestjs-anything mcp`), prefer its tools (`analyze`, `port_task`, `traps`, `calibrate`, `gate`, `mutate`, `confidence`, `filter`, `selftest`) over shell commands. Run `selftest` once if the user doubts that the checks work. Redacted headers (Authorization, Cookie, API keys) are not in the recording: ask the user for test values and pass them with `--header` (or the `headers` argument). Read the verdict's first line: anything after `comparison loosened:` must be reported to the user.
