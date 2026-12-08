// What the dependency graph draws.
//
// A small graph is drawn whole: one node per file, one edge per import
// relation. A large one cannot be: thousands of nodes take minutes to lay
// out and nobody can read them. It is drawn one directory at a time
// instead: the files of that directory, its sub-directories folded into one
// node each, and one node for everything outside. An edge between folded
// nodes stands for all the imports between them; none is dropped, and each
// keeps its claim.

/** Files with imports above which the graph is drawn by directory. */
export const LARGE_GRAPH = 150;

const OUTSIDE = 'outside';

function stripPrefix(id) {
  return String(id).replace(/^f:/, '');
}

/**
 * @param graph  the dependency graph of a report
 * @param focus  directory being looked at, '' for the top; ignored for small graphs
 * @returns `{ grouped, nodes, edges }`. A node is `{ id, kind: 'file' | 'dir' | 'outside', label, path, files }`;
 *   an edge is `{ id, source, target, imports: [{ claimId, from, to }] }`.
 */
export function buildView(graph, focus) {
  const pathOf = new Map();
  for (const node of graph?.nodes ?? []) {
    if (node.kind === 'file') {
      pathOf.set(node.id, node.path ?? stripPrefix(node.id));
    }
  }
  const imports = (graph?.edges ?? []).filter((edge) => pathOf.has(edge.from) && pathOf.has(edge.to));
  const connected = new Set();
  for (const edge of imports) {
    connected.add(edge.from);
    connected.add(edge.to);
  }
  const grouped = connected.size > LARGE_GRAPH;
  const prefix = grouped && focus ? `${focus}/` : '';

  const nodes = new Map();
  /** The node a file is drawn as: itself, the sub-directory it lies in, or "outside". */
  const place = (id) => {
    const path = pathOf.get(id);
    let node;
    if (!grouped) {
      node = { id, kind: 'file', label: path.split('/').pop(), path };
    } else if (!path.startsWith(prefix)) {
      node = { id: OUTSIDE, kind: 'outside', label: 'elsewhere', path: focus.split('/').slice(0, -1).join('/') };
    } else {
      const rest = path.slice(prefix.length);
      const cut = rest.indexOf('/');
      node =
        cut === -1
          ? { id, kind: 'file', label: rest, path }
          : { id: `d:${prefix}${rest.slice(0, cut)}`, kind: 'dir', label: `${rest.slice(0, cut)}/`, path: `${prefix}${rest.slice(0, cut)}` };
    }
    const known = nodes.get(node.id);
    if (known) {
      return known;
    }
    node.members = new Set();
    nodes.set(node.id, node);
    return node;
  };

  for (const id of connected) {
    place(id).members.add(id);
  }

  const edges = new Map();
  for (const edge of imports) {
    const source = place(edge.from);
    const target = place(edge.to);
    // Inside one folded directory, or wholly outside what is being looked at.
    if (source.id === target.id) {
      continue;
    }
    const id = `${source.id}→${target.id}`;
    let drawn = edges.get(id);
    if (!drawn) {
      drawn = { id, source: source.id, target: target.id, imports: [] };
      edges.set(id, drawn);
    }
    drawn.imports.push({ claimId: edge.claimId, from: pathOf.get(edge.from), to: pathOf.get(edge.to) });
  }

  // A node with no edge left in this view says nothing here.
  const used = new Set();
  for (const edge of edges.values()) {
    used.add(edge.source);
    used.add(edge.target);
  }
  return {
    grouped,
    nodes: [...nodes.values()]
      .filter((node) => used.has(node.id) || node.kind === 'dir')
      .map(({ members, ...node }) => ({ ...node, files: members.size })),
    edges: [...edges.values()],
  };
}

/** The directories from the top down to `focus`: `[{ label, path }]`, the top first. */
export function breadcrumb(focus) {
  const crumbs = [{ label: 'All', path: '' }];
  if (!focus) {
    return crumbs;
  }
  const parts = focus.split('/');
  parts.forEach((part, index) => {
    crumbs.push({ label: part, path: parts.slice(0, index + 1).join('/') });
  });
  return crumbs;
}
