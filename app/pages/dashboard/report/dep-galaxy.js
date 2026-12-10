// What the dependency map draws: every file that imports or is imported, as
// one dot, and every import between two files, as one line. Nothing is
// folded and nothing is left out; the directory view next to it is the one
// for reading, this one is for seeing the whole at once.
//
// The data is the dependency graph of the report, unchanged. Each line keeps
// the claims of the imports it stands for, so the code behind it can still
// be opened.

/** Colours of the largest groups, in order. Files of the remaining groups share `OTHER_COLOR`. */
export const PALETTE = [
  '#60a5fa',
  '#f59e0b',
  '#34d399',
  '#f472b6',
  '#a78bfa',
  '#22d3ee',
  '#fb7185',
  '#a3e635',
  '#fb923c',
  '#2dd4bf',
  '#e879f9',
  '#facc15',
];
export const OTHER_COLOR = '#64748b';
export const OTHER_GROUP = '\u0000other';
const ROOT_GROUP = '';
const SPLIT_FROM = 60;

/** A group that holds more than this share of the files is split by its sub-directories, when there are enough files for that to help. */
const SPLIT_ABOVE = 0.4;

function stripPrefix(id) {
  return String(id).replace(/^f:/, '');
}

/** The directory of a path down to `depth` segments; '' for a file that lies higher up. */
function directoryAt(path, depth) {
  const parts = path.split('/');
  return parts.length > depth ? parts.slice(0, depth).join('/') : parts.slice(0, -1).join('/');
}

/**
 * Group files by directory so that the colours say something: by top-level
 * directory, and where one directory holds most of the files (a monorepo's
 * `packages/`), by what lies inside it.
 */
function groupKeys(paths) {
  const keyOf = new Map();
  let depth = 1;
  // At most a few levels down; a repository that is one deep chain of single directories stays one group.
  for (let round = 0; round < 3; round += 1) {
    const counts = new Map();
    for (const path of paths) {
      const key = keyOf.get(path) ?? directoryAt(path, 1);
      keyOf.set(path, key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const [largest, size] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? [ROOT_GROUP, 0];
    if (largest === ROOT_GROUP || paths.length < SPLIT_FROM || size <= paths.length * SPLIT_ABOVE) {
      break;
    }
    depth = largest.split('/').length + 1;
    let split = false;
    for (const path of paths) {
      if (keyOf.get(path) === largest) {
        const deeper = directoryAt(path, depth);
        if (deeper !== largest) {
          split = true;
        }
        keyOf.set(path, deeper);
      }
    }
    if (!split) {
      break;
    }
  }
  return keyOf;
}

/**
 * @param graph the dependency graph of a report
 * @returns `{ nodes, links, groups, imports }`.
 *   A node is `{ id, path, name, group, color, degree }`.
 *   A link is `{ source, target, imports: [{ claimId, from, to }] }`: all imports from one file to another.
 *   A group is `{ key, label, color, files }`, the largest first; `label` is null for the group of everything else
 *   and '' for files at the top of the repository.
 *   `imports` is the number of imports the links stand for.
 */
export function buildGalaxy(graph) {
  const pathOf = new Map();
  for (const node of graph?.nodes ?? []) {
    if (node.kind === 'file') {
      pathOf.set(node.id, node.path ?? stripPrefix(node.id));
    }
  }

  const links = new Map();
  const degree = new Map();
  let imports = 0;
  for (const edge of graph?.edges ?? []) {
    if (!pathOf.has(edge.from) || !pathOf.has(edge.to) || edge.from === edge.to) {
      continue;
    }
    imports += 1;
    const id = `${edge.from}\u0000${edge.to}`;
    let link = links.get(id);
    if (!link) {
      link = { source: edge.from, target: edge.to, imports: [] };
      links.set(id, link);
      degree.set(edge.from, (degree.get(edge.from) ?? 0) + 1);
      degree.set(edge.to, (degree.get(edge.to) ?? 0) + 1);
    }
    link.imports.push({ claimId: edge.claimId, from: pathOf.get(edge.from), to: pathOf.get(edge.to) });
  }

  const ids = [...degree.keys()];
  const keyOf = groupKeys(ids.map((id) => pathOf.get(id)));
  const sizes = new Map();
  for (const id of ids) {
    const key = keyOf.get(pathOf.get(id));
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  const ranked = [...sizes.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const colorOf = new Map(ranked.slice(0, PALETTE.length).map(([key], index) => [key, PALETTE[index]]));
  const groups = ranked.slice(0, PALETTE.length).map(([key, files]) => ({ key, label: key, color: colorOf.get(key), files }));
  const rest = ranked.slice(PALETTE.length).reduce((sum, [, files]) => sum + files, 0);
  if (rest > 0) {
    groups.push({ key: OTHER_GROUP, label: null, color: OTHER_COLOR, files: rest });
  }

  const nodes = ids.map((id) => {
    const path = pathOf.get(id);
    const key = keyOf.get(path);
    return {
      id,
      path,
      name: path.split('/').pop(),
      group: colorOf.has(key) ? key : OTHER_GROUP,
      color: colorOf.get(key) ?? OTHER_COLOR,
      degree: degree.get(id),
    };
  });

  return { nodes, links: [...links.values()], groups, imports };
}

/** For every file: the files it is linked to, and its links. `Map<id, { nodes: Set<id>, links: Set<link> }>`. */
export function neighbours(galaxy) {
  const map = new Map(galaxy.nodes.map((node) => [node.id, { nodes: new Set(), links: new Set() }]));
  for (const link of galaxy.links) {
    // The drawing library replaces the two ids by the nodes themselves once it has the data.
    const source = typeof link.source === 'object' ? link.source.id : link.source;
    const target = typeof link.target === 'object' ? link.target.id : link.target;
    map.get(source)?.nodes.add(target);
    map.get(source)?.links.add(link);
    map.get(target)?.nodes.add(source);
    map.get(target)?.links.add(link);
  }
  return map;
}

/** The imports of one file, for the evidence panel: what it imports first, then what imports it. */
export function importsOf(links, id) {
  const out = [];
  const into = [];
  for (const link of links) {
    const source = typeof link.source === 'object' ? link.source.id : link.source;
    const target = typeof link.target === 'object' ? link.target.id : link.target;
    if (source === id) {
      out.push(...link.imports);
    } else if (target === id) {
      into.push(...link.imports);
    }
  }
  return [...out, ...into].map((item) => ({ claimId: item.claimId, title: `${item.from} → ${item.to}` }));
}
