// The architecture as blocks standing on a floor, seen from above at an
// angle. This file is the geometry: where each component stands, how a
// point of that world lands on the page, and the shapes that are drawn.
//
// The floor plan comes from the same layered layout the flat diagrams use:
// a component stands in the row after the rows of everything that points to
// it, so what the others rest on ends up nearest to the reader. Nothing is
// added to what the report says: one block per component, one line per
// relation.

import dagre from '@dagrejs/dagre';

/**
 * A block, in units of the floor plan: its width along a row, its depth across rows, its height.
 * Square, so that its top is a wide diamond on the page: the name is written upright across it.
 */
export const BLOCK = { w: 204, d: 204, h: 42 };
const ROW_GAP = 64;
const COLUMN_GAP = 34;
const LINE_HEIGHT = 1.25;
const MAX_LINES = 4;
/** How far a row's strip of floor reaches beyond its blocks. */
const STRIP_PAD = 22;

const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;

/** A point of the world on the page. `x` runs along a row (to the lower right), `y` across rows (to the lower left), `z` up. */
export function project(x, y, z = 0) {
  return [(x - y) * COS, (x + y) * SIN - z];
}

function round(value) {
  return Math.round(value * 10) / 10;
}

function polygon(points) {
  return points.map(([x, y]) => `${round(x)},${round(y)}`).join(' ');
}

/** How much of a line a character takes, in letter heights. */
function widthOf(ch) {
  return /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]/.test(ch) ? 1 : 0.56;
}

export function textWidth(text) {
  let width = 0;
  for (const ch of String(text ?? '')) width += widthOf(ch);
  return width;
}

/**
 * A label as the lines that fit on a block. Breaks after a space, a slash or
 * a hyphen and between CJK characters where it can, anywhere where it must;
 * what does not fit in `maxLines` ends in an ellipsis.
 */
