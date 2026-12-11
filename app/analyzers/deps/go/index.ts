import type { SnapshotReader } from '../../../repo/snapshot-reader';
import { compareStrings } from '../../types';
import type { ImportRef, LanguageAdapter, Resolution } from '../adapter';
import { namesIn } from '../c-like';
import { GoFile, parseGo } from './parse';

/**
 * Go: which file uses which, read from the text of the files alone. Nothing
 * is built and no Go is needed on the machine.
 *
 * A Go import names a package, which is a directory of files. The graph is
 * of files, so an import leads to the files of the package that define the
 * names the importing file uses: `store.Open(...)` leads to the file with
 * `func Open`. The evidence is the import and the first line that uses a
 * name of that file.
 *
 * The files of one package use one another's top-level names without any
 * import. Those uses are lines too, with the line of the first use as
 * evidence. A name that the file itself declares inside a function, as a
 * parameter or with `:=` is not taken for a use of a top-level name, so a
 * use is sometimes missed rather than invented.
 */

const HANDLED = /\.go$/i;
/** Code of other modules copied in, and inputs of tests: not part of the program. */
const SKIPPED = /(?:^|\/)(?:vendor|testdata)\//;
const IS_TEST = /_test\.go$/i;
/** At most this many files are linked for one name declared in several (one per build target, say). */
const MAX_FILES_PER_NAME = 3;

function directoryOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf('/');
  return slash === -1 ? '' : relativePath.slice(0, slash);
}

function join(directory: string, rest: string): string {
  if (directory === '') return rest;
  return rest === '' ? directory : `${directory}/${rest}`;
}

/** `../x` from a directory, or undefined when it climbs out of the repository. */
function relative(directory: string, path: string): string | undefined {
  const parts = directory === '' ? [] : directory.split('/');
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join('/');
}

const isExported = (name: string): boolean => /^[A-Z]/.test(name);

interface Module {
  path: string;
  dir: string;
}

/** The module path, the modules it requires, and the local directories it replaces modules with. */
export function readGoMod(lines: string[], dir: string): { modules: Module[]; requires: string[] } {
  const modules: Module[] = [];
  const requires: string[] = [];
  let block: 'require' | 'replace' | null = null;
  for (const raw of lines) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '') continue;
    if (block !== null) {
      if (line === ')') {
        block = null;
        continue;
      }
    }
    let match: RegExpExecArray | null;
    if ((match = /^module\s+"?([^\s"]+)"?/.exec(line))) {
      modules.push({ path: match[1]!, dir });
    } else if ((match = /^(require|replace)\s*\($/.exec(line))) {
      block = match[1] as 'require' | 'replace';
    } else {
      const require = block === 'require' ? /^(\S+)\s+\S+/.exec(line) : /^require\s+(\S+)\s+\S+/.exec(line);
      if (require) requires.push(require[1]!);
      const replace = block === 'replace' ? /^(\S+)(?:\s+\S+)?\s*=>\s*(\S+)/.exec(line) : /^replace\s+(\S+)(?:\s+\S+)?\s*=>\s*(\S+)/.exec(line);
      if (replace && /^\.\.?\//.test(replace[2]!)) {
        const target = relative(dir, replace[2]!);
        if (target !== undefined) modules.push({ path: replace[1]!, dir: target });
      }
    }
  }
  return { modules, requires };
}

type Located = { type: 'package'; dir: string } | Resolution;

class GoResolver {
  constructor(
    private readonly modules: Module[],
    private readonly requires: string[],
    /** Directories with Go files that are not tests. */
    private readonly packageDirs: ReadonlySet<string>,
  ) {}

