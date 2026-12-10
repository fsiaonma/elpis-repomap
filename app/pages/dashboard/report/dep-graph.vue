<template>
  <div class="dep-graph" :class="{ 'is-full': full, 'with-panel': full && panelOpen }">
    <div class="toolbar">
      <span v-if="!grouped" class="hint">{{ t('deps.hint') }}</span>
      <span v-else class="hint">
        <span class="crumbs">
          <template v-for="(crumb, index) in crumbs" :key="crumb.path">
            <span v-if="index > 0" class="sep">/</span>
            <a v-if="index < crumbs.length - 1" href="#" @click.prevent="focus = crumb.path">{{ crumb.path === '' ? t('deps.all') : crumb.label }}</a>
            <b v-else>{{ crumb.path === '' ? t('deps.all') : crumb.label }}</b>
          </template>
        </span>
        {{ t('deps.grouped', { count: fileCount }) }}
      </span>
      <div class="actions">
        <el-button size="small" @click="copyMermaid">{{ copied }}</el-button>
        <el-button size="small" @click="exportSvg">{{ t('graph.exportSvg') }}</el-button>
        <el-button size="small" @click="fit">{{ t('graph.fit') }}</el-button>
        <el-button size="small" data-fullscreen @click="toggleFull">{{ t(full ? 'graph.exitFullscreen' : 'graph.fullscreen') }}</el-button>
      </div>
    </div>
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      :default-viewport="{ zoom: 0.85 }"
      :min-zoom="0.2"
      :max-zoom="2"
      fit-view-on-init
      :zoom-on-scroll="wheelZoom"
      :prevent-scrolling="wheelZoom"
      zoom-on-pinch
      nodes-draggable
      :edges-updatable="false"
      class="flow"
      @node-click="onNodeClick"
    >
      <Background pattern-color="#94a3b8" :gap="18" />
      <Controls />
    </VueFlow>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { panelOpen, useFullscreen } from './fullscreen.js';
import { VueFlow, useVueFlow } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import dagre from '@dagrejs/dagre';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import { lang, t } from './i18n.js';
import { copyText, toMermaid } from './mermaid.js';
import { breadcrumb, buildView } from './dep-view.js';

const props = defineProps({
  graph: { type: Object, required: true },
});

const emit = defineEmits(['select']);

const nodes = ref([]);
const edges = ref([]);
const { fitView, onEdgeClick, findEdge } = useVueFlow();

// For a large graph: the directory being looked at ('' is the top) and whether the graph is drawn by directory.
const focus = ref('');
const grouped = ref(false);
const fileCount = ref(0);
const crumbs = computed(() => breadcrumb(focus.value));

/** What a click on an edge selects: one import, or the list of imports the edge stands for. */
function selectionOf(edge) {
  const imports = edge.data?.imports ?? [];
  if (imports.length === 1) {
    return { kind: 'edge', claimId: imports[0].claimId, title: `${imports[0].from} → ${imports[0].to}` };
  }
  return {
    kind: 'edge',
    claimId: null,
    title: `${edge.data?.sourceLabel} → ${edge.data?.targetLabel}`,
    items: imports.map((item) => ({ claimId: item.claimId, title: `${item.from} → ${item.to}` })),
  };
}

onMounted(() => {
  onEdgeClick(({ edge }) => {
    emit('select', selectionOf(edge));
  });
});

/** Used by verification scripts: select the first edge without a mouse click. */
function selectFirstEdge() {
  const edge = edges.value[0];
  if (!edge) return false;
  emit('select', selectionOf(edge));
  return true;
}

defineExpose({ selectFirstEdge, findEdge });

const NODE_WIDTH = 180;
const NODE_HEIGHT = 36;

function layout(fileNodes, fileEdges) {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'LR', nodesep: 28, ranksep: 56, marginx: 24, marginy: 24 });

  for (const node of fileNodes) {
    g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of fileEdges) {
    g.setEdge(edge.source, edge.target);
  }
  dagre.layout(g);

  return fileNodes.map((node) => {
    const placed = g.node(node.id);
    return {
      ...node,
      position: {
        x: placed.x - NODE_WIDTH / 2,
        y: placed.y - NODE_HEIGHT / 2,
      },
    };
  });
}

const NODE_STYLE = {
  width: `${NODE_WIDTH}px`,
  height: `${NODE_HEIGHT}px`,
  fontSize: '12px',
  borderRadius: '8px',
  border: '1px solid #94a3b8',
  background: '#111827',
  color: '#e5e7eb',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '0 8px',
};
// A directory folded into one node, and everything outside the directory being looked at.
const DIR_STYLE = { ...NODE_STYLE, border: '1px solid #60a5fa', background: '#172554', cursor: 'pointer' };
const OUTSIDE_STYLE = { ...NODE_STYLE, border: '1px dashed #94a3b8', background: 'transparent', color: '#94a3b8', cursor: 'pointer' };

