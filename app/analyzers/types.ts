import type { Claim, Graph, ReportLanguage } from '../evidence/types';
import type { SnapshotReader } from '../repo/snapshot-reader';

export interface AnalyzerInput {
  snapshot: SnapshotReader;
  /** Language of the texts the analyzer writes. */
  language: ReportLanguage;
}

/**
 * What a static analyzer returns. Claims are not yet validated: they go
 * through the same validator as everything else.
 *
 * The result depends only on the files of the snapshot, never on when or
 * where it was taken, so analysing the same commit twice gives identical
 * output.
 */
export interface AnalyzerOutput<TData> {
  status: 'ready' | 'unavailable';
  /** Set when `unavailable`. */
  reason?: string;
  data?: TData;
  claims: Claim[];
  graphs: Graph[];
}

/** Compare by code unit, so the order never depends on the machine's locale. */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Directory names that hold examples, tests or documentation rather than the
 * project itself. Used to tell what a project is built with from what merely
 * appears somewhere in its repository.
 */
const AUXILIARY_DIRECTORIES = new Set([
  'example',
  'examples',
  'playground',
  'playgrounds',
  'fixture',
  'fixtures',
  '__fixtures__',
  'test',
  'tests',
  '__tests__',
  'e2e',
  'spec',
  'specs',
  'demo',
  'demos',
  'doc',
  'docs',
  'website',
  'site',
  'benchmark',
  'benchmarks',
  'bench',
  'template',
  'templates',
  'sample',
  'samples',
  'integration',
]);

export function isAuxiliaryPath(relativePath: string): boolean {
  const segments = relativePath.toLowerCase().split('/');
  return segments.slice(0, -1).some((segment) => AUXILIARY_DIRECTORIES.has(segment));
}
