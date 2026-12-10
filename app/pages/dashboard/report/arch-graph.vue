<template>
  <div class="arch-graph" :class="{ 'is-full': full, 'with-panel': full && panelOpen }" :style="full ? null : { height: `${height}px` }">
    <div class="toolbar">
      <span class="hint">{{ t('graph.hint') }}</span>
      <div class="actions">
        <el-button size="small" @click="copyMermaid">{{ copied }}</el-button>
        <el-button size="small" @click="exportSvg">{{ t('graph.exportSvg') }}</el-button>
        <el-button size="small" @click="fit">{{ t('graph.fit') }}</el-button>
        <el-button size="small" data-fullscreen @click="toggleFull">{{ t(full ? 'graph.exitFullscreen' : 'graph.fullscreen') }}</el-button>
      </div>
    </div>
    <VueFlow
      :id="flowId"
      v-model:nodes="nodes"
      v-model:edges="edges"
      :min-zoom="0.2"
      :max-zoom="2"
      fit-view-on-init
      nodes-draggable
      :nodes-connectable="false"
      :edges-updatable="false"
      class="flow"
      @pane-ready="onReady"
      @node-click="onNodeClick"
      @edge-click="onEdgeClick"
    >
      <Background pattern-color="#94a3b8" :gap="18" />
      <Controls />
    </VueFlow>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { panelOpen, useFullscreen } from './fullscreen.js';
import { VueFlow, MarkerType } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import dagre from '@dagrejs/dagre';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';
import { t } from './i18n.js';
import { copyText, toMermaid } from './mermaid.js';

/**
 * A diagram written by a model: the architecture, or one flow. Every box
 * and every arrow is an `inferred` claim, so all of them are drawn in the one style that marks inferred
 * content on this page (amber, dashed), and all of them can be clicked.
 */
const props = defineProps({
  graph: { type: Object, required: true },
  /** Several diagrams on one page need an id each. Also the name of the exported file. */
  flowId: { type: String, default: 'architecture' },
  height: { type: Number, default: 560 },
  nodeWidth: { type: Number, default: 200 },
});

const emit = defineEmits(['select']);

const INFERRED = '#b45309';
const NODE_HEIGHT = 46;

const nodes = ref([]);
const edges = ref([]);
let flow = null;

function onReady(instance) {
  flow = instance;
  // The first fit can run before the boxes have been measured.
  setTimeout(fit, 50);
}

function layout(graphNodes, graphEdges) {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: 'TB', nodesep: 36, ranksep: 70, marginx: 24, marginy: 24 });
  for (const node of graphNodes) {
    g.setNode(node.id, { width: props.nodeWidth, height: NODE_HEIGHT });
  }
  for (const edge of graphEdges) {
    g.setEdge(edge.source, edge.target, {}, edge.id);
  }
  dagre.layout(g);
  return graphNodes.map((node) => {
    const placed = g.node(node.id);
    return { ...node, position: { x: placed.x - props.nodeWidth / 2, y: placed.y - NODE_HEIGHT / 2 } };
  });
}

function rebuild() {
  const graph = props.graph;
  const graphNodes = (graph?.nodes ?? []).map((node) => ({
    id: node.id,
    label: node.label,
    data: { claimId: node.claimId },
    style: {
      width: `${props.nodeWidth}px`,
      height: `${NODE_HEIGHT}px`,
      fontSize: '13px',
      lineHeight: '1.25',
      fontWeight: 600,
      borderRadius: '10px',
      border: `1.5px dashed ${INFERRED}`,
      background: '#fffbeb',
      color: '#451a03',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '0 10px',
      cursor: 'pointer',
    },
    sourcePosition: 'bottom',
    targetPosition: 'top',
  }));
  const graphEdges = (graph?.edges ?? []).map((edge) => ({
    id: edge.id,
    source: edge.from,
    target: edge.to,
    label: edge.label,
    data: { claimId: edge.claimId },
    interactionWidth: 28,
    markerEnd: { type: MarkerType.ArrowClosed, color: INFERRED },
    style: { stroke: INFERRED, strokeWidth: 1.5, strokeDasharray: '6 4', cursor: 'pointer' },
    labelStyle: { fill: '#78350f', fontSize: 11 },
    labelBgStyle: { fill: '#fffbeb' },
    labelBgPadding: [4, 2],
  }));
  nodes.value = layout(graphNodes, graphEdges);
  edges.value = graphEdges;
}

watch(() => props.graph, rebuild, { immediate: true });

function labelOf(id) {
  return nodes.value.find((node) => node.id === id)?.label ?? id;
}

function onNodeClick({ node }) {
  emit('select', { kind: 'node', claimId: node.data?.claimId, title: node.label });
}

