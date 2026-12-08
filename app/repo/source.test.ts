import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { RepoError } from './errors';
import { assertLocalPathAllowed, parseRepoInput } from './source';

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof RepoError, `expected RepoError, got ${String(error)}`);
    assert.equal(error.code, code);
    return true;
  });
}

test('parses GitHub repository URLs in every accepted form', async () => {
  const expected = {
    kind: 'github',
    owner: 'fsiaonma',
    repo: 'elpis',
    url: 'https://github.com/fsiaonma/elpis',
    cloneUrl: 'https://github.com/fsiaonma/elpis.git',
  };

  for (const input of [
    'https://github.com/fsiaonma/elpis',
    'https://github.com/fsiaonma/elpis/',
    'https://github.com/fsiaonma/elpis.git',
    'http://www.github.com/fsiaonma/elpis',
    '  https://github.com/fsiaonma/elpis?tab=readme-ov-file#readme  ',
    'git@github.com:fsiaonma/elpis.git',
  ]) {
    assert.deepEqual(await parseRepoInput(input), expected, input);
  }
});

test('keeps dots in repository names', async () => {
  const source = await parseRepoInput('https://github.com/vercel/next.js');
  assert.equal(source.kind === 'github' && source.repo, 'next.js');
});

test('rejects GitHub URLs that point below the repository root', async () => {
  await rejectsWith(parseRepoInput('https://github.com/fsiaonma/elpis/tree/main'), 'INVALID_INPUT');
  await rejectsWith(
    parseRepoInput('https://github.com/fsiaonma/elpis/blob/main/README.md'),
    'INVALID_INPUT',
  );
});

test('rejects malformed GitHub URLs and other hosts', async () => {
  await rejectsWith(parseRepoInput(''), 'INVALID_INPUT');
  await rejectsWith(parseRepoInput('https://github.com/fsiaonma'), 'INVALID_INPUT');
  await rejectsWith(parseRepoInput('https://github.com/-bad-/repo'), 'INVALID_INPUT');
  await rejectsWith(parseRepoInput('https://github.com/owner/..'), 'INVALID_INPUT');
  await rejectsWith(parseRepoInput('https://gitlab.com/owner/repo'), 'INVALID_INPUT');
  await rejectsWith(parseRepoInput('git@gitlab.com:owner/repo.git'), 'INVALID_INPUT');
  await rejectsWith(parseRepoInput('file:///etc'), 'INVALID_INPUT');
});

test('resolves an absolute local directory and rejects everything else', async () => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-source-')));
  try {
    const file = path.join(dir, 'a.txt');
    await fs.writeFile(file, 'x');
    const link = path.join(dir, 'link');
    await fs.symlink(dir, link);

    assert.deepEqual(await parseRepoInput(dir), { kind: 'local', path: dir });
    // Symlinks are resolved so that the allow-list check sees the real location.
    assert.deepEqual(await parseRepoInput(link), { kind: 'local', path: dir });

    await rejectsWith(parseRepoInput(file), 'INVALID_INPUT');
    await rejectsWith(parseRepoInput(path.join(dir, 'missing')), 'INVALID_INPUT');
    await rejectsWith(parseRepoInput('relative/path'), 'INVALID_INPUT');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('local paths are allowed on loopback and refused on other addresses', async () => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-policy-')));
  try {
    await assertLocalPathAllowed(dir, { host: '127.0.0.1', localRoots: [] });
    await assertLocalPathAllowed(dir, { host: 'localhost', localRoots: [] });
    await rejectsWith(
      assertLocalPathAllowed(dir, { host: '0.0.0.0', localRoots: [] }),
      'LOCAL_PATH_NOT_ALLOWED',
    );
    await rejectsWith(
      assertLocalPathAllowed(dir, { host: '192.168.1.10', localRoots: [] }),
      'LOCAL_PATH_NOT_ALLOWED',
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('localRoots restricts local paths on every address, including loopback', async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-roots-')));
  try {
    const allowed = path.join(root, 'allowed');
    const inside = path.join(allowed, 'project');
    const sibling = path.join(root, 'allowed-not'); // shares the prefix, must not match
    await fs.mkdir(inside, { recursive: true });
    await fs.mkdir(sibling);

    for (const host of ['127.0.0.1', '0.0.0.0']) {
      const policy = { host, localRoots: [path.join(root, 'missing'), allowed] };
      await assertLocalPathAllowed(allowed, policy);
      await assertLocalPathAllowed(inside, policy);
      await rejectsWith(assertLocalPathAllowed(sibling, policy), 'LOCAL_PATH_NOT_ALLOWED');
      await rejectsWith(assertLocalPathAllowed(root, policy), 'LOCAL_PATH_NOT_ALLOWED');
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
