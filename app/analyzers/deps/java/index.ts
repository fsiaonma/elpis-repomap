import type { SnapshotReader } from '../../../repo/snapshot-reader';
import { compareStrings } from '../../types';
import type { ImportRef, LanguageAdapter, Resolution } from '../adapter';
import { lexCLike, namesIn } from '../c-like';

/**
 * Java: which file uses which, read from the text of the files alone.
 * Nothing is compiled and no JDK is needed on the machine.
 *
 * A class is found by the package its file declares and the types the file
 * declares at the top level, wherever the file lies, so any layout of
 * source directories works.
 *
 * - `import a.b.C;` and `import static a.b.C.m;` lead to the file of `C`.
 * - `import a.b.*;` leads to the classes of `a.b` the file uses by name;
 *   the evidence is the import and the first use.
 * - Classes of the file's own package need no import. A use of one by name
 *   leads to its file, with the first use as evidence.
 */

const HANDLED = /\.java$/i;
const NAME = '[A-Za-z_$][\\w$]*';
const PACKAGE = new RegExp(`^\\s*package\\s+(${NAME}(?:\\s*\\.\\s*${NAME})*)\\s*;`);
const IMPORT = new RegExp(`^\\s*import\\s+(static\\s+)?(${NAME}(?:\\s*\\.\\s*${NAME})*)(\\s*\\.\\s*\\*)?\\s*;`);
const TYPE = new RegExp(`(?:^|[^\\w$.@])(?:class|interface|enum|record)\\s+(${NAME})|@interface\\s+(${NAME})`, 'g');

/** Packages of the JDK itself. `javax` is partly the JDK and partly libraries (servlet, persistence). */
const JDK = /^(?:java|jdk|sun|com\.sun|org\.w3c|org\.xml|org\.ietf|org\.omg|javax\.(?:accessibility|annotation\.processing|crypto|imageio|lang\.model|management|naming|net|print|rmi|script|security|sound|sql|swing|tools|transaction\.xa|xml))(?:\.|$)/;
/** First segments after which a library's name takes three segments (`org.springframework.boot`), not two. */
const DOMAINS = new Set(['com', 'org', 'io', 'net', 'dev', 'me', 'co', 'edu', 'gov', 'ai', 'app', 'cn', 'uk', 'de', 'fr', 'jp', 'info', 'tech']);

interface JavaImport {
  name: string;
  isStatic: boolean;
  wildcard: boolean;
  line: number;
}

interface JavaFile {
  pkg: string;
  imports: JavaImport[];
  /** Types declared at the top level. */
  types: Set<string>;
  /** Comments and strings blanked out. */
  bare: string[];
  /** Lines (from 0) of the package and import declarations. */
  header: Set<number>;
}

export function parseJava(lines: string[]): JavaFile {
  const { bare } = lexCLike(lines, { textBlocks: true });
  const file: JavaFile = { pkg: '', imports: [], types: new Set(), bare, header: new Set() };
  let depth = 0;
  bare.forEach((text, index) => {
    if (depth === 0) {
      const pkg = PACKAGE.exec(text);
      const imp = IMPORT.exec(text);
      if (pkg) {
        file.pkg = pkg[1]!.replace(/\s+/g, '');
        file.header.add(index);
      } else if (imp) {
        file.imports.push({ name: imp[2]!.replace(/\s+/g, ''), isStatic: imp[1] !== undefined, wildcard: imp[3] !== undefined, line: index + 1 });
        file.header.add(index);
      }
    }
    // Declarations at the top level: what comes before the first brace on the line is still at the depth it began with.
    for (const part of text.split(/([{}])/)) {
      if (part === '{') depth += 1;
      else if (part === '}') depth = Math.max(0, depth - 1);
      else if (depth === 0) {
        for (const match of part.matchAll(TYPE)) file.types.add((match[1] ?? match[2])!);
      }
    }
  });
  return file;
}

function directoryOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf('/');
  return slash === -1 ? '' : relativePath.slice(0, slash);
}

/** How many leading path segments two paths share: files of one module or source tree share more. */
function shared(a: string, b: string): number {
  const x = a.split('/');
  const y = b.split('/');
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n += 1;
  return n;
}

/** Of several files that declare the same class, the one nearest to the file that uses it. */
function nearest(candidates: string[] | undefined, from: string): string | undefined {
  if (!candidates || candidates.length === 0) return undefined;
  return [...candidates].sort((a, b) => shared(b, from) - shared(a, from) || compareStrings(a, b))[0];
}

function libraryName(packageName: string): string {
  const parts = packageName.split('.');
  return parts.slice(0, DOMAINS.has(parts[0]!) ? 3 : 2).join('.');
}

