import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseManifestName, parsePackageJson, parsePyproject, parseRequirementsTxt } from './manifests';

const lines = (text: string): string[] => text.split('\n');

/** `name version section line` for each declared dependency. */
function declared(manifest: { dependencies: { name: string; version?: string; section: string; line: number }[] }): string[] {
  return manifest.dependencies.map(
    (dependency) => `${dependency.name} ${dependency.version ?? '-'} ${dependency.section || '-'} ${dependency.line}`,
  );
}

test('package.json: dependencies of every section, with the line of each', () => {
  const manifest = parsePackageJson(
    lines(
      [
        '{', // 1
        '  "name": "app",', // 2
        '  "dependencies": {', // 3
        '    "vue": "^3.4.0",', // 4
        '    "@scope/pkg": "1.0.0"', // 5
        '  },', // 6
        '  "devDependencies": { "vite": "^5.0.0", "eslint": "^9" },', // 7
        '  "peerDependencies": {', // 8
        '    "react":', // 9
        '      ">=18"', // 10
        '  },', // 11
        '  "optionalDependencies": { "fsevents": "*" },', // 12
        '  "bundledDependencies": ["vue"],', // 13
        '  "scripts": { "vite": "vite" },', // 14
        '  "resolutions": { "left-pad": "1.0.0" }', // 15
        '}', // 16
      ].join('\n'),
    ),
  );
  assert.equal(manifest.name, 'app');
  assert.deepEqual(declared(manifest), [
    'vue ^3.4.0 dependencies 4',
    '@scope/pkg 1.0.0 dependencies 5',
    'vite ^5.0.0 devDependencies 7',
    'eslint ^9 devDependencies 7',
    'react >=18 peerDependencies 9',
    'fsevents * optionalDependencies 12',
  ]);
});

test('package.json: engines, packageManager and workspaces', () => {
  const manifest = parsePackageJson(
    lines(
      [
        '{', // 1
        '  "engines": { "node": ">=20", "npm": ">=10" },', // 2
        '  "packageManager": "pnpm@9.1.0+sha512.abcdef",', // 3
        '  "workspaces": ["packages/*"]', // 4
        '}', // 5
      ].join('\n'),
    ),
  );
  assert.deepEqual(manifest.fields, [
    { field: 'engines.node', value: '>=20', line: 2 },
    { field: 'engines.npm', value: '>=10', line: 2 },
    { field: 'packageManager', value: 'pnpm@9.1.0+sha512.abcdef', line: 3 },
    { field: 'workspaces', line: 4 },
  ]);

  const yarnStyle = parsePackageJson(lines('{ "workspaces": { "packages": ["a"] } }'));
  assert.deepEqual(yarnStyle.fields, [{ field: 'workspaces', line: 1 }]);
});

test('package.json: values of the wrong type and damaged files declare nothing, without throwing', () => {
  for (const text of [
    '',
    'not json',
    '[]',
    '"text"',
    '{ "name": 42, "dependencies": ["vue"], "engines": "node", "packageManager": 9, "workspaces": "packages" }',
    '{ "dependencies": null, "devDependencies": "x" }',
  ]) {
    const manifest = parsePackageJson(lines(text));
    assert.deepEqual([manifest.name, manifest.dependencies, manifest.fields], [undefined, [], []], text);
  }

  // What can be read before the damage is kept.
  const cut = parsePackageJson(lines('{\n  "dependencies": {\n    "vue": "^3.4.0",\n    "pinia": '));
  assert.deepEqual(declared(cut).slice(0, 1), ['vue ^3.4.0 dependencies 3']);

  // A dependency whose version is not a string is still a declared dependency.
  assert.deepEqual(declared(parsePackageJson(lines('{ "dependencies": { "vue": 3 } }'))), ['vue - dependencies 1']);
});

