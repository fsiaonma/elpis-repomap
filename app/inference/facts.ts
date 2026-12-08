import type { StaticAnalysis } from '../analyzers/static';
import type { SnapshotReader } from '../repo/snapshot-reader';
import { normalizeRepoPath } from './paths';
import type { DirectoryIndex, Refusal } from './reading';

/**
 * A summary of what the static analysis found, for a model to start from.
 * It is told what the code says instead of being asked to guess it again
 * (sdd/part1-mvp/spec.md §9, item 4).
 *
 * Nothing here is new information: every number comes from the static part
 * of the report.
 */

const MAX_LANGUAGES = 8;
const MAX_STACK_ITEMS = 40;
const MAX_MANIFESTS = 20;
const MAX_CHILDREN = 60;
const MAX_GROUP_EDGES = 60;
const MAX_KEY_FILES = 20;
const MAX_EXTERNALS = 20;

interface FileEdge {
  from: string;
  to: string;
}

export interface StaticFacts {
  repository: { name: string; files: number; lines: number };
  languages: { name: string; share: string; files: number }[];
  stack: { name: string; category: string; version?: string; onlyInExamplesOrTests?: true }[];
  manifests: { file: string; ecosystem: string; name?: string }[];
  dependencies:
    | { available: false; reason: string }
    | { available: true; files: number; externalPackages: { name: string; importers: number }[] };
  /** Import edges between files, from the dependency graph. */
  fileEdges: FileEdge[];
}

export function buildStaticFacts(analysis: StaticAnalysis, snapshot: SnapshotReader): StaticFacts {
  const stack = analysis.sections.stack.data;
  const dependencies = analysis.sections.dependencies;
  const graph = analysis.graphs.find((candidate) => candidate.id === dependencies.data?.graphId);
  const pathOf = new Map((graph?.nodes ?? []).map((node) => [node.id, node.path]));

  const fileEdges: FileEdge[] = [];
  for (const edge of graph?.edges ?? []) {
    const from = pathOf.get(edge.from);
    const to = pathOf.get(edge.to);
    if (from !== undefined && to !== undefined) {
      fileEdges.push({ from, to });
    }
  }

  return {
    repository: {
      name: snapshot.manifest.repoName,
      files: snapshot.manifest.totals.files,
      lines: snapshot.manifest.totals.lines,
    },
    languages: (stack?.languages ?? [])
      .filter((language) => language.share > 0)
      .slice(0, MAX_LANGUAGES)
      .map((language) => ({
        name: language.name,
        share: `${Math.round(language.share * 100)}%`,
        files: language.files,
      })),
    stack: (stack?.items ?? []).slice(0, MAX_STACK_ITEMS).map((item) => ({
      name: item.name,
      category: item.category,
      ...(item.version !== undefined ? { version: item.version } : {}),
      ...(item.scope === 'auxiliary' ? { onlyInExamplesOrTests: true as const } : {}),
    })),
    manifests: (stack?.manifests ?? []).slice(0, MAX_MANIFESTS).map((manifest) => ({
      file: manifest.file,
      ecosystem: manifest.ecosystem,
      ...(manifest.name !== undefined ? { name: manifest.name } : {}),
    })),
    dependencies:
      dependencies.status === 'ready' && dependencies.data
        ? {
            available: true,
            files: dependencies.data.files,
            externalPackages: dependencies.data.externals.slice(0, MAX_EXTERNALS),
          }
        : { available: false, reason: dependencies.reason ?? 'The dependency graph is not available.' },
    fileEdges,
  };
}

export interface FactsView {
  /** The directory this view is about. Empty for the repository root. */
  path: string;
  repository?: StaticFacts['repository'];
  languages?: StaticFacts['languages'];
  stack?: StaticFacts['stack'];
  manifests?: StaticFacts['manifests'];
  /** What is directly inside `path`. */
  children: { path: string; type: 'directory' | 'file'; files?: number; lines?: number }[];
  childrenOmitted?: number;
  imports:
    | { available: false; reason: string }
    | {
        available: true;
        externalPackages?: { name: string; importers: number }[];
        /**
         * Imports between the children of `path`, and between them and the
         * rest of the repository. `imports` counts file-to-file imports.
         */
        between: { from: string; to: string; imports: number }[];
        betweenOmitted?: number;
        /** Files under `path` that most other files import. */
        mostImported: { file: string; importedBy: number; imports: number }[];
      };
  hint: string;
}