  locate(importPath: string): Located {
    // cgo's pseudo-package.
    if (importPath === 'C') return { type: 'builtin' };
    let best: Module | undefined;
    for (const module of this.modules) {
      if ((importPath === module.path || importPath.startsWith(`${module.path}/`)) && (!best || module.path.length > best.path.length)) {
        best = module;
      }
    }
    if (best) {
      const dir = join(best.dir, importPath.slice(best.path.length + 1));
      return this.packageDirs.has(dir) ? { type: 'package', dir } : { type: 'unresolved' };
    }
    if (this.modules.length === 0) {
      // A repository from before modules, laid out under GOPATH: the import path ends with the directory.
      let found: string | undefined;
      for (const dir of this.packageDirs) {
        if (dir !== '' && (importPath === dir || importPath.endsWith(`/${dir}`)) && (!found || dir.length > found.length)) {
          found = dir;
        }
      }
      if (found !== undefined) return { type: 'package', dir: found };
    }
    const segments = importPath.split('/');
    // The standard library is the only place import paths without a domain come from.
    if (!segments[0]!.includes('.')) return { type: 'builtin' };
    const required = this.requires
      .filter((path) => importPath === path || importPath.startsWith(`${path}/`))
      .sort((a, b) => b.length - a.length)[0];
    if (required !== undefined) return { type: 'external', name: required };
    const take = segments[0] === 'gopkg.in' ? 2 : 3;
    return { type: 'external', name: segments.slice(0, take).join('/') };
  }
}

/** Where names are used in a file: as `alias.Name`, and on their own. The first line of each, from 0. */
function usesIn(file: GoFile): { selected: Map<string, Map<string, number>>; plain: Map<string, number> } {
  const selected = new Map<string, Map<string, number>>();
  const plain = new Map<string, number>();
  file.bare.forEach((line, index) => {
    if (file.header.has(index)) return;
    for (const match of line.matchAll(/(?<![\w.$])([A-Za-z_]\w*)\s*\.\s*([A-Za-z_]\w*)/g)) {
      let names = selected.get(match[1]!);
      if (!names) {
        names = new Map();
        selected.set(match[1]!, names);
      }
      if (!names.has(match[2]!)) names.set(match[2]!, index);
    }
    const declaring = file.declaring.get(index);
    for (const { name, at } of namesIn(line)) {
      if (plain.has(name) || declaring?.has(name)) continue;
      // `Name: value` in a composite literal is a field; a label too.
      if (/^\s*:(?!=)/.test(line.slice(at + name.length))) continue;
      plain.set(name, index);
    }
  });
  return { selected, plain };
}

