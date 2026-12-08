import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SnapshotReader } from '../../../repo/snapshot-reader';
import type { Resolution } from '../adapter';
import { JsResolver } from './resolve';

/** A resolver over files given as `path: content`. Only JSON configs need content. */
async function resolverFor(files: Record<string, string>): Promise<JsResolver> {
  const snapshot = {
    manifest: {
      files: Object.keys(files).map((path) => ({ path, size: files[path]!.length, kind: 'text' as const })),
    },
    readLines: async (path: string) => files[path]!.split('\n'),
  } as unknown as SnapshotReader;
  return JsResolver.create(snapshot);
}

const file = (path: string): Resolution => ({ type: 'file', path });
const external = (name: string): Resolution => ({ type: 'external', name });
const builtin: Resolution = { type: 'builtin' };
const unresolved: Resolution = { type: 'unresolved' };

test('relative imports: exact file, added extension, index file', async () => {
  const resolver = await resolverFor({
    'src/a.ts': '',
    'src/b.tsx': '',
    'src/c.js': '',
    'src/d.vue': '',
    'src/data.json': '',
    'src/style.css': '',
    'src/lib/index.ts': '',
    'src/both.ts': '',
    'src/both/index.ts': '',
    'src/types.d.ts': '',
    'index.js': '',
  });
  const from = 'src/main.ts';

  assert.deepEqual(resolver.resolve(from, './a'), file('src/a.ts'));
  assert.deepEqual(resolver.resolve(from, './a.ts'), file('src/a.ts'));
  assert.deepEqual(resolver.resolve(from, './b'), file('src/b.tsx'));
  assert.deepEqual(resolver.resolve(from, './c'), file('src/c.js'));
  assert.deepEqual(resolver.resolve(from, './d.vue'), file('src/d.vue'));
  assert.deepEqual(resolver.resolve(from, './d'), file('src/d.vue'));
  assert.deepEqual(resolver.resolve(from, './data.json'), file('src/data.json'));
  assert.deepEqual(resolver.resolve(from, './style.css'), file('src/style.css'));
  assert.deepEqual(resolver.resolve(from, './lib'), file('src/lib/index.ts'));
  assert.deepEqual(resolver.resolve(from, './lib/'), file('src/lib/index.ts'));
  assert.deepEqual(resolver.resolve(from, './types'), file('src/types.d.ts'));
  // A file wins over a directory of the same name.
  assert.deepEqual(resolver.resolve(from, './both'), file('src/both.ts'));
  assert.deepEqual(resolver.resolve(from, '.'), unresolved);
  assert.deepEqual(resolver.resolve('src/lib/x.ts', '..'), unresolved);
  assert.deepEqual(resolver.resolve('src/lib/x.ts', '../a'), file('src/a.ts'));
  assert.deepEqual(resolver.resolve(from, '..'), file('index.js'));

  assert.deepEqual(resolver.resolve(from, './missing'), unresolved);
  assert.deepEqual(resolver.resolve(from, './style'), unresolved, '.css is never added');
});

test('a TypeScript source is found under the name of its compiled output', async () => {
  const resolver = await resolverFor({
    'src/a.ts': '',
    'src/b.tsx': '',
    'src/c.mts': '',
    'src/d.cts': '',
    'src/real.js': '',
    'src/real.ts': '',
  });
  const from = 'src/main.ts';

  assert.deepEqual(resolver.resolve(from, './a.js'), file('src/a.ts'));
  assert.deepEqual(resolver.resolve(from, './b.js'), file('src/b.tsx'));
  assert.deepEqual(resolver.resolve(from, './b.jsx'), file('src/b.tsx'));
  assert.deepEqual(resolver.resolve(from, './c.mjs'), file('src/c.mts'));
  assert.deepEqual(resolver.resolve(from, './d.cjs'), file('src/d.cts'));
  // The file that is really there comes first.
  assert.deepEqual(resolver.resolve(from, './real.js'), file('src/real.js'));
  assert.deepEqual(resolver.resolve(from, './a.mjs'), unresolved);
});

test('an import never resolves to a path outside the repository', async () => {
  const resolver = await resolverFor({ 'a.ts': '', 'src/b.ts': '' });

  assert.deepEqual(resolver.resolve('a.ts', '../a'), unresolved);
  assert.deepEqual(resolver.resolve('src/b.ts', '../../etc/passwd'), unresolved);
  assert.deepEqual(resolver.resolve('src/b.ts', '../../../a'), unresolved);
  assert.deepEqual(resolver.resolve('src/b.ts', '../a'), file('a.ts'));
});

