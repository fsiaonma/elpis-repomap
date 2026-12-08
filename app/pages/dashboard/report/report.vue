<template>
  <div class="report-page" v-loading="loading">
    <header class="page-header" v-if="meta">
      <div>
        <el-button text @click="goBack">← Analyses</el-button>
        <h1>{{ meta.repoName }}</h1>
        <p class="meta-line">
          <span>{{ meta.source }}</span>
          <span v-if="meta.commit">· {{ shortCommit }}</span>
          <span>· {{ meta.status }}</span>
          <span v-if="meta.language">· {{ meta.language }}</span>
        </p>
      </div>
      <el-tag :type="statusType">{{ meta.status }}</el-tag>
    </header>

    <el-alert
      v-if="meta?.status === 'failed'"
      type="error"
      :title="meta.error?.message || 'Analysis failed'"
      show-icon
      :closable="false"
      class="banner"
    />
    <el-alert
      v-else-if="meta?.status === 'running'"
      type="info"
      :title="`Running (${meta.stage})… This page refreshes automatically.`"
      show-icon
      :closable="false"
      class="banner"
    />

    <template v-if="report">
      <p class="legend">
        <span class="source-tag" data-source="static">static</span>
        {{ report.stats.claims.static }} read from the code by a program
        <span class="source-tag" data-source="inferred">inferred</span>
        {{ report.stats.claims.inferred }} concluded by a model, each citing code that a program checked
        <template v-if="report.stats.claims.verified > 0">
          <span class="source-tag" data-source="verified">verified</span>
          {{ report.stats.claims.verified }} confirmed by running
        </template>
        <span v-if="report.stats.rejected > 0" class="legend-rejected">
          · {{ report.stats.rejected }} rejected, not shown as fact
        </span>
      </p>
      <div class="body">
        <main class="sections">
          <section class="section">
            <h2>Technology stack</h2>
            <p v-if="report.sections.stack.status !== 'ready'" class="unavailable">
              {{ report.sections.stack.reason || report.sections.stack.status }}
            </p>
            <stack-section v-else :data="report.sections.stack.data" :claims="claimsById" />
          </section>

          <section class="section">
            <h2>Directory structure</h2>
            <p v-if="report.sections.structure.status !== 'ready'" class="unavailable">
              {{ report.sections.structure.reason || report.sections.structure.status }}
            </p>
            <structure-section v-else :data="report.sections.structure.data" />
          </section>

          <section class="section">
            <h2>
              System architecture
              <span v-if="report.sections.architecture.status === 'ready'" class="source-tag" data-source="inferred">inferred</span>
            </h2>
            <architecture-section ref="architectureRef" :report="report" @select="onSelect" />
          </section>

          <section class="section">
            <h2>Module dependencies</h2>
            <p v-if="report.sections.dependencies.status !== 'ready'" class="unavailable">
              {{ report.sections.dependencies.reason || report.sections.dependencies.status }}
            </p>
            <template v-else>
              <p class="summary" v-if="report.sections.dependencies.data">
                {{ report.sections.dependencies.data.files }} files ·
                {{ report.sections.dependencies.data.imports?.internal ?? 0 }} internal imports ·
                {{ report.sections.dependencies.data.imports?.external ?? 0 }} external
              </p>
              <dep-graph
                v-if="dependencyGraph"
                :graph="dependencyGraph"
                @select="onSelect"
              />
            </template>
          </section>

          <section class="section">
            <h2>
              Core business flows
              <span v-if="report.sections.flows.status === 'ready'" class="source-tag" data-source="inferred">inferred</span>
            </h2>
            <flows-section ref="flowsRef" :report="report" @select="onSelect" />
          </section>

          <section class="section">
            <h2>
              Setup guide
              <span v-if="report.sections.setup.status === 'ready'" class="source-tag" data-source="static">static</span>
            </h2>
            <setup-section :report="report" @select="onSelect" />
          </section>
        </main>

        <evidence-panel
          v-if="selection"
          :report="report"
          :selection="selection"
          @close="selection = null"
        />
      </div>
    </template>

    <el-empty
      v-else-if="!loading && meta?.status === 'done'"
      description="Report is missing."
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import $curl from '$elpisCommon/curl.js';
import ArchitectureSection from './architecture-section.vue';
import DepGraph from './dep-graph.vue';
import EvidencePanel from './evidence-panel.vue';
import FlowsSection from './flows-section.vue';
import SetupSection from './setup-section.vue';
import StackSection from './stack-section.vue';
import StructureSection from './structure-section.vue';

