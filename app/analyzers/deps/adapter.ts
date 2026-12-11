import type { SnapshotReader } from '../../repo/snapshot-reader';
import type { ImportKind } from '../messages';

/** One import found in a file. */
export interface ImportRef {
  /** The module name as written, e.g. `./util` or `express`. */
  specifier: string;
  kind: ImportKind;
  /** Lines to cite as evidence, counted from 1. */
  startLine: number;
  endLine: number;
  /** More lines to cite: where a name the import brings in is used. */
  also?: { startLine: number; endLine: number }[];
  /**
   * Where the import leads, when the adapter already knows: a Go import names
   * a package, and each file of it that defines a name in use is one ref.
   */
  resolved?: Resolution;
}

/** Where an import leads. */
export type Resolution =
  | { type: 'file'; path: string }
  | { type: 'external'; name: string }
  | { type: 'builtin' }
  | { type: 'unresolved' };

export interface AdapterSession {
  /** The imports of one file, in source order. Never throws: a file that cannot be parsed has none. */
  extract(relativePath: string, lines: string[]): ImportRef[];
  resolve(fromPath: string, specifier: string): Resolution;
}

/**
 * Everything the dependency graph knows about one family of languages.
 * Adding a language means adding an adapter; nothing else changes.
 */
export interface LanguageAdapter {
  id: string;
  /** For messages, e.g. "JavaScript, TypeScript and Vue". */
  label: string;
  handles(relativePath: string): boolean;
  /** Read whatever the adapter needs from the repository as a whole (configs, package list). */
  prepare(snapshot: SnapshotReader): Promise<AdapterSession>;
}
