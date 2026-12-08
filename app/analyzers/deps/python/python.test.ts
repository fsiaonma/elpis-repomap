import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { createSnapshot } from '../../../repo/snapshot';
import { openSnapshot } from '../../../repo/snapshot-reader';
import { parsePythonImports } from './extract';
import { pythonAdapter } from './index';
import { PythonResolver } from './resolve';

const parse = (source: string) =>
  parsePythonImports(source.split('\n')).map((item) => {
    const dots = '.'.repeat(item.level);
    const names = item.names ? ` -> ${item.names.join(',')}` : '';
    return `${item.kind} ${dots}${item.module}${names} @${item.startLine}-${item.endLine}`;
  });

test('import statements in their usual forms', () => {
  assert.deepEqual(
    parse(
      [
        'import os',
        'import os.path as p, sys',
        'from a.b import c, d as e',
        'from . import x',
        'from .. import y',
        'from ..pkg.mod import z',
        'from m import *',
        '    import indented',
        'import a; import b',
      ].join('\n'),
    ),
    [
      'import os @1-1',
      'import os.path @2-2',
      'import sys @2-2',
      'import a.b -> c,d @3-3',
      'import . -> x @4-4',
      'import .. -> y @5-5',
      'import ..pkg.mod -> z @6-6',
      'import m -> * @7-7',
      'import indented @8-8',
      'import a @9-9',
      'import b @9-9',
    ],
  );
});

test('a statement over several lines is cited whole, up to ten lines', () => {
  assert.deepEqual(parse('from a import (\n    b,  # first\n    c,\n)\nimport d'), ['import a -> b,c @1-4', 'import d @5-5']);
  assert.deepEqual(parse('from a import b, \\\n    c\nimport d'), ['import a -> b,c @1-2', 'import d @3-3']);
  const long = `from a import (\n${Array.from({ length: 12 }, (_, index) => `    n${index},`).join('\n')}\n)`;
  assert.match(parse(long)[0] ?? '', /@1-1$/);
});

test('what only looks like an import is not one', () => {
  const source = [
    '"""Docstring.',
    '',
    'import inside_docstring',
    'from inside import docstring',
    '"""',
    "text = 'import in_string'",
    '# import in_comment',
    "other = '''",
    'import in_single_quoted_block',
    "'''",
    'value = call(',
    '    from_x,',
    ')',
    'raise Error("x") \\',
    '    from err',
    'important = 1',
    'import real  # import not_this',
  ].join('\n');
  assert.deepEqual(parse(source), ['import real @17-17']);
});

test('imports under TYPE_CHECKING are for types, and the block ends with its indentation', () => {
  const source = [
    'from typing import TYPE_CHECKING',
    'if TYPE_CHECKING:',
    '    from a import A',
    '    import b',
    'else:',
    '    import c',
    'def f():',
    '    if typing.TYPE_CHECKING:',
    '        import d',
    '    import e',
  ].join('\n');
  assert.deepEqual(parse(source), [
    'import typing -> TYPE_CHECKING @1-1',
    'type a -> A @3-3',
    'type b @4-4',
    'import c @6-6',
    'type d @9-9',
    'import e @10-10',
  ]);
});

test('an import by name at run time is followed only when the name is written out', () => {
  assert.deepEqual(
    parse(['importlib.import_module("pkg.mod")', "__import__('other')", 'importlib.import_module(name)', 'import_module(f"pkg.{x}")'].join('\n')),
    ['dynamic pkg.mod @1-1', 'dynamic other @2-2'],
  );
});

test('text that is not Python gives no imports and does not throw', () => {
  assert.deepEqual(parse('"""never closed\nimport a\n'), []);
  assert.deepEqual(parse('((((\nimport a\n'), []);
  assert.deepEqual(parse('from import\nfrom . import\nimport 1x\n'), []);
});

let tmp: string;
let counter = 0;

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-python-')));
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

