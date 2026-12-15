/**
 * Read-only queries over a finished report (dependencies, setup, claims).
 */

/** @typedef {{ file: string, startLine?: number, endLine?: number, quote?: string }} Evidence */
/** @typedef {{ id: string, text: string, source: string, evidence: Evidence[] }} Claim */
/** @typedef {{ id: string, kind?: string, path?: string }} GraphNode */
/** @typedef {{ id: string, from: string, to: string, claimId: string }} GraphEdge */
/** @typedef {{ id: string, kind: string, nodes: GraphNode[], edges: GraphEdge[] }} Graph */

/**
 * @param {string} filePath repo-relative
 */
export function normalizeRepoFile(filePath) {
  const trimmed = filePath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  return trimmed;
}

/**
 * @param {Graph[]} graphs
 */
function dependencyGraph(graphs) {
  return graphs.find((g) => g.kind === 'dependencies');
}

/**
 * @param {Graph} graph
 * @param {string} filePath
 */
function nodeIdForFile(graph, filePath) {
  const norm = normalizeRepoFile(filePath);
  const node = graph.nodes.find((n) => n.kind === 'file' && n.path === norm);
  return node?.id;
}

/**
 * @param {Claim[]} claims
 * @param {string} claimId
 */
function claimById(claims, claimId) {
  return claims.find((c) => c.id === claimId);
}

/**
 * @param {Graph} graph
 * @param {Claim[]} claims
 * @param {string} edge
 */
function edgePayload(graph, claims, edge) {
  const fromNode = graph.nodes.find((n) => n.id === edge.from);
  const toNode = graph.nodes.find((n) => n.id === edge.to);
  const claim = claimById(claims, edge.claimId);
  return {
    from: fromNode?.path ?? edge.from,
    to: toNode?.path ?? edge.to,
    claimId: edge.claimId,
    source: claim?.source,
    text: claim?.text,
    evidence: claim?.evidence ?? [],
  };
}

/**
 * @param {{ graphs: Graph[], claims: Claim[] }} report
 * @param {string} filePath
 * @param {'in' | 'out' | 'both'} direction
 */
export function fileDependencies(report, filePath, direction = 'both') {
  const graph = dependencyGraph(report.graphs ?? []);
  if (!graph) {
    return { error: 'No dependency graph in this report.' };
  }
  const nodeId = nodeIdForFile(graph, filePath);
  if (!nodeId) {
    return { file: normalizeRepoFile(filePath), importers: [], imports: [], note: 'File not in dependency graph (no parsed imports or not scanned).' };
  }
  const importers = [];
  const imports = [];
  for (const edge of graph.edges) {
    if (direction !== 'out' && edge.to === nodeId) {
      importers.push(edgePayload(graph, report.claims ?? [], edge));
    }
    if (direction !== 'in' && edge.from === nodeId) {
      imports.push(edgePayload(graph, report.claims ?? [], edge));
    }
  }
  return { file: normalizeRepoFile(filePath), importers, imports };
}

/**
 * @param {{ sections?: { setup?: { status: string, data?: unknown, reason?: string } } }} report
 */
export function setupGuide(report) {
  const section = report.sections?.setup;
  if (!section) {
    return { error: 'No setup section.' };
  }
  if (section.status !== 'ready') {
    return { status: section.status, reason: section.reason };
  }
  return { status: 'ready', steps: section.data };
}

/**
 * @param {{ claims: Claim[] }} report
 * @param {string} query
 * @param {number} limit
 */
export function findClaims(report, query, limit = 20) {
  const q = query.trim().toLowerCase();
  if (q === '') {
    return { matches: [] };
  }
  const matches = [];
  for (const claim of report.claims ?? []) {
    if (!claim.text.toLowerCase().includes(q)) {
      continue;
    }
    matches.push({
      id: claim.id,
      source: claim.source,
      text: claim.text,
      evidence: claim.evidence?.slice(0, 3) ?? [],
    });
    if (matches.length >= limit) {
      break;
    }
  }
  return { query, matches, truncated: matches.length >= limit };
}

/**
 * @param {{ sections?: Record<string, { status: string }>, stats?: { claims?: Record<string, number> } }} report
 */
export function reportSummary(report) {
  const sections = {};
  for (const key of ['stack', 'structure', 'architecture', 'dependencies', 'flows', 'setup']) {
    sections[key] = report.sections?.[key]?.status ?? 'missing';
  }
  return {
    commit: report.repo?.commit,
    repo: report.repo?.name,
    sections,
    claims: report.stats?.claims,
    rejected: report.stats?.rejected,
  };
}