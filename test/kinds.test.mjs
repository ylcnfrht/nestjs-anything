import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kindOf } from '../src/kinds.mjs';

test('file kinds across languages, by name first and by code for generic names', () => {
  const cases = {
    'src/main/java/io/x/api/ArticlesController.java': 'controller',
    'Features/Articles/ArticlesController.cs': 'controller',
    'app/api/routes/articles.py': 'controller',
    'src/users/users.service.ts': 'service',
    'app/db/repositories/users.py': 'repository',
    'app/models/schemas/users.py': 'dto',
    'src/users/dto/create-user.dto.ts': 'dto',
    'Domain/Article.cs': 'entity',
    'Infrastructure/ICurrentUserAccessor.cs': 'interface',
    'src/app.module.ts': 'module',
    'src/common/api-error.filter.ts': 'middleware',
    'core/InvalidRequestException.java': 'error',
    'tests/test_users.py': 'test',
  };
  for (const [p, k] of Object.entries(cases)) assert.equal(kindOf(p), k, p);
  assert.equal(kindOf('app/thing.py', '@router.get("/x")\ndef x(): ...'), 'controller');
  assert.equal(kindOf('core/Node.java', 'public interface Node {}'), 'interface');
  assert.equal(kindOf('app/__init__.py', ''), null);
  assert.equal(kindOf('app/stuff.py', 'x = 1'), 'other');
});
