<template>
  <div class="flow-lanes" :class="{ 'is-full': full, 'with-panel': full && panelOpen }">
    <div class="toolbar">
      <span class="hint">{{ t('flow.hint') }}</span>
      <div class="actions">
        <el-button size="small" type="warning" plain data-play @click="togglePlay">{{ t(playing ? 'flow.stop' : 'flow.play') }}</el-button>
        <el-button size="small" @click="copyMermaid">{{ copied }}</el-button>
        <el-button size="small" @click="exportSvg">{{ t('graph.exportSvg') }}</el-button>
        <el-button size="small" @click="fit">{{ t('graph.fit') }}</el-button>
        <el-button size="small" data-fullscreen @click="toggleFull">{{ t(full ? 'graph.exitFullscreen' : 'graph.fullscreen') }}</el-button>
      </div>
    </div>
    <div
      ref="stageRef"
      class="stage"
      :class="{ dragging: drag !== null }"
      :style="full ? null : { height: `${restHeight}px` }"
      @wheel="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @click="onBackgroundClick"
    >
      <svg ref="svgRef" xmlns="http://www.w3.org/2000/svg" :width="size.width" :height="size.height" font-family="system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif">
        <defs>
          <filter :id="`${uid}-glow`" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
          <marker :id="`${uid}-arrow`" viewBox="0 0 10 10" refX="8.5" refY="5" markerUnits="userSpaceOnUse" markerWidth="13" markerHeight="13" orient="auto">
            <path d="M0 0.8L10 5L0 9.2z" :fill="AMBER" />
          </marker>
        </defs>
        <g data-world :transform="`translate(${view.x} ${view.y}) scale(${view.k})`">
          <!-- The lanes: a file each, its name at the top and a line down from it. -->
          <g
            v-for="lane in scene.lanes"
            :key="lane.id"
            class="lane"
            :data-lane="lane.file"
            :opacity="laneOpacity(lane)"
            @mouseenter="hoverLane = lane.id"
            @mouseleave="hoverLane = null"
          >
            <title>{{ lane.file }}</title>
            <rect :x="lane.x - 26" :y="lane.lineFrom" width="52" :height="scene.box.height - lane.lineFrom - 8" rx="26" :fill="LINE_COLORS[lane.color]" :fill-opacity="hoverLane === lane.id ? 0.1 : 0.035" />
            <line :x1="lane.x" :y1="lane.lineFrom" :x2="lane.x" :y2="scene.box.height - 10" :stroke="LINE_COLORS[lane.color]" stroke-opacity="0.38" stroke-width="1.5" />
            <rect :x="lane.box.x" :y="lane.box.y" :width="lane.box.width" :height="HEAD_BOX" rx="8" fill="#0f1a2e" :stroke="LINE_COLORS[lane.color]" stroke-opacity="0.65" stroke-width="1.2" />
            <text :x="lane.x" :y="lane.box.y + (lane.dir ? 16 : 24)" text-anchor="middle" font-size="12.5" font-weight="600" :fill="LINE_COLORS[lane.color]">{{ lane.name }}</text>
            <text v-if="lane.dir" :x="lane.x" :y="lane.box.y + 30" text-anchor="middle" font-size="10.5" fill="#64748b">{{ lane.dir }}</text>
          </g>

          <!-- The steps: named on the left, each with a node on the lane of the file it lands in. -->
          <g
            v-for="(row, index) in scene.rows"
            :key="row.id"
            class="row"
            :class="{ appear: animate }"
            :style="animate ? { animationDelay: `${index * 70}ms` } : null"
            :data-step="row.id"
            :opacity="isLit(row) ? 1 : 0.2"
            @mouseenter="hoverRow = row.id"
            @mouseleave="hoverRow = null"
            @click.stop="clickRow(row)"
          >
            <title>{{ row.label }}</title>
            <rect x="6" :y="row.y - ROW / 2 + 3" :width="scene.box.width - 12" :height="ROW - 6" rx="10" :fill="LINE_COLORS[row.color]" :fill-opacity="isHot(row) ? 0.11 : 0" data-band />
            <line :x1="GUTTER" :y1="row.y" :x2="row.x - 20" :y2="row.y" stroke="#94a3b8" :stroke-opacity="isHot(row) ? 0.5 : 0.16" stroke-width="1" stroke-dasharray="2 5" />
            <text x="22" :y="row.y + 5" font-size="15" font-weight="700" :fill="LINE_COLORS[row.color]">{{ row.step }}</text>
            <text font-size="14" font-weight="600" :fill="isHot(row) ? LIT : '#e2e8f0'">
              <tspan v-for="(line, at) in row.lines" :key="at" x="48" :y="nameY(row, at)">{{ line }}</tspan>
            </text>
            <text v-if="row.ref" x="48" :y="nameY(row, row.lines.length) - 1" font-size="11" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace">{{ row.ref }}</text>

            <circle :cx="row.x" :cy="row.y" r="17" :fill="LINE_COLORS[row.color]" :fill-opacity="isHot(row) ? 0.85 : 0.3" :filter="`url(#${uid}-glow)`" />
            <!-- Dashed amber is how this page marks what a model concluded. -->
            <circle :cx="row.x" :cy="row.y" r="16.5" fill="none" :stroke="AMBER" stroke-width="1.3" stroke-dasharray="4 3" />
            <circle :cx="row.x" :cy="row.y" :r="NODE_R" :fill="isHot(row) ? LINE_COLORS[row.color] : BACKGROUND" :stroke="LINE_COLORS[row.color]" stroke-width="2" />
            <text :x="row.x" :y="row.y + 4.3" text-anchor="middle" font-size="12" font-weight="700" :fill="isHot(row) ? BACKGROUND : LINE_COLORS[row.color]">{{ row.step }}</text>
          </g>

          <!-- The hand-over from each step to the next. -->
          <g
            v-for="link in scene.links"
            :key="link.id"
            class="link"
            :data-link="link.id"
            :opacity="linkOpacity(link)"
            @mouseenter="hoverLink = link.id"
            @mouseleave="hoverLink = null"
            @click.stop="clickLink(link)"
          >
            <path
              :d="link.path"
              fill="none"
              :class="{ flowing: animate }"
              :stroke="AMBER"
              :stroke-width="isHotLink(link) ? 3.2 : 2"
              stroke-dasharray="6 5"
              stroke-linecap="round"
              :marker-end="`url(#${uid}-arrow)`"
            />
            <!-- A wider line that is not seen, to make the thin one easy to hit. -->
            <path :d="link.path" fill="none" stroke="#000" stroke-opacity="0" stroke-width="16" data-hit />
          </g>

          <!-- A light that runs the whole flow, over and over. -->
          <g v-if="animate && !playing && scene.rows.length > 1" data-pulse pointer-events="none">
            <circle r="9" :fill="LIT" fill-opacity="0.55" :filter="`url(#${uid}-glow)`">
              <animateMotion :dur="`${scene.rows.length * 0.9}s`" repeatCount="indefinite" :path="scene.pulse" />
            </circle>
            <circle r="3.2" fill="#fffbeb">
              <animateMotion :dur="`${scene.rows.length * 0.9}s`" repeatCount="indefinite" :path="scene.pulse" />
            </circle>
          </g>
        </g>
      </svg>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { GUTTER, HEAD_BOX, LINE_COLORS, NODE_R, ROW, layoutLanes } from './flow-lanes.js';
