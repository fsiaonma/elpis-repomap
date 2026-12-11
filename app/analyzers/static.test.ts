import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, test } from 'node:test';
import type { Claim } from '../evidence/types';
import { validateClaims } from '../evidence/validator';
import { createSnapshot } from '../repo/snapshot';
import { SnapshotReader, openSnapshot } from '../repo/snapshot-reader';
import { StaticAnalysis, runStaticAnalysis } from './static';

/**
 * The sample repositories in `fixtures/` are only read, never installed or
 * run:
 *
 * - `js-app`: a Vue and TypeScript application with `.vue` files, a
 *   tsconfig alias, CommonJS, dynamic imports, re-exports, type-only imports
 *   and imports that cannot be resolved;
 * - `monorepo`: workspace packages imported by name, `extends` in a
 *   tsconfig, an example directory, a Python service;
 * - `python-app`: a Python project with a `src` layout, relative and
 *   absolute imports, imports of submodules, imports for type checkers
 *   only, a script that imports its neighbour and an import by name at run
 *   time;
 * - `go-app`: a Go module whose imports lead to the files that define the
 *   names used, files of one package that use one another, an import for
 *   side effects only, names in comments and strings, an import of a
 *   package that is not there, `vendor/` and `testdata/`;
 * - `java-app`: a Maven project with the wrapper and Spring Boot, a
 *   wildcard import, a static import, classes of the same package used
 *   without an import (also from `src/test`), names in comments and
 *   strings, an import of a class that is not there;
 * - `no-code`: a Rust project, which the dependency graph does not support.
 *
 * `fixtures/expected/<name>.json` is the exact output of the static analysis
 * for each. Those files are the specification of what the analyzers produce:
 * after an intended change, regenerate them with
 *
 *     UPDATE_FIXTURES=1 npm test
 *
 * and review the diff by hand before committing.
 */
const FIXTURES = ['js-app', 'monorepo', 'python-app', 'go-app', 'java-app', 'no-code'];

// Compiled to dist/analyzers/, two levels below the project root.
const fixturesDir = path.resolve(__dirname, '..', '..', 'fixtures');
const limits = { maxFiles: 1000, maxFileBytes: 1024 * 1024, maxTotalBytes: 10 * 1024 * 1024 };

let tmp: string;
let counter = 0;

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repomap-static-')));
});

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

/** A fresh snapshot each time, as two separate analyses of the same code would take. */
async function snapshotOf(name: string): Promise<SnapshotReader> {
  counter += 1;
  const destDir = path.join(tmp, `${name}-${counter}`);
  await createSnapshot(
    { kind: 'local', path: path.join(fixturesDir, name) },
    { destDir, limits, cloneTimeoutMs: 60_000 },
  );
  return openSnapshot(destDir);
}

function serialize(analysis: StaticAnalysis): string {
  return `${JSON.stringify(analysis, null, 2)}\n`;
}

for (const name of FIXTURES) {
  test(`${name}: the output equals fixtures/expected/${name}.json`, async () => {
    const actual = serialize(await runStaticAnalysis(await snapshotOf(name), 'en'));
    const expectedFile = path.join(fixturesDir, 'expected', `${name}.json`);

    if (process.env.UPDATE_FIXTURES === '1') {
      await fs.mkdir(path.dirname(expectedFile), { recursive: true });
      await fs.writeFile(expectedFile, actual);
      return;
    }
    assert.equal(actual, await fs.readFile(expectedFile, 'utf-8'));
  });

  test(`${name}: two analyses of the same code are identical byte for byte`, async () => {
    const first = serialize(await runStaticAnalysis(await snapshotOf(name), 'en'));
    const second = serialize(await runStaticAnalysis(await snapshotOf(name), 'en'));
    assert.equal(first, second);
  });

  test(`${name}: every claim is static, passes the validator, and nothing was rejected`, async () => {
    const snapshot = await snapshotOf(name);
    const analysis = await runStaticAnalysis(snapshot, 'en');

    assert.deepEqual(analysis.rejected, []);
    assert.ok(analysis.claims.every((claim) => claim.source === 'static'));

    // Checked again from the outside, as the claims of a stranger would be.
    const again = await validateClaims(analysis.claims, snapshot, { allowedSources: ['static'] });
    assert.deepEqual(again.rejected, []);
    assert.equal(again.accepted.length, analysis.claims.length);
  });
}

test('every dependency edge cites the lines of an import statement', async () => {
  for (const name of ['js-app', 'monorepo']) {
    const snapshot = await snapshotOf(name);
    const analysis = await runStaticAnalysis(snapshot, 'en');
    const claims = new Map<string, Claim>(analysis.claims.map((claim) => [claim.id, claim]));
    const graph = analysis.graphs[0];
    assert.ok(graph && graph.edges.length > 0);

    for (const edge of graph.edges) {
      const claim = claims.get(edge.claimId);
      assert.ok(claim, `edge ${edge.id} has no claim`);
      assert.ok(claim.evidence.length > 0, `edge ${edge.id} has no evidence`);

      for (const evidence of claim.evidence) {
        // The import is in the file the edge starts from.
        assert.equal(`f:${evidence.file}`, edge.from);
        assert.ok(evidence.startLine !== undefined && evidence.endLine !== undefined);

        const lines = await snapshot.readLines(evidence.file);
        const cited = lines.slice(evidence.startLine - 1, evidence.endLine).join('\n');
        assert.match(cited, /\b(import|export|require)\b|from\s+['"]/, `${evidence.file}:${evidence.startLine}`);

        // The code is in the report itself.
        const snippet = analysis.snippets.find(
          (candidate) =>
            candidate.file === evidence.file &&
            candidate.startLine <= evidence.startLine! &&
            candidate.endLine >= evidence.endLine!,
        );
        assert.ok(snippet, `no snippet for ${evidence.file}:${evidence.startLine}`);
        assert.equal(
          snippet.lines.slice(evidence.startLine - snippet.startLine, evidence.endLine - snippet.startLine + 1).join('\n'),
          cited,
        );
      }
    }
  }
});

test('the report language changes the texts and nothing else', async () => {
  const english = await runStaticAnalysis(await snapshotOf('js-app'), 'en');
  const chinese = await runStaticAnalysis(await snapshotOf('js-app'), 'zh');

  assert.notEqual(chinese.claims[0]?.text, english.claims[0]?.text);
  const withoutTexts = (analysis: StaticAnalysis): unknown => ({
    ...analysis,
    claims: analysis.claims.map(({ text: _text, ...rest }) => rest),
  });
  assert.deepEqual(withoutTexts(chinese), withoutTexts(english));
});
