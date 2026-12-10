<template>
  <aside class="evidence-panel" :class="{ 'over-full': anyFull }" v-if="selection">
    <header class="panel-header">
      <div>
        <div class="eyebrow">{{ t(eyebrowKey) }}</div>
        <h3>{{ selection.title }}</h3>
      </div>
      <el-button text @click="$emit('close')">{{ t('common.close') }}</el-button>
    </header>

    <template v-if="items">
      <p v-if="picked === null" class="how">
        {{ t(ofFile ? 'evidence.fileImports' : 'evidence.imports', { count: items.length }) }}
      </p>
      <ul v-if="picked === null" class="import-list">
        <li v-for="(item, index) in shownItems" :key="item.claimId">
          <a href="#" @click.prevent="picked = index">{{ item.title }}</a>
        </li>
        <li v-if="items.length > shownItems.length" class="more">
          {{ t(ofFile ? 'evidence.fileMore' : 'evidence.more', { count: items.length - shownItems.length }) }}
        </li>
      </ul>
      <p v-else class="how">
        <a href="#" @click.prevent="picked = null">{{ t(ofFile ? 'evidence.fileAllImports' : 'evidence.allImports', { count: items.length }) }}</a><br />
        <code>{{ items[picked].title }}</code>
      </p>
    </template>

    <p v-if="claim" class="claim-text">
      <span class="source-tag" :data-source="claim.source">{{ t(`source.${claim.source}`) }}</span>
      {{ claim.text }}
    </p>
    <p v-else-if="!items" class="empty">{{ t('evidence.none') }}</p>

    <p v-if="claim?.source === 'inferred'" class="how">
      {{ t('evidence.inferred') }}
      <router-link v-if="claim.runId" class="trace-link" :to="traceLink">{{ t('evidence.trace') }}</router-link>
    </p>

    <div v-for="(block, index) in blocks" :key="index" class="snippet-block">
      <div class="snippet-meta">
        <code>{{ block.file }}{{ rangeLabel(block) }}</code>
        <a
          v-if="block.url"
          class="source-link"
          :href="block.url"
          target="_blank"
          rel="noopener noreferrer"
        >{{ t('evidence.github') }}</a>
      </div>
      <pre class="code"><code><span
        v-for="line in block.lines"
        :key="line.number"
        class="line"
        :class="{ cited: line.cited }"
        ><span class="ln">{{ line.number }}</span><span class="tx">{{ line.text }}</span>
</span></code></pre>
    </div>

    <p v-if="claim && blocks.length === 0" class="empty">
      {{ t('evidence.fileOnly') }}
      <a v-if="fileOnlyUrl" :href="fileOnlyUrl" target="_blank" rel="noopener noreferrer">{{ t('evidence.openFile') }}</a>
    </p>
  </aside>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { anyFull, panelOpen } from './fullscreen.js';
import { t } from './i18n.js';
import { sourceUrl } from './source-link.js';

const props = defineProps({
  report: { type: Object, required: true },
  selection: { type: Object, default: null },
});

defineEmits(['close']);

const route = useRoute();

/** Lines shown before and after the cited ones. */
const CONTEXT_LINES = 3;

/** Most imports listed for one edge. */
const MAX_LISTED = 200;

// An edge of a large dependency graph stands for several imports: `selection.items`. One of them is picked to see its code.
const items = computed(() => (Array.isArray(props.selection?.items) ? props.selection.items : null));
// A file picked in the dependency map: the list is of its own imports, in and out.
const ofFile = computed(() => props.selection?.kind === 'file');
const eyebrowKey = computed(() => {
  if (ofFile.value) return 'evidence.fileTitle';
  return props.selection?.kind === 'edge' ? 'evidence.edgeTitle' : 'evidence.title';
});
const shownItems = computed(() => (items.value ?? []).slice(0, MAX_LISTED));
const picked = ref(null);
// A diagram that fills the window leaves room for this panel while it is open.
onMounted(() => {
  panelOpen.value = true;
});
onBeforeUnmount(() => {
  panelOpen.value = false;
});

watch(
  () => props.selection,
  () => {
    picked.value = null;
  },
);

const claim = computed(() => {
  const id = items.value ? (picked.value === null ? null : items.value[picked.value]?.claimId) : props.selection?.claimId;
  if (!id) return null;
  return props.report.claims?.find((item) => item.id === id) ?? null;
});

const traceLink = computed(() => ({
  path: '/view/dashboard/trace',
  query: {
    proj_key: route.query.proj_key,
    runId: claim.value?.runId,
    claim: claim.value?.id,
    analysis: props.report.id,
  },
}));

