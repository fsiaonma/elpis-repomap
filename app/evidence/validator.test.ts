import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import { createSnapshot } from '../repo/snapshot';
import { openSnapshot, SnapshotReader } from '../repo/snapshot-reader';
import type { Graph, RejectionCode } from './types';
import { EvidenceSource, pruneGraph, validateClaims, ValidateOptions } from './validator';

const SECRET = 'TOP-SECRET-VALUE-7c1e';

const SERVER_TS = [
  "import express from 'express';", // 1
  "import { loadConfig } from './config';", // 2
  '', // 3
  'const app = express();', // 4
  '', // 5
  "app.get('/health', (req, res) => {", // 6
  '  res.json({ ok: true });', // 7
  '});', // 8
  '', // 9
  'export function start(): void {', // 10
  '  app.listen(loadConfig().port);', // 11
  '}', // 12
].join('\n') + '\n';

let tmp: string;
let snapshot: SnapshotReader;
/** Paths handed to `readLines`, to prove what the validator never opens. */
let reads: string[];
let source: EvidenceSource;

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-validator-')));
  const repo = path.join(tmp, 'repo');
  const write = async (relPath: string, content: string | Buffer) => {
    const target = path.join(repo, relPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  };

  await write('src/server.ts', SERVER_TS);
  await write('src/config.ts', 'export function loadConfig() {\n  return { port: 3000 };\n}\n');
  await write('src/long.ts', Array.from({ length: 100 }, (_, i) => `export const value${i} = ${i};`).join('\n') + '\n');
  await write('.env', `API_KEY=${SECRET}\n`);
  await write('config/secrets.yml', `password: ${SECRET}\n`);
  await write('logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
  await write('big.txt', 'x'.repeat(5000));

  const snapshotDir = path.join(tmp, 'snapshot');
  await createSnapshot(
    { kind: 'local', path: repo },
    {
      destDir: snapshotDir,
      limits: { maxFiles: 100, maxFileBytes: 4096, maxTotalBytes: 1_000_000 },
      cloneTimeoutMs: 30_000,
    },
  );
  snapshot = await openSnapshot(snapshotDir);
  source = {
    file: (relPath) => snapshot.file(relPath),
    readLines: (relPath) => {
      reads.push(relPath);
      return snapshot.readLines(relPath);
    },
  };
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

function inferred(evidence: unknown, extra: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    text: 'The server exposes a health endpoint.',
    source: 'inferred',
    runId: 'run-1',
    evidence: [evidence],
    ...extra,
  };
}

async function validate(inputs: unknown[], options?: ValidateOptions) {
  reads = [];
  return validateClaims(inputs, source, options);
}

/** Validate one claim and expect it to be rejected with exactly these codes. */
async function expectRejected(input: unknown, codes: RejectionCode[], options?: ValidateOptions) {
  const result = await validate([input], options);
  assert.deepEqual(result.accepted, [], 'the claim must not be accepted');
  assert.equal(result.rejected.length, 1);
  const rejected = result.rejected[0]!;
  assert.deepEqual(rejected.reasons.map((reason) => reason.code), codes);
  return rejected;
}

// ---- accepted ----

test('accepts an inferred claim whose quote is in the cited lines', async () => {
  const result = await validate([
    inferred({ file: 'src/server.ts', startLine: 6, endLine: 8, quote: "app.get('/health', (req, res) => {" }),
  ]);

  assert.deepEqual(result.rejected, []);
  assert.deepEqual(result.accepted, [
    {
      id: 'c1',
      text: 'The server exposes a health endpoint.',
      source: 'inferred',
      runId: 'run-1',
      evidence: [
        { file: 'src/server.ts', startLine: 6, endLine: 8, quote: "app.get('/health', (req, res) => {" },
      ],
    },
  ]);
});

test('accepts a quote that differs from the code only in whitespace', async () => {
  const result = await validate([
    inferred({
      file: './src/server.ts',
      startLine: 6,
      endLine: 8,
      // Re-indented and joined across lines, as a model tends to return it.
      quote: "app.get('/health', (req, res) => {\n\t\tres.json({ ok: true });   });",
    }),
  ]);

  assert.deepEqual(result.rejected, []);
  assert.equal(result.accepted[0]!.evidence[0]!.file, 'src/server.ts');
});

test('accepts quotes taken from the first and from the last cited line', async () => {
  const result = await validate([
    inferred({ file: 'src/server.ts', startLine: 10, endLine: 11, quote: 'export function start(): void {' }, { id: 'a' }),
    inferred({ file: 'src/server.ts', startLine: 10, endLine: 11, quote: 'app.listen(loadConfig().port);' }, { id: 'b' }),
  ]);
  assert.deepEqual(result.rejected, []);
});

test('accepts a static claim without a quote, and the first and last line of a file', async () => {
  const result = await validate([
    { id: 'first', text: 'server.ts imports express.', source: 'static', evidence: [{ file: 'src/server.ts', startLine: 1, endLine: 1 }] },
    { id: 'last', text: 'server.ts ends here.', source: 'static', evidence: [{ file: 'src/server.ts', startLine: 12, endLine: 12 }] },
  ]);

  assert.deepEqual(result.rejected, []);
  assert.deepEqual(result.accepted.map((claim) => claim.id), ['first', 'last']);
  assert.deepEqual(reads, [], 'no quote to check, so no file needs to be read');
});

test('accepts a verified claim without evidence', async () => {
  const result = await validate([{ id: 'v1', text: 'npm install exits with 0.', source: 'verified' }]);

  assert.deepEqual(result.rejected, []);
  assert.deepEqual(result.accepted, [{ id: 'v1', text: 'npm install exits with 0.', source: 'verified', evidence: [] }]);
});

test('an accepted claim carries known fields only', async () => {
  const result = await validate([
    {
      ...inferred({ file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'const app = express();', note: 'x' }),
      text: '  Padded text.  ',
      status: 'verified',
      html: '<script>alert(1)</script>',
    },
  ]);

  assert.deepEqual(result.accepted, [
    {
      id: 'c1',
      text: 'Padded text.',
      source: 'inferred',
      runId: 'run-1',
      evidence: [{ file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'const app = express();' }],
    },
  ]);
});

// ---- the five rejections named in the task ----

test('rejects line numbers outside the file', async () => {
  const quote = 'const app = express();';
  for (const [startLine, endLine] of [
    [11, 13], // ends past the last line
    [13, 13], // starts past the last line
    [0, 4], // lines are counted from 1
    [-2, 4],
    [8, 4], // start after end
  ]) {
    const rejected = await expectRejected(inferred({ file: 'src/server.ts', startLine, endLine, quote }), [
      'LINE_OUT_OF_RANGE',
    ]);
    assert.equal(rejected.reasons[0]!.evidenceIndex, 0);
  }

  const rejected = await expectRejected(inferred({ file: 'src/server.ts', startLine: 11, endLine: 13, quote }), [
    'LINE_OUT_OF_RANGE',
  ]);
  assert.match(rejected.reasons[0]!.message, /lines 11-13 are out of range; "src\/server\.ts" has 12 lines/);
});

test('rejects files that are not in the snapshot, without touching the file system', async () => {
  for (const file of [
    'src/missing.ts',
    'SRC/server.ts', // paths are case-sensitive
    'src', // a directory
    '../repo/src/server.ts',
    'src/../../repo/src/server.ts',
    '/etc/hosts',
    path.join(tmp, 'repo', 'src', 'server.ts'), // the real file, by absolute path
    'src\\server.ts',
  ]) {
    const rejected = await expectRejected(
      inferred({ file, startLine: 1, endLine: 1, quote: "import express from 'express';" }),
      ['FILE_NOT_FOUND'],
    );
    assert.match(rejected.reasons[0]!.message, /is not a file in this repository snapshot/);
    assert.deepEqual(reads, [], `"${file}" must not be read`);
  }
});

test('rejects a quote that is not in the cited lines', async () => {
  // Text that is nowhere in the file.
  await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 6, endLine: 8, quote: "app.post('/login', authenticate);" }),
    ['QUOTE_MISMATCH'],
  );
  // Real text, but from other lines of the same file.
  await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 6, endLine: 8, quote: 'app.listen(loadConfig().port);' }),
    ['QUOTE_MISMATCH'],
  );
  // Real text, one line past the end of the cited range, and one line before its start.
  await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 10, endLine: 10, quote: 'app.listen(loadConfig().port);' }),
    ['QUOTE_MISMATCH'],
  );
  await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 11, endLine: 11, quote: 'export function start(): void {' }),
    ['QUOTE_MISMATCH'],
  );
  // Whitespace may be reshaped but not dropped: these are different tokens.
  await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'constapp=express();' }),
    ['QUOTE_MISMATCH'],
  );
  // Real text, but from another file.
  await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 1, endLine: 12, quote: 'return { port: 3000 };' }),
    ['QUOTE_MISMATCH'],
  );
  // Only whitespace may differ: a changed character is a different text.
  await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 6, endLine: 8, quote: "app.get('/healthz', (req, res) => {" }),
    ['QUOTE_MISMATCH'],
  );
  // Elided text is not a quote.
  const rejected = await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 6, endLine: 8, quote: "app.get('/health', ... });" }),
    ['QUOTE_MISMATCH'],
  );
  assert.match(rejected.reasons[0]!.message, /does not appear in "src\/server\.ts" lines 6-8/);
});

