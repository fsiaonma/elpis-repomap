import assert from 'node:assert/strict';
import { ChildProcess } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import type { ConfigService } from '@fsiaonma/elpis/nest';
import type { ArchitectureData, FlowsData } from '../../evidence/types';
import { RepoError } from '../../repo/errors';
import readFile from '../../skills/read-file.skill';
import submitClaims from '../../skills/submit-claims.skill';
import submitFlow from '../../skills/submit-flow.skill';
import submitTranslations from '../../skills/submit-translations.skill';
import { AgentRunner, AgentRunOutcome, AgentRunRequest } from './agent-runner';
import { AnalysisService } from './analysis.service';
import type { SetupData } from '../../evidence/types';
import { AnalysisMeta, AnalysisStore } from './analysis.store';
import { ProgressEvent, ProgressHub } from './progress';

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
function setup(repomap: Record<string, unknown> = {}, runner?: AgentRunner) {
  counter += 1;
  const dataDir = path.join(tmp, `data${counter}`);
  const values: Record<string, unknown> = { 'repomap.dataDir': dataDir };
  for (const [key, value] of Object.entries(repomap)) {
    values[`repomap.${key}`] = value;
  }
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
  const store = new AnalysisStore(config);
  const hub = new ProgressHub();
  return { dataDir, store, hub, service: new AnalysisService(config, store, runner, hub) };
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

// ---- the part of the pipeline that a model writes ----

/**
 * Stands in for the model: runs a script that calls the real skills the way
 * elpis does, with the run context the pipeline passed.
 */
type Script = (call: (skill: typeof readFile, input: unknown) => Promise<unknown>) => Promise<Partial<AgentRunOutcome>>;

interface TranslationItem {
  id: string;
  label?: string;
  text: string;
}
type TranslateScript = (
  items: TranslationItem[],
  submit: (input: unknown) => Promise<unknown>,
) => Promise<Partial<AgentRunOutcome>>;

/** A translation that passes the check: Chinese, with the code of the original still in it. */
const inChinese = (item: TranslationItem): TranslationItem => ({
  id: item.id,
  ...(item.label !== undefined ? { label: `译·${item.label}` } : {}),
  text: `译文：${item.text}`,
});
const translateAll: TranslateScript = async (items, submit) => {
  await submit({ items: items.map(inChinese) });
  return {};
};

class ScriptedRunner extends AgentRunner {
  readonly requests: AgentRunRequest[] = [];

  constructor(
    private readonly script: Script,
    private readonly ready = true,
    /** What the flow tracer does. By default it looks and submits nothing. */
    private readonly flowScript: Script = async () => ({}),
    /** What the translator does with the items it is given. By default it translates all of them. */
    private readonly translate: TranslateScript = translateAll,
  ) {
    super();
  }

  model() {
    return { ready: this.ready, model: 'scripted-1', endpoint: 'models.example.com' };
  }

  async run(request: AgentRunRequest): Promise<AgentRunOutcome> {
    this.requests.push(request);
    if (request.agent === 'translator') {
      const ctx = { runId: 'run-44', agentName: request.agent, context: request.context };
      const items = JSON.parse(request.input.slice(request.input.indexOf('\n\n') + 2)) as TranslationItem[];
      const result = await this.translate(items, (input) => submitTranslations.execute(input, ctx));
      return { ended: 'completed', durationMs: 5, modelCalls: 2, skillCalls: 1, runId: 'run-44', ...result };
    }
    const flows = request.agent === 'flow-tracer';
    const ctx = { runId: flows ? 'run-43' : 'run-42', agentName: request.agent, context: request.context };
    const result = await (flows ? this.flowScript : this.script)((skill, input) => skill.execute(input, ctx));
    return { ended: 'completed', durationMs: 5, modelCalls: 3, skillCalls: 4, ...result };
  }
}

const componentA = {
  kind: 'component',
  id: 'a',
  label: 'Module A',
  text: 'Exports a, built from b.',
  evidence: [{ file: 'a.ts', startLine: 2, endLine: 2, quote: 'export const a = b;' }],
};
const componentB = {
  kind: 'component',
  id: 'b',
  label: 'Module B',
  text: 'Exports b.',
  evidence: [{ file: 'b.ts', startLine: 1, endLine: 1, quote: 'export const b = 1;' }],
};
const aImportsB = {
  kind: 'relation',
  id: 'a-b',
  from: 'a',
  to: 'b',
  label: 'imports',
  text: 'A imports b from B.',
  evidence: [{ file: 'a.ts', startLine: 1, endLine: 1, quote: "import { b } from './b';" }],
};
const fabricated = {
  kind: 'component',
  id: 'cache',
  label: 'Cache',
  text: 'Caches results in Redis.',
  evidence: [{ file: 'a.ts', startLine: 1, endLine: 2, quote: 'const cache = new Redis();' }],
};

test('with a model, the report gets an architecture graph in which every node and edge has checked evidence', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(async (call) => {
    await call(readFile, { path: 'a.ts' });
    await call(submitClaims, { claims: [componentA, componentB, aImportsB, fabricated] });
    return {
      runId: 'run-42',
      usage: { inputTokens: 900, outputTokens: 100, totalTokens: 1000 },
      record: { agentName: 'architect', input: 'task', steps: [{ type: 'plan' }], output: 'done' },
    };
  });
  const { store, service } = setup({}, runner);

  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);
  assert.equal(settled.status, 'done');
  assert.equal(settled.stage, 'agents');
  assert.deepEqual(settled.claims, { static: 1, inferred: 3, verified: 0, rejected: 1 });

  // The model is told what to do, and nothing about the repository: it has to read it.
  // The translator comes last and is given what the others wrote, not the repository.
  assert.deepEqual(runner.requests.map((request) => request.agent), ['architect', 'flow-tracer', 'translator']);
  assert.equal(runner.requests[0]?.agent, 'architect');
  assert.deepEqual(runner.requests[0]?.context, { analysisId: created.id });
  assert.ok(!runner.requests[0]?.input.includes(project));

  const report = await store.getReport(created.id);
  assert.ok(report);
  const section = report.sections.architecture;
  assert.equal(section.status, 'ready');
  assert.deepEqual(section.graphIds, ['architecture']);
  assert.deepEqual(section.claimIds, ['arch:a', 'arch:b', 'arch:a-b']);

  const data = section.data as ArchitectureData;
  assert.equal(data.components, 2);
  assert.equal(data.relations, 1);
  assert.deepEqual(data.submissions, { submitted: 4, accepted: 3, rejected: 1, corrected: 0 });
  assert.deepEqual(data.run, {
    agent: 'architect',
    ended: 'completed',
    durationMs: 5,
    modelCalls: 3,
    skillCalls: 4,
    runId: 'run-42',
    model: 'scripted-1',
    endpoint: 'models.example.com',
    usage: { inputTokens: 900, outputTokens: 100, totalTokens: 1000 },
  });
  assert.deepEqual(report.stats.usage, { inputTokens: 900, outputTokens: 100, totalTokens: 1000 });

  // What the run did is kept with the analysis, so the claims can be traced back without any other record.
  assert.deepEqual(await store.getRun(created.id, 'run-42'), {
    runId: 'run-42',
    agentName: 'architect',
    input: 'task',
    steps: [{ type: 'plan' }],
    output: 'done',
  });
  assert.equal(await store.getRun(created.id, '../meta'), null);
  assert.equal(await store.getRun(created.id, 'run-43'), null);
  assert.deepEqual(report.stats.claims, { static: 1, inferred: 3, verified: 0 });
  assert.equal(report.stats.rejected, 1);

  const graph = report.graphs.find((candidate) => candidate.id === 'architecture');
  assert.ok(graph);
  assert.deepEqual(graph.nodes.map((node) => node.label), ['Module A', 'Module B']);
  assert.deepEqual(graph.edges.map((edge) => [edge.from, edge.to, edge.label]), [['c:a', 'c:b', 'imports']]);

  // Every node and every edge: an inferred claim with a trace, lines that exist, and the code embedded in the report.
  const claims = new Map(report.claims.map((claim) => [claim.id, claim]));
  for (const claimId of [...graph.nodes.map((node) => node.claimId), ...graph.edges.map((edge) => edge.claimId)]) {
    const claim = claims.get(claimId ?? '');
    assert.ok(claim, `claim ${claimId} is in the report`);
    assert.equal(claim.source, 'inferred');
    assert.equal(claim.runId, 'run-42');
    assert.ok(claim.evidence.length > 0);
    for (const evidence of claim.evidence) {
      const snippet = report.snippets.find(
        (candidate) =>
          candidate.file === evidence.file &&
          candidate.startLine <= (evidence.startLine ?? 0) &&
          candidate.endLine >= (evidence.endLine ?? 0),
      );
      assert.ok(snippet, `the report embeds ${evidence.file}:${evidence.startLine}`);
      const cited = snippet.lines
        .slice((evidence.startLine ?? 0) - snippet.startLine, (evidence.endLine ?? 0) - snippet.startLine + 1)
        .join('\n');
      assert.ok(cited.includes(evidence.quote ?? '\0'), 'the quote is in the embedded lines');
    }
  }

  // The fabricated component is counted and listed as rejected, and is nowhere else.
  assert.deepEqual(report.rejected.map((entry) => [entry.id, entry.section, entry.reasons[0]?.code]), [
    ['arch:cache', 'architecture', 'QUOTE_MISMATCH'],
  ]);
  assert.ok(!claims.has('arch:cache'));
  assert.ok(!JSON.stringify({ graphs: report.graphs, claims: report.claims, sections: report.sections }).includes('Redis'));

  // The session ends with the analysis: the skills no longer answer for it.
  await assert.rejects(readFile.execute({ path: 'a.ts' }, { context: { analysisId: created.id } }), /only works during an analysis/);
});