export const goAdapter: LanguageAdapter = {
  id: 'go',
  label: 'Go',
  handles: (relativePath) => HANDLED.test(relativePath) && !SKIPPED.test(relativePath),
  async prepare(snapshot: SnapshotReader) {
    const paths = snapshot.manifest.files
      .filter((file) => file.kind === 'text' && goAdapter.handles(file.path))
      .map((file) => file.path)
      .sort(compareStrings);
    const parsed = new Map<string, GoFile>();
    for (const path of paths) {
      parsed.set(path, parseGo(await snapshot.readLines(path)));
    }

    const modules: Module[] = [];
    const requires: string[] = [];
    for (const file of snapshot.manifest.files) {
      if (file.kind === 'text' && /(?:^|\/)go\.mod$/.test(file.path) && !SKIPPED.test(file.path)) {
        const read = readGoMod(await snapshot.readLines(file.path), directoryOf(file.path));
        modules.push(...read.modules);
        requires.push(...read.requires);
      }
    }

    /** The files of each directory, tests last. */
    const byDir = new Map<string, string[]>();
    for (const path of paths) {
      const dir = directoryOf(path);
      byDir.set(dir, [...(byDir.get(dir) ?? []), path]);
    }
    const packageDirs = new Set([...byDir.entries()].filter(([, files]) => files.some((file) => !IS_TEST.test(file))).map(([dir]) => dir));
    const resolver = new GoResolver(modules, requires, packageDirs);

    /** The files an importer sees of a package: not tests, not an external test package. */
    const importable = (dir: string): string[] =>
      (byDir.get(dir) ?? []).filter((file) => !IS_TEST.test(file) && !parsed.get(file)!.pkg.endsWith('_test'));
    const packageName = (dir: string, importPath: string): string => {
      const named = importable(dir).map((file) => parsed.get(file)!.pkg).find((pkg) => pkg !== '');
      if (named !== undefined) return named;
      const last = importPath.split('/').filter((part) => !/^v\d+$/.test(part)).pop() ?? importPath;
      return last.replace(/^go-/, '').replace(/[.-]go$/, '').replace(/[^\w]/g, '_');
    };
    /** Who declares each name, among some files. */
    const definers = (files: string[]): Map<string, string[]> => {
      const map = new Map<string, string[]>();
      for (const file of files) {
        for (const name of parsed.get(file)!.decls.keys()) map.set(name, [...(map.get(name) ?? []), file]);
      }
      return map;
    };
    const cache = new Map<string, Map<string, string[]>>();
    const definersOf = (key: string, files: () => string[]): Map<string, string[]> => {
      let map = cache.get(key);
      if (!map) {
        map = definers(files());
        cache.set(key, map);
      }
      return map;
    };

    return {
      extract(relativePath, lines) {
        const file = parsed.get(relativePath) ?? parseGo(lines);
        const dir = directoryOf(relativePath);
        const test = IS_TEST.test(relativePath);
        const { selected, plain } = usesIn(file);
        const refs: ImportRef[] = [];
        /** One ref for each file a set of uses leads to, cited by the first use of a name of that file. */
        const toFiles = (uses: Iterable<[string, number]>, defs: Map<string, string[]>, base: Omit<ImportRef, 'startLine' | 'endLine'>, importLine?: number): void => {
          const first = new Map<string, number>();
          for (const [name, line] of uses) {
            for (const target of (defs.get(name) ?? []).slice(0, MAX_FILES_PER_NAME)) {
              if (target !== relativePath && (first.get(target) ?? Infinity) > line) first.set(target, line);
            }
          }
          for (const [target, line] of [...first.entries()].sort((a, b) => a[1] - b[1] || compareStrings(a[0], b[0]))) {
            const use = { startLine: line + 1, endLine: line + 1 };
            refs.push(
              importLine === undefined
                ? { ...base, ...use, resolved: { type: 'file', path: target } }
                : { ...base, startLine: importLine, endLine: importLine, also: [use], resolved: { type: 'file', path: target } },
            );
          }
        };

        const aliases = new Set<string>();
        for (const item of file.imports) {
          const located = resolver.locate(item.path);
          if (located.type !== 'package') {
            refs.push({ specifier: item.path, kind: 'import', startLine: item.line, endLine: item.line, resolved: located });
            continue;
          }
          const files = importable(located.dir);
          const base = { specifier: item.path, kind: 'import' as const };
          if (item.alias === '_') {
            // Imported for what its `init` functions do.
            for (const target of files.filter((candidate) => parsed.get(candidate)!.hasInit)) {
              refs.push({ ...base, startLine: item.line, endLine: item.line, resolved: { type: 'file', path: target } });
            }
            continue;
          }
          const defs = definersOf(`import\n${located.dir}`, () => files);
          if (item.alias === '.') {
            toFiles([...plain].filter(([name]) => isExported(name)), defs, base, item.line);
            continue;
          }
          const local = item.alias ?? packageName(located.dir, item.path);
          aliases.add(local);
          toFiles([...(selected.get(local) ?? [])].filter(([name]) => isExported(name)), defs, base, item.line);
        }

        if (file.pkg !== '') {
          const defs = definersOf(`same\n${dir}\n${file.pkg}\n${test}`, () =>
            (byDir.get(dir) ?? []).filter((other) => parsed.get(other)!.pkg === file.pkg && (test || !IS_TEST.test(other))),
          );
          const uses = [...plain].filter(([name]) => !file.decls.has(name) && !file.locals.has(name) && !aliases.has(name));
          toFiles(uses, defs, { specifier: file.pkg, kind: 'same-package' });
        }
        return refs;
      },
      resolve(_fromPath, specifier) {
        const located = resolver.locate(specifier);
        return located.type === 'package' ? { type: 'unresolved' } : located;
      },
    };
  },
};
