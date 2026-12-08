import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EvidenceSource } from '../evidence/validator';
import { assembleArchitecture } from './architecture';
import { Submissions } from './submissions';

/**
 * What a model may get into a report through `submit-claims`
 * (sdd/part1-mvp/spec.md §4 decision 2, §9 items 1 and 2).
 */

const FILES: Record<string, string[]> = {
  'src/server.ts': [
    "import { createRouter } from './router';",
    "import { openDatabase } from './db';",
    '',
    'export function startServer(port: number) {',
    '  const router = createRouter(openDatabase());',
    '  return listen(router, port);',
    '}',
  ],
  'src/router.ts': ['export function createRouter(db: Database) {', '  return new Router(db);', '}'],
  'src/db.ts': ['export function openDatabase() {', "  return connect('sqlite://app.db');", '}'],
};

let reads = 0;
const source: EvidenceSource = {
  file: (path) => (FILES[path] ? { kind: 'text', lines: FILES[path].length } : undefined),
  readLines: async (path) => {
    reads += 1;
    return FILES[path] ?? [];
  },
};

function submissions(limits = {}) {
  return new Submissions({ idPrefix: 'arch', section: 'architecture', source, limits });
}

const server = {
  kind: 'component',
  id: 'server',
  label: 'HTTP server',
  text: 'Starts the HTTP server.',
  evidence: [{ file: 'src/server.ts', startLine: 4, endLine: 6, quote: 'export function startServer(port: number) {' }],
};
const router = {
  kind: 'component',
  id: 'router',
  label: 'Router',
  text: 'Routes requests.',
  evidence: [{ file: 'src/router.ts', startLine: 1, endLine: 2, quote: 'return new Router(db);' }],
};
const serverUsesRouter = {
  kind: 'relation',
  id: 'server-router',
  from: 'server',
  to: 'router',
  label: 'creates',
  text: 'The server creates the router.',
  evidence: [{ file: 'src/server.ts', startLine: 5, endLine: 5, quote: 'createRouter(openDatabase())' }],
};

test('accepted claims are inferred, carry the run id, and form the graph', async () => {
  const state = submissions();
  // Relations may come in the same call as their components, in any order.
  const result = await state.submit({ claims: [serverUsesRouter, server, router] }, 'run-7');

  assert.deepEqual(result.accepted, ['server', 'router', 'server-router']);
  assert.deepEqual(result.rejected, []);
  assert.deepEqual(result.totals, { components: 2, relations: 1 });

  const draft = assembleArchitecture(state);
  assert.deepEqual(draft.claims.map((claim) => [claim.id, claim.source, claim.runId]), [
    ['arch:server', 'inferred', 'run-7'],
    ['arch:router', 'inferred', 'run-7'],
    ['arch:server-router', 'inferred', 'run-7'],
  ]);
  assert.deepEqual(draft.graph.nodes, [
    { id: 'c:server', label: 'HTTP server', claimId: 'arch:server' },
    { id: 'c:router', label: 'Router', claimId: 'arch:router' },
  ]);
  assert.deepEqual(draft.graph.edges, [
    { id: 'r:server-router', from: 'c:server', to: 'c:router', label: 'creates', claimId: 'arch:server-router' },
  ]);
  assert.deepEqual(draft.stats, { submitted: 3, accepted: 3, rejected: 0, corrected: 0 });
  assert.deepEqual(draft.rejected, []);
});

test('a model cannot choose the source or the run id of its claims', async () => {
  const state = submissions();
  await state.submit({ claims: [{ ...server, source: 'verified', runId: 'made-up' }, { ...router, source: 'static' }] }, 'run-7');
  for (const claim of assembleArchitecture(state).claims) {
    assert.equal(claim.source, 'inferred');
    assert.equal(claim.runId, 'run-7');
    assert.deepEqual(Object.keys(claim).sort(), ['evidence', 'id', 'runId', 'source', 'text']);
  }
});