test('without a model key the parts that need a model say so, and no model is called', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(async () => {
    throw new Error('must not be called');
  }, false);
  const { store, service } = setup({}, runner);

  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);
  assert.equal(settled.status, 'done');
  assert.equal(settled.stage, 'static');
  assert.equal(runner.requests.length, 0);

  const report = await store.getReport(created.id);
  assert.equal(report?.sections.architecture.status, 'unavailable');
  assert.match(report?.sections.architecture.reason ?? '', /no model is configured/i);
  assert.equal(report?.sections.dependencies.status, 'ready');
  assert.equal(report?.stats.usage, undefined);
});

test('a model run that fails leaves the reason in its part and the rest of the report intact', async () => {
  process.env.IP = '127.0.0.1';
  for (const runner of [
    new ScriptedRunner(async () => ({ ended: 'error', error: '401 Incorrect API key provided' })),
    new ScriptedRunner(async () => {
      throw new Error('unexpected');
    }),
  ]) {
    const { store, service } = setup({}, runner);
    const created = await service.create(project, 'zh');
    const settled = await waitUntilSettled(store, created.id);
    assert.equal(settled.status, 'done');

    const report = await store.getReport(created.id);
    assert.ok(report);
    assert.equal(report.sections.architecture.status, 'failed');
    assert.match(report.sections.architecture.reason ?? '', /模型运行失败/);
    assert.deepEqual(report.sections.architecture.graphIds, []);
    assert.equal(report.graphs.length, 1, 'only the dependency graph');
    assert.equal(report.sections.stack.status, 'ready');
    assert.equal(report.sections.dependencies.status, 'ready');
    assert.deepEqual(report.stats.claims, { static: 1, inferred: 0, verified: 0 });
  }
});

