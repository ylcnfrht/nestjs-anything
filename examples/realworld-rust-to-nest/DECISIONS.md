# Decisions

Stack asked by `nestjs-anything port`: Node.js + npm, TypeORM (the default for Diesel), feature modules (no layered
architecture detected in the legacy app: `routes/` + `database/` + `models/`), fidelity exact.

| Job | Legacy (Rust) | NestJS | Why |
| --- | --- | --- | --- |
| HTTP | Rocket 0.5.0-rc.1 | `@nestjs/platform-express` | Express 5 under Nest; Rocket's routing quirks (empty path segments, `format = "json"`, `i32` params) are in `src/common` |
| Data | Diesel 1.4 on PostgreSQL | `@nestjs/typeorm` + `pg` | Library map: entity ORM → TypeORM. Entities map the existing tables; no `synchronize`, no migrations |
| Validation | `validator` crate | `class-validator` (`@IsDefined`, `@MinLength`, `@IsEmail({ require_tld: false, allow_ip_domain: true })`) | Library map; the options match the crate's HTML5 email rule on every recorded case |
| Body reading | `serde` / `serde_json` via `Json<T>` | compat `src/compat/serde-json.ts` | JSON.parse cannot see repeated keys, structs read from arrays or lone surrogate escapes; the recording proves all three |
| JWT | `jsonwebtoken` 7 | `@nestjs/jwt` + a class-validator `Claims` DTO | Library map. The DTO refuses tokens whose claims do not fit `Auth { exp: i64, id: i32, username }` |
| Passwords | `scrypt` 0.8 (PHC strings) | `node:crypto` scrypt | Same hashes verify in both apps (library map: scrypt PHC needs node:crypto, not bcrypt) |
| Slugs | `slug` 0.1.4 + `deunicode` 0.4.3 | compat `src/compat/slug.ts` with deunicode's data files | npm `slugify` gives other slugs on recorded titles (CJK, emoji, apostrophes) |
| Response shaping | `serde_json::json!` | `SortedJsonInterceptor` | `json!` objects are BTreeMaps: every answer has its keys sorted |

Known differences no recorded case can show: the JWT header is `{"alg","typ"}` here and `{"typ","alg"}` in the legacy
(both apps accept both), and a token whose `exp` equals the current second is valid there and expired here.
