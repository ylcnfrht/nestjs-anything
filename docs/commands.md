# Commands

The full command reference, a walkthrough of a whole migration and the dashboard screens.

## Where should I start?

| Your question | First step |
| --- | --- |
| Does the checking actually work? | `npx nestjs-anything selftest` |
| Which route should I move first? | `nestjs-anything analyze ./legacy` |
| I have no NestJS code yet. | `record` against the old app; the recording is your spec. |
| Both servers return 200. Is the body the same? | `gate` compares status, headers and the whole JSON body, key order and number format included. |
| I don't want to click through the app to record it. | `inputs --from-docs` / `--from-tests "npm test"`, then `record --inputs`. |
| Will the legacy behavior stay checked after the migration? | `export-tests` writes the recording as a Jest/Vitest test into the Nest project. |
| My recording only has the happy path. | `traps` adds Unicode, huge ids and odd query strings; `gate --legacy-url` adds fresh requests every run. |
| Would the recording even notice a wrong port? | `mutate` plants small mistakes in a copy of the port and counts how many the recording catches. |
| Our error format is different from Nest's. | `filter` generates a matching exception filter. |
| How much traffic still hits the old app? | `serve`, then stop it or read `/__nestjs-anything/stats`. |
| My API returns generated ids (uuids, auto-increment). | `gate --capture id` binds them by name and type, so create-then-read flows replay. |
| The JSON is right, but did the write hit the database correctly? | `record --db-dump "<cmd>"` and `gate --db-dump "<cmd>"` compare the state after every write. |
| Are we done? | `confidence` says blocked, incomplete, review or checked, and the one next step. |
| We have a WebSocket chat, a socket.io app or an SSE feed. | `record` saves the messages, packets and events; `gate` replays them against your Nest gateway or `@Sse()` route. |

## Command reference

| Command | What it does |
| --- | --- |
| `selftest` (or `demo`) | Plant wrong ports next to a tiny app; prove the gate refuses each one |
| `analyze [dir]` | Routes in porting order (`--recording` adds how often each was recorded, `--json`) |
| `record --target URL` | Proxy in front of the old app; save and lock the traffic (`--inputs`, `--legacy`, `--traps`, `--calibrate`, `--redact`, `--keep-secrets`) |
| `bench --recording f --target URL --legacy-url URL` | Time the recorded safe requests against both apps; mark the routes where NestJS is slower (`--time`, `--concurrency`, `--route`, `--json`) |
| `traps --recording f --target URL` | Add trap requests answered by the old app (`--max`, `--unsafe`, `--unknown-route`) |
| `calibrate --recording f --target URL` | Learn noisy fields and headers from two replays against the old app |
| `port "METHOD /path" --nest DIR` | Write the agent task for one route; `--agent claude\|codex\|"<cmd>"` runs it, `--target` + `--start` gate and retry (`--rounds`, `--model`) |
| `accept <id> --reason "..."` | A person's decision that a difference group is fine (`--fidelity pragmatic`); named in every verdict |
| `rules [--add "text"]` | Corrections every later port task includes |
| `gate --recording f --target URL` | Replay against NestJS + integrity checks (`--legacy-url`, `--held-out`, `--seed`, `--normalize`, `--capture`, `--db-dump`, `--db-reset`, `--route`, `--nest`, `--ignore`, `--header`, `--mark`, `--json`, `--junit`, `--html`) |
| `mutate --nest DIR --recording f --start "<cmd>"` | Plant small mistakes in a copy of the port; count how many the recording catches (`--limit`, `--route`) |
| `ui [--recording f]` | Live dashboard: routes, recording feed, gate (with a Run button), agent rounds, front door, confidence, stack, both file trees and an inventory (`--port`, `--no-open`, `--watch DIR`) |
| `inputs --from-docs DIR \| --from-tests "<cmd>"` | Write an inputs file from the docs or the legacy test suite (`--out`, `--max`, `--cwd`) |
| `fuzz --recording f --target URL --legacy-url URL` | Fresh variants to both apps for `--time` seconds; `--keep` records findings |
| `export-tests --recording f --nest DIR` | The recording as a Jest/Vitest test in the Nest project (`--start`, `--capture`) |
| `confidence --recording f` | Blocked, incomplete, review or checked, with the evidence and one next step (`--nest`, `--json`) |
| `waive "METHOD /path" --reason "..."` | A person's decision that a route needs no recorded case |
| `filter --recording f --nest DIR` | Generate an exception filter in the old app's error format |
| `serve --nest URL --legacy URL` | Front door: marked routes to NestJS, the rest to the old app (`--journal`, `--shadow`, `--sample`) |
| `mcp` | MCP server over stdio |