test('rejects secrets files, whether or not they exist, without reading them', async () => {
  for (const file of ['.env', './.env', 'config/secrets.yml', 'deploy/id_rsa', '.npmrc']) {
    const rejected = await expectRejected(inferred({ file, startLine: 1, endLine: 1, quote: `API_KEY=${SECRET}` }), [
      'SENSITIVE_FILE',
    ]);
    assert.deepEqual(reads, [], `"${file}" must not be read`);
    assert.ok(!JSON.stringify(rejected.reasons).includes(SECRET));
  }
  // The same holds for claims produced by code.
  await expectRejected(
    { id: 's1', text: 'Reads API_KEY.', source: 'static', evidence: [{ file: '.env', startLine: 1, endLine: 1 }] },
    ['SENSITIVE_FILE'],
  );
});

test('rejects evidence that cites more lines than the limit', async () => {
  const quote = 'export const value0 = 0;';

  const overDefault = await expectRejected(inferred({ file: 'src/long.ts', startLine: 1, endLine: 41, quote }), [
    'TOO_MANY_LINES',
  ]);
  assert.match(overDefault.reasons[0]!.message, /cites 41 lines; the limit is 40/);
  await expectRejected(inferred({ file: 'src/long.ts', startLine: 1, endLine: 100, quote }), ['TOO_MANY_LINES']);

  // Exactly at the limit is fine, and the limit is configurable.
  const atLimit = await validate([inferred({ file: 'src/long.ts', startLine: 1, endLine: 40, quote })]);
  assert.equal(atLimit.accepted.length, 1);
  await expectRejected(inferred({ file: 'src/long.ts', startLine: 1, endLine: 6, quote }), ['TOO_MANY_LINES'], {
    limits: { maxLines: 5 },
  });
});