import { panelOpen, useFullscreen, wheelZooms } from './fullscreen.js';
import { t } from './i18n.js';
import { copyText, toMermaid } from './mermaid.js';

/**
 * One flow, drawn the way a sequence of calls is usually drawn: a lane for
 * every file the flow passes through, the steps from top to bottom, each
 * with a node on the lane of the file it lands in and a moving arrow to the
 * next. Where the arrow crosses to another lane the flow crosses to another
 * file, which a plain list of steps does not show.
 *
 * Every step and every arrow is an `inferred` claim and opens its evidence
 * when clicked; the amber dashes that mark inferred content on this page
 * are on the ring of each node and on the arrows. Nothing here adds to the
 * report: the lanes are the files the steps already cite.
 */
const props = defineProps({
  graph: { type: Object, required: true },
  /** For the claim of each step, the code it lands in: `{ [claimId]: { file, line } }`. */
  refs: { type: Object, default: () => ({}) },
  /** The name of the exported file. */
  flowId: { type: String, default: 'flow' },
});

const emit = defineEmits(['select']);

const AMBER = '#f59e0b';
const LIT = '#fde68a';
const BACKGROUND = '#0b1220';

// Several of these on one page need their own ids for what the drawing refers to by id.
const uid = `lanes-${Math.random().toString(36).slice(2, 8)}`;

