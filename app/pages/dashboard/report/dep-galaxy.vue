<template>
  <div ref="rootRef" class="dep-galaxy" :class="{ 'is-full': full, 'with-panel': full && panelOpen }">
    <div class="toolbar">
      <span class="hint">{{ t('galaxy.hint') }}</span>
      <div class="actions">
        <el-button size="small" data-motion @click="toggleMotion">{{ t(motion ? 'galaxy.motionOff' : 'galaxy.motionOn') }}</el-button>
        <el-button size="small" @click="exportPng">{{ t('galaxy.exportPng') }}</el-button>
        <el-button size="small" @click="fit">{{ t('graph.fit') }}</el-button>
        <el-button size="small" data-fullscreen @click="toggleFull">{{ t(full ? 'graph.exitFullscreen' : 'graph.fullscreen') }}</el-button>
      </div>
    </div>
    <div class="legend">
      <button
        v-for="group in groups"
        :key="group.key"
        type="button"
        class="chip"
        :class="{ active: activeGroup === group.key }"
        :data-group="group.key"
        @mouseenter="hoverGroup(group.key)"
        @mouseleave="hoverGroup(null)"
        @click="pinGroup(group.key)"
      >
        <span class="dot" :style="{ background: group.color }"></span>
        <span class="name">{{ groupLabel(group) }}</span>
        <span class="count">{{ group.files }}</span>
      </button>
    </div>
    <div class="stage" :style="full ? null : { height: `${HEIGHT}px` }">
      <p v-if="!started" class="waiting">{{ t('galaxy.waiting') }}</p>
      <!-- The drawing library owns what is inside this element; Vue puts nothing there. -->
      <div ref="canvasRef" class="canvas" @pointermove="track" @mouseleave="leave"></div>
    </div>
    <p v-if="current" class="current" data-current>
      <code>{{ current.path }}</code>
      <span>{{ t('galaxy.fileLinks', { count: current.degree }) }}</span>
    </p>
    <p v-else class="current muted">{{ t('galaxy.summary', { files: fileCount, links: linkCount, imports: importCount }) }}</p>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import ForceGraph from 'force-graph';
import { buildGalaxy, importsOf, neighbours } from './dep-galaxy.js';
import { panelOpen, useFullscreen, wheelZooms } from './fullscreen.js';
import { t } from './i18n.js';

/**
 * The whole dependency graph at once: a dot for every file, a line for
 * every import between two files, coloured by directory and arranged by
 * what imports what. Pointing at a file lights up what it is linked to;
 * clicking it lists its imports, each with its line of code.
 *
 * Drawn on a canvas, because a repository can have thousands of files. The
 * drawing starts when the part is scrolled into view and rests when it is
 * scrolled away.
 */
const props = defineProps({
  graph: { type: Object, required: true },
});

const emit = defineEmits(['select']);

const HEIGHT = 640;
const BACKGROUND = '#0b1220';
const DIM_NODE = 'rgba(100, 116, 139, 0.18)';
/** How strongly a line is drawn when nothing is picked: the more lines, the fainter each. */
function linkAlpha() {
  return galaxy.links.length > 3000 ? '38' : '59';
}
const DIM_LINK = 'rgba(148, 163, 184, 0.03)';
const LIT_LINK = 'rgba(226, 232, 240, 0.85)';
/**
 * Lights run along at most this many lines when nothing is picked. Enough to show that the picture is of
 * things that use one another, few enough to tell apart; the drawing is then redrawn on every frame.
 */
const MAX_AMBIENT = 180;
const AMBIENT_SHARE = 0.12;
/** A dot is not drawn smaller than this on the page, however far the picture is zoomed out. */
const MIN_DOT_PX = 2.6;
/** The pointer takes the nearest file within this distance of its dot, in pixels: a dot is too small to aim at. */
const SNAP_PX = 16;
/** The most linked files have their names written while nothing is picked. */
const HUB_LABELS = 10;
/** Names are written next to at most this many lit files. */
const MAX_LABELS = 40;

