import assert from 'node:assert/strict';
import { test } from 'node:test';
import { githubBlobUrl } from './github-link';

const repo = {
  source: 'github' as const,
  url: 'https://github.com/expressjs/express',
  commit: '43fca52d28a422c8be48fd489cbd4f2d6152bab6',
};

test('points at the blob of the recorded commit, with a line range', () => {
  assert.equal(
    githubBlobUrl(repo, 'lib/application.js', 12, 18),
    'https://github.com/expressjs/express/blob/43fca52d28a422c8be48fd489cbd4f2d6152bab6/lib/application.js#L12-L18',
  );
  assert.equal(
    githubBlobUrl(repo, 'index.js', 1),
    'https://github.com/expressjs/express/blob/43fca52d28a422c8be48fd489cbd4f2d6152bab6/index.js#L1',
  );
});

test('returns null for local repositories and incomplete data', () => {
  assert.equal(githubBlobUrl({ source: 'local', url: undefined, commit: 'abc' }, 'a.ts', 1), null);
  assert.equal(githubBlobUrl({ ...repo, commit: null }, 'a.ts', 1), null);
  assert.equal(githubBlobUrl(repo, '', 1), null);
});
