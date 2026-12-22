<template>
  <div class="report-page" v-loading="loading">
    <header class="page-header" v-if="meta">
      <div class="header-main">
        <div class="title-row">
          <h1>{{ meta.repoName }}</h1>
          <span class="status-pill status-tag" :data-status="meta.status">{{ statusText }}</span>
        </div>
        <p class="meta-line">
          <span class="chip">{{ tOr(`report.source.${meta.source}`, meta.source) }}</span>
          <span v-if="meta.commit" class="chip mono" :title="meta.commit">{{ shortCommit }}</span>
        </p>
      </div>
      <div class="header-actions" v-if="report">
        <el-button
          size="default"
          :loading="exportingPdf"
          :title="t('report.exportPdfHint')"
          @click="onExportPdf"
        >{{ exportingPdf ? t('report.exportingPdf') : t('report.exportPdf') }}</el-button>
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
        <span class="legend-item">
          <span class="source-tag" data-source="static">{{ t('source.static') }}</span>
          {{ t('report.legend.static', { count: report.stats.claims.static }) }}
        </span>
        <span class="legend-item">
          <span class="source-tag" data-source="inferred">{{ t('source.inferred') }}</span>
          {{ t('report.legend.inferred', { count: report.stats.claims.inferred }) }}
        </span>
        <span v-if="report.stats.claims.verified > 0" class="legend-item">
          <span class="source-tag" data-source="verified">{{ t('source.verified') }}</span>
          {{ t('report.legend.verified', { count: report.stats.claims.verified }) }}
        </span>
        <span v-if="report.stats.rejected > 0" class="legend-item legend-rejected">
          {{ t('report.legend.rejected', { count: report.stats.rejected }) }}
        </span>
      </p>
      <p v-if="textState.single" class="language-note" data-language-note="single">
        {{ t('report.single', { language: t(`language.${textState.single}`) }) }}
      </p>
      <p v-else-if="textState.untranslated > 0" class="language-note" data-language-note="untranslated">
        {{ t('report.untranslated', { count: textState.untranslated }) }}
      </p>
      <nav class="section-nav" :aria-label="t('report.nav')">
        <a
          v-for="item in navItems"
          :key="item.id"
          :href="`#section-${item.id}`"
          class="nav-item"
          :class="{ active: activeSection === item.id }"
          :aria-current="activeSection === item.id ? 'true' : undefined"
          @click.prevent="goToSection(item.id)"
        >{{ item.label }}</a>
      </nav>
      <div class="body">
        <main ref="sectionsRef" class="sections">
          <section id="section-stack" class="section" data-section="stack">
            <h2>{{ t('section.stack') }}</h2>
            <p v-if="report.sections.stack.status !== 'ready'" class="unavailable">
              {{ report.sections.stack.reason || t(`section.status.${report.sections.stack.status}`) }}
            </p>
            <stack-section v-else :data="report.sections.stack.data" :claims="claimsById" />
          </section>

          <section id="section-structure" class="section" data-section="structure">
            <h2>{{ t('section.structure') }}</h2>
            <p v-if="report.sections.structure.status !== 'ready'" class="unavailable">
              {{ report.sections.structure.reason || t(`section.status.${report.sections.structure.status}`) }}
            </p>
            <structure-section v-else :data="report.sections.structure.data" />
          </section>

          <section id="section-architecture" class="section" data-section="architecture">
            <h2>
              {{ t('section.architecture') }}
              <span v-if="report.sections.architecture.status === 'ready'" class="source-tag" data-source="inferred">{{ t('source.inferred') }}</span>
            </h2>
            <architecture-section ref="architectureRef" :report="report" @select="onSelect" />
          </section>

          <section id="section-dependencies" class="section" data-section="dependencies">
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

          <section v-if="hasDependencyMap" id="section-galaxy" class="section" data-section="galaxy">
            <h2>
              {{ t('section.galaxy') }}
              <span class="source-tag" data-source="static">{{ t('source.static') }}</span>
            </h2>
            <dep-galaxy ref="galaxyRef" :graph="dependencyGraph" @select="onSelect" />
          </section>

          <section id="section-flows" class="section" data-section="flows">
            <h2>
              {{ t('section.flows') }}
              <span v-if="report.sections.flows.status === 'ready'" class="source-tag" data-source="inferred">{{ t('source.inferred') }}</span>
            </h2>
            <flows-section ref="flowsRef" :report="report" @select="onSelect" />
          </section>

          <section id="section-setup" class="section" data-section="setup">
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
import { useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import $curl from '$elpisCommon/curl.js';
import { fetchAnalysis, isStatic } from './data-source.js';
import { exportReportPdf } from './pdf-export.js';
import ArchitectureSection from './architecture-section.vue';
import DepGalaxy from './dep-galaxy.vue';
import DepGraph from './dep-graph.vue';
import EvidencePanel from './evidence-panel.vue';
import FlowsSection from './flows-section.vue';
import { errorText, formatDuration, formatNumber, lang, localize, t, tOr, translationState } from './i18n.js';
import ProgressPanel from './progress-panel.vue';
import { watchProgress } from './progress-stream.js';
import SetupSection from './setup-section.vue';
import StackSection from './stack-section.vue';
import StructureSection from './structure-section.vue';

const route = useRoute();

const loading = ref(false);
const meta = ref(null);
// As the server wrote it, and as it is shown: with its texts in the language picked on the page.
const rawReport = ref(null);
const report = computed(() => localize(rawReport.value, lang.value));
const textState = computed(() => translationState(rawReport.value, lang.value));
const selection = ref(null);
const exportingPdf = ref(false);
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

// The parts of the report, as links that stay at the top of the page: a report is many screens long.
const navItems = computed(() => {
  const ids = ['stack', 'structure', 'architecture', 'dependencies'];
  if (hasDependencyMap.value) ids.push('galaxy');
  ids.push('flows', 'setup');
  return ids.map((id) => ({ id, label: t(`section.${id}`) }));
});
const sectionsRef = ref(null);
const activeSection = ref('stack');
/** Set by a click on a link, so that the parts passed on the way do not each light up in turn. */
let jumpTimer = null;
let scrollFrame = 0;

function goToSection(id) {
  const target = document.getElementById(`section-${id}`);
  if (!target) return;
  activeSection.value = id;
  clearTimeout(jumpTimer);
  jumpTimer = setTimeout(() => {
    jumpTimer = null;
    markSection();
  }, 900);
  const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
}

/** What scrolls the report: the dashboard's content area, or the page itself in an exported report. */
function scrollerOf(element) {
  for (let node = element?.parentElement; node && node !== document.body; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
  }
  return document.scrollingElement || document.documentElement;
}

/** Marks the link of the part being read: the last one whose top has passed under the links. */
function markSection() {
  scrollFrame = 0;
  const root = sectionsRef.value;
  if (!root || jumpTimer !== null) return;
  const sections = [...root.querySelectorAll(':scope > .section')];
  if (sections.length === 0) return;
  const scroller = scrollerOf(root);
  // At the end of the page the last part may be too short to ever reach the top.
  if (scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
    activeSection.value = sections[sections.length - 1].dataset.section;
    return;
  }
  const line = (root.closest('.report-page')?.querySelector('.section-nav')?.getBoundingClientRect().bottom ?? 0) + 48;
  let current = sections[0];
  for (const section of sections) {
    if (section.getBoundingClientRect().top <= line) current = section;
  }
  activeSection.value = current.dataset.section;
}

function onScroll() {
  if (!scrollFrame) {
    scrollFrame = requestAnimationFrame(markSection);
  }
}

// Scrolling does not bubble; listening on the way down hears it whichever element scrolls.
window.addEventListener('scroll', onScroll, { capture: true, passive: true });

function traceLink(runId) {
  return {
    path: '/view/dashboard/trace',
    query: { proj_key: route.query.proj_key, runId, analysis: rawReport.value?.id },
  };
}

function onSelect(next) {
  selection.value = next;
}

async function onExportPdf() {
  if (!rawReport.value || exportingPdf.value) return;
  const id = typeof route.query.id === 'string' ? route.query.id : meta.value?.id || rawReport.value?.id;
  exportingPdf.value = true;
  try {
    const result = await exportReportPdf({
      id,
      meta: meta.value,
      rawReport: rawReport.value,
      language: lang.value,
    });
    if (result.mode === 'download') {
      ElMessage.success(t('report.exportPdfDownloaded'));
    } else if (result.fallbackFromNoChrome) {
      ElMessage.info({ message: t('report.exportPdfFallback'), duration: 6000 });
    } else {
      ElMessage.info({ message: t('report.exportPdfPrintHint'), duration: 6000 });
    }
  } catch (error) {
    ElMessage.error(t('report.exportPdfFailed', { message: error?.message || String(error) }));
  } finally {
    exportingPdf.value = false;
  }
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
    activeSection.value = 'stack';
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
  window.removeEventListener('scroll', onScroll, { capture: true });
  if (scrollFrame) cancelAnimationFrame(scrollFrame);
  clearTimeout(jumpTimer);
});
</script>

