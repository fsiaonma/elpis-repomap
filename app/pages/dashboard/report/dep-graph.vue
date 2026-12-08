<template>
  <div class="dep-graph">
    <div class="toolbar">
      <span class="hint">Click an edge to open its import evidence.</span>
      <div class="actions">
        <el-button size="small" @click="exportSvg">Export SVG</el-button>
        <el-button size="small" @click="fit">Fit</el-button>
      </div>
    </div>
    <VueFlow
      v-model:nodes="nodes"
      v-model:edges="edges"
      :default-viewport="{ zoom: 0.85 }"
      :min-zoom="0.2"
      :max-zoom="2"
      fit-view-on-init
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
import { onMounted, ref, watch } from 'vue';
import { VueFlow, useVueFlow } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { Controls } from '@vue-flow/controls';
import dagre from '@dagrejs/dagre';
import '@vue-flow/core/dist/style.css';
import '@vue-flow/core/dist/theme-default.css';

const props = defineProps({
  graph: { type: Object, required: true },
});

const emit = defineEmits(['select']);

const nodes = ref([]);
const edges = ref([]);
const { fitView, onEdgeClick, findEdge } = useVueFlow();

onMounted(() => {
  onEdgeClick(({ edge }) => {
    emit('select', {
      kind: 'edge',
      claimId: edge.data?.claimId,
      title: `${String(edge.source).replace(/^f:/, '')} → ${String(edge.target).replace(/^f:/, '')}`,
    });
  });
});

/** Used by verification scripts: select the first edge without a mouse click. */
function selectFirstEdge() {
  const edge = edges.value[0];
  if (!edge) return false;
  emit('select', {
    kind: 'edge',
    claimId: edge.data?.claimId,
    title: `${String(edge.source).replace(/^f:/, '')} → ${String(edge.target).replace(/^f:/, '')}`,
  });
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

function rebuild() {
  const graph = props.graph;
  if (!graph) {
    nodes.value = [];
    edges.value = [];
    return;
  }

  const connected = new Set();
  for (const edge of graph.edges ?? []) {
    connected.add(edge.from);
    connected.add(edge.to);
  }

  const fileNodes = (graph.nodes ?? [])
    .filter((node) => node.kind === 'file' && connected.has(node.id))
    .map((node) => ({
      id: node.id,
      label: node.label,
      data: { path: node.path, kind: node.kind },
      style: {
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
      },
      sourcePosition: 'right',
      targetPosition: 'left',
    }));

  const fileEdges = (graph.edges ?? []).map((edge) => ({
    id: edge.id,
    source: edge.from,
    target: edge.to,
    label: edge.label,
    data: { claimId: edge.claimId },
    animated: false,
    interactionWidth: 24,
    style: { stroke: '#64748b' },
    labelStyle: { fill: '#94a3b8', fontSize: 10 },
  }));

  nodes.value = layout(fileNodes, fileEdges);
  edges.value = fileEdges;
}

watch(() => props.graph, rebuild, { immediate: true });

function onNodeClick({ node }) {
  emit('select', {
    kind: 'node',
    claimId: null,
    title: node.data?.path ?? node.label,
    path: node.data?.path,
  });
}

function fit() {
  fitView({ padding: 0.2 });
}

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

.actions {
  display: flex;
  gap: 8px;
}

.flow {
  flex: 1;
}
</style>