// ---- other rules ----

test('rejects binary and oversized files, which have no readable lines', async () => {
  for (const file of ['logo.png', 'big.txt']) {
    await expectRejected(inferred({ file, startLine: 1, endLine: 1, quote: 'xxxxxxxxxxxx' }), ['FILE_NOT_READABLE']);
    assert.deepEqual(reads, []);
  }
});

test('rejects an inferred claim without a quote, and quotes too short to identify code', async () => {
  await expectRejected(inferred({ file: 'src/server.ts', startLine: 6, endLine: 8 }), ['QUOTE_REQUIRED']);
  await expectRejected(inferred({ file: 'src/server.ts', startLine: 6, endLine: 8, quote: '   ' }), ['QUOTE_REQUIRED']);
  // Both really are in the cited lines, and would match almost anywhere.
  await expectRejected(inferred({ file: 'src/server.ts', startLine: 6, endLine: 8, quote: '});' }), ['QUOTE_TOO_SHORT']);
  await expectRejected(inferred({ file: 'src/server.ts', startLine: 6, endLine: 8, quote: '( r e s )' }), [
    'QUOTE_TOO_SHORT',
  ]);
});

test('a quote on a static claim is optional but checked when given', async () => {
  await expectRejected(
    { id: 's1', text: 'x', source: 'static', evidence: [{ file: 'src/server.ts', startLine: 1, endLine: 1, quote: "import koa from 'koa';" }] },
    ['QUOTE_MISMATCH'],
  );
});