<style lang="less" scoped>
.report-page {
  min-height: calc(100vh - 64px);
  max-width: 1680px;
  margin: 0 auto;
  padding: 22px 28px 48px;
  box-sizing: border-box;
  color: var(--el-text-color-primary);
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 18px;
}

.header-main {
  min-width: 0;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  padding-top: 2px;
}

.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.015em;
  line-height: 1.2;
  overflow-wrap: anywhere;
}

.meta-line {
  margin: 12px 0 0;
  font-size: 12.5px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.chip {
  padding: 2px 9px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-regular);
  line-height: 18px;
}

.chip.mono {
  font-family: var(--rm-mono, monospace);
  font-size: 12px;
}

.header-side {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}

.banner {
  margin-bottom: 16px;
}

/* What the report rests on, said once at the top: how many statements, and where each kind comes from. */
.legend {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px 6px 8px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 9px;
  background: var(--el-bg-color);
}

.legend-rejected {
  padding-left: 12px;
  color: var(--el-color-danger);
  border-color: color-mix(in srgb, var(--el-color-danger) 28%, transparent);
  background: color-mix(in srgb, var(--el-color-danger) 7%, transparent);
}

.language-note {
  margin: 0 0 14px;
  padding: 9px 14px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  background: var(--el-bg-color);
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

/* The links to the parts of the report. They stay at the top while the report scrolls under them. */
.section-nav {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  gap: 2px;
  margin: 0 -28px 16px;
  padding: 8px 28px;
  overflow-x: auto;
  scrollbar-width: none;
  background: color-mix(in srgb, var(--el-bg-color-page) 94%, transparent);
  border-bottom: 1px solid var(--el-border-color-lighter);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);

  &::-webkit-scrollbar {
    display: none;
  }
}