function rangeLabel(block) {
  if (block.citeStart === undefined) return '';
  if (block.citeEnd === undefined || block.citeEnd === block.citeStart) {
    return `:${block.citeStart}`;
  }
  return `:${block.citeStart}-${block.citeEnd}`;
}

function findSnippet(file, startLine, endLine) {
  const snippets = props.report.snippets ?? [];
  return snippets.find(
    (snippet) =>
      snippet.file === file &&
      snippet.startLine <= startLine &&
      snippet.endLine >= endLine,
  );
}

const blocks = computed(() => {
  if (!claim.value) return [];
  const repo = props.report.repo;
  return (claim.value.evidence ?? [])
    .filter((item) => item.startLine !== undefined && item.endLine !== undefined)
    .map((item) => {
      const snippet = findSnippet(item.file, item.startLine, item.endLine);
      const start = snippet?.startLine ?? item.startLine;
      // A snippet may cover several citations of the same file. Show the cited
      // lines with a little around them, not the whole snippet each time.
      const lines = (snippet?.lines ?? [])
        .map((text, offset) => {
          const number = start + offset;
          return {
            number,
            text,
            cited: number >= item.startLine && number <= item.endLine,
          };
        })
        .filter((line) => line.number >= item.startLine - CONTEXT_LINES && line.number <= item.endLine + CONTEXT_LINES);
      return {
        file: item.file,
        citeStart: item.startLine,
        citeEnd: item.endLine,
        url: sourceUrl(repo, item.file, item.startLine, item.endLine),
        lines,
      };
    })
    .filter((block) => block.lines.length > 0);
});

const fileOnlyUrl = computed(() => {
  const first = claim.value?.evidence?.[0];
  if (!first) return null;
  return sourceUrl(props.report.repo, first.file, first.startLine, first.endLine);
});
</script>

<style lang="less" scoped>
.import-list {
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
  font-size: 12px;
  line-height: 1.7;
  word-break: break-all;

  a {
    color: var(--el-color-primary);
    text-decoration: none;
  }

  .more {
    color: var(--el-text-color-secondary);
  }
}

.evidence-panel {
  width: 420px;
  max-width: 45vw;
  border-left: 1px solid var(--el-border-color);
  background: var(--el-bg-color);
  padding: 16px 18px 24px;
  overflow: auto;
  /* Stays in view next to whatever was clicked, however far down the page that is. */
  position: sticky;
  top: 0;
  align-self: flex-start;
  max-height: calc(100vh - 90px);
  box-sizing: border-box;
  border-radius: 0 12px 12px 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* Next to a diagram that fills the window (fullscreen.js): over the page, at its right edge. */
.evidence-panel.over-full {
  position: fixed;
  top: 0;
  right: 0;
  height: 100vh;
  z-index: 1901;
  width: 440px;
  max-width: none;
  max-height: none;
  border-radius: 0;
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.eyebrow {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

h3 {
  margin: 4px 0 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.35;
}

.claim-text {
  margin: 0;
  line-height: 1.5;
  color: var(--el-text-color-regular);
}

.source-tag {
  display: inline-block;
  margin-right: 8px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  background: var(--el-fill-color);
}

.source-tag[data-source='static'] {
  color: #067a46;
  background: rgba(6, 122, 70, 0.12);
}

.source-tag[data-source='inferred'] {
  color: #8a5b00;
  background: rgba(180, 120, 0, 0.14);
}

.source-tag[data-source='verified'] {
  color: #1d4ed8;
  background: rgba(29, 78, 216, 0.12);
}

.how {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.trace-link {
  display: block;
  margin-top: 4px;
  color: var(--el-color-primary);
  text-decoration: none;
}

.snippet-block {
  flex-shrink: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  overflow: hidden;
}

.snippet-meta {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  background: var(--el-fill-color-light);
  font-size: 12px;
}

.source-link {
  color: var(--el-color-primary);
  text-decoration: none;
  white-space: nowrap;
}

.code {
  margin: 0;
  padding: 8px 0;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
  background: #0f1115;
  color: #d7dde5;
}

.line {
  display: block;
  padding: 0 10px 0 0;
  white-space: pre;
}

.line.cited {
  background: rgba(250, 204, 21, 0.16);
}

.ln {
  display: inline-block;
  width: 44px;
  padding: 0 8px;
  margin-right: 8px;
  text-align: right;
  color: #6b7280;
  user-select: none;
  border-right: 1px solid #2a2f3a;
}

.empty {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
</style>