test('rejects static and inferred claims without evidence, and inferred claims without a runId', async () => {
  await expectRejected({ id: 's1', text: 'x', source: 'static', evidence: [] }, ['EVIDENCE_REQUIRED']);
  await expectRejected({ id: 's1', text: 'x', source: 'static' }, ['EVIDENCE_REQUIRED']);
  await expectRejected({ id: 'i1', text: 'x', source: 'inferred', runId: 'run-1', evidence: [] }, ['EVIDENCE_REQUIRED']);
  await expectRejected(
    inferred({ file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'const app = express();' }, { runId: undefined }),
    ['RUN_ID_REQUIRED'],
  );
});

test('a submitter can be limited to some sources, so a model cannot declare its claims verified', async () => {
  const evidence = { file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'const app = express();' };
  const options: ValidateOptions = { allowedSources: ['inferred'] };

  await expectRejected({ id: 'v1', text: 'npm start works.', source: 'verified' }, ['SOURCE_NOT_ALLOWED'], options);
  await expectRejected({ id: 's1', text: 'x', source: 'static', evidence: [evidence] }, ['SOURCE_NOT_ALLOWED'], options);
  assert.equal((await validate([inferred(evidence)], options)).accepted.length, 1);
});

test('rejects input that is not shaped like a claim', async () => {
  const evidence = { file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'const app = express();' };

  for (const input of [null, 'a claim', 42, [inferred(evidence)]]) {
    await expectRejected(input, ['MALFORMED']);
  }
  await expectRejected(inferred(evidence, { id: undefined }), ['MALFORMED']);
  await expectRejected(inferred(evidence, { id: 'has spaces' }), ['MALFORMED']);
  await expectRejected(inferred(evidence, { id: '../x' }), ['MALFORMED']);
  await expectRejected(inferred(evidence, { text: '   ' }), ['MALFORMED']);
  await expectRejected(inferred(evidence, { source: 'guessed' }), ['MALFORMED']);
  await expectRejected(inferred(evidence, { runId: 7 }), ['MALFORMED']);
  await expectRejected(inferred(evidence, { evidence: 'src/server.ts:4' }), ['MALFORMED']);

  await expectRejected(inferred('src/server.ts:4'), ['MALFORMED']);
  await expectRejected(inferred({ ...evidence, file: '' }), ['MALFORMED']);
  await expectRejected(inferred({ ...evidence, startLine: '4' }), ['MALFORMED']);
  await expectRejected(inferred({ ...evidence, endLine: 4.5 }), ['MALFORMED']);
  await expectRejected(inferred({ ...evidence, endLine: undefined }), ['MALFORMED']);
  await expectRejected(inferred({ ...evidence, quote: ['const app'] }), ['MALFORMED']);
});

test('rejects a repeated id, within a batch and against earlier submissions', async () => {
  const evidence = { file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'const app = express();' };

  const result = await validate([inferred(evidence), inferred(evidence, { text: 'Second with the same id.' })]);
  assert.deepEqual(result.accepted.map((claim) => claim.text), ['The server exposes a health endpoint.']);
  assert.deepEqual(result.rejected.map((claim) => claim.reasons.map((reason) => reason.code)), [['DUPLICATE_ID']]);

  await expectRejected(inferred(evidence), ['DUPLICATE_ID'], { existingIds: new Set(['c1']) });
});

test('one bad evidence entry rejects the whole claim, and every problem is reported at once', async () => {
  const rejected = await expectRejected(
    {
      id: 'c1',
      text: 'The server reads its port from the config.',
      source: 'inferred',
      evidence: [
        { file: 'src/server.ts', startLine: 11, endLine: 11, quote: 'app.listen(loadConfig().port);' }, // fine
        { file: 'src/config.ts', startLine: 2, endLine: 9, quote: 'return { port: 3000 };' },
        { file: 'src/long.ts', startLine: 1, endLine: 60, quote: 'export const nothing = 0;' },
        { file: 'src/gone.ts', startLine: 1, endLine: 1, quote: 'export const gone = 0;' },
      ],
    },
    ['RUN_ID_REQUIRED', 'LINE_OUT_OF_RANGE', 'TOO_MANY_LINES', 'QUOTE_MISMATCH', 'FILE_NOT_FOUND'],
  );

  assert.deepEqual(rejected.reasons.map((reason) => reason.evidenceIndex), [undefined, 1, 2, 2, 3]);
  assert.equal(rejected.id, 'c1');
  assert.equal(rejected.text, 'The server reads its port from the config.');
  assert.equal(rejected.source, 'inferred');
});

