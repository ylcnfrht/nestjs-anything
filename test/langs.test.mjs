import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.mjs';
import { normalizePath } from '../src/text.mjs';
import { port } from '../src/port.mjs';
import { routeRegex } from '../src/lib.mjs';

const ex = (d) => path.join(path.dirname(fileURLToPath(import.meta.url)), '../examples', d);
const list = (d, fw) => analyze(ex(d), fw).map((r) => `${r.method} ${r.path}`).sort();
const find = (d, fw, key) => analyze(ex(d), fw).find((r) => `${r.method} ${r.path}` === key);

const EXPECTED = {
  'spring-boot spring': ['DELETE /api/users/:id', 'GET /api/users', 'GET /api/users/:id', 'POST /api/users'],
  'aspnet aspnet': ['DELETE /admin/cache/:key', 'GET /api/users', 'GET /api/users/:id', 'GET /health', 'POST /api/users'],
  'go-gin gin': ['GET /api/users/:id', 'GET /health', 'POST /api/users'],
  'go-chi chi': ['GET /api/users', 'GET /api/users/:id', 'GET /health'],
  'go-echo echo': ['DELETE /v1/users/:id', 'GET /health', 'GET /v1/users/:id'],
  'go-nethttp nethttp': ['ALL /files/*path', 'GET /users/:id'],
  'go-fiber fiber': ['GET /api/users/:id', 'POST /api/users'],
  'rust-axum axum': ['GET /api/users', 'GET /api/users/:id', 'GET /health', 'POST /api/users'],
  'rust-actix actix': ['GET /health', 'GET /users/:id', 'POST /users'],
  'rust-rocket rocket': ['GET /api/users/:id', 'GET /api/users/search', 'GET /files/*path'],
  'fastapi fastapi': ['GET /api/users/:user_id', 'GET /health', 'POST /api/users'],
  'flask flask': ['DELETE /api/users/:user_id', 'GET /api/users/:user_id', 'GET /health', 'POST /api/users'],
  'django django': ['ALL /api/accounts', 'ALL /api/accounts/:pk', 'ALL /api/me', 'ALL /api/users/:pk'],
  'laravel laravel': ['GET /api/health', 'GET /api/v1/posts', 'GET /api/v1/users/:id', 'POST /api/v1/posts'],
  'rails rails': ['GET /api/users', 'GET /api/users/:id', 'GET /api/users/:user_id/posts', 'GET /health', 'POST /api/users/:id/activate'],
  'sinatra sinatra': ['GET /health', 'GET /users/:id'],
};
for (const [key, routes] of Object.entries(EXPECTED)) {
  const [dir, fw] = key.split(' ');
  test(`analyze ${fw}: routes with prefixes and normalized params`, () => assert.deepEqual(list(dir, fw), routes));
}

test('handlers defined elsewhere are pulled into the route source', () => {
  assert.match(find('go-gin', 'gin', 'GET /api/users/:id').source, /func getUser\(c \*gin\.Context\) \{[\s\S]*StatusNotFound[\s\S]*\n\}/);
  assert.match(find('go-nethttp', 'nethttp', 'GET /users/:id').source, /func \(s \*server\) getUser/);
  assert.match(find('rust-axum', 'axum', 'GET /api/users/:id').source, /async fn get_user[\s\S]*NOT_FOUND/);
  assert.match(find('laravel', 'laravel', 'GET /api/v1/users/:id').source, /function show[\s\S]*findOrFail/);
  assert.match(find('rails', 'rails', 'GET /api/users/:id').source, /def show[\s\S]*User\.find[\s\S]*end/);
  assert.match(find('django', 'django', 'ALL /api/users/:pk').source, /def user_detail[\s\S]*status=404/);
  assert.match(find('django', 'django', 'ALL /api/me').source, /class MeView/);
  // a comment with an apostrophe inside the handler must not swallow the rest of the file
  assert.doesNotMatch(find('rust-axum', 'axum', 'GET /api/users/:id').source, /fn list_users/);
});

