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
/**
 * The room between rows and between the blocks of a row. The lines run on
 * the floor there. A block hides the floor for its own height behind it, so
 * each gap is that much wider than the band the lines use: the band lies
 * against the block further from the reader.
 */
const ROW_BAND = 126;
const COLUMN_BAND = 84;
const ROW_GAP = BLOCK.h + ROW_BAND + 8;
const COLUMN_GAP = BLOCK.h + COLUMN_BAND + 8;
/** How far the first line of a band keeps from the block it lies against. */
const BAND_START = 18;
const CORNER = 11;

/**
 * The colours of the lines. All lines that leave one component have the
 * same one, so that a line can be told from its neighbours and followed
 * back to where it starts. With more components than colours they repeat.
 */
export const LINE_COLORS = ['#f59e0b', '#38bdf8', '#34d399', '#f472b6', '#a78bfa', '#a3e635', '#fb7185', '#22d3ee', '#fb923c', '#e879f9'];
const STAGGER = 8;
const LINE_HEIGHT = 1.25;
const MAX_LINES = 4;
/** How far a row's strip of floor reaches beyond its blocks. */
const STRIP_PAD = 0;
const FLOOR_PAD = 34;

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
function fitLabel(label, fontSize, maxLines = MAX_LINES) {
  for (let count = 1; count <= maxLines; count += 1) {
    const lines = wrapLabel(label, lineWidths(count, fontSize));
    if (count === maxLines || !lines[lines.length - 1].endsWith('…') || String(label).trim().endsWith('…')) {
      return lines;
    }
  }
  return [];
}

/** Points of a line without the ones that repeat the one before or lie on a straight stretch. */
function simplify(points) {
  const out = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last[0] - point[0]) < 0.01 && Math.abs(last[1] - point[1]) < 0.01) continue;
    const before = out[out.length - 2];
    if (before && ((before[0] === last[0] && last[0] === point[0]) || (before[1] === last[1] && last[1] === point[1]))) {
      out[out.length - 1] = point;
      continue;
    }
    out.push(point);
  }
  return out;
}