function isUnder(file: string, directory: string): boolean {
  return directory === '' || file.startsWith(`${directory}/`);
}

/** The child of `scope` that a file belongs to; for a file elsewhere, its top-level directory. */
function groupOf(file: string, scope: string): string {
  if (isUnder(file, scope)) {
    const rest = scope === '' ? file : file.slice(scope.length + 1);
    const slash = rest.indexOf('/');
    const child = slash === -1 ? rest : rest.slice(0, slash);
    return scope === '' ? child : `${scope}/${child}`;
  }
  const slash = file.indexOf('/');
  return slash === -1 ? file : file.slice(0, slash);
}

/** The facts about one directory. Without a path, about the whole repository. */
export function viewFacts(facts: StaticFacts, index: DirectoryIndex, input: unknown): FactsView | Refusal {
  const target = normalizeRepoPath(input);
  if (!target.ok) {
    return { error: target.error };
  }
  const scope = target.path;
  const node = index.get(scope);
  if (!node) {
    return { error: `"${scope}" is not a directory of this repository. Call static-facts without a path first.` };
  }

  const children: FactsView['children'] = [];
  for (const directory of [...node.directories].sort()) {
    const child = index.get(directory)!;
    children.push({ path: directory, type: 'directory', files: child.fileCount, lines: child.lines });
  }
  for (const file of [...node.files].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    children.push({ path: file.path, type: 'file', ...(file.lines !== undefined ? { lines: file.lines } : {}) });
  }

  const view: FactsView = {
    path: scope,
    children: children.slice(0, MAX_CHILDREN),
    imports: { available: false, reason: '' },
    hint: 'Call static-facts with the path of a directory to see the same for that directory.',
  };
  if (children.length > MAX_CHILDREN) {
    view.childrenOmitted = children.length - MAX_CHILDREN;
  }
  if (scope === '') {
    view.repository = facts.repository;
    view.languages = facts.languages;
    view.stack = facts.stack;
    view.manifests = facts.manifests;
  }

  if (!facts.dependencies.available) {
    view.imports = { available: false, reason: facts.dependencies.reason };
    return view;
  }

  const between = new Map<string, { from: string; to: string; imports: number }>();
  const importedBy = new Map<string, number>();
  const importsOf = new Map<string, number>();
  for (const edge of facts.fileEdges) {
    const fromInside = isUnder(edge.from, scope);
    const toInside = isUnder(edge.to, scope);
    if (toInside) {
      importedBy.set(edge.to, (importedBy.get(edge.to) ?? 0) + 1);
    }
    if (fromInside) {
      importsOf.set(edge.from, (importsOf.get(edge.from) ?? 0) + 1);
    }
    if (!fromInside && !toInside) {
      continue;
    }
    const from = groupOf(edge.from, scope);
    const to = groupOf(edge.to, scope);
    if (from === to) {
      continue;
    }
    const key = `${from}\n${to}`;
    const entry = between.get(key);
    if (entry) {
      entry.imports += 1;
    } else {
      between.set(key, { from, to, imports: 1 });
    }
  }

  const sortedBetween = [...between.values()].sort(
    (a, b) => b.imports - a.imports || (a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : 1),
  );
  const mostImported = [...importedBy.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, MAX_KEY_FILES)
    .map(([file, count]) => ({ file, importedBy: count, imports: importsOf.get(file) ?? 0 }));

  view.imports = {
    available: true,
    ...(scope === '' ? { externalPackages: facts.dependencies.externalPackages } : {}),
    between: sortedBetween.slice(0, MAX_GROUP_EDGES),
    ...(sortedBetween.length > MAX_GROUP_EDGES ? { betweenOmitted: sortedBetween.length - MAX_GROUP_EDGES } : {}),
    mostImported,
  };
  return view;
}