test('inline handlers keep their body', () => {
  assert.match(find('spring-boot', 'spring', 'GET /api/users/:id').source, /^@GetMapping\("\/\{id\}"\)[\s\S]*notFound\(\)\.build\(\)\);\n  \}$/);
  assert.match(find('aspnet', 'aspnet', 'GET /api/users/:id').source, /NotFound\(new \{ error = "not found" \}\);[\s\S]*return user;\n    \}$/);
  assert.match(find('fastapi', 'fastapi', 'GET /api/users/:user_id').source, /raise HTTPException[\s\S]*return user$/);
  assert.match(find('sinatra', 'sinatra', 'GET /users/:id').source, /halt 404[\s\S]*\nend$/);
});

test('normalizePath maps every parameter syntax to Express style', () => {
  const cases = {
    '/users/{id}': '/users/:id', '/users/{id:int}': '/users/:id', '/users/{id?}': '/users/:id?', '/u/{id:int?}': '/u/:id?',
    '/files/{*rest}': '/files/*rest', '/files/{path...}': '/files/*path', 'users/<int:pk>/': '/users/:pk',
    '/f/<path:p>': '/f/*p', '/x/<rest..>': '/x/*rest', '/search?<q>': '/search', '/users/:id?': '/users/:id?', '': '/',
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(normalizePath(from), to, from);
  assert.ok(routeRegex(normalizePath('/users/{id}')).test('/users/42'));
});

test('port task for another language: code fence, translation notes, NestJS runtime', () => {
  const nest = fs.mkdtempSync(path.join(os.tmpdir(), 'nest-'));
  port({ route: { method: 'GET', path: '/api/users/:id' }, legacy: ex('go-gin'), nest, framework: 'gin', runtime: 'bun', packageManager: 'bun' });
  const task = fs.readFileSync(path.join(nest, '.nestjs-anything/tasks/GET-_api_users_id.md'), 'utf8');
  assert.match(task, /Port this one Gin \(Go\) route/);
  assert.match(task, /```go\nusers\.GET/);
  assert.match(task, /## Translation notes \(Go → TypeScript\)[\s\S]*nil slice encodes as `null`/);
  assert.match(task, /Runtime: Bun\./);
});

test('Spring: @RequestMapping(method = POST) with a static import names the method', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-spring-'));
  fs.writeFileSync(
    path.join(dir, 'UsersApi.java'),
    'import static org.springframework.web.bind.annotation.RequestMethod.POST;\n@RestController\npublic class UsersApi {\n  @RequestMapping(path = "/users", method = POST)\n  public void a() {}\n  @RequestMapping(path = "/users/login", method = {RequestMethod.POST, RequestMethod.PUT})\n  public void b() {}\n  @RequestMapping(path = "/any")\n  public void c() {}\n}\n',
  );
  assert.deepEqual(analyze(dir, 'spring').map((r) => `${r.method} ${r.path}`).sort(), ['ALL /any', 'POST /users', 'POST /users/login', 'PUT /users/login']);
});

test('analyze aspnet: a route-prefix convention, expression-bodied actions and Mediator feature folders', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aspnet-mediator-'));
  fs.mkdirSync(path.join(dir, 'Features', 'Tags'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'Features', 'Users'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Program.cs'), 'builder.Services.AddControllers(opt =>\n{\n    opt.Conventions.Add(\n        new ApiRoutePrefixConvention(builder.Configuration["ApiPrefix"] ?? "api")\n    );\n});\n');
  fs.writeFileSync(path.join(dir, 'Features', 'Tags', 'TagsController.cs'), '[Route("tags")]\npublic class TagsController(IMediator mediator) : Controller\n{\n    [HttpGet]\n    public ValueTask<TagsEnvelope> Get(CancellationToken ct) =>\n        mediator.Send(new List.Query(), ct);\n\n    [HttpDelete("{tag}")]\n    public ValueTask Delete(string tag) => mediator.Send(new Delete.Command(tag));\n}\n');
  fs.writeFileSync(path.join(dir, 'Features', 'Tags', 'List.cs'), 'public class List\n{\n    public class QueryHandler\n    {\n        // tags, sorted\n        public object Handle() => context.Tags.OrderBy(x => x.TagId);\n    }\n}\n');
  fs.writeFileSync(path.join(dir, 'Features', 'Users', 'List.cs'), 'public class List\n{\n    // the wrong folder\n}\n');
  const routes = analyze(dir, 'aspnet');
  assert.deepEqual(routes.map((r) => `${r.method} ${r.path}`).sort(), ['DELETE /api/tags/:tag', 'GET /api/tags']);
  const get = routes.find((r) => r.method === 'GET');
  assert.doesNotMatch(get.source, /HttpDelete/); // the expression body ends at its ";"
  assert.match(get.source, /handler: Features\/Tags\/List\.cs[\s\S]*OrderBy/);
  assert.doesNotMatch(get.source, /the wrong folder/);
});

test('FastAPI: include_router(prefix=settings.api_prefix) resolves the settings default; test-suite routes are not the API', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-fastapi-'));
  const w = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  w('app/core/settings.py', 'class AppSettings(BaseSettings):\n    api_prefix: str = "/api"\n');
  w('app/main.py', 'from app.api.routes.api import router as api_router\napp = FastAPI()\napp.include_router(api_router, prefix=settings.api_prefix)\n');
  w('app/api/routes/api.py', 'from app.api.routes import tags\nrouter = APIRouter()\nrouter.include_router(tags.router, prefix="/tags")\n');
  w('app/api/routes/tags.py', 'router = APIRouter()\n\n@router.get("", name="tags:get-all")\nasync def get_all_tags():\n    return []\n');
  w('app/api/routes/health.py', 'HEALTH_PREFIX = "/health"\nrouter = APIRouter()\n\n@router.get("/live")\ndef live():\n    return {}\n');
  w('app/api/routes/extra.py', 'from app.api.routes import health\nrouter = APIRouter()\nrouter.include_router(health.router, prefix=HEALTH_PREFIX)\n');
  w('tests/test_errors.py', 'from app.main import app\n\n@app.get("/wrong_path/{param}")\ndef route(param: int):\n    pass\n');
  assert.deepEqual(analyze(dir, 'fastapi').map((r) => `${r.method} ${r.path}`).sort(), ['GET /api/tags', 'GET /health/live']);
});

test('Rust: functions a handler calls in the app\'s own modules come into the route source (Rocket mount prefix kept)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'na-rs-callees-'));
  fs.mkdirSync(path.join(dir, 'src', 'routes'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src', 'database'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'lib.rs'), 'fn rocket() { rocket::build().mount("/api", routes![routes::things::list]) }\n');
  fs.writeFileSync(path.join(dir, 'src', 'routes', 'things.rs'), '#[get("/things")]\npub async fn list(db: Db) -> Value {\n    let t = db.run(move |c| crate::database::things::find(c)).await;\n    json!({ "things": t, "n": serde_json::to_string(&t) })\n}\n');
  fs.writeFileSync(path.join(dir, 'src', 'database', 'mod.rs'), 'pub mod things;\n');
  fs.writeFileSync(path.join(dir, 'src', 'database', 'things.rs'), 'pub fn other() {}\n\npub fn find(conn: &PgConnection) -> Vec<String> {\n    things::table.or_filter(x).load(conn).expect("boom")\n}\n');
  const [r] = analyze(dir, 'rocket');
  assert.equal(`${r.method} ${r.path}`, 'GET /api/things');
  assert.match(r.source, /\/\/ called: src[\\/]database[\\/]things\.rs\npub fn find\(conn: &PgConnection\)[\s\S]*or_filter[\s\S]*\}$/);
  assert.doesNotMatch(r.source, /fn other/);
  assert.equal(r.source.match(/\/\/ called:/g).length, 1); // serde_json::to_string is a crate, not a file of the app
});