export function wrapLabel(label, widths) {
  const maxLines = widths.length;
  const chars = [...String(label ?? '').replace(/\s+/g, ' ').trim()];
  const lines = [];
  let start = 0;
  while (start < chars.length && lines.length < maxLines) {
    const maxWidth = widths[lines.length];
    let width = 0;
    let end = start;
    let lastBreak = -1;
    while (end < chars.length && width + widthOf(chars[end]) <= maxWidth) {
      width += widthOf(chars[end]);
      end += 1;
      const ch = chars[end - 1];
      if (ch === ' ' || ch === '/' || ch === '-' || widthOf(ch) === 1 || (end < chars.length && widthOf(chars[end]) === 1)) {
        lastBreak = end;
      }
    }
    if (end < chars.length && lastBreak > start) {
      end = lastBreak;
    }
    lines.push(chars.slice(start, end).join('').trim());
    start = end;
    while (chars[start] === ' ') start += 1;
  }
  if (start < chars.length && lines.length > 0) {
    const maxWidth = widths[maxLines - 1];
    let last = lines[lines.length - 1];
    while (last.length > 0 && textWidth(last) + 1 > maxWidth) {
      last = [...last].slice(0, -1).join('');
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

/**
 * How wide each of `count` upright lines may be on the top of a block, in
 * letter heights. The top is a diamond: the lines away from its middle are
 * shorter.
 */
function lineWidths(count, fontSize) {
  const half = BLOCK.w * SIN;
  const widths = [];
  for (let row = 0; row < count; row += 1) {
    const offset = Math.abs(row - (count - 1) / 2) * LINE_HEIGHT * fontSize + fontSize * 0.55;
    widths.push(Math.max(0, 2 * BLOCK.w * COS * (1 - offset / half) - 22) / fontSize);
  }
  return widths;
}

/** The name of a component in as few lines as it takes; in the most lines there are, cut short, when it does not fit. */
function fitLabel(label, fontSize) {
  for (let count = 1; count <= MAX_LINES; count += 1) {
    const lines = wrapLabel(label, lineWidths(count, fontSize));
    if (count === MAX_LINES || !lines[lines.length - 1].endsWith('…') || String(label).trim().endsWith('…')) {
      return lines;
    }
  }
  return [];
}

/** A smooth line through points on the page. */
function smoothPath(points) {
  const at = ([x, y]) => `${round(x)} ${round(y)}`;
  if (points.length < 3) {
    return `M${at(points[0])} L${at(points[points.length - 1])}`;
  }
  let d = `M${at(points[0])}`;
  for (let index = 1; index < points.length - 2; index += 1) {
    const [x1, y1] = points[index];
    const [x2, y2] = points[index + 1];
    d += ` Q${at(points[index])} ${at([(x1 + x2) / 2, (y1 + y2) / 2])}`;
  }
  d += ` Q${at(points[points.length - 2])} ${at(points[points.length - 1])}`;
  return d;
}

/** The point a share `t` of the way along a line through points. */
function pointAlong(points, t) {
  const lengths = [];
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const length = Math.hypot(points[index][0] - points[index - 1][0], points[index][1] - points[index - 1][1]);
    lengths.push(length);
    total += length;
  }
  let left = total * t;
  for (let index = 0; index < lengths.length; index += 1) {
    if (left <= lengths[index] || index === lengths.length - 1) {
      const share = lengths[index] === 0 ? 0 : Math.min(1, left / lengths[index]);
      const [x0, y0] = points[index];
      const [x1, y1] = points[index + 1];
      return [round(x0 + (x1 - x0) * share), round(y0 + (y1 - y0) * share)];
    }
    left -= lengths[index];
  }
  return points[0].map(round);
}

/**
 * @param graph  a diagram of the report: `{ nodes: [{ id, label, claimId }], edges: [{ id, from, to, label, claimId }] }`
 * @param options `{ fontSize }` the letter height on a block, in floor units
 * @returns `{ blocks, links, strips, box }`, everything in page coordinates before zooming:
 *   a block is `{ id, label, claimId, lines, top, left, right, glow, accent, centre, order }`,
 *   a link is `{ id, source, target, label, claimId, path, labelAt }`,
 *   a strip is the floor under one row, as polygon points,
 *   `box` is `{ x, y, width, height }` around all of it.
 */
export function layoutIso(graph, options = {}) {
  const fontSize = options.fontSize ?? 20;
  const nodes = graph?.nodes ?? [];
  const known = new Set(nodes.map((node) => node.id));
  const edges = (graph?.edges ?? []).filter((edge) => known.has(edge.from) && known.has(edge.to));

  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', nodesep: COLUMN_GAP, ranksep: ROW_GAP, marginx: 0, marginy: 0 });
  for (const node of nodes) {
    g.setNode(node.id, { width: BLOCK.w, height: BLOCK.d });
  }
  for (const edge of edges) {
    g.setEdge(edge.from, edge.to, {}, edge.id);
  }
  dagre.layout(g);

  const { w, d, h } = BLOCK;
  const seen = [];
  const note = (point) => {
    seen.push(point);
    return point;
  };

  const blocks = nodes.map((node) => {
    const { x: cx, y: cy } = g.node(node.id);
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const y0 = cy - d / 2;
    const y1 = cy + d / 2;
    const lines = fitLabel(node.label, fontSize);
    return {
      id: node.id,
      label: node.label,
      claimId: node.claimId,
      lines,
      top: polygon([project(x0, y0, h), project(x1, y0, h), project(x1, y1, h), project(x0, y1, h)].map(note)),
      // The two sides that face the reader.
      left: polygon([project(x0, y1, h), project(x1, y1, h), project(x1, y1, 0), project(x0, y1, 0)].map(note)),
      right: polygon([project(x1, y0, h), project(x1, y1, h), project(x1, y1, 0), project(x1, y0, 0)].map(note)),
      // The light it throws on the floor.
      glow: polygon([project(x0 - 10, y0 - 10), project(x1 + 14, y0 - 10), project(x1 + 14, y1 + 14), project(x0 - 10, y1 + 14)]),
      // A thin line under the top edge of the front side.
      accent: [project(x0 + 10, y1, h - 7), project(x1 - 10, y1, h - 7)].map(([x, y]) => [round(x), round(y)]),
      centre: project(cx, cy, h),
      // Further from the reader first, so that nearer blocks are drawn over them.
      order: cx + cy,
      row: cy,
      span: [x0, x1],
    };
  });
  blocks.sort((a, b) => a.order - b.order);

  // Relations run at the height of the tops, from the edge of one block to the edge of the other.
  const links = edges.map((edge) => {
    const points = g.edge({ v: edge.from, w: edge.to, name: edge.id }).points.map((point) => note(project(point.x, point.y, h)));
    return {
      id: edge.id,
      source: edge.from,
      target: edge.to,
      label: edge.label ?? '',
      claimId: edge.claimId,
      path: smoothPath(points),
      // Where what it says is written.
      labelAt: pointAlong(points, 0.5),
    };
  });

  const rows = new Map();
  let minX = Infinity;
  let maxX = -Infinity;
  for (const block of blocks) {
    rows.set(block.row, true);
    minX = Math.min(minX, block.span[0]);
    maxX = Math.max(maxX, block.span[1]);
  }
  const strips = [...rows.keys()]
    .sort((a, b) => a - b)
    .map((cy) => {
      const y0 = cy - d / 2 - STRIP_PAD;
      const y1 = cy + d / 2 + STRIP_PAD;
      return polygon(
        [project(minX - STRIP_PAD, y0), project(maxX + STRIP_PAD, y0), project(maxX + STRIP_PAD, y1), project(minX - STRIP_PAD, y1)].map(note),
      );
    });

  const xs = seen.map((point) => point[0]);
  const ys = seen.map((point) => point[1]);
  const box = seen.length
    ? { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
    : { x: 0, y: 0, width: 1, height: 1 };

  return { blocks, links, strips, box, fontSize, lineHeight: fontSize * LINE_HEIGHT };
}
