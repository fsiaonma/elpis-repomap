import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { createSnapshot } from './snapshot';
import { openSnapshot, SnapshotReader, splitLines } from './snapshot-reader';

const SECRET = 'TOP-SECRET-VALUE-2b8d';

const TEXT_FILES: Record<string, string> = {
  'unix.ts': 'const a = 1;\nconst b = 2;\n',
  'windows.ts': 'const a = 1;\r\nconst b = 2;\r\n',
  'no-final-newline.ts': 'const a = 1;\nconst b = 2;',
  'blank-lines.ts': '\n\nconst a = 1;\n\n',
  'one-line.ts': 'const a = 1;',
  'only-newline.txt': '\n',
  'empty.txt': '',
  'nested/dir/deep.ts': 'export {};\n',
};

let tmp: string;
let snapshotDir: string;
let reader: SnapshotReader;

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-reader-')));
  const repo = path.join(tmp, 'repo');
  const write = async (relPath: string, content: string | Buffer) => {
    const target = path.join(repo, relPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  };
  for (const [relPath, content] of Object.entries(TEXT_FILES)) {
    await write(relPath, content);
  }
  await write('.env', `API_KEY=${SECRET}\n`);
  await write('logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
  await write('big.txt', 'x'.repeat(5000));
  // Next to the repository, not in it: what a path traversal would be after.
  await fs.writeFile(path.join(tmp, 'outside.txt'), SECRET);

  snapshotDir = path.join(tmp, 'snapshot');
  await createSnapshot(
    { kind: 'local', path: repo },
    {
      destDir: snapshotDir,
      limits: { maxFiles: 100, maxFileBytes: 4096, maxTotalBytes: 1_000_000 },
      cloneTimeoutMs: 30_000,
    },
  );
  reader = await openSnapshot(snapshotDir);
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

test('splits lines without their line endings', () => {
  assert.deepEqual(splitLines('a\nb\n'), ['a', 'b']);
  assert.deepEqual(splitLines('a\r\nb\r\n'), ['a', 'b']);
  assert.deepEqual(splitLines('a\nb'), ['a', 'b']);
  assert.deepEqual(splitLines('\n\na\n\n'), ['', '', 'a', '']);
  assert.deepEqual(splitLines('\n'), ['']);
  assert.deepEqual(splitLines(''), []);
});

test('reads every text file with exactly the number of lines the manifest records', async () => {
  for (const [relPath, content] of Object.entries(TEXT_FILES)) {
    const entry = reader.file(relPath);
    assert.ok(entry, relPath);
    assert.equal(entry.kind, 'text', relPath);

    const lines = await reader.readLines(relPath);
    assert.equal(lines.length, entry.lines, `${relPath}: line count differs from the manifest`);
    assert.deepEqual(lines, splitLines(content), relPath);
  }
  assert.deepEqual(await reader.readLines('windows.ts'), ['const a = 1;', 'const b = 2;']);
});

test('knows binary and oversized files but does not read them', async () => {
  assert.equal(reader.file('logo.png')?.kind, 'binary');
  assert.equal(reader.file('big.txt')?.kind, 'oversized');
  await assert.rejects(reader.readLines('logo.png'), /Not a text file in this snapshot/);
  await assert.rejects(reader.readLines('big.txt'), /Not a text file in this snapshot/);
});

test('does not know secrets files or anything outside the snapshot', async () => {
  for (const relPath of [
    '.env',
    'missing.ts',
    'nested/dir', // a directory
    '../outside.txt',
    'nested/../../outside.txt',
    path.join(tmp, 'outside.txt'),
    '../repo/unix.ts',
    'snapshot.json',
    '',
  ]) {
    assert.equal(reader.file(relPath), undefined, relPath);
    await assert.rejects(reader.readLines(relPath), /Not a text file in this snapshot/, relPath);
  }
});

test('refuses a snapshot written by another schema version', async () => {
  const other = path.join(tmp, 'other-version');
  await fs.mkdir(other);
  await fs.writeFile(path.join(other, 'snapshot.json'), JSON.stringify({ ...reader.manifest, schemaVersion: 99 }));

  await assert.rejects(openSnapshot(other), /Unsupported snapshot version 99/);
  await assert.rejects(openSnapshot(path.join(tmp, 'no-such-snapshot')), { code: 'ENOENT' });
});