/** A line on the floor through points of the plan, with its corners rounded, as a path on the page. */
function floorPath(points) {
  const at = ([x, y]) => {
    const [px, py] = project(x, y, 0);
    return `${round(px)} ${round(py)}`;
  };
  let d = `M${at(points[0])}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const [x, y] = points[index];
    const [bx, by] = points[index - 1];
    const [ax, ay] = points[index + 1];
    const into = Math.hypot(x - bx, y - by);
    const out = Math.hypot(ax - x, ay - y);
    const r = Math.min(CORNER, into / 2, out / 2);
    const start = [x + ((bx - x) / into) * r, y + ((by - y) / into) * r];
    const end = [x + ((ax - x) / out) * r, y + ((ay - y) / out) * r];
    d += ` L${at(start)} Q${at([x, y])} ${at(end)}`;
  }
  return `${d} L${at(points[points.length - 1])}`;
}

/**
 * Where the lines run, in the plan. They stay on the floor between the
 * blocks, so that no line crosses a block and no block hides a line:
 *
 * - a line leaves the block that stands further back through its front side,
 *   runs along the gap in front of that row, passes any row in between
 *   through a gap of that row (or round its end), and enters the nearer
 *   block through its right side: the two sides of a block that are seen;
 * - lines that share a stretch of a gap run side by side, each on its own track.
 *
 * Which end the arrow is on is another matter: a relation that points from a
 * nearer block to one further back takes the same way in the other direction.
 *
 * @param rects `Map<id, { x0, x1, y0, y1 }>`
 * @param edges `[{ id, from, to }]`
 * @returns `Map<edge id, [[x, y], ...]>` from the block the relation starts at to the one it points to
 */
export function routeOnFloor(rects, edges) {
  const rowKeys = [...new Set([...rects.values()].map((rect) => rect.y0))].sort((a, b) => a - b);
  const rows = rowKeys.map((y0) => {
    const blocks = [...rects.entries()]
      .filter(([, rect]) => rect.y0 === y0)
      .map(([id, rect]) => ({ id, ...rect }))
      .sort((a, b) => a.x0 - b.x0);
    return { y0, y1: blocks[0].y1, blocks };
  });
  const rowOf = new Map();
  rows.forEach((row, index) => row.blocks.forEach((block, column) => rowOf.set(block.id, { index, column })));

  // A way past a row: `gap` 0 is round its left end, `gap` n after its n-th block.
  const channels = new Map();
  const channel = (row, gap) => {
    const key = `${row}:${gap}`;
    if (!channels.has(key)) channels.set(key, { row, gap, entering: [], passing: [] });
    return channels.get(key);
  };
  /** Roughly where a way past a row is, to choose between them before the tracks are given out. */
  const channelX = (row, gap) => (gap === 0 ? rows[row].blocks[0].x0 - BLOCK.h - 20 : rows[row].blocks[gap - 1].x1 + 20);

  const plans = [];
  for (const edge of edges) {
    const from = rowOf.get(edge.from);
    const to = rowOf.get(edge.to);
    if (!from || !to) continue;
    // The way is laid from the block further back to the nearer one.
    const reversed = from.index > to.index;
    const upper = reversed ? to : from;
    const lower = reversed ? from : to;
    const upperBlock = rows[upper.index].blocks[upper.column];
    const lowerBlock = rows[lower.index].blocks[lower.column];
    const hops = [];
    let x = (upperBlock.x0 + upperBlock.x1) / 2;
    for (let row = upper.index + 1; row < lower.index; row += 1) {
      let best = 0;
      let bestCost = Infinity;
      for (let gap = 0; gap <= rows[row].blocks.length; gap += 1) {
        const cx = channelX(row, gap);
        const cost = Math.abs(cx - x) + Math.abs(cx - lowerBlock.x1);
        if (cost < bestCost) {
          bestCost = cost;
          best = gap;
        }
      }
      const hop = channel(row, best);
      hop.passing.push(edge.id);
      hops.push(hop);
      x = channelX(row, best);
    }
    const last = channel(lower.index, lower.column + 1);
    last.entering.push(edge.id);
    hops.push(last);
    plans.push({ id: edge.id, reversed, upperBlock, lowerBlock, upperRow: upper.index, lowerRow: lower.index, hops });
  }

  // Tracks of the ways past a row: the lines that end at the block beside the gap lie nearest to it.
  const hopX = new Map();
  const portY = new Map();
  for (const hop of channels.values()) {
    const ids = [...hop.entering, ...hop.passing];
    const blocks = rows[hop.row].blocks;
    const open = hop.gap === 0 || hop.gap === blocks.length;
    const step = open ? 16 : Math.min(16, (COLUMN_BAND - BAND_START - STAGGER) / Math.max(1, ids.length - 1));
    // Blocks of two rows often stand in line; set off, the ways past one row do not run into those past the next.
    const stagger = (hop.row % 2) * STAGGER;
    ids.forEach((id, index) => {
      const x = hop.gap === 0 ? blocks[0].x0 - BLOCK.h - 12 - stagger - index * step : blocks[hop.gap - 1].x1 + BAND_START + stagger + index * step;
      hopX.set(`${id}@${hop.row}`, x);
    });
    // On the side of the block, in the same order: the line nearest to the block turns in first.
    const block = blocks[hop.gap - 1];
    hop.entering.forEach((id, index) => {
      portY.set(id, block.y0 + ((block.y1 - block.y0) * (index + 1)) / (hop.entering.length + 1));
    });
  }

  // Where each line leaves the front of its block: in the order of where it is going.
  const leaving = new Map();
  for (const plan of plans) {
    if (!leaving.has(plan.upperBlock.id)) leaving.set(plan.upperBlock.id, []);
    leaving.get(plan.upperBlock.id).push(plan);
  }
  const portX = new Map();
  for (const list of leaving.values()) {
    const firstX = (plan) => hopX.get(`${plan.id}@${plan.hops[0].row}`);
    list.sort((a, b) => firstX(a) - firstX(b));
    // Ways past this row end in the gap in front of it and ways past the next row begin there:
    // a line must not leave its block on top of one of them, or of another line of the same block.
    const row = list[0].upperRow;
    const taken = [...hopX.entries()].filter(([key]) => key.endsWith(`@${row}`) || key.endsWith(`@${row + 1}`)).map(([, x]) => x);
    list.forEach((plan, index) => {
      const { x0, x1 } = plan.upperBlock;
      const wanted = x0 + ((x1 - x0) * (index + 1)) / (list.length + 1);
      // As far from the others as there is room for on this side of the block.
      const apart = Math.max(3, Math.min(10, (x1 - x0) / (list.length + 1) - 1));
      const free = (x) => x >= x0 + 4 && x <= x1 - 4 && !taken.some((other) => Math.abs(other - x) < apart);
      let x = wanted;
      for (let attempt = 1; attempt <= 60 && !free(x); attempt += 1) {
        // A little to the right, a little to the left, a little further to the right, and so on.
        x = wanted + Math.ceil(attempt / 2) * (apart + 1) * (attempt % 2 === 1 ? 1 : -1);
      }
      // No free place at all: where it would have been, rather than off the block.
      if (!free(x)) x = wanted;
      taken.push(x);
      portX.set(plan.id, x);
    });
  }

  // The stretches along the gaps in front of the rows, and a track for each.
  const corridors = new Map();
  for (const plan of plans) {
    const xs = [portX.get(plan.id), ...plan.hops.map((hop) => hopX.get(`${plan.id}@${hop.row}`))];
    plan.xs = xs;
    plan.stretches = [];
    // A relation of a block with itself runs round its corner, in the gap in front of its own row.
    const lastCorridor = Math.max(plan.upperRow, plan.lowerRow - 1);
    for (let corridor = plan.upperRow; corridor <= lastCorridor; corridor += 1) {
      const index = corridor - plan.upperRow;
      const stretch = { plan, from: Math.min(xs[index], xs[index + 1]), to: Math.max(xs[index], xs[index + 1]), track: 0 };
      plan.stretches.push(stretch);
      if (!corridors.has(corridor)) corridors.set(corridor, []);
      corridors.get(corridor).push(stretch);
    }
  }
  const trackY = new Map();
  for (const [corridor, stretches] of corridors) {
    stretches.sort((a, b) => a.from - b.from || a.to - b.to);
    const ends = [];
    for (const stretch of stretches) {
      let track = ends.findIndex((end) => end < stretch.from - 12);
      if (track === -1) track = ends.length;
      ends[track] = stretch.to;
      stretch.track = track;
    }
    const step = Math.min(22, (ROW_BAND - BAND_START) / Math.max(1, ends.length - 1));
    for (const stretch of stretches) {
      trackY.set(stretch, rows[corridor].y1 + BAND_START + stretch.track * step);
    }
  }

  const routes = new Map();
  for (const plan of plans) {
    const points = [[plan.xs[0], plan.upperBlock.y1]];
    plan.stretches.forEach((stretch, index) => {
      const y = trackY.get(stretch);
      points.push([plan.xs[index], y], [plan.xs[index + 1], y]);
    });
    const endX = plan.xs[plan.xs.length - 1];
    points.push([endX, portY.get(plan.id)], [plan.lowerBlock.x1, portY.get(plan.id)]);
    const way = simplify(points);
    routes.set(plan.id, plan.reversed ? way.reverse() : way);
  }
  return routes;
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

/** The shapes of a block that stands with its middle at a point of the plan. `note` is told every corner, for the box around the picture. */
function blockAt(cx, cy, note) {
  const { w, d, h } = BLOCK;
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - d / 2;
  const y1 = cy + d / 2;
  return {
    top: polygon([project(x0, y0, h), project(x1, y0, h), project(x1, y1, h), project(x0, y1, h)].map(note)),
    // The two sides that face the reader.
    left: polygon([project(x0, y1, h), project(x1, y1, h), project(x1, y1, 0), project(x0, y1, 0)].map(note)),
    right: polygon([project(x1, y0, h), project(x1, y1, h), project(x1, y1, 0), project(x1, y0, 0)].map(note)),
    // The light it throws on the floor.
    glow: polygon([project(x0 - 10, y0 - 10), project(x1 + 14, y0 - 10), project(x1 + 14, y1 + 14), project(x0 - 10, y1 + 14)]),
    // A thin line under the top edge of the front side.
    accent: [project(x0 + 10, y1, h - 7), project(x1 - 10, y1, h - 7)].map(([x, y]) => [round(x), round(y)]),
    centre: project(cx, cy, h).map(round),
    // The corner furthest from the reader, a little way in: where a step has its number.
    corner: project(x0 + 30, y0 + 30, h).map(round),
    // Further from the reader first, so that nearer blocks are drawn over them.
    order: cx + cy,
    row: cy,
    span: [x0, x1],
    rect: { x0, x1, y0, y1 },
  };
}

function boxAround(seen) {
  if (seen.length === 0) return { x: 0, y: 0, width: 1, height: 1 };
  const xs = seen.map((point) => point[0]);
  const ys = seen.map((point) => point[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** The steps of a flow in the order they happen: along the arrows from the step nothing points to. */
function chainOrder(nodes, edges) {
  const next = new Map(edges.map((edge) => [edge.from, edge.to]));
  const pointedAt = new Set(edges.map((edge) => edge.to));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ordered = [];
  const seen = new Set();
  let id = nodes.find((node) => !pointedAt.has(node.id))?.id;
  while (id !== undefined && byId.has(id) && !seen.has(id)) {
    seen.add(id);
    ordered.push(byId.get(id));
    id = next.get(id);
  }
  // Whatever the arrows do not reach keeps the order of the report.
  for (const node of nodes) {
    if (!seen.has(node.id)) ordered.push(node);
  }
  return ordered;
}

const CHAIN_GAP = 92;

/**
 * A flow: its steps one after another, as blocks in rows that turn back at
 * the end like a path through a garden, each joined to the next by a short
 * bridge at the height of the tops. Two steps that follow each other always
 * stand next to each other, so no bridge crosses a block.
 *
 * @param graph  a flow diagram of the report; its nodes are steps, labelled "1. …", "2. …"
 * @returns what `layoutIso` returns, and for each block `step` (its number) and `corner` (where the number is written),
 *          and `track`: the block ids in the order the flow runs.
 */
export function layoutChain(graph, options = {}) {
  const fontSize = options.fontSize ?? 19;
  const all = graph?.nodes ?? [];
  const known = new Set(all.map((node) => node.id));
  const edges = (graph?.edges ?? []).filter((edge) => known.has(edge.from) && known.has(edge.to));
  const nodes = chainOrder(all, edges);
  const count = nodes.length;
  const perRow = count <= 3 ? Math.max(count, 1) : count === 4 ? 2 : count <= 6 ? 3 : count <= 12 ? 4 : 5;
  const pitch = BLOCK.w + CHAIN_GAP;
  const { h } = BLOCK;
  const seen = [];
  const note = (point) => {
    seen.push(point);
    return point;
  };

  const place = new Map();
  const blocks = nodes.map((node, index) => {
    const row = Math.floor(index / perRow);
    const along = index % perRow;
    // Every other row runs back the way the one before came.
    const column = row % 2 === 0 ? along : perRow - 1 - along;
    const cx = column * pitch;
    const cy = row * pitch;
    place.set(node.id, { row, column, cx, cy });
    const numbered = /^\s*(\d+)[.．、)]\s*(.*)$/s.exec(node.label ?? '');
    return {
      ...blockAt(cx, cy, note),
      id: node.id,
      label: node.label,
      claimId: node.claimId,
      color: 0,
      step: numbered ? Number(numbered[1]) : index + 1,
      lines: fitLabel(numbered ? numbered[2] : node.label, fontSize, 3),
    };
  });
  const track = blocks.map((block) => block.id);
  blocks.sort((a, b) => a.order - b.order);

  const half = BLOCK.w / 2;
  const links = edges.map((edge) => {
    const a = place.get(edge.from);
    const b = place.get(edge.to);
    let from = [a.cx, a.cy];
    let to = [b.cx, b.cy];
    if (a.row === b.row && Math.abs(a.column - b.column) === 1) {
      const side = Math.sign(b.cx - a.cx);
      from = [a.cx + side * half, a.cy];
      to = [b.cx - side * half, b.cy];
    } else if (a.column === b.column && Math.abs(a.row - b.row) === 1) {
      const side = Math.sign(b.cy - a.cy);
      from = [a.cx, a.cy + side * half];
      to = [b.cx, b.cy - side * half];
    }
    const start = project(from[0], from[1], h);
    const end = project(to[0], to[1], h);
    return {
      id: edge.id,
      source: edge.from,
      target: edge.to,
      label: edge.label ?? '',
      claimId: edge.claimId,
      color: 0,
      path: `M${round(start[0])} ${round(start[1])} L${round(end[0])} ${round(end[1])}`,
      labelAt: [round((start[0] + end[0]) / 2), round((start[1] + end[1]) / 2)],
    };
  });

  let floor = '';
  if (blocks.length > 0) {
    const rects = blocks.map((block) => block.rect);
    const x0 = Math.min(...rects.map((rect) => rect.x0)) - FLOOR_PAD;
    const x1 = Math.max(...rects.map((rect) => rect.x1)) + FLOOR_PAD;
    const y0 = Math.min(...rects.map((rect) => rect.y0)) - FLOOR_PAD;
    const y1 = Math.max(...rects.map((rect) => rect.y1)) + FLOOR_PAD;
    floor = polygon([project(x0, y0), project(x1, y0), project(x1, y1), project(x0, y1)].map(note));
  }

  return { blocks, links, strips: [], floor, box: boxAround(seen), fontSize, lineHeight: fontSize * LINE_HEIGHT, track };
}

/**
 * @param graph  a diagram of the report: `{ nodes: [{ id, label, claimId }], edges: [{ id, from, to, label, claimId }] }`
 * @param options `{ fontSize }` the letter height on a block, in floor units
 * @returns `{ blocks, links, strips, floor, box }`, everything in page coordinates before zooming:
 *   a block is `{ id, label, claimId, lines, top, left, right, glow, accent, centre, order }`,
 *   a link is `{ id, source, target, label, claimId, path, labelAt }`,
 *   a strip is the floor under one row and `floor` the floor under all of it, as polygon points,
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

  // A colour for every component that a relation starts at, in the order of the report.
  const colorOf = new Map();
  for (const node of nodes) {
    if (edges.some((edge) => edge.from === node.id)) {
      colorOf.set(node.id, colorOf.size % LINE_COLORS.length);
    }
  }

  const blocks = nodes.map((node) => {
    const { x: cx, y: cy } = g.node(node.id);
    return {
      ...blockAt(cx, cy, note),
      id: node.id,
      label: node.label,
      claimId: node.claimId,
      // The colour of the lines that leave it, as an index into `LINE_COLORS`; null when none does.
      color: colorOf.get(node.id) ?? null,
      lines: fitLabel(node.label, fontSize),
    };
  });
  blocks.sort((a, b) => a.order - b.order);

  // Relations run on the floor, round the blocks.
  const rects = new Map(blocks.map((block) => [block.id, block.rect]));
  const routes = routeOnFloor(rects, edges);
  const reach = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  const links = edges.filter((edge) => routes.has(edge.id)).map((edge) => {
    const way = routes.get(edge.id);
    for (const [x, y] of way) {
      reach.x0 = Math.min(reach.x0, x);
      reach.x1 = Math.max(reach.x1, x);
      reach.y0 = Math.min(reach.y0, y);
      reach.y1 = Math.max(reach.y1, y);
    }
    const points = way.map(([x, y]) => project(x, y, 0));
    return {
      id: edge.id,
      source: edge.from,
      target: edge.to,
      label: edge.label ?? '',
      claimId: edge.claimId,
      color: colorOf.get(edge.from),
      path: floorPath(way),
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
    reach.y0 = Math.min(reach.y0, block.rect.y0);
    reach.y1 = Math.max(reach.y1, block.rect.y1);
  }
  // The floor reaches as far as the blocks and the lines do.
  reach.x0 = Math.min(reach.x0, minX);
  reach.x1 = Math.max(reach.x1, maxX);
  const floor = blocks.length
    ? polygon(
        [
          project(reach.x0 - FLOOR_PAD, reach.y0 - FLOOR_PAD),
          project(reach.x1 + FLOOR_PAD, reach.y0 - FLOOR_PAD),
          project(reach.x1 + FLOOR_PAD, reach.y1 + FLOOR_PAD),
          project(reach.x0 - FLOOR_PAD, reach.y1 + FLOOR_PAD),
        ].map(note),
      )
    : '';
  const strips = [...rows.keys()]
    .sort((a, b) => a - b)
    .map((cy) => {
      const y0 = cy - d / 2 - STRIP_PAD;
      const y1 = cy + d / 2 + STRIP_PAD;
      return polygon(
        [project(minX - STRIP_PAD, y0), project(maxX + STRIP_PAD, y0), project(maxX + STRIP_PAD, y1), project(minX - STRIP_PAD, y1)].map(note),
      );
    });

  return { blocks, links, strips, floor, box: boxAround(seen), fontSize, lineHeight: fontSize * LINE_HEIGHT, track: [] };
}