const stageRef = ref(null);
const svgRef = ref(null);
const size = reactive({ width: 0, height: 0 });
const view = reactive({ x: 0, y: 0, k: 1 });
/** Whether the reader has moved or zoomed the picture: from then on it is not refitted behind their back. */
let moved = false;

const scene = computed(() => layoutLanes(props.graph, props.refs));

const hoverRow = ref(null);
const hoverLink = ref(null);
const hoverLane = ref(null);
/** What was clicked: `{ row }` or `{ link }`. Stays lit until something else is clicked. */
const picked = ref(null);

const animate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ---- Walking through the flow ---------------------------------------------

/** How far the walk has come, as a place in `scene.track`; null when nobody is walking. */
const walked = ref(null);
const playing = computed(() => walked.value !== null);
const STEP_MS = 850;
let walker = null;

function placeOf(id) {
  return scene.value.track.indexOf(id);
}

function stopPlay() {
  clearInterval(walker);
  walker = null;
  walked.value = null;
}

/** Lights the steps one after another, the way the flow runs, and leaves the picture as it was. */
function togglePlay() {
  if (playing.value) {
    stopPlay();
    return;
  }
  const last = scene.value.track.length - 1;
  if (last < 0) return;
  walked.value = 0;
  walker = setInterval(() => {
    if (walked.value >= last) stopPlay();
    else walked.value += 1;
  }, STEP_MS);
}

// ---- What is lit ------------------------------------------------------------

function isHot(row) {
  if (playing.value) return placeOf(row.id) === walked.value;
  return hoverRow.value === row.id || (hoverRow.value === null && picked.value?.row === row.id);
}
function isLit(row) {
  if (playing.value) return placeOf(row.id) <= walked.value;
  return hoverLane.value === null || row.lane === hoverLane.value;
}
function isHotLink(link) {
  if (playing.value) return placeOf(link.target) === walked.value;
  return hoverLink.value === link.id || (hoverLink.value === null && picked.value?.link === link.id);
}
function linkOpacity(link) {
  if (playing.value) return placeOf(link.target) <= walked.value ? 1 : 0.08;
  return hoverLane.value === null ? 0.95 : 0.3;
}
function laneOpacity(lane) {
  if (playing.value) {
    const now = scene.value.rows[walked.value];
    return now?.lane === lane.id ? 1 : 0.45;
  }
  return hoverLane.value === null || hoverLane.value === lane.id ? 1 : 0.35;
}

/** The name of a step and under it the code it lands in, centred on the row together. */
function nameY(row, at) {
  const count = row.lines.length + (row.ref ? 1 : 0);
  return row.y + (at - (count - 1) / 2) * 17 + 5;
}

function labelOf(id) {
  return scene.value.rows.find((row) => row.id === id)?.label ?? id;
}

function clickRow(row) {
  if (dragged) return;
  picked.value = { row: row.id };
  emit('select', { kind: 'node', claimId: row.claimId, title: row.label });
}

function clickLink(link) {
  if (dragged) return;
  picked.value = { link: link.id };
  emit('select', { kind: 'edge', claimId: link.claimId, title: `${labelOf(link.source)} → ${labelOf(link.target)}` });
}

function onBackgroundClick() {
  if (dragged) return;
  picked.value = null;
}

// ---- Moving and zooming -------------------------------------------------

const MIN_ZOOM = 0.3;
const MAX_ZOOM = 3;
const MAX_FIT = 1.15;
const PAD = 14;

