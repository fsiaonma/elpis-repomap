<template>
  <div class="arch-iso" :class="{ 'is-full': full, 'with-panel': full && panelOpen }" :style="full ? null : { height: `${height}px` }">
    <div class="toolbar">
      <span class="hint">{{ t(steps ? 'flow.hint' : 'iso.hint') }}</span>
      <div class="actions">
        <el-button v-if="steps" size="small" type="warning" plain data-play @click="togglePlay">{{ t(playing ? 'flow.stop' : 'flow.play') }}</el-button>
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
      @wheel.prevent="onWheel"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
      @click="onBackgroundClick"
    >
      <svg ref="svgRef" xmlns="http://www.w3.org/2000/svg" :width="size.width" :height="size.height" font-family="system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif">
        <defs>
          <filter :id="`${uid}-glow`" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="12" />
          </filter>
          <!-- One arrowhead for each colour a line can have. -->
          <marker v-for="(color, index) in LINE_COLORS" :id="`${uid}-arrow-${index}`" :key="color" viewBox="0 0 10 10" refX="8.5" refY="5" markerUnits="userSpaceOnUse" markerWidth="20" markerHeight="20" orient="auto">
            <path d="M0 0.8L10 5L0 9.2z" :fill="color" />
          </marker>
        </defs>
        <g data-world :transform="`translate(${view.x} ${view.y}) scale(${view.k})`">
          <!-- The floor, and on it a strip under each row. -->
          <polygon v-if="scene.floor" :points="scene.floor" fill="#94a3b8" fill-opacity="0.03" stroke="#94a3b8" stroke-opacity="0.12" stroke-width="1" />
          <polygon v-for="(strip, index) in scene.strips" :key="`strip-${index}`" :points="strip" fill="#94a3b8" fill-opacity="0.04" />

          <polygon
            v-for="block in scene.blocks"
            :key="`glow-${block.id}`"
            :points="block.glow"
            :fill="AMBER"
            :fill-opacity="isLitBlock(block.id) ? (isHot(block.id) ? 0.5 : 0.2) : 0.04"
            :filter="`url(#${uid}-glow)`"
          />

          <!-- The relations of an architecture run on the floor and are drawn before the blocks: what stands in front
               is drawn over them. The bridges of a flow are at the height of the tops, in front of the sides, and come after. -->
          <template v-for="layer in layers" :key="layer">
          <template v-if="layer === 'links'">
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
              :stroke="LINE_COLORS[link.color]"
              :stroke-width="isLitLink(link) && focused ? 3 : steps ? 2.4 : 1.8"
              vector-effect="non-scaling-stroke"
              stroke-dasharray="7 5"
              stroke-linecap="round"
              :marker-end="`url(#${uid}-arrow-${link.color})`"
            />
            <!-- A wider line that is not seen, to make the thin one easy to hit. -->
            <path :d="link.path" fill="none" stroke="#000" stroke-opacity="0" stroke-width="16" data-hit />
          </g>
          </template>

          <!-- The components, the furthest first. -->
          <template v-else>
          <g
            v-for="(block, index) in scene.blocks"
            :key="block.id"
            class="block"
            :class="{ rise: animate }"
            :style="animate ? { animationDelay: `${index * 55}ms` } : null"
            :data-block="block.id"
            :opacity="isLitBlock(block.id) ? 1 : 0.22"
            @mouseenter="hoverBlock = block.id"
            @mouseleave="hoverBlock = null"
            @click.stop="clickBlock(block)"
          >
            <title>{{ block.label }}</title>
            <polygon :points="block.right" :fill="isHot(block.id) ? '#78350f' : '#0b1322'" :stroke="AMBER" stroke-opacity="0.35" stroke-width="1" stroke-linejoin="round" />
            <polygon :points="block.left" :fill="isHot(block.id) ? '#92400e' : '#111b30'" :stroke="AMBER" stroke-opacity="0.35" stroke-width="1" stroke-linejoin="round" />
            <line :x1="block.accent[0][0]" :y1="block.accent[0][1]" :x2="block.accent[1][0]" :y2="block.accent[1][1]" :stroke="block.color === null ? AMBER : LINE_COLORS[block.color]" :stroke-opacity="block.color === null ? 0.35 : 1" stroke-width="2.4" stroke-linecap="round" />
            <!-- Dashed amber is how this page marks what a model concluded. -->
            <polygon :points="block.top" :fill="isHot(block.id) ? AMBER : '#1b2740'" :stroke="isHot(block.id) ? LIT : AMBER" stroke-width="1.5" stroke-dasharray="6 4" stroke-linejoin="round" />
          </g>
          </template>
          </template>

          <!-- The names, upright, over everything else. -->
          <text
            v-for="block in scene.blocks"
            :key="`name-${block.id}`"
            class="name"
            :class="{ rise: animate }"
            :transform="`translate(${block.centre[0]} ${block.centre[1]}) scale(${nameScale})`"
            text-anchor="middle"
            :font-size="scene.fontSize"
            font-weight="600"
            :fill="isHot(block.id) ? '#1c1202' : '#fef3c7'"
            :stroke="isHot(block.id) ? AMBER : '#1b2740'"
            stroke-width="5"
            stroke-linejoin="round"
            paint-order="stroke"
            :opacity="isLitBlock(block.id) ? 1 : 0.22"
            pointer-events="none"
          >
            <tspan v-for="(line, row) in block.lines" :key="row" x="0" :y="lineY(block.lines.length, row)">{{ line }}</tspan>
          </text>

          <!-- The number of each step of a flow, at the far corner of its block. -->
          <template v-if="steps">
            <g
              v-for="block in scene.blocks"
              :key="`step-${block.id}`"
              class="name"
              :class="{ rise: animate }"
              :transform="`translate(${block.corner[0]} ${block.corner[1]}) scale(${nameScale})`"
              :opacity="isLitBlock(block.id) ? 1 : 0.22"
              pointer-events="none"
              data-step
            >
              <circle r="15" :fill="isHot(block.id) ? '#1c1202' : AMBER" :stroke="isHot(block.id) ? LIT : '#0b1220'" stroke-width="2" />
              <text text-anchor="middle" y="5.5" font-size="15" font-weight="700" :fill="isHot(block.id) ? LIT : '#1c1202'">{{ block.step }}</text>
            </g>
          </template>

          <!-- What a relation says, for the ones that are lit. -->
          <g v-for="link in labelled" :key="`label-${link.id}`" class="link-label" :transform="`translate(${labelAt(link)[0]} ${labelAt(link)[1]}) scale(${1 / view.k})`" pointer-events="none">
            <rect :x="-labelWidth(link.label) / 2" y="-11" :width="labelWidth(link.label)" height="22" rx="11" fill="#0b1220" :stroke="LINE_COLORS[link.color]" stroke-width="1.2" />
            <text text-anchor="middle" y="4" font-size="12" fill="#f8fafc">{{ link.label }}</text>
          </g>
        </g>
      </svg>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { LINE_COLORS, layoutChain, layoutIso, textWidth } from './arch-iso.js';