function onEdgeClick({ edge }) {
  emit('select', {
    kind: 'edge',
    claimId: edge.data?.claimId,
    title: `${labelOf(edge.source)} → ${labelOf(edge.target)}`,
  });
}

/** Used by verification scripts: what is drawn, and a way to select without a mouse. */
function describe() {
  return {
    nodes: nodes.value.map((node) => ({ id: node.id, label: node.label, claimId: node.data?.claimId })),
    edges: edges.value.map((edge) => ({ id: edge.id, claimId: edge.data?.claimId })),
  };
}
function selectById(id) {
  const node = nodes.value.find((candidate) => candidate.id === id);
  if (node) {
    onNodeClick({ node });
    return true;
  }
  const edge = edges.value.find((candidate) => candidate.id === id);
  if (edge) {
    onEdgeClick({ edge });
    return true;
  }
  return false;
}
defineExpose({ describe, selectById });

// What the copy button says: its name, or for a moment how the copy went.
const copyState = ref('graph.copy');
const copied = computed(() => t(copyState.value));

/** The diagram as it is drawn now, as Mermaid text on the clipboard. */
async function copyMermaid() {
  const ok = await copyText(toMermaid(nodes.value, edges.value, 'TB'));
  copyState.value = ok ? 'graph.copied' : 'graph.copyFailed';
  setTimeout(() => {
    copyState.value = 'graph.copy';
  }, 1500);
}

function fit() {
  flow?.fitView({ padding: 0.15 });
}

const { full, toggle: toggleFull } = useFullscreen(fit);

function escapeXml(text) {
  return String(text ?? '').replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]));
}

function exportSvg() {
  if (nodes.value.length === 0) return;
  const padding = 24;
  const minX = Math.min(...nodes.value.map((node) => node.position.x));
  const minY = Math.min(...nodes.value.map((node) => node.position.y));
  const maxX = Math.max(...nodes.value.map((node) => node.position.x + props.nodeWidth));
  const maxY = Math.max(...nodes.value.map((node) => node.position.y + NODE_HEIGHT));
  const width = maxX - minX + padding * 2;
  const height = maxY - minY + padding * 2;
  const ox = padding - minX;
  const oy = padding - minY;
  const byId = new Map(nodes.value.map((node) => [node.id, node]));

  const lines = edges.value.map((edge) => {
    const from = byId.get(edge.source);
    const to = byId.get(edge.target);
    if (!from || !to) return '';
    const x1 = from.position.x + props.nodeWidth / 2 + ox;
    const y1 = from.position.y + NODE_HEIGHT / 2 + oy;
    const x2 = to.position.x + props.nodeWidth / 2 + ox;
    const y2 = to.position.y + NODE_HEIGHT / 2 + oy;
    const label = edge.label
      ? `<text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 - 4}" text-anchor="middle" fill="#78350f" font-size="11" font-family="sans-serif">${escapeXml(edge.label)}</text>`
      : '';
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${INFERRED}" stroke-width="1.5" stroke-dasharray="6 4" marker-end="url(#arrow)" />${label}`;
  }).join('\n');

  const boxes = nodes.value.map((node) => {
    const x = node.position.x + ox;
    const y = node.position.y + oy;
    return [
      `<rect x="${x}" y="${y}" width="${props.nodeWidth}" height="${NODE_HEIGHT}" rx="10" fill="#fffbeb" stroke="${INFERRED}" stroke-width="1.5" stroke-dasharray="6 4" />`,
      `<text x="${x + props.nodeWidth / 2}" y="${y + NODE_HEIGHT / 2 + 4}" text-anchor="middle" fill="#451a03" font-size="13" font-weight="600" font-family="sans-serif">${escapeXml(node.label)}</text>`,
    ].join('\n');
  }).join('\n');

  const svg = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${INFERRED}" /></marker></defs>`,
    `<rect width="${width}" height="${height}" fill="#ffffff" />`,
    lines,
    boxes,
    '</svg>',
    '',
  ].join('\n');
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${props.flowId.replace(/[^A-Za-z0-9_-]+/g, '-')}.svg`;
  anchor.click();
  URL.revokeObjectURL(url);
}
</script>

<style lang="less" scoped>
.arch-graph {
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: #fff;
}

/* Filling the window; see fullscreen.js. Below Element Plus's own layers, which start at 2000. */
.arch-graph.is-full {
  position: fixed;
  inset: 0;
  z-index: 1900;
  height: auto;
  border: 0;
  border-radius: 0;
}

.arch-graph.is-full.with-panel {
  right: 440px;
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.actions {
  display: flex;
  gap: 8px;
}

.flow {
  flex: 1;
}

/* Connection points are for editing a graph; this one is only read. */
.flow :deep(.vue-flow__handle) {
  opacity: 0;
  pointer-events: none;
}
</style>
