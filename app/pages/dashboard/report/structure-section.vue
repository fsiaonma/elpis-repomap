<template>
  <div class="structure-section">
    <p class="summary">
      {{ t('structure.summary', {
        files: data.totals?.files ?? 0,
        lines: data.totals?.lines ?? 0,
        directories: data.totals?.directories ?? 0,
      }) }}
    </p>
    <el-tree
      :data="treeData"
      node-key="id"
      :props="{ label: 'label', children: 'children' }"
      :default-expanded-keys="expanded"
      :expand-on-click-node="false"
    >
      <template #default="{ data: node }">
        <span class="node">
          <span class="name">{{ node.label }}</span>
          <span class="meta" v-if="node.type === 'directory'">
            {{ t('structure.directory', { files: node.files, lines: node.lines }) }}
          </span>
          <span class="meta" v-else>
            {{ node.language || t(`structure.kind.${node.kind || 'file'}`) }}
            <template v-if="node.lines !== undefined"> · {{ t('structure.lines', { lines: node.lines }) }}</template>
          </span>
        </span>
      </template>
    </el-tree>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { t } from './i18n.js';

const props = defineProps({
  data: { type: Object, required: true },
});

function mapEntry(entry, depth = 0) {
  const id = entry.path === '' ? '__root__' : entry.path;
  return {
    id,
    label: entry.path === '' ? '/' : entry.name,
    type: entry.type,
    files: entry.files,
    lines: entry.lines,
    language: entry.language,
    kind: entry.kind,
    depth,
    children: (entry.children ?? []).map((child) => mapEntry(child, depth + 1)),
  };
}

const treeData = computed(() => {
  const root = props.data?.root;
  if (!root) return [];
  return [mapEntry(root)];
});

const expanded = computed(() =>
  treeData.value
    .flatMap(function walk(node) {
      return [node, ...(node.children ?? []).flatMap(walk)];
    })
    .filter((node) => node.type === 'directory' && node.depth < 2)
    .map((node) => node.id),
);
</script>

<style lang="less" scoped>
.summary {
  margin: 0 0 10px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

/* A tree of a large repository is thousands of pixels tall: it scrolls in a frame of its own. */
.structure-section :deep(.el-tree) {
  max-height: 440px;
  overflow: auto;
  padding: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-fill-color-extra-light);
}

.node {
  display: flex;
  gap: 10px;
  align-items: baseline;
  font-size: 13px;
}

.name {
  font-family: var(--rm-mono, monospace);
  font-size: 12.5px;
  color: var(--el-text-color-primary);
}

.meta {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