const rootRef = ref(null);
const canvasRef = ref(null);
const groups = shallowRef([]);
const fileCount = ref(0);
const linkCount = ref(0);
const importCount = ref(0);
const started = ref(false);
/** The file pointed at or, when none is, the file that was clicked: `{ path, degree }`. */
const current = ref(null);
const activeGroup = ref(null);
/** Whether the picture moves when nothing is picked. Off from the start for a reader who asked the system for less motion. */
const motion = ref(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

// Kept out of Vue's reactivity: the drawing library changes these objects on every frame.
let galaxy = { nodes: [], links: [], groups: [], imports: 0 };
let linked = new Map();
let nodeById = new Map();
/** The lines a light runs along while nothing is picked. */
let ambient = new Set();
let fg = null;
let visible = false;
let fitted = false;
let hoverId = null;
/** The file the drawing library finds under the pointer, and the file near the pointer when there is none under it. */
let underId = null;
let nearId = null;
let hubs = [];
let trackFrame = 0;
let selectedId = null;
let hoveredGroup = null;
let pinnedGroup = null;
let observer = null;
let resizer = null;

function groupLabel(group) {
  if (group.label === null) return t('galaxy.otherGroup');
  if (group.label === '') return t('galaxy.rootGroup');
  return `${group.label}/`;
}

/**
 * What is lit. What the pointer is on comes before what was clicked: the
 * file pointed at, else the directory pointed at in the legend, else the
 * file that was clicked, else the directory that was clicked. A file lights
 * up itself and what it is linked to; a directory its own files.
 */
function focusId() {
  if (hoverId !== null) return hoverId;
  return hoveredGroup === null ? selectedId : null;
}

function focusGroup() {
  if (hoverId !== null) return null;
  if (hoveredGroup !== null) return hoveredGroup;
  return selectedId === null ? pinnedGroup : null;
}

function isLitNode(node) {
  const id = focusId();
  if (id !== null) {
    return node.id === id || linked.get(id)?.nodes.has(node.id);
  }
  const group = focusGroup();
  return group === null || node.group === group;
}

function isLitLink(link) {
  const id = focusId();
  return id !== null && Boolean(linked.get(id)?.links.has(link));
}

function linkColor(link) {
  if (isLitLink(link)) return LIT_LINK;
  if (focusId() !== null) return DIM_LINK;
  // A line has the colour of the file that imports.
  const tint = `${link.source.color}${linkAlpha()}`;
  const group = focusGroup();
  if (group !== null) {
    return link.source.group === group && link.target.group === group ? tint : DIM_LINK;
  }
  return tint;
}

/** A part of the lines, taken evenly from all of them. */
function pickAmbient(links) {
  const wanted = Math.min(MAX_AMBIENT, Math.ceil(links.length * AMBIENT_SHARE));
  const picked = new Set();
  if (wanted === 0) return picked;
  const step = links.length / wanted;
  for (let at = step / 2; at < links.length; at += step) picked.add(links[Math.floor(at)]);
  return picked;
}

/**
 * How many lights run along a line, from the file that imports to the file
 * it imports. Two on each line of the file that is picked; else, with
 * motion on, one on some of the lines — in a directory that is picked, on
 * its own lines only.
 */
function particlesOf(link) {
  if (isLitLink(link)) return 2;
  if (!motion.value || focusId() !== null || !ambient.has(link)) return 0;
  const group = focusGroup();
  return group === null || (link.source.group === group && link.target.group === group) ? 1 : 0;
}

function toggleMotion() {
  motion.value = !motion.value;
  // With nothing moving the library can stop redrawing once the layout has come to rest.
  fg?.autoPauseRedraw(!motion.value);
  refresh();
}

/**
 * Two pulls that the layout adds to "linked files attract, all files repel":
 * every file towards the middle of its directory's files, so that a
 * directory shows as a cloud of one colour, and towards the middle of the
 * picture, so that parts with no import between them do not drift apart.
 */
function clusterForce(together, inward) {
  let nodes = [];
  const force = (alpha) => {
    const sums = new Map();
    for (const node of nodes) {
      let sum = sums.get(node.group);
      if (!sum) {
        sum = { x: 0, y: 0, n: 0 };
        sums.set(node.group, sum);
      }
      sum.x += node.x;
      sum.y += node.y;
      sum.n += 1;
    }
    for (const node of nodes) {
      const sum = sums.get(node.group);
      node.vx += (sum.x / sum.n - node.x) * together * alpha - node.x * inward * alpha;
      node.vy += (sum.y / sum.n - node.y) * together * alpha - node.y * inward * alpha;
    }
  };
  force.initialize = (list) => {
    nodes = list;
  };
  return force;
}

/** Redraw with what is lit now. The library only redraws on its own while the layout is still moving. */
function refresh() {
  if (!fg) return;
  fg.nodeColor(fg.nodeColor()).linkColor(fg.linkColor()).linkWidth(fg.linkWidth()).linkDirectionalParticles(fg.linkDirectionalParticles());
  const node = nodeById.get(focusId());
  current.value = node ? { path: node.path, degree: node.degree } : null;
  activeGroup.value = focusGroup();
}

/** The file pointed at: the one under the pointer, else the one nearest to it. */
function point() {
  const id = underId ?? nearId;
  if (canvasRef.value) canvasRef.value.style.cursor = id !== null ? 'pointer' : '';
  if (id !== hoverId) {
    hoverId = id;
    refresh();
  }
}

/** The file whose dot is nearest to a place on the drawing, when it is within reach. */
function nearest(x, y) {
  if (!fg) return null;
  const scale = fg.zoom();
  const at = fg.screen2GraphCoords(x, y);
  let best = null;
  let bestGap = SNAP_PX;
  for (const node of galaxy.nodes) {
    if (node.x === undefined) continue;
    // From the edge of the dot, in pixels.
    const gap = (Math.hypot(node.x - at.x, node.y - at.y) - shown(node, scale)) * scale;
    if (gap < bestGap) {
      bestGap = gap;
      best = node.id;
    }
  }
  return best;
}

/** Follows the pointer over the drawing, at most once a frame. */
function track(event) {
  // A button is down: the picture or a file is being dragged.
  if (event.buttons !== 0 || trackFrame) return;
  const rect = canvasRef.value.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  trackFrame = requestAnimationFrame(() => {
    trackFrame = 0;
    nearId = nearest(x, y);
    point();
  });
}

/** The library only looks for the file under the pointer while the pointer is on the drawing. */
function leave() {
  underId = null;
  nearId = null;
  point();
}

function hoverGroup(key) {
  hoveredGroup = key;
  refresh();
}

function pinGroup(key) {
  pinnedGroup = pinnedGroup === key ? null : key;
  selectedId = null;
  refresh();
}

function select(node) {
  selectedId = node.id;
  pinnedGroup = null;
  refresh();
  emit('select', {
    kind: 'file',
    claimId: null,
    title: node.path,
    path: node.path,
    items: importsOf(galaxy.links, node.id),
  });
}

/** Files that many others are linked to get a faint ring, so that the centres of the picture can be found. */
const HALO_FROM = 12;

/** Names many files share say nothing alone: `index.ts`, `__init__.py`, `mod.rs` are written with their directory. */
const SHARED_NAME = /^(index|main|mod|__init__|__main__)\./;
const GENERIC_DIR = /^(src|lib|source|sources|app)$/;
function nameOf(node) {
  if (!SHARED_NAME.test(node.name)) return node.name;
  // Up to the first directory that is not itself a name every package has.
  const parts = node.path.split('/');
  let from = parts.length - 2;
  while (from > 0 && GENERIC_DIR.test(parts[from])) from -= 1;
  return parts.slice(Math.max(from, 0)).join('/');
}

/** A name next to a dot, with an edge in the colour of the background so that it reads over lines and dots. */
function writeName(ctx, scale, node, px, bold) {
  ctx.font = `${bold ? '600 ' : ''}${px / scale}px sans-serif`;
  ctx.textBaseline = 'middle';
  // Clear of the ring round the file that is picked.
  const x = node.x + shown(node, scale) + (bold ? 7 : 3) / scale;
  ctx.lineWidth = 3 / scale;
  ctx.strokeStyle = BACKGROUND;
  ctx.strokeText(nameOf(node), x, node.y);
  ctx.fillStyle = '#e5e7eb';
  ctx.fillText(nameOf(node), x, node.y);
}

/** The room a name takes next to its dot, in the units of the drawing. */
function nameBox(ctx, scale, node, px) {
  ctx.font = `${px / scale}px sans-serif`;
  const x = node.x + shown(node, scale) + 3 / scale;
  const half = (px * 0.7) / scale;
  return { left: x, right: x + ctx.measureText(nameOf(node)).width, top: node.y - half, bottom: node.y + half };
}
function overlaps(a, b) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** One file: its ring when many are linked to it, its dot, and its name when it is lit and few are. */
function drawNode(node, ctx, scale) {
  const lit = isLitNode(node);
  const r = shown(node, scale);
  if (node.degree >= HALO_FROM && lit) {
    // With motion on the ring slowly swells and fades, each file at its own moment.
    const beat = motion.value ? (Math.sin(performance.now() / 900 + node.index * 1.7) + 1) / 2 : 0;
    ctx.beginPath();
    ctx.arc(node.x, node.y, r * (2.2 + beat * 1.1), 0, 2 * Math.PI);
    ctx.fillStyle = `${node.color}${beat > 0.5 ? '1c' : '26'}`;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(node.x, node.y, r, 0, 2 * Math.PI);
  ctx.fillStyle = lit ? node.color : DIM_NODE;
  ctx.fill();
  const id = focusId();
  if (node.id === id) {
    // A ring round the file pointed at or clicked: the pointer may be beside it, not on it.
    ctx.beginPath();
    ctx.arc(node.x, node.y, r + 3 / scale, 0, 2 * Math.PI);
    ctx.lineWidth = 1.5 / scale;
    ctx.strokeStyle = '#f8fafc';
    ctx.stroke();
  }
  if (id === null || !lit) return;
  const count = (linked.get(id)?.nodes.size ?? 0) + 1;
  // The name of the picked file itself is written last, over everything: see drawNamesOnTop.
  if (node.id === id || count > MAX_LABELS) return;
  // A neighbour so close that its name would lie under that of the picked file goes without.
  const picked = nodeById.get(id);
  if (picked && overlaps(nameBox(ctx, scale, node, 11), nameBox(ctx, scale, picked, 15))) return;
  writeName(ctx, scale, node, 11, false);
}

/** Where the library looks for the file under the pointer: the dot, a little larger. */
function paintPointerArea(node, color, ctx, scale) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(node.x, node.y, shown(node, scale) + 2 / scale, 0, 2 * Math.PI);
  ctx.fill();
}

/**
 * Over everything else. With a file picked: its name. With none: the names of the most linked files, to start
 * from, the most linked first, leaving out a name that would lie over one already written.
 */
function drawNamesOnTop(ctx, scale) {
  const id = focusId();
  if (id !== null) {
    const node = nodeById.get(id);
    if (node && node.x !== undefined) writeName(ctx, scale, node, 13, true);
    return;
  }
  const group = focusGroup();
  const taken = [];
  for (const node of hubs) {
    if (node.x === undefined || (group !== null && node.group !== group)) continue;
    const box = nameBox(ctx, scale, node, 11);
    if (taken.some((other) => overlaps(box, other))) continue;
    taken.push(box);
    writeName(ctx, scale, node, 11, false);
  }
}

const NODE_REL_SIZE = 3;
function nodeVal(node) {
  return 0.6 + Math.sqrt(node.degree) * 0.7;
}
function radius(node) {
  return Math.sqrt(nodeVal(node)) * NODE_REL_SIZE;
}
/** The radius a dot is drawn with at a zoom: its own, and never less than the smallest that can be seen. */
function shown(node, scale) {
  return Math.max(radius(node), MIN_DOT_PX / scale);
}

function start() {
  if (fg || !canvasRef.value || galaxy.nodes.length === 0) return;
  started.value = true;
  const large = galaxy.nodes.length > 1500;
  fg = ForceGraph()(canvasRef.value)
    .width(canvasRef.value.clientWidth)
    .height(canvasRef.value.clientHeight || HEIGHT)
    .backgroundColor(BACKGROUND)
    .nodeId('id')
    .nodeRelSize(NODE_REL_SIZE)
    .nodeVal(nodeVal)
    .nodeColor((node) => (isLitNode(node) ? node.color : DIM_NODE))
    // The path of the file pointed at is written under the picture, not in a tooltip over it.
    .nodeLabel(() => '')
    .nodeCanvasObjectMode(() => 'replace')
    .nodeCanvasObject(drawNode)
    .nodePointerAreaPaint(paintPointerArea)
    .onRenderFramePost(drawNamesOnTop)
    .linkColor(linkColor)
    .linkWidth((link) => (isLitLink(link) ? 1.4 : 0.6))
    .linkDirectionalParticles(particlesOf)
    .linkDirectionalParticleWidth((link) => (isLitLink(link) ? 2.5 : 2))
    // Slower when nothing is picked, and not all at one pace.
    .linkDirectionalParticleSpeed((link) => (isLitLink(link) ? 0.006 : 0.0025 + (link.index % 5) * 0.0006))
    .linkDirectionalParticleColor((link) => (isLitLink(link) ? '#fde68a' : link.source.color))
    .autoPauseRedraw(!motion.value)
    // Lines are too many and too thin to point at: a file is what is picked.
    .linkHoverPrecision(0)
    // In the page a plain turn of the wheel is left to scroll the page; see `wheelZooms`.
    .enableZoomInteraction((event) => wheelZooms(event, full.value))
    .enableNodeDrag(!large)
    .warmupTicks(large ? 40 : 0)
    .cooldownTime(large ? 12000 : 6000)
    .d3AlphaDecay(large ? 0.035 : 0.0228)
    .d3VelocityDecay(0.35)
    .onNodeHover((node) => {
      underId = node ? node.id : null;
      point();
    })
    .onNodeClick(select)
    .onBackgroundClick(() => {
      // A click beside a dot is a click on it.
      const near = nodeById.get(nearId);
      if (near) {
        select(near);
        return;
      }
      selectedId = null;
      pinnedGroup = null;
      refresh();
    })
    .onEngineStop(() => {
      // Once the files have settled, show all of them. Later the reader's own view is left alone.
      if (!fitted) {
        fitted = true;
        fit();
      }
    });
  fg.d3Force('charge').strength(large ? -22 : -60).distanceMax(large ? 300 : 400);
  fg.d3Force('link').distance(large ? 18 : 34);
  fg.d3Force('cluster', clusterForce(large ? 0.09 : 0.05, large ? 0.012 : 0.03));
  fg.graphData({ nodes: galaxy.nodes, links: galaxy.links });
  linked = neighbours(galaxy);
  ambient = pickAmbient(galaxy.links);
  refresh();
  // A first look before the layout has come to rest.
  setTimeout(() => fg?.zoomToFit(0, 30), 600);
  if (!visible) {
    fg.pauseAnimation();
  }
}

function stop() {
  if (fg) {
    fg.pauseAnimation();
    fg._destructor?.();
    fg = null;
  }
  if (canvasRef.value) {
    canvasRef.value.replaceChildren();
  }
  started.value = false;
  fitted = false;
  cancelAnimationFrame(trackFrame);
  trackFrame = 0;
  underId = null;
  nearId = null;
  hoverId = null;
  selectedId = null;
  hoveredGroup = null;
  pinnedGroup = null;
  current.value = null;
  activeGroup.value = null;
}

function rebuild() {
  stop();
  galaxy = buildGalaxy(props.graph);
  nodeById = new Map(galaxy.nodes.map((node) => [node.id, node]));
  hubs = galaxy.nodes
    .filter((node) => node.degree >= HALO_FROM)
    .sort((a, b) => b.degree - a.degree)
    .slice(0, HUB_LABELS);
  linked = new Map();
  groups.value = galaxy.groups;
  fileCount.value = galaxy.nodes.length;
  linkCount.value = galaxy.links.length;
  importCount.value = galaxy.imports;
  if (visible) start();
}

function fit() {
  fg?.zoomToFit(500, 30);
}

/** The drawing takes the size of its element; the library does not follow it on its own. */
function resize() {
  const host = canvasRef.value;
  if (fg && host?.clientWidth && host.clientHeight) {
    fg.width(host.clientWidth).height(host.clientHeight);
  }
}

const { full, toggle: toggleFull } = useFullscreen(() => {
  resize();
  fit();
});

function exportPng() {
  const canvas = canvasRef.value?.querySelector('canvas');
  if (!canvas) return;
  canvas.toBlob((blob) => {
    if (!blob) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'dependency-map.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
}

onMounted(() => {
  observer = new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (visible) {
        if (!fg) start();
        else fg.resumeAnimation();
      } else {
        fg?.pauseAnimation();
      }
    },
    { rootMargin: '200px' },
  );
  observer.observe(rootRef.value);
  // A built page has no other way from an element to its component.
  rootRef.value.galaxy = inspect;
  resizer = new ResizeObserver(resize);
  resizer.observe(canvasRef.value);
});

onBeforeUnmount(() => {
  observer?.disconnect();
  resizer?.disconnect();
  stop();
});

// The graph of a report is the same object in both languages; only a new report draws again.
watch(() => props.graph?.edges, rebuild, { immediate: true });

/** Used by verification scripts: what is drawn, and a way to pick a file without a mouse. */
const inspect = {
  describe: () => ({ motion: motion.value, ambient: ambient.size, files: galaxy.nodes.length, links: galaxy.links.length, imports: galaxy.imports, groups: galaxy.groups, started: Boolean(fg) }),
  selectPath: (path) => {
    const node = galaxy.nodes.find((candidate) => candidate.path === path);
    if (node) select(node);
    return Boolean(node);
  },
  /** A file with the fewest links: the smallest dot there is. */
  leaf: () => [...galaxy.nodes].sort((x, y) => x.degree - y.degree)[0]?.path ?? null,
  hubs: () => hubs.map(nameOf),
  /** Where a file is on the page, in pixels from the top left of the drawing; the most linked file when no path is given. */
  screenOf: (path) => {
    const node = path
      ? galaxy.nodes.find((candidate) => candidate.path === path)
      : [...galaxy.nodes].sort((x, y) => y.degree - x.degree)[0];
    if (!node || !fg) return null;
    return { path: node.path, degree: node.degree, ...fg.graph2ScreenCoords(node.x, node.y) };
  },
};
defineExpose(inspect);
</script>

<style lang="less" scoped>
.dep-galaxy {
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  overflow: hidden;
  background: #0b1220;
}

/* Filling the window; see fullscreen.js. Below Element Plus's own layers, which start at 2000. */
.dep-galaxy.is-full {
  position: fixed;
  inset: 0;
  z-index: 1900;
  height: auto;
  border: 0;
  border-radius: 0;
}

.dep-galaxy.is-full.with-panel {
  right: 440px;
}

.dep-galaxy.is-full {
  display: flex;
  flex-direction: column;

  .stage {
    flex: 1;
    min-height: 0;
  }
}

.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid rgba(148, 163, 184, 0.18);
}

.hint {
  font-size: 12px;
  color: #94a3b8;
  line-height: 1.5;
}

.actions {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 12px 0;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  border-radius: 999px;
  background: transparent;
  color: #cbd5e1;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}

.chip.active {
  border-color: #e2e8f0;
  background: rgba(226, 232, 240, 0.08);
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

.count {
  color: #64748b;
  font-variant-numeric: tabular-nums;
}

.stage {
  position: relative;
  width: 100%;
}

.canvas {
  width: 100%;
  height: 100%;
}

.waiting {
  position: absolute;
  top: 0;
  left: 0;
  margin: 0;
  padding: 24px 12px;
  color: #64748b;
  font-size: 12px;
}

.current {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: baseline;
  min-height: 20px;
  margin: 0;
  padding: 8px 12px 10px;
  border-top: 1px solid rgba(148, 163, 184, 0.18);
  font-size: 12px;
  color: #cbd5e1;

  code {
    color: #f8fafc;
    word-break: break-all;
  }
}

.current.muted {
  color: #64748b;
}
</style>