test('without a run there is no trace to point to, so nothing is accepted', async () => {
  const state = submissions();
  const result = await state.submit({ claims: [server] }, undefined);
  assert.deepEqual(result.accepted, []);
  assert.match(result.rejected[0]?.problems.join(' ') ?? '', /runId/);
});

test('fabricated evidence is rejected with the reason, and is not in the graph', async () => {
  const state = submissions();
  const result = await state.submit(
    {
      claims: [
        server,
        { ...router, id: 'no-file', evidence: [{ file: 'src/missing.ts', startLine: 1, endLine: 1, quote: 'export function x' }] },
        { ...router, id: 'out-of-range', evidence: [{ file: 'src/router.ts', startLine: 2, endLine: 9, quote: 'return new Router(db);' }] },
        { ...router, id: 'wrong-quote', evidence: [{ file: 'src/router.ts', startLine: 1, endLine: 3, quote: 'return new Router(database);' }] },
        { ...router, id: 'quote-elsewhere', evidence: [{ file: 'src/router.ts', startLine: 1, endLine: 1, quote: 'return new Router(db);' }] },
        { ...router, id: 'no-quote', evidence: [{ file: 'src/router.ts', startLine: 1, endLine: 2 }] },
        { ...router, id: 'no-evidence', evidence: [] },
        { ...router, id: 'secret', evidence: [{ file: '.env', startLine: 1, endLine: 1, quote: 'API_KEY=abcdefgh' }] },
        { ...router, id: 'outside', evidence: [{ file: '../../etc/passwd', startLine: 1, endLine: 1, quote: 'root:x:0:0:root' }] },
      ],
    },
    'run-7',
  );

  assert.deepEqual(result.accepted, ['server']);
  const problems = new Map(result.rejected.map((entry) => [entry.id, entry.problems.join(' ')]));
  assert.match(problems.get('no-file') ?? '', /not a file in this repository/);
  assert.match(problems.get('out-of-range') ?? '', /out of range/);
  assert.match(problems.get('wrong-quote') ?? '', /does not appear/);
  assert.match(problems.get('quote-elsewhere') ?? '', /does not appear/);
  assert.match(problems.get('no-quote') ?? '', /must quote/);
  assert.match(problems.get('no-evidence') ?? '', /at least one evidence/);
  assert.match(problems.get('secret') ?? '', /secrets file/);
  assert.match(problems.get('outside') ?? '', /not a file in this repository/);
  assert.ok(result.rejected.every((entry) => entry.attemptsLeft === 2));

  const draft = assembleArchitecture(state);
  assert.deepEqual(draft.graph.nodes.map((node) => node.id), ['c:server']);
  assert.deepEqual(draft.claims.map((claim) => claim.id), ['arch:server']);
  assert.equal(draft.rejected.length, 8);
  assert.ok(draft.rejected.every((entry) => entry.section === 'architecture' && entry.id?.startsWith('arch:')));
  assert.deepEqual(draft.stats, { submitted: 9, accepted: 1, rejected: 8, corrected: 0 });
});

test('a rejected claim can be corrected and resubmitted; then it no longer counts as rejected', async () => {
  const state = submissions();
  const wrong = { ...router, evidence: [{ file: 'src/router.ts', startLine: 1, endLine: 2, quote: 'return new Router(database);' }] };
  const first = await state.submit({ claims: [wrong] }, 'run-7');
  assert.deepEqual(first.accepted, []);
  assert.ok(first.note);

  const second = await state.submit({ claims: [router] }, 'run-7');
  assert.deepEqual(second.accepted, ['router']);
  assert.equal(second.note, undefined);

  const draft = assembleArchitecture(state);
  assert.deepEqual(draft.rejected, []);
  assert.deepEqual(draft.stats, { submitted: 1, accepted: 1, rejected: 0, corrected: 1 });
});