const route = useRoute();
const router = useRouter();

const loading = ref(false);
const meta = ref(null);
const report = ref(null);
const selection = ref(null);
let timer = null;

const architectureRef = ref(null);
const flowsRef = ref(null);
// Used by verification scripts to select a node or an edge without a mouse.
defineExpose({ architectureRef, flowsRef });

const shortCommit = computed(() => (meta.value?.commit ? meta.value.commit.slice(0, 7) : ''));
const statusType = computed(() => {
  if (meta.value?.status === 'done') return 'success';
  if (meta.value?.status === 'failed') return 'danger';
  return 'info';
});

const claimsById = computed(() => {
  const map = new Map();
  for (const claim of report.value?.claims ?? []) {
    map.set(claim.id, claim);
  }
  return map;
});

const dependencyGraph = computed(() => {
  const id = report.value?.sections?.dependencies?.graphIds?.[0];
  if (!id) return report.value?.graphs?.[0] ?? null;
  return report.value?.graphs?.find((graph) => graph.id === id) ?? null;
});

function goBack() {
  router.push({
    path: '/view/dashboard/schema',
    query: {
      proj_key: route.query.proj_key || 'workspace',
      key: 'analyses',
    },
  });
}

function onSelect(next) {
  selection.value = next;
}

async function load() {
  const id = route.query.id;
  if (!id || typeof id !== 'string') {
    return;
  }
  loading.value = !meta.value;
  const res = await $curl({
    method: 'get',
    url: `/api/proj/analysis/${encodeURIComponent(id)}`,
  });
  loading.value = false;
  if (!res?.success) {
    return;
  }
  meta.value = res.data.meta;
  report.value = res.data.report;
}

function schedulePoll() {
  clearTimeout(timer);
  if (meta.value?.status === 'running') {
    timer = setTimeout(async () => {
      await load();
      schedulePoll();
    }, 1500);
  }
}

watch(
  () => route.query.id,
  async () => {
    meta.value = null;
    report.value = null;
    selection.value = null;
    await load();
    schedulePoll();
  },
  { immediate: true },
);

onMounted(() => {
  schedulePoll();
});

onBeforeUnmount(() => {
  clearTimeout(timer);
});
</script>

<style lang="less" scoped>
.report-page {
  min-height: calc(100vh - 64px);
  padding: 20px 24px 40px;
  box-sizing: border-box;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 16px;
}

h1 {
  margin: 4px 0 6px;
  font-size: 24px;
  font-weight: 650;
}

.meta-line {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.banner {
  margin-bottom: 16px;
}

.legend {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.legend .source-tag:not(:first-child) {
  margin-left: 12px;
}

.legend-rejected {
  color: #b91c1c;
}

.source-tag {
  display: inline-block;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  vertical-align: middle;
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

.body {
  display: flex;
  align-items: stretch;
  gap: 0;
  min-height: 60vh;
  border: 1px solid var(--el-border-color);
  border-radius: 12px;
  /* Not clipped: the evidence panel stays in view while the sections scroll. */
  background: var(--el-bg-color);
}

.sections {
  flex: 1;
  min-width: 0;
  padding: 20px 22px 32px;
}

.section {
  margin-bottom: 28px;
}

.section.muted {
  opacity: 0.85;
}

h2 {
  margin: 0 0 10px;
  font-size: 18px;
}

.summary {
  margin: 0 0 10px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.unavailable {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
</style>
