// Where the parts of a flow drawn as lanes go. Kept apart from the component
// that draws them: nothing here touches the page.
//
// A flow is a list of steps in order. Each step cites code; the file of the
// code a step lands in gives it a lane, so that the picture shows what a
// flat list of steps cannot: which files the flow passes through, and where
// it crosses from one into another.

import { LINE_COLORS, textWidth, wrapLabel } from './arch-iso.js';

export { LINE_COLORS };

/** The column on the left where the steps are named. */
export const GUTTER = 320;
export const ROW = 66;
export const NODE_R = 12;
const PAD_X = 20;
const LANES_START = GUTTER + 30;
/** The width the picture aims at when it chooses how far apart the lanes stand. */
const AIM_WIDTH = 1120;
const MIN_PITCH = 118;
const MAX_PITCH = 230;
const HEAD_TOP = 16;
const HEAD_LEVEL = 44;
const HEAD_BOTTOM = 14;
export const HEAD_BOX = 38;
const NAME_FONT = 14;
const HEAD_FONT = 12.5;
const DIR_FONT = 10.5;
const STEP_NUMBER = /^\s*(\d+)[.．、)]\s*(.*)$/s;

const round = (value) => Math.round(value * 10) / 10;

/** The steps in the order they happen: along the arrows from the step nothing points to. */
function inOrder(nodes, edges) {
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

/** A name cut in the middle to a width in ems: both ends of a file name tell something. */
export function cutMiddle(text, maxWidth) {
  const chars = [...String(text ?? '')];
  if (textWidth(text) <= maxWidth) return chars.join('');
  let head = Math.ceil(chars.length / 2);
  let tail = chars.length - head;
  const joined = () => `${chars.slice(0, head).join('')}…${tail > 0 ? chars.slice(-tail).join('') : ''}`;
  while (head + tail > 2 && textWidth(joined()) > maxWidth) {
    if (head >= tail) head -= 1;
    else tail -= 1;
  }
  return joined();
}

/** A path cut at its start to a width in ems: the end of a directory is the part nearest the file. */
export function cutStart(text, maxWidth) {
  const chars = [...String(text ?? '')];
  if (textWidth(text) <= maxWidth) return chars.join('');
  let keep = chars.length;
  while (keep > 1 && textWidth(`…${chars.slice(-keep).join('')}`) > maxWidth) keep -= 1;
  return `…${chars.slice(-keep).join('')}`;
}

/** From one step down to the next: straight when they share a lane, else a curve that leaves and arrives upright. */
function curve(x1, y1, x2, y2) {
  if (x1 === x2) return `L${round(x2)} ${round(y2)}`;
  const mid = round((y1 + y2) / 2);
  return `C${round(x1)} ${mid} ${round(x2)} ${mid} ${round(x2)} ${round(y2)}`;
}

/**
 * @param graph a flow diagram of the report: `{ nodes: [{ id, label, claimId }], edges: [{ id, from, to, claimId }] }`;
 *              its nodes are steps, labelled "1. …", "2. …"
 * @param refs  for the claim of each step, the code it lands in: `{ [claimId]: { file, line } }`
 * @returns `{ lanes, rows, links, track, pulse, box, head }`
 *   lanes: `{ id, file, name, dir, x, color, box: { x, y, width }, lineFrom }` — a file, in the order the flow first reaches it
 *   rows:  `{ id, claimId, label, step, lines, ref, lane, color, x, y }` — a step; `x, y` is its node
 *   links: `{ id, source, target, claimId, path, color }`
 *   track: the step ids in the order the flow runs; pulse: one path through all the nodes
 */
export function layoutLanes(graph, refs = {}) {
  const all = graph?.nodes ?? [];
  const known = new Set(all.map((node) => node.id));
  const edges = (graph?.edges ?? []).filter((edge) => known.has(edge.from) && known.has(edge.to));
  const nodes = inOrder(all, edges);

  // A lane for every file, in the order the flow first reaches it.
  const laneOf = new Map();
  for (const node of nodes) {
    const file = refs[node.claimId]?.file ?? '';
    if (!laneOf.has(file)) laneOf.set(file, laneOf.size);
  }
  const count = Math.max(laneOf.size, 1);
  const pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, (AIM_WIDTH - LANES_START - PAD_X) / count));
  // With many lanes the names stand on two levels in turn, so that each has the room of two lanes.
  const levels = count > 3 ? 2 : 1;
  const head = HEAD_TOP + levels * HEAD_LEVEL + HEAD_BOTTOM;
  const boxWidth = (levels === 2 ? pitch * 2 : pitch) - 14;
  const height = head + ROW * nodes.length + 18;

  const lanes = [...laneOf.keys()].map((file, index) => {
    const x = LANES_START + pitch * (index + 0.5);
    const slash = file.lastIndexOf('/');
    const level = levels === 2 ? index % 2 : 0;
    const y = HEAD_TOP + level * HEAD_LEVEL;
    return {
      id: `lane-${index}`,
      file,
      name: cutMiddle(file === '' ? '—' : file.slice(slash + 1), (boxWidth - 18) / HEAD_FONT),
      dir: slash > 0 ? cutStart(file.slice(0, slash), (boxWidth - 18) / DIR_FONT) : '',
      x: round(x),
      color: index % LINE_COLORS.length,
      box: { x: round(x - boxWidth / 2), y, width: round(boxWidth) },
      lineFrom: y + HEAD_BOX,
    };
  });

  const place = new Map();
  const rows = nodes.map((node, index) => {
    const ref = refs[node.claimId] ?? null;
    const lane = lanes[laneOf.get(ref?.file ?? '')];
    const numbered = STEP_NUMBER.exec(node.label ?? '');
    const row = {
      id: node.id,
      claimId: node.claimId,
      label: node.label,
      step: numbered ? Number(numbered[1]) : index + 1,
      lines: wrapLabel(numbered ? numbered[2] : node.label, Array(2).fill((GUTTER - 48 - 40) / NAME_FONT)),
      ref: ref?.file ? `${ref.file.slice(ref.file.lastIndexOf('/') + 1)}${ref.line ? `:${ref.line}` : ''}` : '',
      lane: lane.id,
      color: lane.color,
      x: lane.x,
      y: head + ROW * (index + 0.5),
    };
    place.set(node.id, row);
    return row;
  });

  const links = edges.map((edge) => {
    const a = place.get(edge.from);
    const b = place.get(edge.to);
    const y1 = a.y + NODE_R + 5;
    const y2 = b.y - NODE_R - 8;
    return {
      id: edge.id,
      source: edge.from,
      target: edge.to,
      claimId: edge.claimId,
      color: b.color,
      path: `M${a.x} ${round(y1)} ${curve(a.x, y1, b.x, y2)}`,
    };
  });

  let pulse = '';
  rows.forEach((row, index) => {
    pulse += index === 0 ? `M${row.x} ${row.y}` : ` ${curve(rows[index - 1].x, rows[index - 1].y, row.x, row.y)}`;
  });

  // On two levels a name is wider than its lane: the last one needs that much more room on the right.
  const width = LANES_START + pitch * count + PAD_X + Math.max(0, (boxWidth - pitch) / 2);
  return { lanes, rows, links, track: rows.map((row) => row.id), pulse, box: { x: 0, y: 0, width: round(width), height }, head };
}
