import assert from 'node:assert/strict';
import { existsSync, promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import type { ConfigService } from '@fsiaonma/elpis/nest';
import { RepoError } from '../../repo/errors';
import { AnalysisService } from './analysis.service';
import { AnalysisMeta, AnalysisStore } from './analysis.store';

let tmp: string;
let project: string;
let counter = 0;
const originalIp = process.env.IP;

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-service-')));
  project = path.join(tmp, 'project');
  await fs.mkdir(project);
  await fs.writeFile(path.join(project, 'a.ts'), "import { b } from './b';\nexport const a = b;\n");
  await fs.writeFile(path.join(project, 'b.ts'), 'export const b = 1;\n');
});

afterEach(() => {
  if (originalIp === undefined) {
    delete process.env.IP;
  } else {
    process.env.IP = originalIp;
  }
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

/** A service with its own data directory and the given `repomap` settings. */
function setup(repomap: Record<string, unknown> = {}) {
  counter += 1;
  const dataDir = path.join(tmp, `data${counter}`);
  const values: Record<string, unknown> = { 'repomap.dataDir': dataDir };
  for (const [key, value] of Object.entries(repomap)) {
    values[`repomap.${key}`] = value;
  }
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
  const store = new AnalysisStore(config);
  return { dataDir, store, service: new AnalysisService(config, store) };
}

async function waitUntilSettled(store: AnalysisStore, id: string): Promise<AnalysisMeta> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const meta = await store.get(id);
    if (meta && meta.status !== 'running') {
      return meta;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`analysis ${id} did not settle`);
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof RepoError, `expected RepoError, got ${String(error)}`);
    assert.equal(error.code, code);
    return true;
  });
}

test('a local path on loopback is recorded as running, then done with a snapshot', async () => {
  process.env.IP = '127.0.0.1';
  const { dataDir, store, service } = setup();

  const created = await service.create(project);
  assert.equal(created.status, 'running');
  assert.equal(created.stage, 'fetch');
  assert.equal(created.source, 'local');
  assert.equal(created.repoName, 'project');
  assert.equal(created.input, project);

  const settled = await waitUntilSettled(store, created.id);
  assert.equal(settled.status, 'done');
  assert.equal(settled.error, undefined);
  assert.deepEqual((await store.list()).map((meta) => meta.id), [created.id]);
  assert.ok(existsSync(path.join(dataDir, 'repos', created.id, 'snapshot.json')));
  assert.ok(existsSync(path.join(dataDir, 'repos', created.id, 'files', 'a.ts')));
});

test('a finished analysis has a report with the static parts, and says what is not there', async () => {
  process.env.IP = '127.0.0.1';
  const { store, service } = setup();

  const created = await service.create(project, 'zh');
  assert.equal(await store.getReport(created.id), null, 'no report before the analysis is done');
  const settled = await waitUntilSettled(store, created.id);
  assert.equal(settled.stage, 'static');
  assert.deepEqual(settled.claims, { static: 1, inferred: 0, verified: 0, rejected: 0 });

  const report = await store.getReport(created.id);
  assert.ok(report);
  assert.equal(report.id, created.id);
  assert.equal(report.language, 'zh');
  assert.equal(report.repo.source, 'local');
  assert.equal(report.repo.path, project);
  assert.deepEqual(report.stats.claims, { static: 1, inferred: 0, verified: 0 });

  assert.equal(report.sections.stack.status, 'ready');
  assert.equal(report.sections.structure.status, 'ready');
  assert.equal(report.sections.structure.data?.totals.files, 2);
  assert.equal(report.sections.dependencies.status, 'ready');
  assert.deepEqual(report.sections.dependencies.graphIds, ['dependencies']);
  assert.deepEqual(
    report.graphs[0]?.edges.map((edge) => [edge.from, edge.to]),
    [['f:a.ts', 'f:b.ts']],
  );
  assert.deepEqual(report.claims[0]?.evidence, [{ file: 'a.ts', startLine: 1, endLine: 1 }]);
  assert.equal(report.snippets[0]?.lines[0], "import { b } from './b';");

  for (const key of ['architecture', 'flows', 'setup'] as const) {
    assert.equal(report.sections[key].status, 'unavailable');
    assert.ok(report.sections[key].reason);
  }
});

test('a local path is refused when the server listens beyond loopback', async () => {
  for (const ip of ['0.0.0.0', undefined]) {
    if (ip === undefined) {
      delete process.env.IP;
    } else {
      process.env.IP = ip;
    }
    const { store, service } = setup();

    await rejectsWith(service.create(project), 'LOCAL_PATH_NOT_ALLOWED');
    assert.deepEqual(await store.list(), [], 'a refused request must not leave a record');
  }
});

test('localRoots allows listed directories on any address and nothing else', async () => {
  process.env.IP = '0.0.0.0';
  const { store, service } = setup({ localRoots: [project] });

  const created = await service.create(project);
  assert.equal((await waitUntilSettled(store, created.id)).status, 'done');
  await rejectsWith(service.create(tmp), 'LOCAL_PATH_NOT_ALLOWED');
});

test('invalid input is rejected before anything is recorded', async () => {
  process.env.IP = '127.0.0.1';
  const { store, service } = setup();

  await rejectsWith(service.create('https://gitlab.com/a/b'), 'INVALID_INPUT');
  await rejectsWith(service.create(path.join(tmp, 'missing')), 'INVALID_INPUT');
  assert.deepEqual(await store.list(), []);
});

test('a repository over the configured limit ends as failed with the reason and no snapshot', async () => {
  process.env.IP = '127.0.0.1';
  const { dataDir, store, service } = setup({ limits: { maxFiles: 1 } });

  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);

  assert.equal(settled.status, 'failed');
  assert.equal(settled.error?.code, 'TOO_MANY_FILES');
  assert.match(settled.error?.message ?? '', /2 files/);
  assert.match(settled.error?.message ?? '', /limit is 1/);
  assert.equal(existsSync(path.join(dataDir, 'repos', created.id)), false);
});

test('an analysis left running by a previous process is marked as interrupted at startup', async () => {
  const { store, service } = setup();
  const now = new Date().toISOString();
  const base: AnalysisMeta = {
    id: store.newId(),
    input: project,
    repoName: 'project',
    source: 'local',
    language: 'en',
    commit: null,
    dirty: null,
    status: 'running',
    stage: 'fetch',
    createdAt: now,
    updatedAt: now,
  };
  const finished: AnalysisMeta = { ...base, id: store.newId(), status: 'done' };
  await store.save(base);
  await store.save(finished);

  await service.onModuleInit();

  const interrupted = await store.get(base.id);
  assert.equal(interrupted?.status, 'failed');
  assert.equal(interrupted?.error?.code, 'INTERRUPTED');
  assert.equal((await store.get(finished.id))?.status, 'done');
});

test('ids that are not analysis ids never reach the file system', async () => {
  const { store } = setup();
  assert.equal(await store.get('../../etc'), null);
  assert.throws(() => store.snapshotDir('../../etc'));
});