test('packages, Node built-ins and things that are neither', async () => {
  const resolver = await resolverFor({ 'src/a.ts': '', 'src/main.ts': '' });
  const from = 'src/main.ts';

  assert.deepEqual(resolver.resolve(from, 'express'), external('express'));
  assert.deepEqual(resolver.resolve(from, 'lodash/merge'), external('lodash'));
  assert.deepEqual(resolver.resolve(from, '@scope/pkg'), external('@scope/pkg'));
  assert.deepEqual(resolver.resolve(from, '@scope/pkg/deep/file.js'), external('@scope/pkg'));
  assert.deepEqual(resolver.resolve(from, 'vue?raw'), external('vue'));
  assert.deepEqual(resolver.resolve(from, 'https://esm.sh/react@18'), external('esm.sh'));

  assert.deepEqual(resolver.resolve(from, 'fs'), builtin);
  assert.deepEqual(resolver.resolve(from, 'fs/promises'), builtin);
  assert.deepEqual(resolver.resolve(from, 'node:fs'), builtin);
  assert.deepEqual(resolver.resolve(from, 'node:test'), builtin);
  assert.deepEqual(resolver.resolve(from, 'bun:sqlite'), builtin);

  // Aliases of a bundler config are not guessed.
  assert.deepEqual(resolver.resolve(from, '@/a'), unresolved);
  assert.deepEqual(resolver.resolve(from, '~/a'), unresolved);
  assert.deepEqual(resolver.resolve(from, '$lib/a'), unresolved);
  assert.deepEqual(resolver.resolve(from, '#internal'), unresolved);
  assert.deepEqual(resolver.resolve(from, '@'), unresolved);
  assert.deepEqual(resolver.resolve(from, ''), unresolved);
  assert.deepEqual(resolver.resolve(from, '?raw'), unresolved);
});

test('query strings are ignored, and root-relative paths are looked up from the repository root', async () => {
  const resolver = await resolverFor({ 'src/icon.svg': '', 'src/worker.ts': '', 'public/logo.png': '' });
  const from = 'src/main.ts';

  assert.deepEqual(resolver.resolve(from, './icon.svg?raw'), file('src/icon.svg'));
  assert.deepEqual(resolver.resolve(from, './worker?worker&inline'), file('src/worker.ts'));
  assert.deepEqual(resolver.resolve(from, '/src/worker.ts'), file('src/worker.ts'));
  assert.deepEqual(resolver.resolve(from, '/missing.ts'), unresolved);
});

test('tsconfig paths: wildcard, exact, several targets, longest prefix first', async () => {
  const resolver = await resolverFor({
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        paths: {
          '@/*': ['./src/*'],
          '@/generated/*': ['./gen/*', './src/fallback/*'],
          '#config': ['./src/config.ts'],
          '*.svg?url': ['./assets/*.svg'],
          'bad-target': 'not-an-array',
        },
      },
    }),
    'src/a.ts': '',
    'src/config.ts': '',
    'src/lib/index.ts': '',
    'src/fallback/model.ts': '',
    'gen/client.ts': '',
    'src/generated/shadowed.ts': '',
  });
  const from = 'src/deep/file.ts';

  assert.deepEqual(resolver.resolve(from, '@/a'), file('src/a.ts'));
  assert.deepEqual(resolver.resolve(from, '@/lib'), file('src/lib/index.ts'));
  assert.deepEqual(resolver.resolve(from, '#config'), file('src/config.ts'));
  assert.deepEqual(resolver.resolve(from, '#config/more'), unresolved, 'an exact pattern matches exactly');
  assert.deepEqual(resolver.resolve(from, '@/generated/client'), file('gen/client.ts'));
  assert.deepEqual(resolver.resolve(from, '@/generated/model'), file('src/fallback/model.ts'), 'second target');
  assert.deepEqual(resolver.resolve(from, '@/missing'), unresolved);
  assert.deepEqual(resolver.resolve(from, 'bad-target'), external('bad-target'));
  // A file outside the configured project sees the same config: it is the nearest one above.
  assert.deepEqual(resolver.resolve('scripts/x.ts', '@/a'), file('src/a.ts'));
});

test('tsconfig: the nearest config applies, `extends` is followed, comments are allowed', async () => {
  const resolver = await resolverFor({
    'tsconfig.base.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "~shared/*": ["shared/*"] } } }',
    'app/tsconfig.json': '{\n  // comment\n  "extends": "../tsconfig.base",\n  "compilerOptions": { "jsx": "preserve", },\n}',
    'web/tsconfig.json': '{ "extends": ["../tsconfig.base.json"], "compilerOptions": { "paths": { "~web/*": ["./src/*"] } } }',
    'cycle/tsconfig.json': '{ "extends": "./tsconfig.json" }',
    'pkg/tsconfig.json': '{ "extends": "@tsconfig/node20/tsconfig.json" }',
    'broken/tsconfig.json': '{{{ not json',
    'shared/util.ts': '',
    'app/main.ts': '',
    'web/src/page.ts': '',
    'cycle/a.ts': '',
    'pkg/a.ts': '',
    'broken/a.ts': '',
  });

  // Inherited paths stay relative to the config that wrote them.
  assert.deepEqual(resolver.resolve('app/main.ts', '~shared/util'), file('shared/util.ts'));
  // `paths` of the nearer config replaces the inherited one, as in TypeScript.
  assert.deepEqual(resolver.resolve('web/src/page.ts', '~web/page'), file('web/src/page.ts'));
  assert.deepEqual(resolver.resolve('web/src/page.ts', '~shared/util'), unresolved);
  // baseUrl is inherited: bare names are looked up from it, before being taken for packages.
  assert.deepEqual(resolver.resolve('app/main.ts', 'shared/util'), file('shared/util.ts'));
  assert.deepEqual(resolver.resolve('app/main.ts', 'express'), external('express'));

  // Configs that say nothing usable change nothing, and do not break anything.
  assert.deepEqual(resolver.resolve('cycle/a.ts', 'express'), external('express'));
  assert.deepEqual(resolver.resolve('pkg/a.ts', '~shared/util'), unresolved);
  assert.deepEqual(resolver.resolve('broken/a.ts', './a'), file('broken/a.ts'));
});