test('a model that submits nothing valid gets no graph, and the report says how many claims were rejected', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(async (call) => {
    await call(submitClaims, { claims: [fabricated] });
    return { runId: 'run-42' };
  });
  const { store, service } = setup({}, runner);
  const created = await service.create(project);
  await waitUntilSettled(store, created.id);

  const report = await store.getReport(created.id);
  assert.ok(report);
  assert.equal(report.sections.architecture.status, 'failed');
  assert.match(report.sections.architecture.reason ?? '', /1 submitted claim was rejected/);
  assert.equal(report.stats.rejected, 1);
  assert.equal(report.stats.claims.inferred, 0);
  assert.ok(!report.graphs.some((graph) => graph.id === 'architecture'));
});

test('what was accepted before a run was cut short is kept', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(async (call) => {
    await call(submitClaims, { claims: [componentA] });
    // A run stopped at the time limit has no result, so no run id of its own.
    return { ended: 'timeout', runId: undefined };
  });
  const { store, service } = setup({}, runner);
  const created = await service.create(project);
  await waitUntilSettled(store, created.id);

  const report = await store.getReport(created.id);
  assert.ok(report);
  const section = report.sections.architecture;
  assert.equal(section.status, 'ready');
  const data = section.data as ArchitectureData;
  assert.equal(data.run.ended, 'timeout');
  assert.equal(data.run.runId, 'run-42', 'taken from the run the claims were submitted in');
  assert.equal(data.components, 1);
});

test('limits from the configuration reach the skills', async () => {
  process.env.IP = '127.0.0.1';
  const seen: unknown[] = [];
  const runner = new ScriptedRunner(async (call) => {
    seen.push(await call(readFile, { path: 'a.ts' }));
    seen.push(await call(submitClaims, { claims: [aImportsB, { ...componentA, evidence: [{ file: 'a.ts', startLine: 1, endLine: 2, quote: 'export const a = b;' }] }] }));
    return {};
  });
  const { store, service } = setup({ agents: { reading: { maxLines: 1 }, evidence: { maxLines: 1 } } }, runner);
  const created = await service.create(project);
  await waitUntilSettled(store, created.id);

  assert.equal((seen[0] as { endLine: number }).endLine, 1);
  assert.match(JSON.stringify(seen[1]), /cites 2 lines; the limit is 1/);
});

// ---- flows ----

const quoteA = [{ file: 'a.ts', startLine: 2, endLine: 2, quote: 'export const a = b;' }];
const quoteImport = [{ file: 'a.ts', startLine: 1, endLine: 1, quote: "import { b } from './b';" }];
const quoteB = [{ file: 'b.ts', startLine: 1, endLine: 1, quote: 'export const b = 1;' }];
const flowA = { kind: 'flow', id: 'load', label: 'Load a', text: 'Starts where a is exported.', evidence: quoteA };
const step = (id: string, order: number, evidence: unknown) => ({
  kind: 'step',
  id,
  flow: 'load',
  order,
  label: `Step ${id}`,
  text: `What happens in ${id}.`,
  evidence,
});
const invented = [{ file: 'b.ts', startLine: 1, endLine: 1, quote: 'await database.save(b);' }];

async function reportWithFlows(flowScript: Script) {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(async () => ({ runId: 'run-42' }), true, flowScript);
  const { store, service } = setup({}, runner);
  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);
  assert.equal(settled.status, 'done');
  const report = await store.getReport(created.id);
  assert.ok(report);
  return { report, runner, settled };
}

test('a traced flow starts at its entry, and every step and arrow has checked evidence', async () => {
  const { report, runner, settled } = await reportWithFlows(async (call) => {
    // Steps before their flow in the same call, and out of order: both are sorted out.
    await call(submitFlow, {
      claims: [step('use', 2, quoteImport), step('entry', 1, quoteA), flowA, step('define', 3, quoteB), step('store', 4, invented)],
    });
    return { runId: 'run-43', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } };
  });

  assert.equal(runner.requests[1]?.agent, 'flow-tracer');
  assert.match(runner.requests[1]?.input ?? '', /Trace the core flows/);

  const section = report.sections.flows;
  assert.equal(section.status, 'ready');
  const data = section.data as FlowsData;
  assert.deepEqual(data.flows, [{ id: 'load', graphId: 'flow:load', title: 'Load a', claimId: 'flow:load', steps: 3, gaps: 0 }]);
  assert.equal(data.incomplete, 0);
  assert.deepEqual(data.submissions, { submitted: 5, accepted: 4, rejected: 1, corrected: 0 });
  assert.equal(data.run.agent, 'flow-tracer');
  assert.equal(data.run.runId, 'run-43');

  const graph = report.graphs.find((candidate) => candidate.id === 'flow:load');
  assert.ok(graph);
  assert.equal(graph.kind, 'flow');
  assert.deepEqual(graph.nodes.map((node) => node.label), ['1. Step entry', '2. Step use', '3. Step define']);
  // An arrow rests on the claim of the step it points to.
  assert.deepEqual(
    graph.edges.map((edge) => [edge.from, edge.to, edge.claimId]),
    [
      ['s:load:entry', 's:load:use', 'flow:use'],
      ['s:load:use', 's:load:define', 'flow:define'],
    ],
  );

  const claims = new Map(report.claims.map((claim) => [claim.id, claim]));
  for (const claimId of ['flow:load', ...graph.nodes.map((node) => node.claimId), ...graph.edges.map((edge) => edge.claimId)]) {
    const claim = claims.get(claimId ?? '');
    assert.ok(claim, `claim ${claimId} is in the report`);
    assert.equal(claim.source, 'inferred');
    assert.equal(claim.runId, 'run-43');
    for (const evidence of claim.evidence) {
      assert.ok(
        report.snippets.some(
          (snippet) =>
            snippet.file === evidence.file &&
            snippet.startLine <= (evidence.startLine ?? 0) &&
            snippet.endLine >= (evidence.endLine ?? 0),
        ),
        `the code of ${claimId} is embedded`,
      );
    }
  }

  // The invented step is nowhere in the report as a fact, and is counted.
  assert.ok(!claims.has('flow:store'));
  assert.deepEqual(
    report.rejected.map((item) => [item.id, item.section, item.reasons[0]?.code]),
    [['flow:store', 'flows', 'QUOTE_MISMATCH']],
  );
  assert.equal(report.stats.rejected, 1);
  assert.equal(settled.claims?.rejected, 1);
  assert.deepEqual(report.stats.usage, { inputTokens: 10, outputTokens: 5, totalTokens: 15 });
});