test('a claim is taken a limited number of times, then no more, even if it would now pass', async () => {
  const state = submissions({ maxAttempts: 2 });
  const wrong = { ...router, evidence: [{ file: 'src/router.ts', startLine: 1, endLine: 2, quote: 'return new Router(database);' }] };
  assert.equal((await state.submit({ claims: [wrong] }, 'run-7')).rejected[0]?.attemptsLeft, 1);
  assert.equal((await state.submit({ claims: [wrong] }, 'run-7')).rejected[0]?.attemptsLeft, 0);

  const readsBefore = reads;
  const third = await state.submit({ claims: [router] }, 'run-7');
  assert.deepEqual(third.accepted, []);
  assert.match(third.rejected[0]?.problems.join(' ') ?? '', /not accepted any more/);
  assert.equal(reads, readsBefore, 'it is not even checked again');

  const [rejected] = assembleArchitecture(state).rejected;
  assert.deepEqual(rejected?.reasons.map((reason) => reason.code), ['QUOTE_MISMATCH', 'TOO_MANY_ATTEMPTS']);
});

test('an accepted claim cannot be replaced', async () => {
  const state = submissions();
  await state.submit({ claims: [server] }, 'run-7');
  const again = await state.submit({ claims: [{ ...server, text: 'Something else entirely.' }] }, 'run-7');
  assert.deepEqual(again.accepted, []);
  assert.match(again.rejected[0]?.problems[0] ?? '', /already accepted/);

  const draft = assembleArchitecture(state);
  assert.equal(draft.claims[0]?.text, 'Starts the HTTP server.');
  assert.deepEqual(draft.rejected, [], 'the claim in the report stands; this is not a rejected claim');
});

test('a relation needs two accepted components', async () => {
  const state = submissions();
  const result = await state.submit(
    {
      claims: [
        server,
        { ...router, evidence: [{ file: 'src/router.ts', startLine: 1, endLine: 1, quote: 'nothing like this' }] },
        serverUsesRouter,
        { ...serverUsesRouter, id: 'self', to: 'server' },
        { ...serverUsesRouter, id: 'no-ends', from: undefined, to: undefined },
      ],
    },
    'run-7',
  );
  assert.deepEqual(result.accepted, ['server']);
  const problems = new Map(result.rejected.map((entry) => [entry.id, entry.problems.join(' ')]));
  assert.match(problems.get('server-router') ?? '', /"router" is not an accepted component\. Accepted components: server\./);
  assert.match(problems.get('self') ?? '', /two different components/);
  assert.match(problems.get('no-ends') ?? '', /from and to are required/);
  assert.deepEqual(assembleArchitecture(state).graph.edges, []);

  const codes = assembleArchitecture(state).rejected.find((entry) => entry.id === 'arch:server-router')?.reasons.map((reason) => reason.code);
  assert.deepEqual(codes, ['ENDPOINT_NOT_FOUND']);
});

test('input that is not what the schema says is turned down, not trusted', async () => {
  const state = submissions({ maxComponents: 1, maxBatch: 3 });
  for (const input of [undefined, null, 'claims', {}, { claims: 'x' }, { claims: [] }]) {
    const result = await state.submit(input, 'run-7');
    assert.deepEqual(result.accepted, []);
    assert.match(result.rejected[0]?.problems[0] ?? '', /non-empty array/);
  }
  assert.match(
    (await state.submit({ claims: [server, server, server, server] }, 'run-7')).rejected[0]?.problems[0] ?? '',
    /limit is 3/,
  );

  const mixed = await submissions().submit(
    {
      claims: [
        'not an object',
        { ...server, id: undefined },
        { ...server, id: 'odd', kind: 'fact' },
        { ...server, id: 'no-label', label: '' },
        { ...server, id: 'bad id!' },
        { ...server, id: 'many', evidence: Array.from({ length: 6 }, () => server.evidence[0]) },
        { ...server, id: 'long', text: 'x'.repeat(401) },
      ],
    },
    'run-7',
  );
  assert.deepEqual(mixed.accepted, []);
  assert.equal(mixed.rejected.length, 7);
  const all = mixed.rejected.map((entry) => `${entry.id ?? '-'}: ${entry.problems.join(' ')}`).join('\n');
  assert.match(all, /^-: A claim must be an object\.$/m);
  assert.match(all, /^-: id is required/m);
  assert.match(all, /^odd: .*kind must be/m);
  assert.match(all, /^no-label: .*label is required/m);
  assert.match(all, /^bad id!: .*id must be/m);
  assert.match(all, /^many: .*limit is 5/m);
  assert.match(all, /^long: .*text is too long/m);
});

