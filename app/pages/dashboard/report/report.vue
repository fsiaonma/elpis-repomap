<template>
  <div class="report-page" v-loading="loading">
    <header class="page-header" v-if="meta">
      <div>
        <el-button v-if="!isStatic" text @click="goBack">{{ t('report.back') }}</el-button>
        <h1>{{ meta.repoName }}</h1>
        <p class="meta-line">
          <span>{{ tOr(`report.source.${meta.source}`, meta.source) }}</span>
          <span v-if="meta.commit">· {{ shortCommit }}</span>
        </p>
      </div>
      <div class="header-side">
        <lang-switch />
        <el-tag :type="statusType" class="status-tag" :data-status="meta.status">{{ statusText }}</el-tag>
      </div>
    </header>

    <el-alert
      v-if="meta?.status === 'failed'"
      type="error"
      :title="errorText(meta.error)"
      show-icon
      :closable="false"
      class="banner"
    />

    <progress-panel
      v-if="meta && meta.status !== 'done' && stages.length > 0"
      :report="report"
      :error="meta.status === 'failed' ? meta.error : null"
      :status="meta.status"
      :stages="stages"
      :activity="activity"
      :stopping="stopping"
      @stop="stop"
    />
    <el-alert
      v-else-if="meta?.status === 'running'"
      type="info"
      :title="t('report.running')"
      show-icon
      :closable="false"
      class="banner"
    />

    <template v-if="report">
      <p class="legend">
        <span class="source-tag" data-source="static">{{ t('source.static') }}</span>
        {{ t('report.legend.static', { count: report.stats.claims.static }) }}
        <span class="source-tag" data-source="inferred">{{ t('source.inferred') }}</span>
        {{ t('report.legend.inferred', { count: report.stats.claims.inferred }) }}
        <template v-if="report.stats.claims.verified > 0">
          <span class="source-tag" data-source="verified">{{ t('source.verified') }}</span>
          {{ t('report.legend.verified', { count: report.stats.claims.verified }) }}
        </template>
        <span v-if="report.stats.rejected > 0" class="legend-rejected">
          {{ t('report.legend.rejected', { count: report.stats.rejected }) }}
        </span>
      </p>
      <p v-if="textState.single" class="language-note" data-language-note="single">
        {{ t('report.single', { language: t(`language.${textState.single}`) }) }}
      </p>
      <p v-else-if="textState.untranslated > 0" class="language-note" data-language-note="untranslated">
        {{ t('report.untranslated', { count: textState.untranslated }) }}
      </p>
      <div class="body">
        <main class="sections">
          <section class="section">
            <h2>{{ t('section.stack') }}</h2>
            <p v-if="report.sections.stack.status !== 'ready'" class="unavailable">
              {{ report.sections.stack.reason || t(`section.status.${report.sections.stack.status}`) }}
            </p>
            <stack-section v-else :data="report.sections.stack.data" :claims="claimsById" />
          </section>

          <section class="section">
            <h2>{{ t('section.structure') }}</h2>
            <p v-if="report.sections.structure.status !== 'ready'" class="unavailable">
              {{ report.sections.structure.reason || t(`section.status.${report.sections.structure.status}`) }}
            </p>
            <structure-section v-else :data="report.sections.structure.data" />
          </section>

          <section class="section">
            <h2>
              {{ t('section.architecture') }}
              <span v-if="report.sections.architecture.status === 'ready'" class="source-tag" data-source="inferred">{{ t('source.inferred') }}</span>
            </h2>
            <architecture-section ref="architectureRef" :report="report" @select="onSelect" />
          </section>

          <section class="section">
            <h2>{{ t('section.dependencies') }}</h2>
            <p v-if="report.sections.dependencies.status !== 'ready'" class="unavailable">
              {{ report.sections.dependencies.reason || t(`section.status.${report.sections.dependencies.status}`) }}
            </p>
            <template v-else>
              <p class="summary" v-if="report.sections.dependencies.data">
                {{ t('deps.summary', {
                  files: report.sections.dependencies.data.files,
                  internal: report.sections.dependencies.data.imports?.internal ?? 0,
                  external: report.sections.dependencies.data.imports?.external ?? 0,
                }) }}
              </p>
              <dep-graph
                v-if="dependencyGraph"
                :graph="dependencyGraph"
                @select="onSelect"
              />
            </template>
          </section>

          <section v-if="hasDependencyMap" class="section" data-section="galaxy">
            <h2>
              {{ t('section.galaxy') }}
              <span class="source-tag" data-source="static">{{ t('source.static') }}</span>
            </h2>
            <dep-galaxy ref="galaxyRef" :graph="dependencyGraph" @select="onSelect" />
          </section>

          <section class="section">
            <h2>
              {{ t('section.flows') }}
              <span v-if="report.sections.flows.status === 'ready'" class="source-tag" data-source="inferred">{{ t('source.inferred') }}</span>
            </h2>
            <flows-section ref="flowsRef" :report="report" @select="onSelect" />
          </section>

          <section class="section">
            <h2>
              {{ t('section.setup') }}
              <span v-if="report.sections.setup.status === 'ready'" class="source-tag" data-source="static">{{ t('source.static') }}</span>
            </h2>
            <setup-section :report="report" @select="onSelect" />
          </section>

          <footer v-for="item in translationRuns" :key="item.language" class="translation-run" :data-translation="item.language">
            <p>
              <template v-if="item.run.model">
                {{ t('translation.by', { language: t(`language.${item.language}`) }) }} <code>{{ item.run.model }}</code>
              </template>
              <template v-else>{{ t('translation.byUnknown', { language: t(`language.${item.language}`) }) }}</template>
              <span>{{ t('run.modelCalls', { count: item.run.modelCalls }) }}</span>
              <span v-if="item.run.usage">{{ t('run.tokens', {
                total: formatNumber(item.run.usage.totalTokens),
                input: formatNumber(item.run.usage.inputTokens),
                output: formatNumber(item.run.usage.outputTokens),
              }) }}</span>
              <span>· {{ formatDuration(item.run.durationMs) }}</span>
              <router-link v-if="item.run.runId" class="trace-link" :to="traceLink(item.run.runId)">{{ t('run.replay') }}</router-link>
            </p>
            <p>
              <template v-if="item.run.endpoint">
                {{ t('translation.sentTo') }} <code>{{ item.run.endpoint }}</code>{{ lang === 'zh' ? '。' : '.' }}
              </template>
              {{ t('translation.code', { language: t(`language.${item.language}`) }) }}
            </p>
          </footer>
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
      :description="t('report.missing')"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import $curl from '$elpisCommon/curl.js';