function rebuild() {
  const graph = props.graph;
  if (!graph) {
    nodes.value = [];
    edges.value = [];
    return;
  }

  const view = buildView(graph, focus.value);
  grouped.value = view.grouped;
  if (focus.value === '') {
    fileCount.value = view.nodes.reduce((sum, node) => sum + node.files, 0);
  }

  const labels = new Map();
  const drawnNodes = view.nodes.map((node) => {
    const elsewhere = t('deps.elsewhere');
    const label = node.kind === 'dir' ? `${node.label} (${node.files})` : node.kind === 'outside' ? elsewhere : node.label;
    labels.set(node.id, node.kind === 'file' ? node.path : node.kind === 'dir' ? `${node.path}/` : elsewhere);
    return {
      id: node.id,
      label,
      data: { path: node.path, kind: node.kind },
      style: node.kind === 'dir' ? DIR_STYLE : node.kind === 'outside' ? OUTSIDE_STYLE : NODE_STYLE,
      sourcePosition: 'right',
      targetPosition: 'left',
    };
  });

  const drawnEdges = view.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    // An edge that stands for several imports says how many.
    label: edge.imports.length > 1 ? String(edge.imports.length) : undefined,
    data: { imports: edge.imports, sourceLabel: labels.get(edge.source), targetLabel: labels.get(edge.target) },
    animated: false,
    interactionWidth: 24,
    style: { stroke: '#64748b' },
    labelStyle: { fill: '#94a3b8', fontSize: 10 },
    labelBgStyle: { fill: '#0b1220' },
  }));

  nodes.value = layout(drawnNodes, drawnEdges);
  edges.value = drawnEdges;
}

watch(
  () => props.graph,
  () => {
    focus.value = '';
    rebuild();
  },
  { immediate: true },
);

// The one word the graph itself contributes follows the language of the page.
watch(lang, () => rebuild());

watch(focus, async () => {
  rebuild();
  await nextTick();
  fitView({ padding: 0.2 });
});

function onNodeClick({ node }) {
  // A folded directory opens; "elsewhere" goes one directory up.
  if (node.data?.kind === 'dir' || node.data?.kind === 'outside') {
    focus.value = node.data.path;
    return;
  }
  emit('select', {
    kind: 'node',
    claimId: null,
    title: node.data?.path ?? node.label,
    path: node.data?.path,
  });
}

// What the copy button says: its name, or for a moment how the copy went.
const copyState = ref('graph.copy');
const copied = computed(() => t(copyState.value));

/** The diagram as it is drawn now, as Mermaid text on the clipboard. */
async function copyMermaid() {
  const ok = await copyText(toMermaid(nodes.value, edges.value, 'LR'));
  copyState.value = ok ? 'graph.copied' : 'graph.copyFailed';
  setTimeout(() => {
    copyState.value = 'graph.copy';
  }, 1500);
}

function fit() {
  fitView({ padding: 0.2 });
}

const { full, toggle: toggleFull } = useFullscreen(fit);

// In the page the wheel is left to scroll the page (see `wheelZooms` in fullscreen.js). The drawing library
// zooms on a pinch by itself, but with the page free to scroll it takes no key for the wheel: ⌘ / Ctrl held
// is followed here.
const zoomKey = ref(false);
const wheelZoom = computed(() => full.value || zoomKey.value);
function onZoomKey(event) {
  zoomKey.value = event.metaKey || event.ctrlKey;
}
function offZoomKey() {
  zoomKey.value = false;
}
onMounted(() => {
  window.addEventListener('keydown', onZoomKey);
  window.addEventListener('keyup', onZoomKey);
  window.addEventListener('blur', offZoomKey);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onZoomKey);
  window.removeEventListener('keyup', onZoomKey);
  window.removeEventListener('blur', offZoomKey);
});

function exportSvg() {
  const padding = 24;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes.value) {
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
    maxX = Math.max(maxX, node.position.x + NODE_WIDTH);
    maxY = Math.max(maxY, node.position.y + NODE_HEIGHT);
  }
  if (!Number.isFinite(minX)) {
    return;
  }
  const width = maxX - minX + padding * 2;
  const height = maxY - minY + padding * 2;
  const ox = -minX + padding;
  const oy = -minY + padding;

  const nodeById = new Map(nodes.value.map((node) => [node.id, node]));
  const edgeLines = edges.value.map((edge) => {
    const from = nodeById.get(edge.source);
    const to = nodeById.get(edge.target);
    if (!from || !to) return '';
    const x1 = from.position.x + NODE_WIDTH + ox;
    const y1 = from.position.y + NODE_HEIGHT / 2 + oy;
    const x2 = to.position.x + ox;
    const y2 = to.position.y + NODE_HEIGHT / 2 + oy;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#64748b" stroke-width="1.5" />`;
  }).join('\n');

  const nodeRects = nodes.value.map((node) => {
    const x = node.position.x + ox;
    const y = node.position.y + oy;
    const label = String(node.label ?? '').replace(/[<>&"]/g, (ch) => (
      { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]
    ));
    return [
      `<rect x="${x}" y="${y}" width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="8" fill="#111827" stroke="#94a3b8" />`,
      `<text x="${x + NODE_WIDTH / 2}" y="${y + NODE_HEIGHT / 2 + 4}" text-anchor="middle" fill="#e5e7eb" font-size="12" font-family="sans-serif">${label}</text>`,
    ].join('\n');
  }).join('\n');

  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${edgeLines}\n${nodeRects}\n</svg>\n`;
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'dependencies.svg';
  anchor.click();
  URL.revokeObjectURL(url);
}
</script>

<style lang="less" scoped>
.dep-graph {
  height: 520px;
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: #0b1220;
}

/* Filling the window; see fullscreen.js. Below Element Plus's own layers, which start at 2000. */
.dep-graph.is-full {
  position: fixed;
  inset: 0;
  z-index: 1900;
  height: auto;
  border: 0;
  border-radius: 0;
}

.dep-graph.is-full.with-panel {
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
}

.crumbs {
  margin-right: 10px;
  color: #e5e7eb;

  a {
    color: #60a5fa;
    text-decoration: none;
  }

  .sep {
    margin: 0 4px;
    color: #64748b;
  }
}

.actions {
  flex-shrink: 0;
  display: flex;
  gap: 8px;
}

.flow {
  flex: 1;
}
</style>