test('no arrow is drawn across a step that was rejected', async () => {
  const { report } = await reportWithFlows(async (call) => {
    await call(submitFlow, { claims: [flowA, step('entry', 1, quoteA), step('made-up', 2, invented), step('define', 3, quoteB)] });
    return { runId: 'run-43' };
  });

  const data = report.sections.flows.data as FlowsData;
  assert.equal(data.flows[0]?.steps, 2);
  assert.equal(data.flows[0]?.gaps, 1);
  const graph = report.graphs.find((candidate) => candidate.id === 'flow:load');
  assert.deepEqual(graph?.nodes.map((node) => node.label), ['1. Step entry', '3. Step define']);
  assert.deepEqual(graph?.edges, []);
});

test('a flow whose first step was rejected is not shown, and the part says why', async () => {
  const { report } = await reportWithFlows(async (call) => {
    await call(submitFlow, { claims: [flowA, step('entry', 1, invented), step('use', 2, quoteImport), step('define', 3, quoteB)] });
    return { runId: 'run-43' };
  });

  const section = report.sections.flows;
  assert.equal(section.status, 'failed');
  assert.match(section.reason ?? '', /1 flow was submitted, but its first step/);
  assert.match(section.reason ?? '', /1 submitted claim was rejected/);
  assert.deepEqual(section.graphIds, []);
  assert.deepEqual(section.claimIds, []);
  assert.ok(!report.graphs.some((graph) => graph.kind === 'flow'));
  assert.ok(!report.claims.some((claim) => claim.id.startsWith('flow:')), 'none of its claims is in the report');
  assert.equal((section.data as FlowsData).incomplete, 1);
});

test('a repository with nothing to trace gets a stated reason, not a flow', async () => {
  const { report } = await reportWithFlows(async (call) => {
    await call(readFile, { path: 'a.ts' });
    return { runId: 'run-43' };
  });

  const section = report.sections.flows;
  assert.equal(section.status, 'unavailable');
  assert.match(section.reason ?? '', /found no entry point/);
  assert.match(section.reason ?? '', /judgement, not a checked fact/);
  assert.deepEqual(section.graphIds, []);
  assert.ok(!report.graphs.some((graph) => graph.kind === 'flow'));
  assert.equal(report.stats.claims.inferred, 0);
  // The run that looked can still be replayed.
  assert.equal((section.data as FlowsData).run.runId, 'run-43');
});

test('a flow tracer that fails leaves the architecture standing', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(
    async (call) => {
      await call(submitClaims, { claims: [componentA, componentB, aImportsB] });
      return { runId: 'run-42' };
    },
    true,
    async () => ({ ended: 'error', error: '429 quota exceeded' }),
  );
  const { store, service } = setup({}, runner);
  const created = await service.create(project);
  await waitUntilSettled(store, created.id);
  const report = await store.getReport(created.id);
  assert.ok(report);

  assert.equal(report.sections.architecture.status, 'ready');
  assert.equal(report.sections.flows.status, 'failed');
  assert.match(report.sections.flows.reason ?? '', /The model run failed: 429 quota exceeded/);
  assert.equal(report.stats.claims.inferred, 3);
});

test('each agent can only submit its own kinds of claim', async () => {
  const answers: unknown[] = [];
  const { report } = await reportWithFlows(async (call) => {
    answers.push(await call(submitFlow, { claims: [componentA] }));
    return { runId: 'run-43' };
  });

  assert.match(JSON.stringify(answers[0]), /kind must be \\"flow\\" or \\"step\\"/);
  assert.equal(report.sections.flows.status, 'failed');
  assert.ok(!report.claims.some((claim) => claim.source === 'inferred'));
});

// ---- the setup guide ----

async function nodeProject(): Promise<string> {
  counter += 1;
  const dir = path.join(tmp, `node-project${counter}`);
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, 'package.json'), '{\n  "name": "sample",\n  "scripts": {\n    "build": "tsc"\n  }\n}\n');
  await fs.writeFile(path.join(dir, 'package-lock.json'), '{ "lockfileVersion": 3 }\n');
  await fs.writeFile(path.join(dir, 'index.js'), 'module.exports = 1;\n');
  await fs.writeFile(path.join(dir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]));
  await fs.writeFile(path.join(dir, '.env'), 'API_KEY=real-secret\n');
  await fs.writeFile(path.join(dir, '.npmrc'), '//registry.npmjs.org/:_authToken=real-token\n');
  await fs.writeFile(path.join(dir, '.env.example'), 'API_KEY=\n');
  return dir;
}

test('the setup guide lists what the repository declares, each step with where it was read', async () => {
  process.env.IP = '127.0.0.1';
  const dir = await nodeProject();
  const { store, service } = setup();
  const created = await service.create(dir, 'zh');
  await waitUntilSettled(store, created.id);
  const report = await store.getReport(created.id);
  assert.ok(report);

  const section = report.sections.setup;
  assert.equal(section.status, 'ready');
  const data = section.data as SetupData;
  assert.equal(data.packageManager, 'npm');
  assert.deepEqual(
    data.steps.map((step) => [step.id, step.command, step.claimId]),
    [
      ['env', 'cp .env.example .env', 'setup:env'],
      ['install', 'npm ci', 'setup:install'],
      ['build', 'npm run build', 'setup:build'],
    ],
  );
  assert.match(data.steps[0]?.note ?? '', /只有你才有的值/);

  const claims = new Map(report.claims.map((claim) => [claim.id, claim]));
  assert.deepEqual(claims.get('setup:install')?.evidence, [{ file: 'package-lock.json' }]);
  assert.deepEqual(claims.get('setup:build')?.evidence, [{ file: 'package.json', startLine: 4, endLine: 4 }]);
  assert.ok(section.claimIds?.every((id) => claims.get(id)?.source === 'static'));
  assert.deepEqual(section.claimIds, ['setup:env', 'setup:install', 'setup:build']);
  assert.equal(report.stats.claims.verified, 0);

  // Nothing is said about running, and no secret reaches the report.
  const text = JSON.stringify(report.sections.setup) + JSON.stringify(report.claims);
  assert.ok(!/docker|not-run|未执行|未验证|real-secret|real-token/i.test(text));
});