/** In the page the picture is as wide as the page lets it be, and as tall as that makes it. */
const restHeight = computed(() => {
  const { box } = scene.value;
  if (!size.width) return Math.round(box.height + PAD * 2);
  const k = Math.max(Math.min((size.width - PAD * 2) / box.width, MAX_FIT), MIN_ZOOM);
  return Math.round(box.height * k + PAD * 2);
});

function fit() {
  const { box } = scene.value;
  if (!size.width) return;
  const byWidth = (size.width - PAD * 2) / box.width;
  // Filling the window, the height counts as well; in the page the height follows the width.
  const k = full.value && size.height ? Math.min(byWidth, (size.height - PAD * 2) / box.height, 1.6) : Math.min(byWidth, MAX_FIT);
  view.k = Math.max(k, MIN_ZOOM);
  view.x = (size.width - box.width * view.k) / 2 - box.x * view.k;
  view.y = full.value ? Math.max(PAD, (size.height - box.height * view.k) / 2) : PAD;
  moved = false;
}

function onWheel(event) {
  // Otherwise the page scrolls, as it would anywhere else.
  if (!wheelZooms(event, full.value)) return;
  event.preventDefault();
  const rect = stageRef.value.getBoundingClientRect();
  const px = event.clientX - rect.left;
  const py = event.clientY - rect.top;
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * Math.exp(-wheelStep(event))));
  // The point under the pointer stays where it is.
  view.x = px - ((px - view.x) / view.k) * k;
  view.y = py - ((py - view.y) / view.k) * k;
  view.k = k;
  moved = true;
}

/** A pinch arrives in much smaller steps than a wheel; a wheel turned with Ctrl held must not jump. */
function wheelStep(event) {
  return event.ctrlKey ? Math.max(-0.3, Math.min(0.3, event.deltaY * 0.01)) : event.deltaY * 0.0015;
}

const drag = ref(null);
/** Whether the press that just ended moved the picture: then it was not a click. */
let dragged = false;

function onPointerDown(event) {
  if (event.button !== 0) return;
  dragged = false;
  drag.value = { x: event.clientX, y: event.clientY, viewX: view.x, viewY: view.y };
}

function onPointerMove(event) {
  if (drag.value === null) return;
  const dx = event.clientX - drag.value.x;
  const dy = event.clientY - drag.value.y;
  if (!dragged && Math.hypot(dx, dy) < 4) return;
  if (!dragged) {
    dragged = true;
    stageRef.value.setPointerCapture?.(event.pointerId);
  }
  view.x = drag.value.viewX + dx;
  view.y = drag.value.viewY + dy;
  moved = true;
}

function onPointerUp() {
  drag.value = null;
  // The click that follows this release is still told apart by `dragged`; the next press clears it.
}

let resizer = null;
onMounted(() => {
  resizer = new ResizeObserver(() => {
    const el = stageRef.value;
    if (!el) return;
    size.width = el.clientWidth;
    size.height = el.clientHeight;
    if (!moved) fit();
  });
  resizer.observe(stageRef.value);
});
onBeforeUnmount(() => {
  resizer?.disconnect();
  stopPlay();
});

// Another report, or the same one in the other language: the names have other lengths.
watch(scene, () => {
  stopPlay();
  hoverRow.value = null;
  hoverLink.value = null;
  hoverLane.value = null;
  picked.value = null;
  fit();
});

const { full, toggle: toggleFull } = useFullscreen(() => nextTick(fit));

// ---- Copies ---------------------------------------------------------------

// What the copy button says: its name, or for a moment how the copy went.
const copyState = ref('graph.copy');
const copied = computed(() => t(copyState.value));

/** The flow as Mermaid text on the clipboard. */
async function copyMermaid() {
  const nodes = (props.graph?.nodes ?? []).map((node) => ({ id: node.id, label: node.label }));
  const edges = (props.graph?.edges ?? []).map((edge) => ({ source: edge.from, target: edge.to, label: edge.label }));
  const ok = await copyText(toMermaid(nodes, edges, 'TB'));
  copyState.value = ok ? 'graph.copied' : 'graph.copyFailed';
  setTimeout(() => {
    copyState.value = 'graph.copy';
  }, 1500);
}