test('accepted and rejected claims are returned separately, each in input order', async () => {
  const good = { file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'const app = express();' };
  const bad = { file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'const app = fastify();' };

  const result = await validate([
    inferred(good, { id: 'a' }),
    inferred(bad, { id: 'b' }),
    inferred(good, { id: 'c' }),
    inferred(bad, { id: 'd' }),
  ]);

  assert.deepEqual(result.accepted.map((claim) => claim.id), ['a', 'c']);
  assert.deepEqual(result.rejected.map((claim) => claim.id), ['b', 'd']);
});

test('what is kept of a rejected claim is bounded', async () => {
  const rejected = await expectRejected(
    inferred({ file: 'src/gone.ts', startLine: 1, endLine: 1, quote: 'x'.repeat(50_000) }, { text: 'y'.repeat(50_000) }),
    ['FILE_NOT_FOUND'],
  );
  assert.ok(JSON.stringify(rejected).length < 1000);
});

// ---- graphs ----

test('a graph keeps only nodes and edges whose claims were accepted', () => {
  const graph: Graph = {
    id: 'architecture',
    kind: 'architecture',
    nodes: [
      { id: 'api', label: 'API', claimId: 'n-api' },
      { id: 'db', label: 'Database', claimId: 'n-db' },
      { id: 'queue', label: 'Queue', claimId: 'n-queue' }, // claim rejected
      { id: 'routes', label: 'Routes', claimId: 'n-routes', parent: 'api' },
      { id: 'worker', label: 'Worker', claimId: 'n-worker', parent: 'queue' }, // parent goes away
    ],
    edges: [
      { id: 'e1', from: 'api', to: 'db', claimId: 'e-api-db' },
      { id: 'e2', from: 'routes', to: 'db', claimId: 'e-routes-db' }, // claim rejected
      { id: 'e3', from: 'api', to: 'queue', claimId: 'e-api-queue' }, // target node goes away
      { id: 'e4', from: 'api', to: 'nowhere', claimId: 'e-api-db' }, // target never existed
      { id: 'e5', from: 'worker', to: 'db', claimId: 'e-worker-db' },
    ],
  };
  const accepted = new Set(['n-api', 'n-db', 'n-routes', 'n-worker', 'e-api-db', 'e-api-queue', 'e-worker-db']);

  const { graph: pruned, dropped } = pruneGraph(graph, accepted);

  assert.deepEqual(pruned.nodes, [
    { id: 'api', label: 'API', claimId: 'n-api' },
    { id: 'db', label: 'Database', claimId: 'n-db' },
    { id: 'routes', label: 'Routes', claimId: 'n-routes', parent: 'api' },
    { id: 'worker', label: 'Worker', claimId: 'n-worker' },
  ]);
  assert.deepEqual(pruned.edges.map((edge) => edge.id), ['e1', 'e5']);
  assert.deepEqual(dropped, { nodes: 1, edges: 3 });
  assert.equal(graph.nodes.length, 5, 'the input graph is not modified');
});

test('a graph with nothing accepted is empty', () => {
  const graph: Graph = {
    id: 'g',
    kind: 'flow',
    nodes: [{ id: 'a', label: 'A', claimId: 'x' }],
    edges: [{ id: 'e', from: 'a', to: 'a', claimId: 'y' }],
  };
  const { graph: pruned, dropped } = pruneGraph(graph, new Set());
  assert.deepEqual([pruned.nodes, pruned.edges], [[], []]);
  assert.deepEqual(dropped, { nodes: 1, edges: 1 });
});

// ---- whole-file evidence ----

function staticClaim(evidence: unknown) {
  return { id: 's1', text: 'The repository has this file.', source: 'static', evidence: [evidence] };
}