export const javaAdapter: LanguageAdapter = {
  id: 'java',
  label: 'Java',
  handles: (relativePath) => HANDLED.test(relativePath),
  async prepare(snapshot: SnapshotReader) {
    const paths = snapshot.manifest.files
      .filter((file) => file.kind === 'text' && HANDLED.test(file.path))
      .map((file) => file.path)
      .sort(compareStrings);
    const parsed = new Map<string, JavaFile>();
    /** `a.b.C` to the files that declare it. */
    const byName = new Map<string, string[]>();
    /** A package to its classes and the files that declare them. Files without a package are grouped by directory. */
    const byPackage = new Map<string, Map<string, string[]>>();
    const packageKey = (file: JavaFile, path: string): string => (file.pkg === '' ? `\u0000${directoryOf(path)}` : file.pkg);
    for (const path of paths) {
      const file = parseJava(await snapshot.readLines(path));
      parsed.set(path, file);
      const key = packageKey(file, path);
      let classes = byPackage.get(key);
      if (!classes) {
        classes = new Map();
        byPackage.set(key, classes);
      }
      for (const type of file.types) {
        const name = file.pkg === '' ? type : `${file.pkg}.${type}`;
        byName.set(name, [...(byName.get(name) ?? []), path]);
        classes.set(type, [...(classes.get(type) ?? []), path]);
      }
    }

    /** The file of a class named in full, or of the class that encloses it (`a.b.C.Inner`). */
    const classFile = (name: string, from: string): string | undefined => {
      const parts = name.split('.');
      for (let length = parts.length; length >= Math.min(2, parts.length); length -= 1) {
        const found = nearest(byName.get(parts.slice(0, length).join('.')), from);
        if (found !== undefined) return found;
      }
      return undefined;
    };
    /** Where an import that is not of this repository leads. */
    const elsewhere = (packageName: string): Resolution => {
      if (JDK.test(packageName)) return { type: 'builtin' };
      // Within the packages of this repository, but not a class it has.
      const ours = [...byPackage.keys()].some(
        (own) => !own.startsWith('\u0000') && (packageName === own || packageName.startsWith(`${own}.`) || own.startsWith(`${packageName}.`)),
      );
      if (ours) return { type: 'unresolved' };
      return { type: 'external', name: libraryName(packageName) };
    };
    const resolveImport = (item: JavaImport, from: string): Resolution => {
      // `import static a.b.C.m` names a member; `import a.b.C` a class.
      const className = item.isStatic && !item.wildcard ? item.name.split('.').slice(0, -1).join('.') : item.name;
      const file = classFile(className, from);
      if (file !== undefined) return { type: 'file', path: file };
      const packageName = className.split('.').filter((part) => /^[a-z_$]/.test(part)).join('.');
      return elsewhere(packageName || className);
    };

    return {
      extract(relativePath, lines) {
        const file = parsed.get(relativePath) ?? parseJava(lines);
        const refs: ImportRef[] = [];

        // The first use of each name, from 0.
        const firstUse = new Map<string, number>();
        file.bare.forEach((line, index) => {
          if (file.header.has(index)) return;
          for (const { name } of namesIn(line)) {
            if (!firstUse.has(name)) firstUse.set(name, index);
          }
        });
        /** Simple names that a single-type import brings in: they hide classes of the same name in the package. */
        const imported = new Set(
          file.imports.filter((item) => !item.wildcard && !item.isStatic).map((item) => item.name.split('.').pop()!),
        );
        const ownKey = file.pkg === '' ? `\u0000${directoryOf(relativePath)}` : file.pkg;
        /** One ref for each file of a package whose classes are used, cited by the first use. */
        const usedFrom = (classes: Map<string, string[]>, base: Omit<ImportRef, 'startLine' | 'endLine'>, importLine?: number): void => {
          const first = new Map<string, number>();
          for (const [type, files] of classes) {
            const line = firstUse.get(type);
            if (line === undefined || imported.has(type) || file.types.has(type)) continue;
            const target = nearest(files, relativePath);
            if (target !== undefined && target !== relativePath && (first.get(target) ?? Infinity) > line) first.set(target, line);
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

        for (const item of file.imports) {
          const base = { specifier: item.name, kind: 'import' as const };
          const lines = { startLine: item.line, endLine: item.line };
          if (item.wildcard && !item.isStatic) {
            const classes = byPackage.get(item.name);
            if (classes && item.name !== ownKey) {
              usedFrom(classes, base, item.line);
              continue;
            }
            // `import a.b.C.*` brings in the nested classes of C.
            const enclosing = byName.has(item.name) ? classFile(item.name, relativePath) : undefined;
            refs.push({ ...base, ...lines, resolved: enclosing !== undefined ? { type: 'file', path: enclosing } : elsewhere(item.name) });
            continue;
          }
          refs.push({ ...base, ...lines, resolved: resolveImport(item, relativePath) });
        }

        const own = byPackage.get(ownKey);
        if (own) usedFrom(own, { specifier: file.pkg, kind: 'same-package' });
        return refs;
      },
      resolve(fromPath, specifier) {
        const file = classFile(specifier, fromPath);
        return file !== undefined ? { type: 'file', path: file } : elsewhere(specifier);
      },
    };
  },
};
