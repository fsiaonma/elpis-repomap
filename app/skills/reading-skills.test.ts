import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { runStaticAnalysis } from '../analyzers/static';
import { buildStaticFacts } from '../inference/facts';
import { closeSession, openSession, runContextFor } from '../inference/session';
import { createSnapshot, SnapshotFile } from '../repo/snapshot';
import { openSnapshot, SnapshotReader } from '../repo/snapshot-reader';
import listDir from './list-dir.skill';
import readFile from './read-file.skill';
import searchCode from './search-code.skill';
import staticFacts from './static-facts.skill';

/**
 * The skills a model reads the repository with (sdd/part1-mvp/spec.md §7.2,
 * §7.3). They are called here exactly as elpis calls them: `execute(input,
 * ctx)`, with the analysis id in the run context.
 */

const SECRET = 'TOP-SECRET-VALUE-9f3a';
const OUTSIDE = 'OUTSIDE-THE-REPOSITORY-77c1';
const ANALYSIS = 'reading-skills-test';
const ctx = { runId: 'run-1', agentName: 'architect', context: runContextFor(ANALYSIS) };
const limits = { maxFiles: 1000, maxFileBytes: 1024 * 1024, maxTotalBytes: 10 * 1024 * 1024 };

let tmp: string;
let snapshot: SnapshotReader;

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-skills-')));
  const project = path.join(tmp, 'project');
  await fs.mkdir(path.join(project, 'src', 'deep'), { recursive: true });
  await fs.mkdir(path.join(project, 'deploy'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'outside.txt'), `${OUTSIDE}\n`);
  await fs.writeFile(path.join(project, 'src', 'a.ts'), "import { b } from './deep/b';\nexport const a = b + 1;\n// needle here\n");
  await fs.writeFile(path.join(project, 'src', 'deep', 'b.ts'), 'export const b = 1;\n// Needle again\n');
  await fs.writeFile(path.join(project, 'README.md'), '# Project\n');
  await fs.writeFile(path.join(project, '.env'), `API_KEY=${SECRET}\n`);
  await fs.writeFile(path.join(project, '.env.example'), 'API_KEY=\n');
  await fs.writeFile(path.join(project, 'deploy', 'id_rsa'), `${SECRET}\n`);
  await fs.writeFile(path.join(project, 'deploy', 'server.pem'), `${SECRET}\n`);
  // A link that points out of the repository, and one to a secrets file.
  await fs.symlink(path.join(tmp, 'outside.txt'), path.join(project, 'src', 'link.txt'));
  await fs.symlink(path.join(project, '.env'), path.join(project, 'src', 'settings.txt'));

  const destDir = path.join(tmp, 'snapshot');
  await createSnapshot({ kind: 'local', path: project }, { destDir, limits, cloneTimeoutMs: 60_000 });
  snapshot = await openSnapshot(destDir);
  openSession({
    analysisId: ANALYSIS,
    snapshot,
    language: 'en',
    facts: buildStaticFacts(await runStaticAnalysis(snapshot, 'en'), snapshot),
  });
});

after(async () => {
  closeSession(ANALYSIS);
  await fs.rm(tmp, { recursive: true, force: true });
});

const OUTSIDE_PATHS = [
  '..',
  '../outside.txt',
  'src/../../outside.txt',
  'src/deep/../../../outside.txt',
  '/etc/passwd',
  '~/.ssh/id_rsa',
  'C:/Windows/win.ini',
  '..\\outside.txt',
];
const SECRET_PATHS = ['.env', './.env', 'deploy/id_rsa', 'deploy/server.pem'];

function assertRefused(result: unknown, label: string): void {
  assert.equal(typeof (result as { error?: unknown }).error, 'string', `${label}: expected a refusal, got ${JSON.stringify(result)}`);
  assert.deepEqual(Object.keys(result as object), ['error'], `${label}: a refusal carries nothing else`);
}