import { fetchAnalysis, isStatic } from './data-source.js';
import ArchitectureSection from './architecture-section.vue';
import DepGalaxy from './dep-galaxy.vue';
import DepGraph from './dep-graph.vue';
import EvidencePanel from './evidence-panel.vue';
import FlowsSection from './flows-section.vue';
import { errorText, formatDuration, formatNumber, lang, localize, t, tOr, translationState } from './i18n.js';
import LangSwitch from './lang-switch.vue';
import ProgressPanel from './progress-panel.vue';
import { watchProgress } from './progress-stream.js';
import SetupSection from './setup-section.vue';
import StackSection from './stack-section.vue';
import StructureSection from './structure-section.vue';

const route = useRoute();
const router = useRouter();

const loading = ref(false);
const meta = ref(null);
// As the server wrote it, and as it is shown: with its texts in the language picked on the page.
const rawReport = ref(null);
const report = computed(() => localize(rawReport.value, lang.value));
const textState = computed(() => translationState(rawReport.value, lang.value));
const selection = ref(null);
let timer = null;

// Progress while the analysis runs: the stages, what the model is doing, and the way to stop.
const liveStages = ref([]);
const activity = ref(null);
const stopping = ref(false);
let stopWatching = null;
const stages = computed(() => (liveStages.value.length > 0 ? liveStages.value : (meta.value?.progress ?? [])));

const architectureRef = ref(null);
const flowsRef = ref(null);
const galaxyRef = ref(null);
// Used by verification scripts to select a node or an edge without a mouse.
defineExpose({ architectureRef, flowsRef, galaxyRef });

const shortCommit = computed(() => (meta.value?.commit ? meta.value.commit.slice(0, 7) : ''));
const statusType = computed(() => {
  if (meta.value?.status === 'done') return 'success';
  if (meta.value?.status === 'failed') return 'danger';
  if (meta.value?.status === 'cancelled') return 'warning';
  return 'info';
});
const statusText = computed(() => (meta.value?.status ? t(`report.status.${meta.value.status}`) : ''));

