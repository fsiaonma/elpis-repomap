import * as path from 'path';
import ts from 'typescript';
import type { SnapshotReader } from '../../../repo/snapshot-reader';
import { compareStrings, isAuxiliaryPath } from '../../types';
import type { Resolution } from '../adapter';

/**
 * Decides which file an import leads to, using only what the repository
 * itself declares:
 *
 * 1. relative paths, with the usual extension and `index` lookup;
 * 2. `paths` and `baseUrl` of the nearest tsconfig.json or jsconfig.json;
 * 3. packages of the repository itself (a monorepo's workspaces), by the
 *    `name` in their package.json;
 * 4. anything else that looks like a package name is an external package.
 *
 * Aliases defined in bundler configs (vite.config.js, webpack.config.js) are
 * code, and code is never run here, so imports through them stay unresolved
 * and are reported as such.
 */

const posix = path.posix;

/** Tried in this order when an import has no extension. */
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.d.ts', '.json'];

/** TypeScript sources are imported by the name of their compiled output. */
const COMPILED_TO_SOURCE: Record<string, string[]> = {
  '.js': ['.ts', '.tsx', '.d.ts'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts', '.d.mts'],
  '.cjs': ['.cts', '.d.cts'],
};

/** Build output directories that are usually not committed; the source sits in `src`. */
const BUILD_DIRECTORIES = ['dist/', 'lib/', 'build/', 'out/', 'esm/', 'cjs/', 'es/'];

const PACKAGE_ENTRY_FALLBACKS = ['src/index', 'index', 'lib/index', 'src/main', 'main'];

/**
 * Fixed list rather than `require('module').builtinModules`, so the result
 * does not depend on the Node version doing the analysis.
 */
const NODE_BUILTINS = new Set([
  'assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console', 'constants', 'crypto',
  'dgram', 'diagnostics_channel', 'dns', 'domain', 'events', 'fs', 'http', 'http2', 'https',
  'inspector', 'module', 'net', 'os', 'path', 'perf_hooks', 'process', 'punycode', 'querystring',
  'readline', 'repl', 'stream', 'string_decoder', 'sys', 'timers', 'tls', 'trace_events', 'tty',
  'url', 'util', 'v8', 'vm', 'wasi', 'worker_threads', 'zlib',
]);

const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i;

interface PathMapping {
  /** Text before `*`, or the whole pattern when it has no `*`. */
  prefix: string;
  suffix: string;
  wildcard: boolean;
  /** Repository-relative, may contain `*`. */
  targets: string[];
}

interface PathConfig {
  /** Repository-relative directory. */
  baseUrl?: string;
  mappings?: PathMapping[];
}

interface WorkspacePackage {
  directory: string;
  manifest: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Normalise a repository-relative path. Null when it points outside the repository. */
function normalize(relativePath: string): string | null {
  const normalized = posix.normalize(relativePath).replace(/\/+$/, '');
  if (normalized === '..' || normalized.startsWith('../') || posix.isAbsolute(normalized)) {
    return null;
  }
  return normalized === '.' ? '' : normalized;
}

function directoryOf(relativePath: string): string {
  const slash = relativePath.lastIndexOf('/');
  return slash === -1 ? '' : relativePath.slice(0, slash);
}

/** Every string in an `exports` value, in declaration order. */
function collectStrings(value: unknown, into: string[]): void {
  if (typeof value === 'string') {
    into.push(value);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectStrings(item, into));
  } else if (isRecord(value)) {
    Object.values(value).forEach((item) => collectStrings(item, into));
  }
}

export class JsResolver {
  private readonly files: ReadonlySet<string>;
  private readonly configs = new Map<string, PathConfig | null>();
  private readonly configFiles = new Map<string, string[]>();
  private readonly configForDirectory = new Map<string, PathConfig | null>();
  private readonly packages = new Map<string, WorkspacePackage>();

  private constructor(
    files: ReadonlySet<string>,
    private readonly jsonFiles: ReadonlyMap<string, string>,
  ) {
    this.files = files;
  }

  static async create(snapshot: SnapshotReader): Promise<JsResolver> {
    const files = new Set<string>();
    const jsonFiles = new Map<string, string>();
    for (const file of snapshot.manifest.files) {
      files.add(file.path);
      const name = file.path.slice(file.path.lastIndexOf('/') + 1);
      const wanted = name === 'package.json' || /^[tj]sconfig(\.[^/]+)?\.json$/.test(name);
      if (wanted && file.kind === 'text') {
        jsonFiles.set(file.path, (await snapshot.readLines(file.path)).join('\n'));
      }
    }

    const resolver = new JsResolver(files, jsonFiles);
    resolver.indexConfigs();
    resolver.indexPackages();
    return resolver;
  }

  resolve(fromPath: string, rawSpecifier: string): Resolution {
    // "./icon.svg?raw", "./worker?worker"
    const query = rawSpecifier.indexOf('?');
    const specifier = query > 0 ? rawSpecifier.slice(0, query) : rawSpecifier;
    if (specifier === '') {
      return { type: 'unresolved' };
    }

    if (specifier === '.' || specifier === '..' || specifier.startsWith('./') || specifier.startsWith('../')) {
      const target = normalize(posix.join(directoryOf(fromPath), specifier));
      const file = target === null ? undefined : this.resolveFile(target);
      return file === undefined ? { type: 'unresolved' } : { type: 'file', path: file };
    }

    if (/^https?:\/\//i.test(specifier)) {
      const host = /^https?:\/\/([^/]+)/i.exec(specifier)?.[1];
      return host ? { type: 'external', name: host } : { type: 'unresolved' };
    }
    if (specifier.startsWith('/')) {
      // Served from the project root by dev servers.
      const file = this.resolveFile(specifier.replace(/^\/+/, ''));
      return file === undefined ? { type: 'unresolved' } : { type: 'file', path: file };
    }
    if (specifier.startsWith('node:') || specifier.startsWith('bun:')) {
      return { type: 'builtin' };
    }

    const config = this.pathConfigFor(directoryOf(fromPath));
    if (config) {
      const mapped = this.resolveThroughPaths(specifier, config);
      if (mapped !== undefined) {
        return { type: 'file', path: mapped };
      }
    }

    const packageName = this.packageNameOf(specifier);
    if (packageName !== undefined) {
      const workspacePackage = this.packages.get(packageName);
      if (workspacePackage) {
        const file = this.resolveInPackage(workspacePackage, specifier.slice(packageName.length + 1));
        return file === undefined ? { type: 'unresolved' } : { type: 'file', path: file };
      }
    }

    if (NODE_BUILTINS.has(specifier.split('/')[0]!)) {
      return { type: 'builtin' };
    }

    if (config?.baseUrl !== undefined) {
      const target = normalize(posix.join(config.baseUrl, specifier));
      const file = target === null ? undefined : this.resolveFile(target);
      if (file !== undefined) {
        return { type: 'file', path: file };
      }
    }

    return packageName === undefined ? { type: 'unresolved' } : { type: 'external', name: packageName };
  }

  private packageNameOf(specifier: string): string | undefined {
    const segments = specifier.split('/');
    const name = specifier.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0]!;
    return PACKAGE_NAME.test(name) ? name : undefined;
  }

  /** Match a path to a file of the snapshot: as written, by extension, or as a directory with an index. */
  private resolveFile(target: string): string | undefined {
    if (target !== '' && this.files.has(target)) {
      return target;
    }
    const dot = target.lastIndexOf('.');
    const extension = dot > target.lastIndexOf('/') ? target.slice(dot) : '';
    for (const replacement of COMPILED_TO_SOURCE[extension] ?? []) {
      const candidate = target.slice(0, dot) + replacement;
      if (this.files.has(candidate)) {
        return candidate;
      }
    }
    if (target !== '') {
      for (const added of EXTENSIONS) {
        if (this.files.has(target + added)) {
          return target + added;
        }
      }
    }
    const index = target === '' ? 'index' : `${target}/index`;
    for (const added of EXTENSIONS) {
      if (this.files.has(index + added)) {
        return index + added;
      }
    }
    return undefined;
  }

  // ---- tsconfig / jsconfig ----

  private indexConfigs(): void {
    for (const file of this.jsonFiles.keys()) {
      const name = file.slice(file.lastIndexOf('/') + 1);
      if (name === 'tsconfig.json' || name === 'jsconfig.json') {
        const directory = directoryOf(file);
        const list = this.configFiles.get(directory) ?? [];
        list.push(file);
        // tsconfig.json before jsconfig.json.
        list.sort((a, b) => compareStrings(b, a));
        this.configFiles.set(directory, list);
      }
    }
  }

  private loadConfig(file: string, depth: number): PathConfig | null {
    const cached = this.configs.get(file);
    if (cached !== undefined) {
      return cached;
    }
    this.configs.set(file, null); // guards against `extends` cycles

    const text = this.jsonFiles.get(file);
    const parsed = text === undefined ? undefined : ts.parseConfigFileTextToJson(file, text).config;
    if (!isRecord(parsed)) {
      return null;
    }

    const directory = directoryOf(file);
    const result: PathConfig = {};

    const parents = Array.isArray(parsed.extends) ? parsed.extends : [parsed.extends];
    for (const parent of parents) {
      // Only configs of this repository; "@tsconfig/node20/tsconfig.json" is a package.
      if (typeof parent !== 'string' || !parent.startsWith('.') || depth >= 8) {
        continue;
      }
      const target = normalize(posix.join(directory, parent));
      if (target === null) {
        continue;
      }
      const parentFile = [target, `${target}.json`].find((candidate) => this.jsonFiles.has(candidate));
      const inherited = parentFile === undefined ? null : this.loadConfig(parentFile, depth + 1);
      if (inherited) {
        Object.assign(result, inherited);
      }
    }

    const options = isRecord(parsed.compilerOptions) ? parsed.compilerOptions : {};
    if (typeof options.baseUrl === 'string') {
      const baseUrl = normalize(posix.join(directory, options.baseUrl));
      if (baseUrl !== null) {
        result.baseUrl = baseUrl;
      }
    }
    if (isRecord(options.paths)) {
      // Targets are relative to baseUrl when this file sets one, otherwise to the file itself.
      const base = typeof options.baseUrl === 'string' && result.baseUrl !== undefined ? result.baseUrl : directory;
      const mappings: PathMapping[] = [];
      for (const [pattern, targets] of Object.entries(options.paths)) {
        if (!Array.isArray(targets)) {
          continue;
        }
        const star = pattern.indexOf('*');
        mappings.push({
          prefix: star === -1 ? pattern : pattern.slice(0, star),
          suffix: star === -1 ? '' : pattern.slice(star + 1),
          wildcard: star !== -1,
          targets: targets
            .filter((target): target is string => typeof target === 'string')
            .map((target) => posix.join(base, target)),
        });
      }
      // Longest prefix first, as TypeScript does.
      mappings.sort((a, b) => b.prefix.length - a.prefix.length || compareStrings(a.prefix, b.prefix));
      result.mappings = mappings;
    }

    this.configs.set(file, result);
    return result;
  }

  /** The nearest config, walking up from a directory, that says anything about paths. */
  private pathConfigFor(directory: string): PathConfig | null {
    const cached = this.configForDirectory.get(directory);
    if (cached !== undefined) {
      return cached;
    }

    let found: PathConfig | null = null;
    for (const file of this.configFiles.get(directory) ?? []) {
      const config = this.loadConfig(file, 0);
      if (config && (config.mappings !== undefined || config.baseUrl !== undefined)) {
        found = config;
        break;
      }
    }
    if (!found && directory !== '') {
      found = this.pathConfigFor(directoryOf(directory));
    }
    this.configForDirectory.set(directory, found);
    return found;
  }

  private resolveThroughPaths(specifier: string, config: PathConfig): string | undefined {
    for (const mapping of config.mappings ?? []) {
      let matched: string;
      if (mapping.wildcard) {
        if (
          specifier.length < mapping.prefix.length + mapping.suffix.length ||
          !specifier.startsWith(mapping.prefix) ||
          !specifier.endsWith(mapping.suffix)
        ) {
          continue;
        }
        matched = specifier.slice(mapping.prefix.length, specifier.length - mapping.suffix.length);
      } else if (specifier === mapping.prefix) {
        matched = '';
      } else {
        continue;
      }

      for (const target of mapping.targets) {
        const candidate = normalize(target.replace('*', matched));
        const file = candidate === null ? undefined : this.resolveFile(candidate);
        if (file !== undefined) {
          return file;
        }
      }
    }
    return undefined;
  }

  // ---- packages of the repository itself ----

  private indexPackages(): void {
    const candidates: { name: string; file: string; manifest: Record<string, unknown> }[] = [];
    for (const [file, text] of this.jsonFiles) {
      if (!file.endsWith('package.json')) {
        continue;
      }
      let manifest: unknown;
      try {
        manifest = JSON.parse(text);
      } catch {
        continue;
      }
      if (isRecord(manifest) && typeof manifest.name === 'string' && manifest.name !== '') {
        candidates.push({ name: manifest.name, file, manifest });
      }
    }

    // When a name is declared twice, the real package wins over a copy in tests or examples.
    candidates.sort(
      (a, b) =>
        Number(isAuxiliaryPath(a.file)) - Number(isAuxiliaryPath(b.file)) ||
        a.file.split('/').length - b.file.split('/').length ||
        compareStrings(a.file, b.file),
    );
    for (const candidate of candidates) {
      if (!this.packages.has(candidate.name)) {
        this.packages.set(candidate.name, {
          directory: directoryOf(candidate.file),
          manifest: candidate.manifest,
        });
      }
    }
  }

  private resolveInPackage(workspacePackage: WorkspacePackage, subpath: string): string | undefined {
    const { directory, manifest } = workspacePackage;
    const declared: string[] = [];
    const exportsField = manifest.exports;

    if (subpath === '') {
      if (typeof manifest.source === 'string') {
        declared.push(manifest.source);
      }
      if (isRecord(exportsField)) {
        const keys = Object.keys(exportsField);
        collectStrings(keys.some((key) => key.startsWith('.')) ? exportsField['.'] : exportsField, declared);
      } else {
        collectStrings(exportsField, declared);
      }
      for (const field of ['module', 'main', 'types', 'typings']) {
        if (typeof manifest[field] === 'string') {
          declared.push(manifest[field] as string);
        }
      }
    } else if (isRecord(exportsField)) {
      for (const [key, value] of Object.entries(exportsField)) {
        const star = key.indexOf('*');
        if (key === `./${subpath}`) {
          collectStrings(value, declared);
        } else if (star !== -1) {
          const prefix = key.slice(2, star);
          const suffix = key.slice(star + 1);
          if (subpath.startsWith(prefix) && subpath.endsWith(suffix) && subpath.length >= prefix.length + suffix.length) {
            const matched = subpath.slice(prefix.length, subpath.length - suffix.length);
            const targets: string[] = [];
            collectStrings(value, targets);
            declared.push(...targets.map((target) => target.replace('*', matched)));
          }
        }
      }
    }

    for (const entry of declared) {
      const file = this.resolveDeclaredEntry(directory, entry);
      if (file !== undefined) {
        return file;
      }
    }

    const fallbacks = subpath === '' ? PACKAGE_ENTRY_FALLBACKS : [subpath, `src/${subpath}`];
    for (const fallback of fallbacks) {
      const target = normalize(posix.join(directory, fallback));
      const file = target === null ? undefined : this.resolveFile(target);
      if (file !== undefined) {
        return file;
      }
    }
    return undefined;
  }

  /**
   * A package usually declares its build output (`dist/index.js`), which is
   * not committed. When the declared file is missing, look for the source it
   * is built from, at the same path under `src`.
   */
  private resolveDeclaredEntry(directory: string, entry: string): string | undefined {
    const relative = entry.replace(/^\.\//, '');
    const target = normalize(posix.join(directory, relative));
    if (target === null) {
      return undefined;
    }
    const file = this.resolveFile(target);
    if (file !== undefined) {
      return file;
    }

    const buildDirectory = BUILD_DIRECTORIES.find((prefix) => relative.startsWith(prefix));
    if (buildDirectory === undefined) {
      return undefined;
    }
    const inSource = `src/${relative.slice(buildDirectory.length)}`.replace(/(\.d)?\.[cm]?[jt]s$/, '');
    const sourceTarget = normalize(posix.join(directory, inSource));
    return sourceTarget === null ? undefined : this.resolveFile(sourceTarget);
  }
}