test('jsconfig.json is used when there is no tsconfig.json', async () => {
  const resolver = await resolverFor({
    'jsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["src/*"] } } }',
    'both/jsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["js/*"] } } }',
    'both/tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["ts/*"] } } }',
    'src/a.js': '',
    'both/js/a.js': '',
    'both/ts/a.ts': '',
  });
  assert.deepEqual(resolver.resolve('src/main.js', '@/a'), file('src/a.js'));
  assert.deepEqual(resolver.resolve('both/main.ts', '@/a'), file('both/ts/a.ts'));
});

test('packages of the repository itself are resolved by name to their source', async () => {
  const resolver = await resolverFor({
    'package.json': '{ "name": "root", "workspaces": ["packages/*"] }',
    // Declares its build output, which is not committed.
    'packages/core/package.json': '{ "name": "@acme/core", "main": "dist/index.js", "types": "dist/index.d.ts" }',
    'packages/core/src/index.ts': '',
    'packages/core/src/deep/thing.ts': '',
    // Declares the source directly, with subpath exports.
    'packages/ui/package.json': JSON.stringify({
      name: '@acme/ui',
      exports: {
        '.': { import: './src/index.ts', require: './dist/index.cjs' },
        './button': './src/button.tsx',
        './icons/*': './src/icons/*.tsx',
        './package.json': './package.json',
      },
    }),
    'packages/ui/src/index.ts': '',
    'packages/ui/src/button.tsx': '',
    'packages/ui/src/icons/close.tsx': '',
    // No entry declared at all.
    'packages/plain/package.json': '{ "name": "plain" }',
    'packages/plain/index.js': '',
    // `source` is where bundlers such as Parcel look first.
    'packages/src-field/package.json': '{ "name": "src-field", "source": "lib/entry.ts", "main": "dist/out.js" }',
    'packages/src-field/lib/entry.ts': '',
    // An entry that exists nowhere.
    'packages/empty/package.json': '{ "name": "empty", "main": "dist/index.js" }',
    'packages/broken/package.json': '{ not json',
    'packages/nameless/package.json': '{ "version": "1.0.0" }',
    'app/main.ts': '',
  });
  const from = 'app/main.ts';

  assert.deepEqual(resolver.resolve(from, '@acme/core'), file('packages/core/src/index.ts'));
  assert.deepEqual(resolver.resolve(from, '@acme/core/src/deep/thing'), file('packages/core/src/deep/thing.ts'));
  assert.deepEqual(resolver.resolve(from, '@acme/core/deep/thing'), file('packages/core/src/deep/thing.ts'));
  assert.deepEqual(resolver.resolve(from, '@acme/ui'), file('packages/ui/src/index.ts'));
  assert.deepEqual(resolver.resolve(from, '@acme/ui/button'), file('packages/ui/src/button.tsx'));
  assert.deepEqual(resolver.resolve(from, '@acme/ui/icons/close'), file('packages/ui/src/icons/close.tsx'));
  assert.deepEqual(resolver.resolve(from, '@acme/ui/package.json'), file('packages/ui/package.json'));
  assert.deepEqual(resolver.resolve(from, 'plain'), file('packages/plain/index.js'));
  assert.deepEqual(resolver.resolve(from, 'src-field'), file('packages/src-field/lib/entry.ts'));

  // It is this repository's package, so it is not reported as an external one.
  assert.deepEqual(resolver.resolve(from, 'empty'), unresolved);
  assert.deepEqual(resolver.resolve(from, '@acme/ui/missing'), unresolved);
  assert.deepEqual(resolver.resolve(from, '@acme/other'), external('@acme/other'));
});

test('when two packages share a name, the real one wins over a copy in examples or tests', async () => {
  const resolver = await resolverFor({
    'examples/copy/package.json': '{ "name": "lib" }',
    'examples/copy/index.js': '',
    'packages/deep/nested/lib/package.json': '{ "name": "lib" }',
    'packages/deep/nested/lib/index.js': '',
    'packages/lib/package.json': '{ "name": "lib" }',
    'packages/lib/index.js': '',
    'a.js': '',
  });
  assert.deepEqual(resolver.resolve('a.js', 'lib'), file('packages/lib/index.js'));
});

test('a package of the repository named like a Node built-in is still that package', async () => {
  const resolver = await resolverFor({
    'packages/events/package.json': '{ "name": "events" }',
    'packages/events/index.js': '',
    'a.js': '',
  });
  assert.deepEqual(resolver.resolve('a.js', 'events'), file('packages/events/index.js'));
  assert.deepEqual(resolver.resolve('a.js', 'node:events'), builtin);
});