import { panelOpen, useFullscreen } from './fullscreen.js';
import { t } from './i18n.js';
import { copyText, toMermaid } from './mermaid.js';

/**
 * The architecture a model wrote, drawn as blocks on a floor seen from
 * above at an angle: a block for every component, a line for every
 * relation, rows by what points to what. Every block and every line is an
 * `inferred` claim and opens its evidence when clicked, as in the flat
 * diagram this replaced; the dashes that mark inferred content on this
 * page are kept on the tops and on the lines. The lines that leave one
 * component share a colour, which the strip on its front repeats: a line
 * can be followed back to where it starts.
 *
 * What a relation says is written when the pointer is on it or on one of
 * its two components, or when one of them was clicked: nineteen sentences at
 * once would cover the picture.
 */
const props = defineProps({
  graph: { type: Object, required: true },
  /** The name of the exported file. */
  flowId: { type: String, default: 'architecture' },
  height: { type: Number, default: 700 },
  /**
   * What the diagram is of. `layers`: an architecture, rows by what points to what, lines on the floor.
   * `steps`: a flow, its steps in order along a path that turns back at the end of each row, and a
   * button that walks through them.
   */
  mode: { type: String, default: 'layers' },
});

const steps = computed(() => props.mode === 'steps');
const layers = computed(() => (steps.value ? ['blocks', 'links'] : ['links', 'blocks']));