test('a repository without a package.json at the top has no setup guide, and the report says why', async () => {
  process.env.IP = '127.0.0.1';
  counter += 1;
  const dir = path.join(tmp, `docs-only${counter}`);
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, 'README.md'), '# docs\n');
  const { store, service } = setup();
  const created = await service.create(dir);
  await waitUntilSettled(store, created.id);
  const report = await store.getReport(created.id);
  assert.equal(report?.sections.setup.status, 'unavailable');
  assert.match(report?.sections.setup.reason ?? '', /package\.json/);
});

// ---- progress, parts that fail, stopping ----

/** Everything a page watching the analysis from its start would receive. */
function watch(hub: ProgressHub, id: string): ProgressEvent[] {
  const events: ProgressEvent[] = [];
  assert.ok(hub.subscribe(id, (event) => events.push(event)), 'the analysis is tracked as soon as it is created');
  return events;
}

const stageLine = (events: ProgressEvent[]): string[] =>
  events.flatMap((event) => (event.event === 'step' ? [`${event.data.key}:${event.data.state}`] : event.event === 'done' ? [`done:${event.data.status}`] : []));

test('every stage is announced as it starts and ends, and the record keeps where each one got', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(async (call) => {
    await call(submitClaims, { claims: [componentA, componentB, aImportsB] });
    return { runId: 'run-42' };
  });
  const { store, hub, service } = setup({}, runner);

  const created = await service.create(project);
  // A page that joins late is told where every stage stands.
  assert.deepEqual(hub.snapshot(created.id)?.stages.map((stage) => stage.key), ['fetch', 'static', 'architecture', 'flows', 'translate', 'assemble']);
  const events = watch(hub, created.id);
  const settled = await waitUntilSettled(store, created.id);

  assert.deepEqual(stageLine(events).filter((line) => !line.startsWith('fetch:running')), [
    'fetch:done',
    'static:running',
    'static:done',
    'architecture:running',
    'architecture:done',
    'flows:running',
    'flows:done',
    'translate:running',
    'translate:done',
    'assemble:running',
    'assemble:done',
    'done:done',
  ]);
  assert.deepEqual(settled.progress?.map((stage) => stage.state), ['done', 'done', 'done', 'done', 'done', 'done']);
  assert.ok(settled.progress?.every((stage) => stage.startedAt !== undefined && stage.endedAt !== undefined));
  // The flow tracer found nothing to trace: the stage ended, and says so.
  assert.match(settled.progress?.[3]?.detail ?? '', /entry point/i);
  // Nothing is tracked once the analysis is over.
  assert.equal(hub.snapshot(created.id), undefined);
});

test('on Windows, a metadata write waits for a read of the same file', {
  skip: process.platform !== 'win32',
}, async (t) => {
  process.env.IP = '127.0.0.1';
  const { dataDir, store, service } = setup();
  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);
  const target = path.join(dataDir, 'analyses', created.id, 'meta.json');
  const readFile = fs.readFile;
  let markReadStarted!: () => void;
  let releaseRead!: () => void;
  const readStarted = new Promise<void>((resolve) => { markReadStarted = resolve; });
  const holdRead = new Promise<void>((resolve) => { releaseRead = resolve; });
  t.mock.method(fs, 'readFile', async (file: string, encoding: BufferEncoding) => {
    if (file === target) {
      markReadStarted();
      await holdRead;
    }
    return readFile(file, encoding);
  });
  const mkdir = t.mock.method(fs, 'mkdir', fs.mkdir);

  const reading = store.get(created.id);
  await readStarted;
  const updated = { ...settled, status: 'failed' as const };
  const writing = store.save(updated);
  try {
    assert.equal(mkdir.mock.callCount(), 0);
  } finally {
    releaseRead();
    await writing;
  }

  assert.deepEqual(await reading, settled);
  assert.deepEqual(await store.get(created.id), updated);
});

test('on Windows, a busy metadata file does not stop an analysis from finishing', {
  skip: process.platform !== 'win32',
}, async (t) => {
  process.env.IP = '127.0.0.1';
  const { store, service } = setup();
  const rename = fs.rename;
  let temporaryToRetry: string | undefined;
  let assembleAttempts = 0;
  t.mock.method(fs, 'rename', async (temporary: string, target: string) => {
    if (path.basename(target) === 'meta.json') {
      const meta = JSON.parse(await fs.readFile(temporary, 'utf8')) as AnalysisMeta;
      if (meta.status === 'running' && meta.progress?.some(({ key, state }) => key === 'assemble' && state === 'running')) {
        assembleAttempts += 1;
        if (assembleAttempts === 1) {
          temporaryToRetry = temporary;
          throw Object.assign(new Error('Sharing violation'), { code: 'EPERM' });
        }
        assert.equal(temporary, temporaryToRetry);
      }
    }
    await rename(temporary, target);
  });

  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);

  assert.ok(assembleAttempts >= 2);
  assert.equal(settled.status, 'done');
  assert.equal(settled.progress?.find(({ key }) => key === 'assemble')?.state, 'done');
  assert.ok(await store.getReport(created.id));
});

test('a failed metadata replacement preserves the previous file and cleans up the temporary file', async (t) => {
  process.env.IP = '127.0.0.1';
  const { dataDir, store, service } = setup();
  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);
  assert.equal(settled.status, 'done');

  const locked = Object.assign(new Error('File is busy'), { code: 'EBUSY' });
  const rename = t.mock.method(fs, 'rename', async () => { throw locked; });
  await assert.rejects(store.save({ ...settled, status: 'failed' }), (error) => error === locked);

  assert.equal(rename.mock.callCount(), process.platform === 'win32' ? 5 : 1);
  assert.deepEqual(await store.get(created.id), settled);
  const files = await fs.readdir(path.join(dataDir, 'analyses', created.id));
  assert.ok(files.every((name) => !name.endsWith('.tmp')));
});

