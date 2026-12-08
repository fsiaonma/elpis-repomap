import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { runStaticAnalysis } from '../analyzers/static';
import { createSnapshot } from '../repo/snapshot';
import { openSnapshot } from '../repo/snapshot-reader';
import { buildStaticFacts, FactsView, StaticFacts, viewFacts } from './facts';
import { buildDirectoryIndex, DirectoryIndex } from './reading';

// Compiled to dist/inference/, two levels below the project root.
const fixture = path.resolve(__dirname, '..', '..', 'fixtures', 'js-app');
let tmp: string;
let facts: StaticFacts;
let index: DirectoryIndex;

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-facts-')));
  const destDir = path.join(tmp, 'snapshot');
  await createSnapshot(
    { kind: 'local', path: fixture },
    { destDir, limits: { maxFiles: 1000, maxFileBytes: 1024 * 1024, maxTotalBytes: 10 * 1024 * 1024 }, cloneTimeoutMs: 60_000 },
  );
  const snapshot = await openSnapshot(destDir);
  facts = buildStaticFacts(await runStaticAnalysis(snapshot, 'en'), snapshot);
  index = buildDirectoryIndex(snapshot);
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('the overview repeats what the static analysis found', () => {
  const view = viewFacts(facts, index, undefined) as FactsView;
  assert.equal(view.path, '');
  assert.equal(view.repository?.name, 'js-app');
  assert.ok(view.languages?.some((language) => language.name === 'TypeScript'));
  assert.ok(view.stack?.some((item) => item.name === 'Vue'));
  assert.ok(view.manifests?.some((manifest) => manifest.file === 'package.json'));
  assert.deepEqual(
    view.children.filter((child) => child.type === 'directory').map((child) => child.path),
    ['.github', 'server', 'src', 'tests'],
  );

  assert.equal(view.imports.available, true);
  if (view.imports.available) {
    // Counted from import statements: every file-to-file edge that crosses a top-level entry.
    const crossing = facts.fileEdges.filter((edge) => edge.from.split('/')[0] !== edge.to.split('/')[0]).length;
    assert.equal(view.imports.between.reduce((sum, edge) => sum + edge.imports, 0), crossing);
    assert.ok(view.imports.between.every((edge) => edge.from !== edge.to));
    assert.ok(view.imports.externalPackages?.some((entry) => entry.name === 'vue'));
  }
});

test('a directory view shows its children, their imports and its most imported files', () => {
  const view = viewFacts(facts, index, 'src') as FactsView;
  assert.equal(view.repository, undefined, 'repository-wide facts are in the overview only');
  assert.ok(view.children.some((child) => child.path === 'src/api' && child.type === 'directory'));
  assert.ok(view.children.some((child) => child.path === 'src/main.ts' && child.type === 'file'));
  assert.equal(view.imports.available, true);
  if (view.imports.available) {
    assert.ok(view.imports.between.some((edge) => edge.from === 'src/main.ts' && edge.to === 'src/router'));
    const counts = view.imports.mostImported.map((entry) => entry.importedBy);
    assert.deepEqual(counts, [...counts].sort((a, b) => b - a));
    assert.ok(view.imports.mostImported.every((entry) => entry.file.startsWith('src/')));
    for (const entry of view.imports.mostImported) {
      assert.equal(entry.importedBy, facts.fileEdges.filter((edge) => edge.to === entry.file).length);
    }
  }
});

test('a path that is not a directory of the repository is refused', () => {
  for (const target of ['missing', 'src/main.ts', '../x', '/etc']) {
    assert.equal(typeof (viewFacts(facts, index, target) as { error?: string }).error, 'string', target);
  }
});