const emit = defineEmits(['select']);

const AMBER = '#f59e0b';
const LIT = '#fde68a';
const BACKGROUND = '#0b1220';

// Several of these on one page need their own ids for what the drawing refers to by id.
const uid = `iso-${Math.random().toString(36).slice(2, 8)}`;

const stageRef = ref(null);
const svgRef = ref(null);
const size = reactive({ width: 0, height: 0 });
const view = reactive({ x: 0, y: 0, k: 1 });
/** Whether the reader has moved or zoomed the picture: from then on it is not refitted behind their back. */
let moved = false;

const scene = computed(() => (steps.value ? layoutChain(props.graph) : layoutIso(props.graph)));

const hoverBlock = ref(null);
const hoverLink = ref(null);
/** What was clicked: `{ block }` or `{ link }`. Stays lit until something else is clicked. */
const picked = ref(null);

const animate = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The component whose relations are lit: the one pointed at, else the one clicked. */
const focusBlock = computed(() => {
  if (hoverBlock.value !== null) return hoverBlock.value;
  if (hoverLink.value !== null) return null;
  return picked.value?.block ?? null;
});
const focusLink = computed(() => {
  if (hoverBlock.value !== null) return null;
  if (hoverLink.value !== null) return hoverLink.value;
  return picked.value?.link ?? null;
});
const focused = computed(() => focusBlock.value !== null || focusLink.value !== null);

const litLinks = computed(() => {
  const ids = new Set();
  for (const link of scene.value.links) {
    if (link.id === focusLink.value || (focusBlock.value !== null && (link.source === focusBlock.value || link.target === focusBlock.value))) {
      ids.add(link.id);
    }
  }
  return ids;
});
const litBlocks = computed(() => {
  const ids = new Set();
  if (focusBlock.value !== null) ids.add(focusBlock.value);
  for (const link of scene.value.links) {
    if (litLinks.value.has(link.id)) {
      ids.add(link.source);
      ids.add(link.target);
    }
  }
  return ids;
});

// ---- Walking through a flow ----------------------------------------------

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
  hoverBlock.value = null;
  hoverLink.value = null;
  walked.value = 0;
  walker = setInterval(() => {
    if (walked.value >= last) stopPlay();
    else walked.value += 1;
  }, STEP_MS);
}

function isLitBlock(id) {
  if (playing.value) return placeOf(id) <= walked.value;
  return !focused.value || litBlocks.value.has(id);
}
/** The component itself, as against the ones lit because they are linked to it. */
function isHot(id) {
  if (playing.value) return placeOf(id) === walked.value;
  return focusBlock.value === id;
}
function isLitLink(link) {
  return !focused.value || litLinks.value.has(link.id);
}
function linkOpacity(link) {
  if (playing.value) return placeOf(link.target) <= walked.value ? 1 : 0.07;
  if (!focused.value) return 0.9;
  return litLinks.value.has(link.id) ? 1 : 0.07;
}

const labelled = computed(() => (focused.value && !playing.value ? scene.value.links.filter((link) => litLinks.value.has(link.id) && link.label) : []));

/** In the middle of the line: between the two blocks, on the name of neither. */
function labelAt(link) {
  return link.labelAt;
}

/** Names are not drawn smaller than this on the page, however far the picture is zoomed out. */
const MIN_NAME_PX = 11.5;
const nameScale = computed(() => Math.max(1, MIN_NAME_PX / (scene.value.fontSize * view.k)));

function labelWidth(text) {
  return textWidth(text) * 12 + 22;
}

/** The name stands upright, centred on the top of the block. */
function lineY(count, row) {
  return (row - (count - 1) / 2) * scene.value.lineHeight + scene.value.fontSize * 0.36;
}