test('the parts that need no model can be read while a model is still at work', async () => {
  process.env.IP = '127.0.0.1';
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reportDuringRun: Awaited<ReturnType<AnalysisStore['getReport']>> = null;
  const holder: { store?: AnalysisStore; id?: string } = {};
  const runner = new ScriptedRunner(async (call) => {
    reportDuringRun = await holder.store!.getReport(holder.id!);
    await gate;
    await call(submitClaims, { claims: [componentA] });
    return { runId: 'run-42' };
  });
  const { store, service } = setup({}, runner);
  holder.store = store;
  const created = await service.create(project);
  holder.id = created.id;
  release();
  await waitUntilSettled(store, created.id);

  const early = reportDuringRun as Awaited<ReturnType<AnalysisStore['getReport']>>;
  assert.ok(early, 'a report exists before the model is done');
  assert.equal(early.sections.dependencies.status, 'ready');
  assert.equal(early.sections.stack.status, 'ready');
  assert.equal(early.sections.architecture.status, 'pending');
  assert.equal(early.stats.claims.static, 1);
});

test('what a model run is doing is passed on as counts and names', async () => {
  process.env.IP = '127.0.0.1';
  class Reporting extends ScriptedRunner {
    override async run(request: AgentRunRequest): Promise<AgentRunOutcome> {
      request.onProgress?.({ modelCalls: 1, skillCalls: 0, action: 'read-file a.ts' });
      return super.run(request);
    }
  }
  const { store, hub, service } = setup({}, new Reporting(async () => ({})));
  const created = await service.create(project);
  const events = watch(hub, created.id);
  await waitUntilSettled(store, created.id);

  const deltas = events.flatMap((event) => (event.event === 'delta' ? [event.data] : []));
  assert.deepEqual(deltas, [
    { stage: 'architecture', modelCalls: 1, skillCalls: 0, action: 'read-file a.ts' },
    { stage: 'flows', modelCalls: 1, skillCalls: 0, action: 'read-file a.ts' },
  ]);
});

test('one model run blowing up fails its own part only: the other parts are written and the analysis is done', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(
    async () => {
      throw new Error('the model service fell over');
    },
    true,
    async (call) => {
      await call(submitFlow, { claims: [flowA, step('entry', 1, quoteA), step('use', 2, quoteImport)] });
      return { runId: 'run-43' };
    },
  );
  const { store, hub, service } = setup({}, runner);
  const created = await service.create(project);
  const events = watch(hub, created.id);
  const settled = await waitUntilSettled(store, created.id);

  assert.equal(settled.status, 'done');
  assert.deepEqual(settled.progress?.map((stage) => `${stage.key}:${stage.state}`), [
    'fetch:done',
    'static:done',
    'architecture:failed',
    'flows:done',
    'translate:done',
    'assemble:done',
  ]);
  assert.ok(stageLine(events).includes('architecture:failed'));

  const report = await store.getReport(created.id);
  assert.equal(report?.sections.architecture.status, 'failed');
  assert.ok((report?.sections.architecture.reason ?? '').length > 0);
  // The reason shown is the one recorded for the stage.
  assert.equal(settled.progress?.[2]?.detail, report?.sections.architecture.reason);
  assert.equal(report?.sections.flows.status, 'ready');
  assert.equal(report?.sections.dependencies.status, 'ready');
  assert.equal(report?.sections.stack.status, 'ready');
  // Nothing from the failed part leaked into the report.
  assert.ok(report?.claims.every((claim) => !claim.id.startsWith('arch:')));
});

test('an analysis can be stopped: the model run is aborted, what was ready is kept, the rest says it was stopped', async () => {
  process.env.IP = '127.0.0.1';
  let started: () => void = () => undefined;
  const running = new Promise<void>((resolve) => {
    started = resolve;
  });
  const aborted: string[] = [];
  class Slow extends ScriptedRunner {
    override async run(request: AgentRunRequest): Promise<AgentRunOutcome> {
      this.requests.push(request);
      started();
      // Like a real run: ends when its signal is aborted, with whatever it had.
      await new Promise<void>((resolve) => request.signal?.addEventListener('abort', () => resolve(), { once: true }));
      aborted.push(request.agent);
      return { ended: 'error', error: 'aborted', durationMs: 5, modelCalls: 1, skillCalls: 0 };
    }
  }
  const runner = new Slow(async () => ({}));
  const { store, hub, service } = setup({}, runner);
  const created = await service.create(project);
  const events = watch(hub, created.id);
  await running;

  assert.equal(service.cancel(created.id), true);
  const settled = await waitUntilSettled(store, created.id);

  assert.equal(settled.status, 'cancelled');
  assert.equal(settled.error, undefined);
  assert.deepEqual(aborted, ['architect']);
  assert.deepEqual(runner.requests.map((request) => request.agent), ['architect'], 'the next model run is never started');
  assert.deepEqual(settled.progress?.map((stage) => `${stage.key}:${stage.state}`), [
    'fetch:done',
    'static:done',
    'architecture:stopped',
    'flows:stopped',
    'translate:stopped',
    'assemble:stopped',
  ]);
  assert.equal(stageLine(events).at(-1), 'done:cancelled');

  const report = await store.getReport(created.id);
  assert.ok(report);
  assert.equal(report.sections.dependencies.status, 'ready');
  assert.equal(report.sections.architecture.status, 'unavailable');
  assert.match(report.sections.architecture.reason ?? '', /stopped/);
  assert.equal(report.sections.flows.status, 'unavailable');
  assert.ok(Object.values(report.sections).every((section) => section.status !== 'pending'));

  // Stopping what is not running does nothing.
  assert.equal(service.cancel(created.id), false);
  assert.equal(service.cancel('20260101-000000-abcdef'), false);
});

