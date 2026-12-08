import type { SnapshotReader } from '../../../repo/snapshot-reader';
import { compareStrings } from '../../types';
import type { Resolution } from '../adapter';
import { PYTHON_STDLIB } from './stdlib';

/**
 * Finds the file a Python import leads to, from the files of the repository
 * alone.
 *
 * Python looks modules up along a search path that depends on how a program
 * is started, which a repository does not say. So the directories that are
 * commonly on that path are tried, the likeliest first:
 *
 * 1. where the importing file's own top-level package lives (or the file's
 *    directory, for a script outside any package);
 * 2. the other such directories, those above the importing file first;
 *    among them the repository root, `src`, and every directory with a
 *    `pyproject.toml`, `setup.py` or `setup.cfg`.
 *
 * A relative import needs none of this: it is resolved from the importing
 * file's directory.
 */

const MODULE_SUFFIXES = ['.py', '/__init__.py', '.pyi', '/__init__.pyi'];
const PROJECT_FILES = new Set(['pyproject.toml', 'setup.py', 'setup.cfg']);

function directoryOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf('/');
  return slash === -1 ? '' : relativePath.slice(0, slash);
}

function join(directory: string, rest: string): string {
  if (directory === '') return rest;
  return rest === '' ? directory : `${directory}/${rest}`;
}

/** Split `..pkg.mod` into the number of leading dots and the dotted name. */
export function splitSpecifier(specifier: string): { level: number; parts: string[] } {
  const level = specifier.length - specifier.replace(/^\.+/, '').length;
  const name = specifier.slice(level);
  return { level, parts: name === '' ? [] : name.split('.') };
}

export class PythonResolver {
  private constructor(
    private readonly files: ReadonlySet<string>,
    /** Directories that hold Python files, directly or further down. */
    private readonly directories: ReadonlySet<string>,
    private readonly roots: readonly string[],
  ) {}

  static async create(snapshot: SnapshotReader): Promise<PythonResolver> {
    const files = new Set<string>();
    const directories = new Set<string>();
    const roots = new Set<string>(['']);

    for (const file of snapshot.manifest.files) {
      const name = file.path.slice(file.path.lastIndexOf('/') + 1);
      const directory = directoryOf(file.path);
      if (PROJECT_FILES.has(name)) {
        roots.add(directory);
      }
      if (file.kind !== 'text' || !/\.pyi?$/i.test(file.path)) {
        continue;
      }
      files.add(file.path);
      for (let current = directory; ; current = directoryOf(current)) {
        directories.add(current);
        if (current === '') break;
      }
    }

    const resolver = new PythonResolver(files, directories, []);
    for (const file of files) {
      roots.add(resolver.homeOf(file));
    }
    for (const root of [...roots]) {
      const src = join(root, 'src');
      if (directories.has(src)) {
        roots.add(src);
      }
    }
    return new PythonResolver(files, directories, [...roots].sort(compareStrings));
  }

  private isPackage(directory: string): boolean {
    return this.files.has(join(directory, '__init__.py')) || this.files.has(join(directory, '__init__.pyi'));
  }

  /** The directory a file's absolute imports start from: above its top-level package, or its own directory. */
  private homeOf(file: string): string {
    let directory = directoryOf(file);
    while (directory !== '' && this.isPackage(directory)) {
      directory = directoryOf(directory);
    }
    // A package at the very top of the repository is importable from the root.
    return directory;
  }

  /** The file of module `parts` below `base`, when there is one. */
  private moduleFile(base: string, parts: string[]): string | undefined {
    const stem = join(base, parts.join('/'));
    if (parts.length === 0) {
      return ['__init__.py', '__init__.pyi'].map((name) => join(base, name)).find((path) => this.files.has(path));
    }
    return MODULE_SUFFIXES.map((suffix) => `${stem}${suffix}`).find((path) => this.files.has(path));
  }

  /** Where the dots of a relative import lead, or undefined when they climb out of the repository. */
  private relativeBase(fromPath: string, level: number): string | undefined {
    let base = directoryOf(fromPath);
    for (let step = 1; step < level; step += 1) {
      if (base === '') {
        return undefined;
      }
      base = directoryOf(base);
    }
    return base;
  }

  private rootsFor(fromPath: string): string[] {
    const home = this.homeOf(fromPath);
    const isAbove = (root: string): boolean => root === '' || fromPath.startsWith(`${root}/`);
    const others = this.roots
      .filter((root) => root !== home)
      .sort((a, b) => Number(isAbove(b)) - Number(isAbove(a)) || b.length - a.length || compareStrings(a, b));
    return [home, ...others];
  }

  /**
   * The file of exactly this module, or undefined. Used to tell
   * `from pkg import submodule` from `from pkg import name`.
   */
  exact(fromPath: string, specifier: string): string | undefined {
    const { level, parts } = splitSpecifier(specifier);
    if (level > 0) {
      const base = this.relativeBase(fromPath, level);
      return base === undefined ? undefined : this.moduleFile(base, parts);
    }
    for (const root of this.rootsFor(fromPath)) {
      const file = this.moduleFile(root, parts);
      if (file !== undefined) {
        return file;
      }
    }
    return undefined;
  }

  resolve(fromPath: string, specifier: string): Resolution {
    const { level, parts } = splitSpecifier(specifier);
    const file = this.exact(fromPath, specifier);
    if (file !== undefined) {
      return { type: 'file', path: file };
    }
    const top = parts[0];
    if (level > 0 || top === undefined) {
      return { type: 'unresolved' };
    }
    // Part of this repository, but the module named is not in it.
    const inRepository = this.roots.some(
      (root) => this.moduleFile(root, [top]) !== undefined || this.directories.has(join(root, top)),
    );
    if (inRepository) {
      return { type: 'unresolved' };
    }
    if (PYTHON_STDLIB.has(top)) {
      return { type: 'builtin' };
    }
    // The name imported is not always the name installed (`yaml` comes from PyYAML), so it is reported as written.
    return { type: 'external', name: top };
  }
}
