import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { architectureNotes, defaultArch, detectArchitecture, resolveArch } from '../src/architecture.mjs';

const tree = (dirs, files = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'na-arch-'));
  for (const d of dirs) fs.mkdirSync(path.join(root, d), { recursive: true });
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(root, f), c);
  return root;
};

test('legacy architecture from folder names; preserve keeps it, modules otherwise', () => {
  assert.equal(detectArchitecture(tree(['src/Domain', 'src/Application', 'src/Infrastructure', 'src/WebApi'])).style, 'clean');
  assert.equal(detectArchitecture(tree(['app/ports', 'app/adapters'])).style, 'hexagonal');
  assert.equal(detectArchitecture(tree(['src/core', 'src/infrastructure', 'src/application'])).style, 'onion');
  const slices = tree(['Features/Articles', 'Features/Users'], { 'Features/Articles/Create.cs': '', 'Features/Articles/Edit.cs': '', 'Features/Users/Create.cs': '', 'Features/Users/Details.cs': '' });
  assert.equal(detectArchitecture(slices).style, 'vertical-slice');
  assert.equal(detectArchitecture(tree(['app/api/routes', 'app/services', 'app/db/repositories'])).style, 'n-layered');
  assert.equal(detectArchitecture(tree(['src/api', 'src/business', 'src/data-access'])).style, 'n-layered');
  const plain = detectArchitecture(tree(['routes']));
  assert.deepEqual([plain.style, defaultArch(plain), resolveArch('preserve', plain)], [null, 'modules', 'modules']);
  const notes = architectureNotes('preserve', detectArchitecture(slices)).join('\n');
  assert.match(notes, /src\/features\/<feature>/);
  assert.match(notes, /nest-arch new <app> --architecture vertical-slice/);
  assert.doesNotMatch(architectureNotes('modules', plain).join('\n'), /nest-arch/);
  const mirror = architectureNotes('mirror', detectArchitecture(slices)).join('\n');
  assert.match(mirror, /same relative path/);
  assert.doesNotMatch(mirror, /nest-arch/);
  assert.match(architectureNotes('n-layered', plain, 'Drizzle').join('\n'), /src\/data-access \(repositories, Drizzle\)/);
});