test('without a model the two stages that need one are skipped, with the reason', async () => {
  process.env.IP = '127.0.0.1';
  const { store, service } = setup();
  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);
  assert.deepEqual(settled.progress?.map((stage) => `${stage.key}:${stage.state}`), [
    'fetch:done',
    'static:done',
    'architecture:skipped',
    'flows:skipped',
    'translate:skipped',
    'assemble:done',
  ]);
  assert.match(settled.progress?.[2]?.detail ?? '', /no model is configured/i);
  const report = await store.getReport(created.id);
  assert.deepEqual(
    (['stack', 'structure', 'dependencies'] as const).map((key) => report?.sections[key].status),
    ['ready', 'ready', 'ready'],
  );
});

// ---- the second language of a report ----

const CJK = /[\u4e00-\u9fff]/;

test('a report can be read in both languages: code writes its own texts twice, a model translates what a model wrote', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(
    async (call) => {
      await call(submitClaims, { claims: [componentA, componentB, aImportsB] });
      return { runId: 'run-42' };
    },
    true,
    async (call) => {
      await call(submitFlow, { claims: [flowA, step('entry', 1, quoteA), step('use', 2, quoteImport)] });
      return { runId: 'run-43' };
    },
    async (items, submit) => {
      await submit({ items: items.map(inChinese) });
      return { usage: { inputTokens: 40, outputTokens: 20, totalTokens: 60 }, record: { agentName: 'translator', input: 'task', steps: [], output: 'ok' } };
    },
  );
  const { store, service } = setup({}, runner);
  // Only the address is given: the report is written in English and carries Chinese.
  const created = await service.create(project);
  await waitUntilSettled(store, created.id);
  const report = await store.getReport(created.id);
  assert.ok(report);
  assert.equal(report.language, 'en');
  const zh = report.translations?.zh;
  assert.ok(zh);

  // Every claim that is shown has a text in the other language.
  for (const claim of report.claims) {
    assert.ok(zh.claims[claim.id], `no Chinese text for ${claim.id}`);
    assert.match(zh.claims[claim.id] as string, CJK, claim.id);
  }
  assert.equal(zh.untranslated, 0);
  // What code wrote is written again by code, not translated by a model.
  const staticClaim = report.claims.find((claim) => claim.source === 'static');
  assert.ok(staticClaim);
  assert.ok(!(zh.claims[staticClaim.id] as string).startsWith('译文：'));
  // What a model wrote: its text, and the words drawn in the diagrams.
  assert.equal(zh.claims['arch:a'], '译文：Exports a, built from b.');
  assert.equal(zh.labels['arch:a'], '译·Module A');
  assert.equal(zh.labels['arch:a-b'], '译·imports');
  const flow = report.sections.flows.data?.flows[0];
  assert.ok(flow);
  assert.equal(zh.labels[flow.claimId], '译·Load a');
  // The number of a step belongs to the diagram, not to the text that is translated.
  const firstStep = report.graphs.find((graph) => graph.id === flow.graphId)?.nodes[0];
  assert.equal(firstStep?.label, '1. Step entry');
  assert.equal(zh.labels[firstStep?.claimId ?? ''], '译·Step entry');

  // The run is recorded like the others: it can be replayed and its cost is counted.
  assert.equal(zh.run?.agent, 'translator');
  assert.equal(zh.run?.runId, 'run-44');
  assert.ok(await store.getRun(created.id, 'run-44'));
  assert.deepEqual(report.stats.usage, { inputTokens: 40, outputTokens: 20, totalTokens: 60 });
  // The model was given the texts and nothing of the repository.
  const request = runner.requests.find((entry) => entry.agent === 'translator');
  assert.ok(request?.input.includes('Exports a, built from b.'));
  assert.ok(!request?.input.includes(project));
  // The original is untouched.
  assert.equal(report.claims.find((claim) => claim.id === 'arch:a')?.text, 'Exports a, built from b.');
});

test('a reason for a missing part is recorded in both languages', async () => {
  process.env.IP = '127.0.0.1';
  const { store, service } = setup();
  const created = await service.create(project);
  await waitUntilSettled(store, created.id);
  const report = await store.getReport(created.id);
  assert.ok(report);
  const zh = report.translations?.zh;
  for (const key of ['architecture', 'flows', 'setup'] as const) {
    assert.ok((report.sections[key].reason ?? '').length > 0, key);
    assert.doesNotMatch(report.sections[key].reason as string, CJK);
    assert.match(zh?.reasons[key] ?? '', CJK, key);
  }
  // No model: nothing was sent anywhere for the second language either.
  assert.equal(zh?.run, undefined);
  assert.equal(zh?.untranslated, 0);
});

test('a translation that drops code or is not in the language asked for is not used; the text is shown as written', async () => {
  process.env.IP = '127.0.0.1';
  const answers: unknown[] = [];
  const runner = new ScriptedRunner(
    async (call) => {
      await call(submitClaims, {
        claims: [{ ...componentA, text: 'Exports `a`, built from `b`.' }, componentB, aImportsB],
      });
      return { runId: 'run-42' };
    },
    true,
    async () => ({}),
    async (items, submit) => {
      answers.push(
        await submit({
          items: items.map((item) => {
            if (item.id === 'arch:a') return { id: item.id, label: '模块 A', text: '导出 a，由 b 构建。' }; // the code is gone
            if (item.id === 'arch:b') return { id: item.id, label: 'Module B', text: 'Exports b.' }; // not translated
            return inChinese(item);
          }),
        }),
      );
      answers.push(await submit({ items: [{ id: 'arch:made-up', text: '凭空出现的结论。' }] }));
      return {};
    },
  );
  const { store, service } = setup({}, runner);
  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);
  // The report is complete without the translation.
  assert.equal(settled.status, 'done');
  assert.equal(settled.progress?.find((stage) => stage.key === 'translate')?.state, 'failed');

  const first = answers[0] as { accepted: string[]; rejected: { id: string; reason: string }[]; remaining: number };
  assert.deepEqual(first.accepted, ['arch:a-b']);
  assert.deepEqual(first.rejected.map((entry) => entry.id), ['arch:a', 'arch:b']);
  assert.match(first.rejected[0]?.reason ?? '', /`a`/);
  assert.equal(first.remaining, 2);
  // A translation cannot add a claim to the report.
  assert.deepEqual((answers[1] as { accepted: string[] }).accepted, []);

  const report = await store.getReport(created.id);
  const zh = report?.translations?.zh;
  assert.equal(zh?.claims['arch:a'], undefined);
  assert.equal(zh?.claims['arch:b'], undefined);
  assert.equal(zh?.claims['arch:made-up'], undefined);
  assert.ok(zh?.claims['arch:a-b']);
  assert.equal(zh?.untranslated, 2);
  // The claims themselves are all still there, in the language they were written in.
  assert.equal(report?.stats.claims.inferred, 3);
  assert.equal(report?.claims.find((claim) => claim.id === 'arch:a')?.text, 'Exports `a`, built from `b`.');
});

