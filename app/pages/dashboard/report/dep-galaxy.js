// What the dependency map draws: every file that imports or is imported, as
// one dot, and every import between two files, as one line. Nothing is
// folded; the directory view next to it is the one for reading, this one is
// for seeing the whole at once.
//
// Two ways to see less: tests and examples can be left out, and the map can
// be narrowed to one file and what lies around it.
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

const ASIDE_DIR =
  /(^|\/)(([\w.-]*[_-])?tests?|__tests__|specs?|e2e|examples?|samples?|demos?|fixtures|__fixtures__|__mocks__|(__)?benchmarks?(__)?)\//i;
const ASIDE_FILE = /(^|\/)(test_[^/]*|conftest\.py|[^/]*[._-](test|spec)(-d)?\.[^./]+)$/i;

/** Whether a file is a test or an example: code that uses the repository, not code the repository is made of. */
export function isAside(path) {
  return ASIDE_DIR.test(path) || ASIDE_FILE.test(path);
}

/**
 * @param graph the dependency graph of a report
 * @param skip  leaves out the files it returns true for, with their imports
 * @returns `{ nodes, links, groups, imports }`.
 *   A node is `{ id, path, name, group, color, degree }`.
 *   A link is `{ source, target, imports: [{ claimId, from, to }] }`: all imports from one file to another.
 *   A group is `{ key, label, color, files }`, the largest first; `label` is null for the group of everything else
 *   and '' for files at the top of the repository.
 *   `imports` is the number of imports the links stand for.
 */
export function buildGalaxy(graph, skip = null) {
  const pathOf = new Map();
  for (const node of graph?.nodes ?? []) {
    if (node.kind === 'file') {
      const path = node.path ?? stripPrefix(node.id);
      if (!skip || !skip(path)) pathOf.set(node.id, path);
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
    const source = endOf(link.source);
    const target = endOf(link.target);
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

function endOf(end) {
  return typeof end === 'object' ? end.id : end;
}

/**
 * One file and what lies around it: the files it is linked to, and with
 * `depth` 2 the files those are linked to. New nodes and links, so that the
 * part is laid out on its own; a node also says how many links away from
 * the file it is, as `hop`.
 */
export function around(galaxy, id, depth = 1) {
  const linked = neighbours(galaxy);
  const hop = new Map([[id, 0]]);
  let edge = [id];
  for (let step = 1; step <= depth; step += 1) {
    const next = [];
    for (const from of edge) {
      for (const to of linked.get(from)?.nodes ?? []) {
        if (!hop.has(to)) {
          hop.set(to, step);
          next.push(to);
        }
      }
    }
    edge = next;
  }
  const nodes = galaxy.nodes
    .filter((node) => hop.has(node.id))
    .map(({ id: nodeId, path, name, group, color, degree }) => ({ id: nodeId, path, name, group, color, degree, hop: hop.get(nodeId) }));
  const links = galaxy.links
    .filter((link) => hop.has(endOf(link.source)) && hop.has(endOf(link.target)))
    .map((link) => ({ source: endOf(link.source), target: endOf(link.target), imports: link.imports }));
  return { nodes, links, groups: galaxy.groups, imports: links.reduce((sum, link) => sum + link.imports.length, 0) };
}

/**
 * Files for what was typed into the search box: a file whose name is what
 * was typed first, then names that start with it, names that contain it,
 * paths that contain it; among equals the most linked first. Several words
 * must all be in the path. With nothing typed: the most linked files.
 */
export function searchFiles(nodes, query, limit = 12) {
  const words = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const scored = [];
  for (const node of nodes) {
    const path = node.path.toLowerCase();
    const name = node.name.toLowerCase();
    let score = 0;
    if (words.length === 1) {
      const [word] = words;
      if (name === word || path === word) score = 0;
      else if (name.startsWith(word)) score = 1;
      else if (name.includes(word)) score = 2;
      else if (path.includes(word)) score = 3;
      else continue;
    } else if (!words.every((word) => path.includes(word))) {
      continue;
    }
    scored.push({ node, score });
  }
  scored.sort((a, b) => a.score - b.score || b.node.degree - a.node.degree || (a.node.path < b.node.path ? -1 : 1));
  return scored.slice(0, limit).map((item) => item.node);
}