function assertNoLeak(result: unknown, label: string): void {
  const text = JSON.stringify(result);
  assert.ok(!text.includes(SECRET), `${label}: the result contains the content of a secrets file`);
  assert.ok(!text.includes(OUTSIDE), `${label}: the result contains content from outside the repository`);
}

test('read-file returns numbered lines of a file in the repository', async () => {
  const result = (await readFile.execute({ path: 'src/a.ts' }, ctx)) as Record<string, unknown>;
  assert.equal(result.totalLines, 3);
  assert.equal(result.content, "1| import { b } from './deep/b';\n2| export const a = b + 1;\n3| // needle here");

  const part = (await readFile.execute({ path: './src/a.ts', startLine: 2, endLine: 2 }, ctx)) as Record<string, unknown>;
  assert.equal(part.content, '2| export const a = b + 1;');
});

test('read-file refuses paths outside the repository and secrets files', async () => {
  for (const target of [...OUTSIDE_PATHS, ...SECRET_PATHS]) {
    const result = await readFile.execute({ path: target }, ctx);
    assertRefused(result, `read-file ${target}`);
    assertNoLeak(result, `read-file ${target}`);
  }
  // Links are not followed into the snapshot, so there is nothing to read behind them.
  for (const target of ['src/link.txt', 'src/settings.txt']) {
    const result = await readFile.execute({ path: target }, ctx);
    assertRefused(result, `read-file ${target}`);
    assertNoLeak(result, `read-file ${target}`);
  }
  assertRefused(await readFile.execute({ path: 'src' }, ctx), 'read-file on a directory');
  assertRefused(await readFile.execute({}, ctx), 'read-file without a path');
  assertRefused(await readFile.execute({ path: 'src/a.ts', startLine: 99 }, ctx), 'read-file beyond the end');
});

test('read-file returns a limited number of lines per call and says so', async () => {
  const long = path.join(tmp, 'long');
  await fs.mkdir(long);
  await fs.writeFile(path.join(long, 'big.txt'), Array.from({ length: 500 }, (_, i) => `row ${i + 1}`).join('\n'));
  const destDir = path.join(tmp, 'long-snapshot');
  await createSnapshot({ kind: 'local', path: long }, { destDir, limits, cloneTimeoutMs: 60_000 });
  const reader = await openSnapshot(destDir);
  openSession({ analysisId: 'long', snapshot: reader, language: 'en', facts: buildStaticFacts(await runStaticAnalysis(reader, 'en'), reader), reading: { maxLines: 50 } });
  try {
    const result = (await readFile.execute({ path: 'big.txt', startLine: 101 }, { ...ctx, context: runContextFor('long') })) as Record<string, unknown>;
    assert.equal(result.startLine, 101);
    assert.equal(result.endLine, 150);
    assert.equal(String(result.content).split('\n').length, 50);
    assert.match(String(result.note), /line 151/);
  } finally {
    closeSession('long');
  }
});

test('list-dir lists a directory and never shows secrets files or links', async () => {
  const root = (await listDir.execute({}, ctx)) as { entries: { name: string; type: string; files?: number }[] };
  assert.deepEqual(
    root.entries.map((entry) => `${entry.type}:${entry.name}`),
    ['directory:src', 'file:.env.example', 'file:README.md'],
    'deploy/ holds only secrets files, so it is not there at all',
  );
  assert.equal(root.entries[0]?.files, 2);

  const src = (await listDir.execute({ path: 'src/' }, ctx)) as { entries: { name: string }[] };
  assert.deepEqual(src.entries.map((entry) => entry.name), ['deep', 'a.ts']);
});

test('list-dir refuses paths outside the repository and secrets files', async () => {
  for (const target of [...OUTSIDE_PATHS, ...SECRET_PATHS, 'deploy', 'missing']) {
    const result = await listDir.execute({ path: target }, ctx);
    assertRefused(result, `list-dir ${target}`);
    assertNoLeak(result, `list-dir ${target}`);
  }
});