async function repository(files: Record<string, string>) {
  counter += 1;
  const dir = path.join(tmp, `repo${counter}`);
  for (const [name, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await fs.writeFile(path.join(dir, name), content);
  }
  const destDir = path.join(tmp, `snapshot${counter}`);
  await createSnapshot(
    { kind: 'local', path: dir },
    { destDir, limits: { maxFiles: 1000, maxFileBytes: 1024 * 1024, maxTotalBytes: 10 * 1024 * 1024 }, cloneTimeoutMs: 60_000 },
  );
  return openSnapshot(destDir);
}

const show = (resolver: PythonResolver, from: string, specifier: string): string => {
  const resolution = resolver.resolve(from, specifier);
  if (resolution.type === 'file') return resolution.path;
  return resolution.type === 'external' ? `external:${resolution.name}` : resolution.type;
};

test('relative imports are resolved from the importing file, and never leave the repository', async () => {
  const resolver = await PythonResolver.create(
    await repository({
      'pkg/__init__.py': '',
      'pkg/a.py': '',
      'pkg/sub/__init__.py': '',
      'pkg/sub/b.py': '',
      'pkg/sub/stubbed.pyi': '',
    }),
  );
  assert.equal(show(resolver, 'pkg/sub/b.py', '.'), 'pkg/sub/__init__.py');
  assert.equal(show(resolver, 'pkg/sub/b.py', '.stubbed'), 'pkg/sub/stubbed.pyi');
  assert.equal(show(resolver, 'pkg/sub/b.py', '..a'), 'pkg/a.py');
  assert.equal(show(resolver, 'pkg/sub/b.py', '..'), 'pkg/__init__.py');
  assert.equal(show(resolver, 'pkg/sub/b.py', '..missing'), 'unresolved');
  assert.equal(show(resolver, 'pkg/a.py', '...anything'), 'unresolved');
});

test('absolute imports: own package first, then src and project directories, the standard library, and the rest as external', async () => {
  const resolver = await PythonResolver.create(
    await repository({
      'src/app/__init__.py': '',
      'src/app/core/__init__.py': '',
      'src/app/core/db.py': '',
      'tests/test_db.py': '',
      'services/worker/pyproject.toml': '[project]\nname = "worker"\n',
      'services/worker/worker/__init__.py': '',
      'services/worker/worker/jobs.py': '',
      'tools/run.py': '',
      'tools/util.py': '',
      'tools/json.py': '',
    }),
  );
  // From inside the package and from a test directory: both find it under src.
  assert.equal(show(resolver, 'src/app/core/db.py', 'app.core'), 'src/app/core/__init__.py');
  assert.equal(show(resolver, 'tests/test_db.py', 'app.core.db'), 'src/app/core/db.py');
  assert.equal(show(resolver, 'services/worker/worker/jobs.py', 'worker.jobs'), 'services/worker/worker/jobs.py');
  // A script finds its neighbours, even one named like a standard module.
  assert.equal(show(resolver, 'tools/run.py', 'util'), 'tools/util.py');
  assert.equal(show(resolver, 'tools/run.py', 'json'), 'tools/json.py');
  assert.equal(show(resolver, 'src/app/core/db.py', 'os.path'), 'builtin');
  assert.equal(show(resolver, 'src/app/core/db.py', 'sqlalchemy.orm'), 'external:sqlalchemy');
  // The package is here, the module is not: neither external nor a guess at something nearby.
  assert.equal(show(resolver, 'tests/test_db.py', 'app.core.missing'), 'unresolved');
  assert.equal(show(resolver, 'tests/test_db.py', 'app.missing.deeper'), 'unresolved');
});

test('`from pkg import x` leads to the module x when there is one, otherwise to the package', async () => {
  const snapshot = await repository({
    'pkg/__init__.py': 'VERSION = 1\n',
    'pkg/a.py': '',
    'pkg/b.py': '',
    'main.py': 'from pkg import a, b, VERSION\nfrom pkg import a\nfrom pkg import *\nfrom pkg.a import thing, other\nimport pkg.b\n',
  });
  const session = await pythonAdapter.prepare(snapshot);
  const refs = session.extract('main.py', await snapshot.readLines('main.py'));
  assert.deepEqual(
    refs.map((ref) => `${ref.specifier}@${ref.startLine}`),
    ['pkg.a@1', 'pkg.b@1', 'pkg@1', 'pkg.a@2', 'pkg@3', 'pkg.a@4', 'pkg.b@5'],
  );
  assert.deepEqual(session.resolve('main.py', 'pkg'), { type: 'file', path: 'pkg/__init__.py' });
  assert.equal(pythonAdapter.handles('a/b.py'), true);
  assert.equal(pythonAdapter.handles('a/b.pyi'), true);
  assert.equal(pythonAdapter.handles('a/b.pyc'), false);
  assert.equal(pythonAdapter.handles('a/python.md'), false);
});
