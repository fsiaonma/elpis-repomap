import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeRepoPath } from './paths';

test('paths inside the repository are brought to the form the snapshot uses', () => {
  const cases: [unknown, string][] = [
    [undefined, ''],
    [null, ''],
    ['', ''],
    ['.', ''],
    ['./', ''],
    ['src', 'src'],
    ['./src/', 'src'],
    ['src//server/./index.ts', 'src/server/index.ts'],
    ['  src/a.ts ', 'src/a.ts'],
    ['.env.example', '.env.example'],
    ['a..b/c', 'a..b/c'],
  ];
  for (const [input, expected] of cases) {
    assert.deepEqual(normalizeRepoPath(input), { ok: true, path: expected }, JSON.stringify(input));
  }
});

test('paths that leave the repository are refused by their shape', () => {
  for (const input of [
    '..',
    '../other',
    'src/../../etc/passwd',
    'src/..',
    '/etc/passwd',
    '/',
    '~/.ssh/config',
    'C:/Windows/system.ini',
    'c:secret.txt',
    '..\\..\\etc\\passwd',
    'src\\index.ts',
    'a\0b',
    'x'.repeat(2000),
    42,
    { path: 'src' },
  ]) {
    const result = normalizeRepoPath(input);
    assert.equal(result.ok, false, JSON.stringify(input));
  }
});

test('secrets files are refused by name, wherever they are', () => {
  for (const input of ['.env', './.env', 'config/.env.production', 'deploy/id_rsa', 'certs/server.pem', '.aws/credentials', '.npmrc']) {
    const result = normalizeRepoPath(input);
    assert.equal(result.ok, false, input);
    assert.match((result as { error: string }).error, /secrets file/);
  }
});