/** The picture as it is drawn, whole and with nothing lit, as an SVG file. */
async function exportSvg() {
  const source = svgRef.value;
  if (!source || scene.value.rows.length === 0) return;
  stopPlay();
  hoverRow.value = null;
  hoverLink.value = null;
  hoverLane.value = null;
  picked.value = null;
  await nextTick();
  const { box } = scene.value;
  const copy = source.cloneNode(true);
  const width = Math.ceil(box.width + PAD * 2);
  const height = Math.ceil(box.height + PAD * 2);
  copy.setAttribute('width', width);
  copy.setAttribute('height', height);
  copy.setAttribute('viewBox', `0 0 ${width} ${height}`);
  copy.querySelector('[data-world]').setAttribute('transform', `translate(${PAD - box.x} ${PAD - box.y})`);
  for (const el of copy.querySelectorAll('[data-hit], [data-pulse], [data-band], title')) el.remove();
  for (const el of copy.querySelectorAll('[style], [class]')) {
    el.removeAttribute('style');
    el.removeAttribute('class');
  }
  const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  background.setAttribute('width', width);
  background.setAttribute('height', height);
  background.setAttribute('fill', BACKGROUND);
  copy.insertBefore(background, copy.firstChild);
  const text = `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(copy)}\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${props.flowId.replace(/[^A-Za-z0-9_-]+/g, '-')}.svg`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Used by verification scripts: what is drawn, and a way to select without a mouse. */
function describe() {
  return {
    nodes: scene.value.rows.map((row) => ({ id: row.id, label: row.label, claimId: row.claimId, lines: row.lines, step: row.step, lane: row.lane, ref: row.ref })),
    edges: scene.value.links.map((link) => ({ id: link.id, claimId: link.claimId })),
    lanes: scene.value.lanes.map((lane) => ({ id: lane.id, file: lane.file, name: lane.name })),
    track: scene.value.track,
    walked: walked.value,
  };
}
function selectById(id) {
  const row = scene.value.rows.find((candidate) => candidate.id === id);
  if (row) {
    dragged = false;
    clickRow(row);
    return true;
  }
  const link = scene.value.links.find((candidate) => candidate.id === id);
  if (link) {
    dragged = false;
    clickLink(link);
    return true;
  }
  return false;
}
defineExpose({ describe, selectById, togglePlay });
</script>

<style lang="less" scoped>
.flow-lanes {
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: #0b1220;
}

/* Filling the window; see fullscreen.js. Below Element Plus's own layers, which start at 2000. */
.flow-lanes.is-full {
  position: fixed;
  inset: 0;
  z-index: 1900;
  border: 0;
  border-radius: 0;
}

.flow-lanes.is-full.with-panel {
  right: 440px;
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid #1f2937;
  color: #94a3b8;
  font-size: 12px;
  line-height: 1.5;
}

.actions {
  flex-shrink: 0;
  display: flex;
  gap: 8px;
}

.stage {
  overflow: hidden;
  cursor: grab;
  user-select: none;
  touch-action: none;
  /* A faint light from the upper left, where the flow starts. */
  background: radial-gradient(ellipse at 30% 0%, rgba(56, 189, 248, 0.07), transparent 60%);
}

.is-full .stage {
  flex: 1;
  min-height: 0;
}

.stage.dragging {
  cursor: grabbing;
}

svg {
  display: block;
}

.row,
.link {
  cursor: pointer;
}

.row,
.link,
.lane {
  transition: opacity 0.2s ease;
}

.row rect,
.row circle,
.row text,
.row line,
.lane rect,
.link path {
  transition: fill 0.18s ease, fill-opacity 0.18s ease, stroke-opacity 0.18s ease, stroke-width 0.18s ease;
}

/* The steps come in one after another, once. */
.row.appear {
  animation: appear 0.45s ease backwards;
}

@keyframes appear {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
}

/* The dashes move the way the flow runs. */
.link path.flowing {
  animation: flow 0.9s linear infinite;
}

@keyframes flow {
  to {
    stroke-dashoffset: -22;
  }
}
</style>