Stack flags (any command that asks): `--source`, `--from`, `--runtime`, `--pm`, `--adapter`, `--orm`, `--arch`, `--fidelity`.

Global: `--timeout SECONDS` (upstream requests, default 30), `--version`, `--help`.

## Walkthrough

```sh
# 1. Which routes, in which order
nestjs-anything analyze ./legacy

# 2. Record: point traffic at :4000. Ctrl+C locks the file; --calibrate learns noisy fields.
nestjs-anything record --target http://localhost:3000 --port 4000 --out recordings.jsonl \
  --legacy ./legacy --calibrate

# 2a. Or let the project's own docs and tests drive the recording (no Ctrl+C needed)
nestjs-anything inputs --from-docs ./legacy --out docs.jsonl          # curl commands, "GET /path" lines
nestjs-anything inputs --from-tests "npm test" --cwd ./legacy --out tests.jsonl
nestjs-anything record --target http://localhost:3000 --inputs docs.jsonl,tests.jsonl --legacy ./legacy

# 2b. Inputs nobody records by hand, answered by the old app
nestjs-anything traps --recording recordings.jsonl --target http://localhost:3000

# 3. Port one route: yourself, or an agent that retries until the gate passes
nestjs-anything port "GET /api/users/:id" --legacy ./legacy --nest ./nest-app \
  --recording recordings.jsonl --agent claude --target http://localhost:3001 \
  --start "PORT=3001 npm run start" --rounds 3

# 4. Gate it (fresh requests go to both apps); --mark makes it live in the front door
nestjs-anything gate --recording recordings.jsonl --target http://localhost:3001 \
  --legacy-url http://localhost:3000 --route "GET /api/users/:id" --nest ./nest-app --html gate.html --mark

# Keep hunting for differences outside the recording; --keep adds what it finds as cases
nestjs-anything fuzz --recording recordings.jsonl --target http://localhost:3001 --legacy-url http://localhost:3000 --time 60

# After the migration: the recording as a test that stays in the Nest project
nestjs-anything export-tests --recording recordings.jsonl --nest ./nest-app

# Would the recording notice a wrong port?
nestjs-anything mutate --nest ./nest-app --recording recordings.jsonl --start "npx tsc -p . && node dist/main.js"

# Once: an exception filter that answers in the old app's error format
nestjs-anything filter --recording recordings.jsonl --nest ./nest-app

# 5. One front door for clients; fallbacks become new cases, safe ones are shadowed to NestJS
nestjs-anything serve --nest http://localhost:3001 --legacy http://localhost:3000 --port 4100 \
  --journal fallbacks.jsonl --shadow

# Before cutover: what is still missing?
nestjs-anything confidence --recording recordings.jsonl --nest ./nest-app
```

`serve` prints how many requests NestJS answered and how many fell back when you stop it, and serves the same numbers at `/__nestjs-anything/stats`.

## The dashboard

```sh
nestjs-anything ui --recording recordings.jsonl
```

opens a local dashboard (127.0.0.1 only, with a token in the URL) that updates as you work:

- **Routes** from the legacy source and the recording, each `no-case`, `recorded`, `failing`, `passing`, `ported` or `waived`.
- **Live recording**: every case as `record` writes it, HTTP, GraphQL, WebSocket, socket.io, server-sent events and traps; click one to see the messages, packets or body.
- **Gate**: the last result from any terminal, or run it from the page; grouped differences with expected and got side by side and *copy curl*.
- **Agent runs**: each `port --agent` run round by round (writing, gating, `21/27`, `27/27`).
- **Front door**: the share of traffic NestJS answers and shadow mismatches, while `serve` runs.
- **Confidence**: blocked, incomplete, review or checked, and the next step.
- **Progress**: a ring with the migrated share, step tiles and an activity feed.
- **Stack**: the legacy stack next to the NestJS one, layer by layer (language, framework, package manager, database, data access, validation, auth, architecture, error format, API docs, tests) plus the mapped libraries, each marked installed or not yet. What the Nest app really has (installed packages, folder layout) wins over the plan.
- **Project**: both file trees, each file done (green), in progress (amber) or not started (grey); hovering a file highlights its counterparts on the other side, clicking opens a code viewer with the old and new files side by side. A file counts as done when the last passing gate came after its last edit.
- **Inventory**: how many controllers, services, repositories, entities, DTOs, interfaces, modules, middleware, errors, validators, mappers and config files each side has, and how many of the legacy ones are ported (tests left out: the gate and the recorded e2e test replace them).

It reads the files the other commands write (`recordings.jsonl`, `.nestjs-anything/`), so it works next to the CLI, CI or an agent; no extra setup, no dependencies.

[← Back to the README](../README.md)