.nav-item {
  flex-shrink: 0;
  padding: 6px 12px;
  border-radius: 8px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
  text-decoration: none;
  white-space: nowrap;
  transition: color 0.18s, background-color 0.18s;

  &:hover {
    color: var(--el-text-color-primary);
    background: var(--el-fill-color-light);
  }

  &.active {
    color: var(--el-color-primary-dark-2);
    background: color-mix(in srgb, var(--el-color-primary) 14%, transparent);
  }

  &:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
  }
}

.body {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.sections {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* One card for each part. Kept plain: a diagram inside fills the window with `position: fixed`. */
.section {
  padding: 20px 22px 22px;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--rm-radius, 14px);
  background: var(--el-bg-color);
  /* A link to a part stops with its heading below the links, not under them. */
  scroll-margin-top: 62px;
}

h2 {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 14px;
  font-size: 17px;
  font-weight: 650;
  letter-spacing: -0.005em;
  line-height: 1.3;

  &::before {
    content: '';
    width: 3px;
    height: 16px;
    border-radius: 2px;
    background: linear-gradient(180deg, var(--rm-accent, #68a5fc), var(--rm-violet, #8b7bff));
  }
}

.summary {
  margin: 0 0 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.unavailable {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.translation-run {
  padding: 4px 4px 0;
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

@media (max-width: 900px) {
  .report-page {
    padding: 16px 16px 40px;
  }

  .section-nav {
    margin: 0 -16px 14px;
    padding: 8px 16px;
  }

  .section {
    padding: 16px;
  }
}
</style>
