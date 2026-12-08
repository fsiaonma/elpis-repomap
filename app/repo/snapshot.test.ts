import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { RepoError } from './errors';
import { createSnapshot, SnapshotLimits, SnapshotManifest } from './snapshot';
import type { RepoSource } from './source';

const LIMITS: SnapshotLimits = { maxFiles: 1000, maxFileBytes: 4096, maxTotalBytes: 1_000_000 };
const SECRET = 'TOP-SECRET-VALUE-9f3a';

let tmp: string;
let snapshotCounter = 0;

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-snapshot-')));
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf-8' },
  ).trim();
}

async function write(root: string, relPath: string, content: string | Buffer): Promise<void> {
  const target = path.join(root, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
}

/** A project with one of everything the snapshot has to deal with. */
async function writeProject(root: string): Promise<void> {
  await write(root, 'README.md', '# demo\n');
  await write(root, 'src/index.ts', 'export const a = 1;\nexport const b = 2;\n');
  await write(root, 'src/no-newline.ts', 'export const c = 3;');
  await write(root, 'empty.txt', '');
  await write(root, '.gitignore', 'ignored/\n*.log\n');
  await write(root, 'ignored/skip.ts', 'ignored by .gitignore\n');
  await write(root, 'debug.log', 'ignored by .gitignore\n');
  // Not in .gitignore, so the git fixtures commit it. Excluded by default either way.
  await write(root, 'node_modules/pkg/index.js', 'installed dependency\n');
  await write(root, 'packages/a/node_modules/pkg/index.js', 'installed dependency\n');
  await write(root, 'logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));
  await write(root, 'big.txt', 'x'.repeat(LIMITS.maxFileBytes + 1));
  await write(root, '.env', `API_KEY=${SECRET}\n`);
  await write(root, '.env.example', 'API_KEY=\n');
  await write(root, 'deploy/id_rsa', `-----BEGIN ${SECRET}-----\n`);
  await write(root, 'config/secrets.yml', `password: ${SECRET}\n`);
  await fs.symlink('/etc/hosts', path.join(root, 'outside-link'));
}

function nextDest(): string {
  snapshotCounter += 1;
  return path.join(tmp, 'snapshots', `s${snapshotCounter}`);
}

function snapshot(source: RepoSource, limits: SnapshotLimits = LIMITS, githubToken?: string) {
  const destDir = nextDest();
  return createSnapshot(source, { destDir, limits, cloneTimeoutMs: 30_000, githubToken }).then(
    (manifest) => ({ manifest, destDir }),
  );
}

async function listTree(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

/** The whole snapshot directory as one string, to prove a value is nowhere in it. */
async function readEverything(dir: string): Promise<string> {
  const files = await listTree(dir);
  const contents = await Promise.all(files.map((file) => fs.readFile(path.join(dir, file), 'latin1')));
  return files.join('\n') + '\n' + contents.join('\n');
}

function byPath(manifest: SnapshotManifest): Record<string, SnapshotManifest['files'][number]> {
  return Object.fromEntries(manifest.files.map((file) => [file.path, file]));
}

const EXPECTED_PATHS = [
  '.env.example',
  '.gitignore',
  'README.md',
  'big.txt',
  'empty.txt',
  'logo.png',
  'src/index.ts',
  'src/no-newline.ts',
];

const EXPECTED_COPIED = EXPECTED_PATHS.filter((file) => file !== 'big.txt' && file !== 'logo.png');

function assertProjectSnapshot(manifest: SnapshotManifest): void {
  assert.deepEqual(manifest.files.map((file) => file.path), EXPECTED_PATHS);

  const files = byPath(manifest);
  assert.equal(files['big.txt']!.kind, 'oversized');
  assert.equal(files['logo.png']!.kind, 'binary');
  assert.equal(files['src/index.ts']!.kind, 'text');
  assert.equal(files['src/index.ts']!.lines, 2);
  assert.equal(files['src/no-newline.ts']!.lines, 1);
  assert.equal(files['empty.txt']!.lines, 0);
  assert.match(files['src/index.ts']!.sha256!, /^[0-9a-f]{64}$/);

  assert.deepEqual(manifest.skipped, { sensitive: 3, symlinks: 1, other: 0 });
  assert.equal(manifest.totals.files, EXPECTED_PATHS.length);
  assert.equal(manifest.totals.textFiles, EXPECTED_COPIED.length);
  assert.match(manifest.contentDigest, /^[0-9a-f]{64}$/);
}

test('local git repository: records the commit and copies only safe text files', async () => {
  const repo = path.join(tmp, 'local-git');
  await writeProject(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  const head = git(repo, 'rev-parse', 'HEAD');

  const { manifest, destDir } = await snapshot({ kind: 'local', path: repo });

  assert.equal(manifest.schemaVersion, 1);
  assert.deepEqual(manifest.source, { kind: 'local', path: repo });
  assert.equal(manifest.repoName, 'local-git');
  assert.equal(manifest.commit, head);
  assert.match(manifest.commit!, /^[0-9a-f]{40}$/);
  assert.equal(manifest.branch, 'main');
  assert.equal(manifest.dirty, false);
  assertProjectSnapshot(manifest);

  assert.deepEqual(await listTree(path.join(destDir, 'files')), EXPECTED_COPIED);
  assert.equal(
    await fs.readFile(path.join(destDir, 'files/src/index.ts'), 'utf-8'),
    'export const a = 1;\nexport const b = 2;\n',
  );
  assert.ok(!(await readEverything(destDir)).includes(SECRET), 'a secret leaked into the snapshot');
});

test('local git repository: untracked files are included and mark the snapshot dirty', async () => {
  const repo = path.join(tmp, 'local-git-dirty');
  await write(repo, 'a.ts', 'a\n');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  await write(repo, 'untracked.ts', 'new\n');
  await write(repo, '.env', `K=${SECRET}\n`);

  const { manifest } = await snapshot({ kind: 'local', path: repo });

  assert.equal(manifest.dirty, true);
  assert.deepEqual(manifest.files.map((file) => file.path), ['a.ts', 'untracked.ts']);
});

test('local git repository: a filter defined by the repository itself is never run', async () => {
  const repo = path.join(tmp, 'local-git-filter');
  const marker = path.join(tmp, 'filter-was-run');
  await write(repo, 'a.ts', 'a\n');
  await write(repo, '.gitattributes', '* filter=evil\n');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  // Added after the commit, the way it would arrive in a copied directory.
  git(repo, 'config', 'filter.evil.clean', `sh -c 'touch "${marker}"; cat'`);
  // `git status` hands a file to the clean filter only when it has to compare
  // contents. Same size with another timestamp forces that; a different size
  // may be reported as changed without the filter ever running.
  await write(repo, 'a.ts', 'b\n');
  const longAgo = new Date('2001-01-01T00:00:00Z');
  await fs.utimes(path.join(repo, 'a.ts'), longAgo, longAgo);

  const { manifest } = await snapshot({ kind: 'local', path: repo });

  assert.equal(existsSync(marker), false, 'the repository-defined filter was executed');
  assert.equal(manifest.dirty, null);
  assert.deepEqual(manifest.files.map((file) => file.path), ['.gitattributes', 'a.ts']);

  // Guard against a test that passes only because the filter could never fire.
  git(repo, 'status', '--porcelain');
  assert.equal(existsSync(marker), true, 'fixture is wrong: plain `git status` did not run the filter');
});

test('plain directory: no commit, but .gitignore and default excludes still apply', async () => {
  const dir = path.join(tmp, 'plain-dir');
  await writeProject(dir);

  const { manifest, destDir } = await snapshot({ kind: 'local', path: dir });

  assert.equal(manifest.commit, null);
  assert.equal(manifest.branch, null);
  assert.equal(manifest.dirty, false);
  assertProjectSnapshot(manifest);
  assert.deepEqual(await listTree(path.join(destDir, 'files')), EXPECTED_COPIED);
  assert.ok(!(await readEverything(destDir)).includes(SECRET), 'a secret leaked into the snapshot');
});

test('GitHub source: clones, records the remote commit, and leaves no clone or token behind', async () => {
  // A local bare repository stands in for github.com so the test runs offline.
  const work = path.join(tmp, 'remote-work');
  await writeProject(work);
  git(work, 'init', '-q', '-b', 'main');
  // The sensitive files get committed too: a public repository can contain them.
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', 'init');
  const head = git(work, 'rev-parse', 'HEAD');
  const bare = path.join(tmp, 'remote.git');
  git(tmp, 'clone', '-q', '--bare', work, bare);

  const token = 'ghp_FAKE_TOKEN_for_test_only';
  const source: RepoSource = {
    kind: 'github',
    owner: 'octo',
    repo: 'demo',
    url: 'https://github.com/octo/demo',
    cloneUrl: pathToFileURL(bare).href,
  };
  const { manifest, destDir } = await snapshot(source, LIMITS, token);

  assert.deepEqual(manifest.source, {
    kind: 'github',
    url: 'https://github.com/octo/demo',
    owner: 'octo',
    repo: 'demo',
  });
  assert.equal(manifest.repoName, 'octo/demo');
  assert.equal(manifest.commit, head);
  assert.equal(manifest.dirty, false);
  assertProjectSnapshot(manifest);

  assert.deepEqual((await fs.readdir(destDir)).sort(), ['files', 'snapshot.json']);
  const everything = await readEverything(destDir);
  assert.ok(!everything.includes(SECRET), 'a secret leaked into the snapshot');
  assert.ok(!everything.includes(token), 'the GitHub token leaked into the snapshot');
});

test('GitHub source: a failed clone is reported without the token and leaves nothing on disk', async () => {
  const token = 'ghp_FAKE_TOKEN_for_test_only';
  const destDir = nextDest();
  const source: RepoSource = {
    kind: 'github',
    owner: 'octo',
    repo: 'missing',
    url: 'https://github.com/octo/missing',
    cloneUrl: pathToFileURL(path.join(tmp, 'does-not-exist.git')).href,
  };

  await assert.rejects(
    createSnapshot(source, { destDir, limits: LIMITS, cloneTimeoutMs: 30_000, githubToken: token }),
    (error: unknown) => {
      assert.ok(error instanceof RepoError);
      assert.equal(error.code, 'CLONE_FAILED');
      assert.match(error.message, /https:\/\/github\.com\/octo\/missing/);
      assert.ok(!error.message.includes(token));
      return true;
    },
  );
  assert.equal(existsSync(destDir), false);
});

test('rejects a repository with more files than maxFiles, with the numbers in the message', async () => {
  const dir = path.join(tmp, 'too-many');
  for (let index = 0; index < 6; index += 1) {
    await write(dir, `f${index}.txt`, 'x\n');
  }
  const destDir = nextDest();

  await assert.rejects(
    createSnapshot(
      { kind: 'local', path: dir },
      { destDir, limits: { ...LIMITS, maxFiles: 5 }, cloneTimeoutMs: 30_000 },
    ),
    (error: unknown) => {
      assert.ok(error instanceof RepoError);
      assert.equal(error.code, 'TOO_MANY_FILES');
      assert.match(error.message, /6 files/);
      assert.match(error.message, /limit is 5/);
      return true;
    },
  );
  assert.equal(existsSync(destDir), false);
});

test('files excluded by the filters do not count towards maxFiles', async () => {
  const dir = path.join(tmp, 'filtered-count');
  await write(dir, 'a.txt', 'x\n');
  await write(dir, '.env', 'K=V\n');
  await write(dir, 'node_modules/p/index.js', 'x\n');

  const { manifest } = await snapshot({ kind: 'local', path: dir }, { ...LIMITS, maxFiles: 1 });
  assert.deepEqual(manifest.files.map((file) => file.path), ['a.txt']);
});

test('rejects a repository whose text files exceed maxTotalBytes', async () => {
  const dir = path.join(tmp, 'too-large');
  await write(dir, 'a.txt', 'x'.repeat(600));
  await write(dir, 'b.txt', 'x'.repeat(600));
  const destDir = nextDest();

  await assert.rejects(
    createSnapshot(
      { kind: 'local', path: dir },
      { destDir, limits: { ...LIMITS, maxTotalBytes: 1000 }, cloneTimeoutMs: 30_000 },
    ),
    (error: unknown) => {
      assert.ok(error instanceof RepoError);
      assert.equal(error.code, 'TOO_LARGE');
      assert.match(error.message, /1000 bytes/);
      return true;
    },
  );
  assert.equal(existsSync(destDir), false);
});

test('the same content always produces the same file list and digest', async () => {
  const dir = path.join(tmp, 'deterministic');
  await writeProject(dir);

  const first = (await snapshot({ kind: 'local', path: dir })).manifest;
  const second = (await snapshot({ kind: 'local', path: dir })).manifest;
  assert.deepEqual(second.files, first.files);
  assert.equal(second.contentDigest, first.contentDigest);

  await write(dir, 'src/index.ts', 'export const a = 2;\n');
  const changed = (await snapshot({ kind: 'local', path: dir })).manifest;
  assert.notEqual(changed.contentDigest, first.contentDigest);
});