test('a translator that fails leaves the report as it was', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(
    async (call) => {
      await call(submitClaims, { claims: [componentA, componentB, aImportsB] });
      return { runId: 'run-42' };
    },
    true,
    async () => ({}),
    async () => {
      throw new Error('the model service fell over');
    },
  );
  const { store, service } = setup({}, runner);
  const created = await service.create(project);
  const settled = await waitUntilSettled(store, created.id);
  assert.equal(settled.status, 'done');
  const report = await store.getReport(created.id);
  assert.equal(report?.sections.architecture.status, 'ready');
  assert.equal(report?.translations?.zh?.untranslated, 3);
  // What code writes is there all the same.
  const staticClaim = report?.claims.find((claim) => claim.source === 'static');
  assert.match(report?.translations?.zh?.claims[staticClaim?.id ?? ''] ?? '', CJK);
});

test('the translation skill does nothing for another agent or outside a translation', async () => {
  process.env.IP = '127.0.0.1';
  let answer: unknown;
  const runner = new ScriptedRunner(async (call) => {
    answer = await call(submitTranslations as typeof readFile, { items: [{ id: 'arch:a', text: '中文' }] });
    await call(submitClaims, { claims: [componentA] });
    return { runId: 'run-42' };
  });
  const { store, service } = setup({}, runner);
  const created = await service.create(project);
  await waitUntilSettled(store, created.id);
  assert.ok((answer as { error?: string }).error);
});

test('a report written in one language can be given the other: only texts are added', async () => {
  process.env.IP = '127.0.0.1';
  const runner = new ScriptedRunner(
    async (call) => {
      await call(submitClaims, { claims: [componentA, componentB, aImportsB] });
      return { runId: 'run-42', usage: { inputTokens: 900, outputTokens: 100, totalTokens: 1000 } };
    },
    true,
    async () => ({}),
    async (items, submit) => {
      await submit({ items: items.map(inChinese) });
      return { usage: { inputTokens: 40, outputTokens: 20, totalTokens: 60 } };
    },
  );
  const { store, service } = setup({}, runner);
  const created = await service.create(project);
  await waitUntilSettled(store, created.id);

  // As a report from before there were two languages.
  const old = await store.getReport(created.id);
  assert.ok(old);
  delete old.translations;
  old.stats.usage = { inputTokens: 900, outputTokens: 100, totalTokens: 1000 };
  await store.saveReport(old);
  const before = JSON.parse(JSON.stringify(old)) as typeof old;

  const result = await service.addSecondLanguage(created.id);
  assert.equal(result.language, 'zh');
  assert.equal(result.translated, 3);
  assert.equal(result.untranslated, 0);

  const report = await store.getReport(created.id);
  assert.ok(report);
  const zh = report.translations?.zh;
  for (const claim of report.claims) {
    assert.match(zh?.claims[claim.id] ?? '', CJK, claim.id);
  }
  assert.equal(zh?.labels['arch:a'], '译·Module A');
  // The flow tracer found nothing; that reason is a fixed sentence and is said again in Chinese.
  assert.match(zh?.reasons.flows ?? '', CJK);
  // The cost of the translation is added to what the report had used.
  assert.deepEqual(report.stats.usage, { inputTokens: 940, outputTokens: 120, totalTokens: 1060 });
  // Nothing else changed.
  const { translations: _added, stats, ...rest } = report;
  const { translations: _none, stats: statsBefore, ...restBefore } = before;
  assert.deepEqual(rest, restBefore);
  assert.deepEqual({ ...stats, usage: undefined }, { ...statsBefore, usage: undefined });

  // Asked again, there is nothing left for a model to do.
  const calls = runner.requests.length;
  const again = await service.addSecondLanguage(created.id);
  assert.equal(again.translated, 0);
  assert.equal(again.untranslated, 0);
  assert.equal(runner.requests.length, calls);

  await rejectsWith(service.addSecondLanguage('20260101-000000-abcdef'), 'INVALID_INPUT');
});

// Node exposes this hook at runtime, as used in scripts/eval-preload.js.
const processPrototype = ChildProcess.prototype as ChildProcess & {
  spawn(options: { file: string; args: string[] }): number;
};

test('analysing a repository only starts git, even with a declared startup command', async (t) => {
  process.env.IP = '127.0.0.1';
  const dir = await fs.mkdtemp(path.join(tmp, 'commands-'));
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({
    name: 'fixture', scripts: { start: 'node start.js', postinstall: 'node install.js' },
  }));
  const { store, service } = setup();
  const spawn = t.mock.method(processPrototype, 'spawn');
  const created = await service.create(dir);
  assert.equal((await waitUntilSettled(store, created.id)).status, 'done');
  assert.ok(spawn.mock.callCount() > 0);
  for (const call of spawn.mock.calls) {
    assert.equal(call.arguments[0].file, 'git');
  }
});