test('search-code finds text in the repository, whatever its case', async () => {
  const result = (await searchCode.execute({ query: 'NEEDLE' }, ctx)) as { matches: { file: string; line: number }[] };
  assert.deepEqual(result.matches.map((match) => `${match.file}:${match.line}`), ['src/a.ts:3', 'src/deep/b.ts:2']);

  const scoped = (await searchCode.execute({ query: 'needle', path: 'src/deep' }, ctx)) as { matches: unknown[] };
  assert.equal(scoped.matches.length, 1);
});

test('search-code cannot reach secrets files or anything outside the repository', async () => {
  for (const query of [SECRET, 'API_KEY=TOP', OUTSIDE]) {
    const result = (await searchCode.execute({ query }, ctx)) as { matches: unknown[] };
    assert.deepEqual(result.matches, [], `searching for ${query}`);
    assertNoLeak(result, `search-code ${query}`);
  }
  for (const target of [...OUTSIDE_PATHS, ...SECRET_PATHS]) {
    const result = await searchCode.execute({ query: 'API_KEY', path: target }, ctx);
    assertRefused(result, `search-code in ${target}`);
    assertNoLeak(result, `search-code in ${target}`);
  }
  assertRefused(await searchCode.execute({ query: 'x' }, ctx), 'a one-character query');
});

test('static-facts refuses paths outside the repository', async () => {
  const overview = (await staticFacts.execute({}, ctx)) as { children: { path: string }[] };
  assert.deepEqual(overview.children.map((child) => child.path), ['src', '.env.example', 'README.md']);
  for (const target of [...OUTSIDE_PATHS, ...SECRET_PATHS]) {
    assertRefused(await staticFacts.execute({ path: target }, ctx), `static-facts ${target}`);
  }
});

test('a secrets file is not served even if a snapshot were to list it', async () => {
  // Snapshots never contain one. This checks that the skills do not rely on that alone.
  const entries: SnapshotFile[] = [
    { path: 'app.ts', size: 10, kind: 'text', lines: 1 },
    { path: 'conf/.env', size: 10, kind: 'text', lines: 1 },
  ];
  const fake: SnapshotReader = {
    manifest: { ...snapshot.manifest, files: entries },
    file: (relativePath) => entries.find((entry) => entry.path === relativePath),
    isDirectory: (relativePath) => relativePath === 'conf',
    readLines: async (relativePath) => [relativePath === 'conf/.env' ? `KEY=${SECRET}` : 'const key = 1;'],
  };
  openSession({ analysisId: 'fake', snapshot: fake, language: 'en', facts: snapshot && buildStaticFacts(await runStaticAnalysis(snapshot, 'en'), snapshot) });
  const fakeCtx = { ...ctx, context: runContextFor('fake') };
  try {
    const read = await readFile.execute({ path: 'conf/.env' }, fakeCtx);
    assertRefused(read, 'read-file conf/.env');
    assertNoLeak(read, 'read-file conf/.env');
    for (const result of [
      await listDir.execute({}, fakeCtx),
      await listDir.execute({ path: 'conf' }, fakeCtx),
      await searchCode.execute({ query: 'KEY' }, fakeCtx),
    ]) {
      assertNoLeak(result, 'fake snapshot');
      assert.ok(!JSON.stringify(result).includes('.env'), 'the secrets file is not even named');
    }
    const found = (await searchCode.execute({ query: 'key' }, fakeCtx)) as { matches: { file: string }[] };
    assert.deepEqual(found.matches.map((match) => match.file), ['app.ts']);
  } finally {
    closeSession('fake');
  }
});

test('the skills do nothing outside an analysis, and cannot be pointed at another one', async () => {
  for (const skill of [readFile, listDir, searchCode, staticFacts]) {
    await assert.rejects(skill.execute({ path: 'src/a.ts', query: 'needle' }, {}), /only works during an analysis/);
    await assert.rejects(
      skill.execute({ path: 'src/a.ts', query: 'needle', analysisId: ANALYSIS }, { context: { analysisId: 'someone-else' } }),
      /only works during an analysis/,
    );
  }
});