function labelOf(id) {
  return scene.value.blocks.find((block) => block.id === id)?.label ?? id;
}

function clickBlock(block) {
  if (dragged) return;
  picked.value = { block: block.id };
  emit('select', { kind: 'node', claimId: block.claimId, title: block.label });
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

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const PAD = 28;

function fit() {
  const { box } = scene.value;
  if (!size.width || !size.height) return;
  const k = Math.min((size.width - PAD * 2) / box.width, (size.height - PAD * 2) / box.height, 1.5);
  view.k = Math.max(k, MIN_ZOOM);
  view.x = (size.width - box.width * view.k) / 2 - box.x * view.k;
  view.y = (size.height - box.height * view.k) / 2 - box.y * view.k;
  moved = false;
}

function onWheel(event) {
  const rect = stageRef.value.getBoundingClientRect();
  const px = event.clientX - rect.left;
  const py = event.clientY - rect.top;
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * Math.exp(-event.deltaY * 0.0015)));
  // The point under the pointer stays where it is.
  view.x = px - ((px - view.x) / view.k) * k;
  view.y = py - ((py - view.y) / view.k) * k;
  view.k = k;
  moved = true;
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

// Another report, or the same one in the other language: the labels have other lengths.
watch(scene, () => {
  stopPlay();
  hoverBlock.value = null;
  hoverLink.value = null;
  picked.value = null;
  fit();
});

const { full, toggle: toggleFull } = useFullscreen(fit);

// ---- Copies ---------------------------------------------------------------

// What the copy button says: its name, or for a moment how the copy went.
const copyState = ref('graph.copy');
const copied = computed(() => t(copyState.value));

/** The diagram as Mermaid text on the clipboard. */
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
  if (!source || scene.value.blocks.length === 0) return;
  stopPlay();
  hoverBlock.value = null;
  hoverLink.value = null;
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
  for (const el of copy.querySelectorAll('[data-hit], .link-label')) el.remove();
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
    nodes: scene.value.blocks.map((block) => ({ id: block.id, label: block.label, claimId: block.claimId, lines: block.lines, step: block.step })),
    track: scene.value.track,
    walked: walked.value,
    edges: scene.value.links.map((link) => ({ id: link.id, claimId: link.claimId, label: link.label })),
  };
}
function selectById(id) {
  const block = scene.value.blocks.find((candidate) => candidate.id === id);
  if (block) {
    dragged = false;
    clickBlock(block);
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
.arch-iso {
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: #0b1220;
}

/* Filling the window; see fullscreen.js. Below Element Plus's own layers, which start at 2000. */
.arch-iso.is-full {
  position: fixed;
  inset: 0;
  z-index: 1900;
  height: auto;
  border: 0;
  border-radius: 0;
}

.arch-iso.is-full.with-panel {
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
  flex: 1;
  min-height: 0;
  overflow: hidden;
  cursor: grab;
  user-select: none;
  touch-action: none;
  /* A faint light from above the middle of the floor. */
  background: radial-gradient(ellipse at 50% 35%, rgba(245, 158, 11, 0.07), transparent 62%);
}

.stage.dragging {
  cursor: grabbing;
}

svg {
  display: block;
}

.block,
.link {
  cursor: pointer;
  transition: opacity 0.18s ease;
}

.name {
  transition: opacity 0.18s ease, fill 0.18s ease, stroke 0.18s ease;
}

/* The names appear once the blocks have come up. */
.name.rise {
  animation: appear 0.4s ease 0.5s backwards;
}

@keyframes appear {
  from {
    opacity: 0;
  }
}

.block polygon,
.block text,
.block line,
.link path {
  transition: fill 0.18s ease, stroke 0.18s ease, fill-opacity 0.18s ease;
}

/* The blocks come up out of the floor one after another, once. */
.block.rise {
  animation: rise 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(26px);
  }
}

/* The dashes move the way the relation points. */
.link path.flowing {
  animation: flow 1.1s linear infinite;
}

@keyframes flow {
  to {
    stroke-dashoffset: -24;
  }
}

.link-label text {
  font-weight: 500;
}
</style>