// What is selected carries words of the language it was picked in.
watch(lang, () => {
  selection.value = null;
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

// The dependency map is a second picture of the same graph: shown when there is an import between two files to draw.
const hasDependencyMap = computed(() => {
  if (report.value?.sections?.dependencies?.status !== 'ready') return false;
  const graph = dependencyGraph.value;
  if (!graph || graph.kind !== 'dependencies') return false;
  const files = new Set(graph.nodes.filter((node) => node.kind === 'file').map((node) => node.id));
  return graph.edges.some((edge) => edge.from !== edge.to && files.has(edge.from) && files.has(edge.to));
});

// The model runs that wrote the second language of this report. Shown whatever language the page is in:
// it is part of what the analysis sent out and what it cost.
const translationRuns = computed(() =>
  Object.entries(rawReport.value?.translations ?? {})
    .filter(([, translation]) => translation?.run)
    .map(([language, translation]) => ({ language, run: translation.run })),
);

function traceLink(runId) {
  return {
    path: '/view/dashboard/trace',
    query: { proj_key: route.query.proj_key, runId, analysis: rawReport.value?.id },
  };
}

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
  const res = await fetchAnalysis(id);
  loading.value = false;
  if (!res?.success) {
    return;
  }
  meta.value = res.data.meta;
  rawReport.value = res.data.report;
}

/** Asks now and then. Only used when the progress stream is not available. */
function schedulePoll() {
  clearTimeout(timer);
  if (meta.value?.status === 'running') {
    timer = setTimeout(async () => {
      await load();
      schedulePoll();
    }, 2000);
  }
}

function unwatch() {
  stopWatching?.();
  stopWatching = null;
  clearTimeout(timer);
}

/** Follow a running analysis: stages as they change, and the report as its parts become ready. */
function watchRun() {
  unwatch();
  const id = route.query.id;
  // An exported report is finished; there is nothing to follow.
  if (isStatic || meta.value?.status !== 'running' || typeof id !== 'string') {
    return;
  }
  stopWatching = watchProgress(id, {
    onEvent: async (name, data) => {
      if (id !== route.query.id) {
        return;
      }
      if (name === 'step') {
        const next = liveStages.value.filter((stage) => stage.key !== data.key);
        const order = ['fetch', 'static', 'architecture', 'flows', 'translate', 'assemble'];
        next.push(data);
        next.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
        liveStages.value = next;
        if (activity.value?.stage === data.key && data.state !== 'running') {
          activity.value = null;
        }
        // A part of the report became ready (or failed): show it without waiting for the rest.
        if (['static', 'architecture', 'flows', 'translate'].includes(data.key) && ['done', 'failed'].includes(data.state)) {
          await load();
        }
      } else if (name === 'delta') {
        activity.value = data;
      } else if (name === 'done') {
        stopWatching = null;
        stopping.value = false;
        activity.value = null;
        await load();
        liveStages.value = [];
      }
    },
    onLost: () => {
      stopWatching = null;
      schedulePoll();
    },
  });
}

async function stop() {
  const id = route.query.id;
  if (typeof id !== 'string' || stopping.value) {
    return;
  }
  stopping.value = true;
  const res = await $curl({ method: 'post', url: `/api/proj/analysis/${encodeURIComponent(id)}/cancel` });
  if (!res?.success || !res.data?.stopping) {
    // It was already over; show how it ended.
    stopping.value = false;
    await load();
  }
}

watch(
  () => route.query.id,
  async () => {
    unwatch();
    meta.value = null;
    rawReport.value = null;
    selection.value = null;
    liveStages.value = [];
    activity.value = null;
    stopping.value = false;
    await load();
    watchRun();
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  unwatch();
});
</script>

<style lang="less" scoped>
.report-page {
  min-height: calc(100vh - 64px);
  padding: 20px 24px 40px;
  box-sizing: border-box;
  /* Set here rather than left to the browser's canvas, so that the text colours always have their background. */
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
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

.header-side {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 6px;
}

.translation-run {
  margin-top: 8px;
  padding-top: 14px;
  border-top: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;

  p {
    margin: 0 0 4px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }

  .trace-link {
    margin-left: 6px;
    color: var(--el-color-primary);
    text-decoration: none;
  }
}

.language-note {
  margin: 0 0 12px;
  padding: 8px 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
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
