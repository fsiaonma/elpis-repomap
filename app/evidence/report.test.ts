import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReport, parseReport, ReportFormatError } from './report';
import { CLAIM_SOURCES, REPORT_SCHEMA_VERSION, SECTION_KEYS, SETUP_STEP_STATUSES } from './types';

const INIT = {
  id: '20261208-101500-a1b2c3',
  createdAt: '2026-12-08T02:15:00.000Z',
  language: 'en',
  repo: {
    source: 'github',
    name: 'expressjs/express',
    url: 'https://github.com/expressjs/express',
    commit: '43fca52d28a422c8be48fd489cbd4f2d6152bab6',
    dirty: false,
    contentDigest: 'f'.repeat(64),
  },
} as const;

test('the names fixed by the spec have not changed', () => {
  assert.deepEqual([...CLAIM_SOURCES], ['static', 'inferred', 'verified']);
  assert.deepEqual([...SETUP_STEP_STATUSES], ['verified', 'failed', 'not-run']);
  assert.deepEqual([...SECTION_KEYS], ['stack', 'structure', 'architecture', 'dependencies', 'flows', 'setup']);
  assert.equal(REPORT_SCHEMA_VERSION, 1);
});

test('a new report carries schemaVersion and six pending sections', () => {
  const report = createReport(INIT);

  assert.equal(report.schemaVersion, 1);
  assert.deepEqual(Object.keys(report), [
    'schemaVersion',
    'id',
    'createdAt',
    'language',
    'repo',
    'sections',
    'claims',
    'rejected',
    'graphs',
    'snippets',
    'stats',
  ]);
  assert.deepEqual(Object.keys(report.sections), [...SECTION_KEYS]);
  for (const key of SECTION_KEYS) {
    assert.deepEqual(report.sections[key], { status: 'pending', claimIds: [], graphIds: [] });
  }
  assert.deepEqual(report.stats, { claims: { static: 0, inferred: 0, verified: 0 }, rejected: 0 });
});

test('a report survives being written to JSON and read back', () => {
  const report = createReport(INIT);
  assert.deepEqual(parseReport(JSON.parse(JSON.stringify(report))), report);
});

test('a file that is not a report of this schema version is refused', () => {
  const report = createReport(INIT);

  for (const value of [null, 'report', [report]]) {
    assert.throws(() => parseReport(value), ReportFormatError);
  }
  assert.throws(() => parseReport({ ...report, schemaVersion: undefined }), /schemaVersion is missing/);
  assert.throws(
    () => parseReport({ ...report, schemaVersion: 2 }),
    /uses schema version 2; this version of elpis-repomap reads version 1/,
  );
  assert.throws(() => parseReport({ ...report, schemaVersion: '1' }), ReportFormatError);
});