test('the number of components is limited', async () => {
  const state = submissions({ maxComponents: 1 });
  const result = await state.submit({ claims: [server, router] }, 'run-7');
  assert.deepEqual(result.accepted, ['server']);
  assert.match(result.rejected[0]?.problems.join(' ') ?? '', /at most 1 components/);
});

// ---- flows ----

test('steps: need an accepted flow, a free position, and stay within the limits', async () => {
  const flows = new Submissions({
    idPrefix: 'flow',
    section: 'flows',
    kinds: ['flow', 'step'],
    source,
    limits: { maxFlows: 1, maxStepsPerFlow: 2 },
  });
  const entry = [{ file: 'src/server.ts', startLine: 4, endLine: 4, quote: 'export function startServer(port: number) {' }];
  const call = [{ file: 'src/server.ts', startLine: 5, endLine: 5, quote: 'createRouter(openDatabase())' }];
  const flow = { kind: 'flow', id: 'start', label: 'Start', text: 'Starts in main.', evidence: entry };
  const step = (id: string, order: unknown, flowId = 'start') => ({ kind: 'step', id, flow: flowId, order, label: id, text: `${id}.`, evidence: call });
  const problemsOf = (result: Awaited<ReturnType<typeof flows.submit>>, id: string) =>
    result.rejected.find((item) => item.id === id)?.problems.join(' ') ?? '';

  // Before its flow exists.
  let result = await flows.submit({ claims: [step('early', 1)] }, 'run-1');
  assert.match(problemsOf(result, 'early'), /flow must be the id of an accepted flow\. Accepted flows: none yet/);

  result = await flows.submit({ claims: [flow, step('one', 1), step('again', 1), step('zero', 0), step('half', 1.5), step('text', '2'), step('other', 2, 'nope')] }, 'run-1');
  assert.deepEqual(result.accepted, ['start', 'one']);
  assert.deepEqual(result.totals, { flows: 1, steps: 1 });
  assert.match(problemsOf(result, 'again'), /order 1 of flow "start" is already taken by step "one"/);
  assert.match(problemsOf(result, 'zero'), /order must be a whole number from 1 to 2/);
  assert.match(problemsOf(result, 'half'), /order must be a whole number/);
  assert.match(problemsOf(result, 'text'), /order must be a whole number/);
  assert.match(problemsOf(result, 'other'), /Accepted flows: start/);

  result = await flows.submit(
    { claims: [step('two', 2), step('three', 2), { ...flow, id: 'second' }, { kind: 'component', id: 'c', label: 'C', text: 'c.', evidence: entry }] },
    'run-1',
  );
  assert.deepEqual(result.accepted, ['two']);
  assert.match(problemsOf(result, 'three'), /A flow takes at most 2 steps/);
  assert.match(problemsOf(result, 'second'), /The report takes at most 1 flows/);
  assert.match(problemsOf(result, 'c'), /kind must be "flow" or "step"/);

  const accepted = flows.acceptedItems();
  assert.deepEqual(accepted.map((item) => [item.kind, item.id]), [['flow', 'start'], ['step', 'one'], ['step', 'two']]);
  assert.ok(accepted.every((item) => item.claim.source === 'inferred' && item.claim.runId === 'run-1'));
});