test('a static claim may cite a file as a whole, including files that cannot be read', async () => {
  for (const file of ['src/server.ts', 'logo.png', 'big.txt', './src/config.ts']) {
    const result = await validate([staticClaim({ file })]);
    assert.deepEqual(result.rejected, [], file);
    assert.deepEqual(result.accepted[0]?.evidence, [{ file: file.replace(/^\.\//, '') }]);
    assert.deepEqual(reads, [], 'existence is checked against the file list alone');
  }
});

test('whole-file evidence still has to name a file of the snapshot that is not a secrets file', async () => {
  await expectRejected(staticClaim({ file: 'src/missing.ts' }), ['FILE_NOT_FOUND']);
  await expectRejected(staticClaim({ file: 'src' }), ['FILE_NOT_FOUND']);
  await expectRejected(staticClaim({ file: '../repo/src/server.ts' }), ['FILE_NOT_FOUND']);
  await expectRejected(staticClaim({ file: '.env' }), ['SENSITIVE_FILE']);
  await expectRejected(staticClaim({ file: 'config/secrets.yml' }), ['SENSITIVE_FILE']);
});

test('only static claims may leave the line numbers out', async () => {
  // A model must always point at lines: "see this file" proves nothing about what it read.
  await expectRejected(inferred({ file: 'src/server.ts', quote: 'const app = express();' }), ['MALFORMED']);
  await expectRejected(inferred({ file: 'src/server.ts' }), ['MALFORMED']);
  await expectRejected(
    { id: 'v1', text: 'The server starts.', source: 'verified', evidence: [{ file: 'src/server.ts' }] },
    ['MALFORMED'],
  );
});

test('whole-file evidence is all or nothing: one line number or a quote is malformed', async () => {
  await expectRejected(staticClaim({ file: 'src/server.ts', startLine: 1 }), ['MALFORMED']);
  await expectRejected(staticClaim({ file: 'src/server.ts', endLine: 1 }), ['MALFORMED']);
  await expectRejected(staticClaim({ file: 'src/server.ts', quote: 'const app = express();' }), ['MALFORMED']);
});

// ---- graph nodes that stand for a path ----

test('a node that stands for a path is kept only when the snapshot has that path', () => {
  const graph: Graph = {
    id: 'dependencies',
    kind: 'dependencies',
    nodes: [
      { id: 'd:src', label: 'src', path: 'src', kind: 'directory' },
      { id: 'f:src/server.ts', label: 'server.ts', path: 'src/server.ts', kind: 'file', parent: 'd:src' },
      { id: 'f:src/config.ts', label: 'config.ts', path: 'src/config.ts', kind: 'file', parent: 'd:src' },
      { id: 'f:logo.png', label: 'logo.png', path: 'logo.png', kind: 'file' }, // binary, but it exists
      { id: 'f:src/ghost.ts', label: 'ghost.ts', path: 'src/ghost.ts', kind: 'file' }, // no such file
      { id: 'f:.env', label: '.env', path: '.env', kind: 'file' }, // secrets file
      { id: 'd:lib', label: 'lib', path: 'lib', kind: 'directory' }, // no such directory
      { id: 'x:src', label: 'src', path: 'src', kind: 'file' }, // a directory, not a file
      { id: 'y:src/server.ts', label: 'server.ts', path: 'src/server.ts', kind: 'directory' }, // a file, not a directory
      { id: 'no-kind', label: 'server.ts', path: 'src/server.ts' },
      { id: 'both', label: 'both', path: 'src/server.ts', kind: 'file', claimId: 'c-ok' },
      { id: 'neither', label: 'neither' },
    ],
    edges: [
      { id: 'e1', from: 'f:src/server.ts', to: 'f:src/config.ts', claimId: 'c-ok' },
      { id: 'e2', from: 'f:src/server.ts', to: 'f:src/ghost.ts', claimId: 'c-ok' },
      { id: 'e3', from: 'f:src/config.ts', to: 'f:src/server.ts', claimId: 'c-rejected' },
    ],
  };

  const { graph: pruned, dropped } = pruneGraph(graph, new Set(['c-ok']), snapshot);

  assert.deepEqual(
    pruned.nodes.map((node) => node.id),
    ['d:src', 'f:src/server.ts', 'f:src/config.ts', 'f:logo.png'],
  );
  assert.deepEqual(pruned.edges.map((edge) => edge.id), ['e1']);
  assert.deepEqual(dropped, { nodes: 8, edges: 2 });
});

test('without a snapshot to check against, nodes that stand for a path are dropped', () => {
  const graph: Graph = {
    id: 'dependencies',
    kind: 'dependencies',
    nodes: [{ id: 'f:src/server.ts', label: 'server.ts', path: 'src/server.ts', kind: 'file' }],
    edges: [],
  };
  assert.deepEqual(pruneGraph(graph, new Set()).graph.nodes, []);
});
