import type { Claim, DependenciesData, Evidence, Graph, GraphNode } from '../../evidence/types';
import { ImportKind, messagesFor } from '../messages';
import { AnalyzerInput, AnalyzerOutput, compareStrings } from '../types';
import type { LanguageAdapter } from './adapter';
import { jsAdapter } from './js';
import { goAdapter } from './go';
import { javaAdapter } from './java';
import { pythonAdapter } from './python';

/**
 * The module dependency graph: which file imports which.
 *
 * Every edge is a `static` claim whose evidence is the import statements
 * themselves, so the page can show the exact lines behind any edge.
 */

export const DEPENDENCY_GRAPH_ID = 'dependencies';

const ADAPTERS: LanguageAdapter[] = [jsAdapter, pythonAdapter, goAdapter, javaAdapter];

/** Most import statements cited for one edge. A file rarely imports another more than twice. */
const MAX_EVIDENCE_PER_EDGE = 5;
const MAX_EXTERNALS = 50;
const MAX_UNRESOLVED = 50;

interface Edge {
  from: string;
  to: string;
  kinds: Set<ImportKind>;
  evidence: Evidence[];
}

export async function analyzeDependencies({
  snapshot,
  language,
}: AnalyzerInput): Promise<AnalyzerOutput<DependenciesData>> {
  const messages = messagesFor(language);
  const textFiles = snapshot.manifest.files
    .filter((file) => file.kind === 'text')
    .map((file) => file.path)
    .sort(compareStrings);

  const usedAdapters: string[] = [];
  const parsed = new Set<string>();
  const edges = new Map<string, Edge>();
  const externals = new Map<string, Set<string>>();
  const unresolved: DependenciesData['unresolved'] = [];
  const counts = { internal: 0, external: 0, builtin: 0, unresolved: 0 };

  for (const adapter of ADAPTERS) {
    const files = textFiles.filter((file) => adapter.handles(file));
    if (files.length === 0) {
      continue;
    }
    usedAdapters.push(adapter.id);
    const session = await adapter.prepare(snapshot);

    for (const file of files) {
      parsed.add(file);
      const lines = await snapshot.readLines(file);
      for (const ref of session.extract(file, lines)) {
        const resolution = ref.resolved ?? session.resolve(file, ref.specifier);

        if (resolution.type === 'builtin') {
          counts.builtin += 1;
        } else if (resolution.type === 'external') {
          counts.external += 1;
          const importers = externals.get(resolution.name) ?? new Set<string>();
          importers.add(file);
          externals.set(resolution.name, importers);
        } else if (resolution.type === 'unresolved') {
          counts.unresolved += 1;
          if (unresolved.length < MAX_UNRESOLVED) {
            unresolved.push({ file, line: ref.startLine, specifier: ref.specifier });
          }
        } else if (resolution.path !== file) {
          counts.internal += 1;
          const key = `${file}\n${resolution.path}`;
          let edge = edges.get(key);
          if (!edge) {
            edge = { from: file, to: resolution.path, kinds: new Set(), evidence: [] };
            edges.set(key, edge);
          }
          edge.kinds.add(ref.kind);
          for (const lines of [ref, ...(ref.also ?? [])]) {
            if (edge.evidence.length < MAX_EVIDENCE_PER_EDGE) {
              edge.evidence.push({ file, startLine: lines.startLine, endLine: lines.endLine });
            }
          }
        }
      }
    }
  }

  if (usedAdapters.length === 0) {
    return {
      status: 'unavailable',
      reason: messages.noSupportedLanguage(ADAPTERS.map((adapter) => adapter.label).join(', ')),
      claims: [],
      graphs: [],
    };
  }

  // Nodes: every parsed file, every file something imports, and the directories above them.
  const filePaths = new Set(parsed);
  for (const edge of edges.values()) {
    filePaths.add(edge.to);
  }
  const directoryPaths = new Set<string>();
  for (const file of filePaths) {
    for (let slash = file.lastIndexOf('/'); slash > 0; slash = file.lastIndexOf('/', slash - 1)) {
      directoryPaths.add(file.slice(0, slash));
    }
  }

  const parentOf = (path: string): string | undefined => {
    const slash = path.lastIndexOf('/');
    return slash === -1 ? undefined : `d:${path.slice(0, slash)}`;
  };
  const nodeFor = (path: string, kind: 'file' | 'directory'): GraphNode => {
    const node: GraphNode = {
      id: `${kind === 'file' ? 'f' : 'd'}:${path}`,
      label: path.slice(path.lastIndexOf('/') + 1),
      path,
      kind,
    };
    const parent = parentOf(path);
    if (parent !== undefined) {
      node.parent = parent;
    }
    return node;
  };

  const nodes: GraphNode[] = [
    ...[...directoryPaths].sort(compareStrings).map((path) => nodeFor(path, 'directory')),
    ...[...filePaths].sort(compareStrings).map((path) => nodeFor(path, 'file')),
  ];

  const sortedEdges = [...edges.values()].sort(
    (a, b) => compareStrings(a.from, b.from) || compareStrings(a.to, b.to),
  );
  const claims: Claim[] = [];
  const graph: Graph = { id: DEPENDENCY_GRAPH_ID, kind: 'dependencies', nodes, edges: [] };
  sortedEdges.forEach((edge, index) => {
    const claimId = `dep-${index + 1}`;
    claims.push({
      id: claimId,
      text: messages.importEdge(edge.from, edge.to, edge.kinds),
      source: 'static',
      evidence: edge.evidence,
    });
    graph.edges.push({ id: `e${index + 1}`, from: `f:${edge.from}`, to: `f:${edge.to}`, claimId });
  });

  const externalList = [...externals.entries()]
    .map(([name, importers]) => ({ name, importers: importers.size }))
    .sort((a, b) => b.importers - a.importers || compareStrings(a.name, b.name))
    .slice(0, MAX_EXTERNALS);

  return {
    status: 'ready',
    data: {
      graphId: graph.id,
      adapters: usedAdapters,
      files: parsed.size,
      imports: counts,
      externals: externalList,
      unresolved,
    },
    claims,
    graphs: [graph],
  };
}