test('requirements.txt: names, versions, and the lines that are not requirements', () => {
  const manifest = parseRequirementsTxt(
    lines(
      [
        '# comment', // 1
        '', // 2
        'Django==5.0.1', // 3
        'uvicorn[standard]>=0.29  # server', // 4
        'requests', // 5
        'SQLAlchemy >= 2.0, < 3 ; python_version >= "3.9"', // 6
        '-r base.txt', // 7
        '--index-url https://example.com/simple', // 8
        '-e ./local-package', // 9
        'https://example.com/pkg.whl', // 10
        'git+https://github.com/org/repo.git#egg=pkg', // 11
        'Typing_Extensions~=4.0', // 12
        'pkg @ https://example.com/pkg.tar.gz', // 13
        '   indented==1.0   ', // 14
      ].join('\n'),
    ),
  );
  assert.deepEqual(declared(manifest), [
    'django ==5.0.1 - 3',
    'uvicorn >=0.29 - 4',
    'requests - - 5',
    'sqlalchemy >= 2.0, < 3 - 6',
    'typing-extensions ~=4.0 - 12',
    'pkg - - 13',
    'indented ==1.0 - 14',
  ]);
});

test('pyproject.toml: PEP 621 dependencies, optional dependencies and dependency groups', () => {
  const manifest = parsePyproject(
    lines(
      [
        '[build-system]', // 1
        'requires = ["setuptools>=61"]', // 2
        '', // 3
        '[project]', // 4
        'name = "service"', // 5
        'dependencies = [', // 6
        '    "fastapi>=0.110",', // 7
        "    'pydantic[email]>=2', \"httpx\",", // 8
        '    # "commented-out",', // 9
        ']', // 10
        'keywords = ["django", "flask"]', // 11
        '', // 12
        '[project.optional-dependencies]', // 13
        'dev = ["pytest>=8", "ruff"]', // 14
        'docs = [', // 15
        '    "mkdocs",', // 16
        ']', // 17
        '', // 18
        '[dependency-groups]', // 19
        'lint = ["mypy"]', // 20
        '', // 21
        '[tool.other]', // 22
        'dependencies = ["not-a-dependency"]', // 23
      ].join('\n'),
    ),
  );
  assert.equal(manifest.name, 'service');
  assert.deepEqual(declared(manifest), [
    'fastapi >=0.110 dependencies 7',
    'pydantic >=2 dependencies 8',
    'httpx - dependencies 8',
    'pytest >=8 optional-dependencies.dev 14',
    'ruff - optional-dependencies.dev 14',
    'mkdocs - optional-dependencies.docs 16',
    'mypy - dependency-groups.lint 20',
  ]);
});

test('pyproject.toml: Poetry tables', () => {
  const manifest = parsePyproject(
    lines(
      [
        '[tool.poetry]', // 1
        'name = "poetry-app"', // 2
        '', // 3
        '[tool.poetry.dependencies]', // 4
        'python = "^3.11"', // 5
        'Django = "^5.0"', // 6
        'uvicorn = { version = "^0.29", extras = ["standard"] }', // 7
        'local-lib = { path = "../lib" }', // 8
        '', // 9
        '[tool.poetry.group.dev.dependencies]', // 10
        'pytest = "^8.0"', // 11
        '', // 12
        '[tool.poetry.dev-dependencies]', // 13
        'black = "*"', // 14
        '', // 15
        '[tool.poetry.scripts]', // 16
        'serve = "app:main"', // 17
      ].join('\n'),
    ),
  );
  assert.equal(manifest.name, 'poetry-app');
  assert.deepEqual(declared(manifest), [
    'django ^5.0 dependencies 6',
    'uvicorn ^0.29 dependencies 7',
    'local-lib - dependencies 8',
    'pytest ^8.0 group.dev.dependencies 11',
    'black * dev-dependencies 14',
  ]);
});

test('go.mod and Cargo.toml: the name the manifest gives itself', () => {
  assert.equal(parseManifestName('go.mod', lines('// comment\nmodule github.com/org/tool\n\ngo 1.22')), 'github.com/org/tool');
  assert.equal(parseManifestName('go.mod', lines('go 1.22')), undefined);
  assert.equal(
    parseManifestName('Cargo.toml', lines('[dependencies]\nname = "not-this"\n\n[package]\nname = "crate"\nversion = "1"')),
    'crate',
  );
  assert.equal(parseManifestName('Cargo.toml', lines('[workspace]\nmembers = ["a"]')), undefined);
  assert.equal(parseManifestName('pom.xml', lines('<project/>')), undefined);
});
