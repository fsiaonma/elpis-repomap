<template>
  <div class="trace-page" v-loading="loading">
    <header class="page-header">
      <div v-if="isStatic && route.query.analysis" class="top-row">
        <el-button text @click="goBack">{{ t('trace.back') }}</el-button>
      </div>
      <h1>{{ t('trace.title') }}</h1>
      <p v-if="run" class="meta-line">
        <span>{{ t('trace.agent') }} <code>{{ run.agentName }}</code></span>
        <span>{{ t('trace.modelCalls', { count: modelCalls }) }}</span>
        <span>{{ t('trace.skillCalls', { count: skillCalls }) }}</span>
        <span v-if="tokens">{{ t('trace.tokens', { count: formatNumber(tokens) }) }}</span>
        <span>{{ t('trace.run') }} <code>{{ run.runId }}</code></span>
      </p>
      <p class="intro">{{ t('trace.intro') }} {{ t('trace.recorded') }}</p>
    </header>

    <el-alert v-if="error" type="error" :title="error" show-icon :closable="false" />

    <el-alert
      v-if="run && claimId"
      :type="submittedAt.length > 0 ? 'success' : 'warning'"
      :title="claimBanner"
      show-icon
      :closable="false"
      class="banner"
    />

    <template v-if="run">
      <section class="task">
        <div class="eyebrow">{{ t('trace.task') }}</div>
        <p>{{ run.input }}</p>
      </section>

      <ol class="rounds">
        <li
          v-for="round in rounds"
          :key="round.iteration"
          class="round"
          :class="{ hit: round.calls.some((call) => call.hit) }"
        >
          <div class="round-head">
            <span class="round-no">{{ t('trace.step', { number: round.iteration }) }}</span>
            <span v-if="round.usage" class="usage">
              {{ t('trace.usage', { input: formatNumber(round.usage.inputTokens), output: formatNumber(round.usage.outputTokens) }) }}
            </span>
          </div>

          <div
            v-for="(call, index) in round.calls"
            :key="index"
            class="call"
            :class="{ hit: call.hit, related: call.related }"
            :data-step="call.hit ? 'submitted' : undefined"
          >
            <div class="call-head">
              <code class="skill">{{ call.name }}</code>
              <span class="args">{{ call.summary }}</span>
              <span v-if="call.hit" class="badge hit-badge">{{ t('trace.hit') }}</span>
              <span v-else-if="call.related" class="badge">{{ t('trace.related') }}</span>
              <span v-if="call.error" class="badge error-badge">{{ t('trace.callFailed') }}</span>
              <el-button text size="small" @click="call.open = !call.open">
                {{ t(call.open ? 'trace.hide' : 'trace.show') }}
              </el-button>
            </div>
            <template v-if="call.open">
              <div class="eyebrow">{{ t('trace.asked') }}</div>
              <pre class="block">{{ call.argsText }}</pre>
              <div class="eyebrow">{{ t(call.error ? 'trace.error' : 'trace.given') }}</div>
              <pre class="block">{{ call.resultText }}</pre>
            </template>
          </div>

          <p v-if="round.output" class="final">
            <span class="eyebrow">{{ t('trace.closing') }}</span>
            {{ round.output }}
          </p>
        </li>
      </ol>
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { fetchRun, isStatic } from '../report/data-source.js';
import { formatNumber, t } from '../report/i18n.js';

/**
 * Replays one agent run from the copy kept with its analysis; runs recorded
 * before that copy existed are read from the elpis trace.
 * Opened from a claim, it marks the step where that claim was submitted and
 * the earlier steps that read the files it cites.
 */
const route = useRoute();
const router = useRouter();

const loading = ref(false);
// A key of the page's texts, so that the message follows the language of the page.
const errorKey = ref('');
const error = computed(() => (errorKey.value ? t(errorKey.value) : ''));
const run = ref(null);

const MAX_RESULT_CHARS = 20000;

const claimId = computed(() => (typeof route.query.claim === 'string' ? route.query.claim : ''));
/** The id the model used: the report puts a prefix and a colon before it. */
const modelClaimId = computed(() => claimId.value.slice(claimId.value.indexOf(':') + 1));

function summarize(name, args) {
  if (!args || typeof args !== 'object') return '';
  if (name === 'submit-claims') {
    const claims = Array.isArray(args.claims) ? args.claims : [];
    return t('trace.summary.claims', { count: claims.length, ids: claims.map((claim) => claim?.id).filter(Boolean).join(', ') });
  }
  if (name === 'submit-translations') {
    return t('trace.summary.translations', { count: Array.isArray(args.items) ? args.items.length : 0 });
  }
  if (name === 'read-file') {
    const range = args.startLine || args.endLine
      ? t('trace.summary.lines', { start: args.startLine ?? 1, end: args.endLine ?? t('trace.summary.end') })
      : '';
    return `${args.path ?? ''}${range}`;
  }
  if (name === 'search-code') return `"${args.query ?? ''}"${args.path ? t('trace.summary.in', { path: args.path }) : ''}`;
  return args.path ? String(args.path) : t('trace.summary.top');
}

function resultText(step) {
  if (step.error) {
    return typeof step.error === 'string' ? step.error : JSON.stringify(step.error, null, 2);
  }
  const result = step.result;
  // Code reads better as text than as an escaped JSON string.
  let text = result && typeof result.content === 'string'
    ? `${result.path}  ${t('trace.result.lines', { start: result.startLine, end: result.endLine, total: result.totalLines })}\n\n${result.content}`
    : JSON.stringify(result, null, 2) ?? '';
  if (text.length > MAX_RESULT_CHARS) {
    text = `${text.slice(0, MAX_RESULT_CHARS)}\n${t('trace.result.more', { count: text.length - MAX_RESULT_CHARS })}`;
  }
  return text;
}

function ownSubmission(step, id) {
  const claims = step.args?.claims ?? [];
  const claim = claims.find((candidate) => candidate?.id === id);
  const others = claims.length - 1;
  const args = `${JSON.stringify(claim, null, 2)}${others > 0 ? `\n\n${t('trace.own.others', { count: others })}` : ''}`;
  const rejection = (step.result?.rejected ?? []).find((entry) => entry?.id === id);
  let result = t('trace.own.none');
  if ((step.result?.accepted ?? []).includes(id)) {
    result = t('trace.own.accepted');
  } else if (rejection) {
    result = `${t('trace.own.rejected')}\n${(rejection.problems ?? []).map((problem) => `- ${problem}`).join('\n')}`;
  }
  return { args, result };
}

const rounds = computed(() => {
  const steps = run.value?.steps ?? [];
  const wanted = modelClaimId.value;

  // The files the claim cites, taken from the submission itself.
  const citedFiles = new Set();
  if (wanted) {
    for (const step of steps) {
      if (step.type !== 'skill' || step.name !== 'submit-claims') continue;
      for (const claim of step.args?.claims ?? []) {
        if (claim?.id !== wanted) continue;
        for (const evidence of claim.evidence ?? []) {
          if (typeof evidence?.file === 'string') citedFiles.add(evidence.file);
        }
      }
    }
  }

  const byIteration = new Map();
  const roundOf = (iteration) => {
    if (!byIteration.has(iteration)) {
      byIteration.set(iteration, { iteration, usage: null, calls: [], output: '' });
    }
    return byIteration.get(iteration);
  };
  for (const step of steps) {
    const round = roundOf(step.iteration);
    if (step.type === 'plan' && step.usage) {
      round.usage = step.usage;
    } else if (step.type === 'skill' || step.type === 'tool') {
      const hit = Boolean(wanted) && step.name === 'submit-claims'
        && (step.args?.claims ?? []).some((claim) => claim?.id === wanted);
      const related = !hit && step.name === 'read-file' && citedFiles.has(step.args?.path);
      // For the claim in question, show its own submission and the checker's
      // answer to it rather than the whole batch it was sent in.
      const own = hit ? ownSubmission(step, wanted) : null;
      round.calls.push(reactive({
        name: step.name,
        summary: summarize(step.name, step.args),
        argsText: own ? own.args : JSON.stringify(step.args ?? {}, null, 2),
        resultText: own ? own.result : resultText(step),
        error: Boolean(step.error),
        hit,
        related,
        open: hit,
      }));
    } else if (step.type === 'final') {
      round.output = step.output ?? '';
    }
  }
  return [...byIteration.values()].sort((a, b) => a.iteration - b.iteration);
});

const submittedAt = computed(() =>
  rounds.value.filter((round) => round.calls.some((call) => call.hit)).map((round) => round.iteration),
);

const claimBanner = computed(() => {
  if (submittedAt.value.length === 0) {
    return t('trace.claimMissing', { claim: claimId.value });
  }
  return t('trace.claimAt', { claim: claimId.value, steps: submittedAt.value });
});

const modelCalls = computed(() => (run.value?.steps ?? []).filter((step) => step.type === 'plan').length);
const skillCalls = computed(() => (run.value?.steps ?? []).filter((step) => step.type === 'skill' || step.type === 'tool').length);
const tokens = computed(() =>
  (run.value?.steps ?? []).reduce((sum, step) => sum + (step.type === 'plan' ? step.usage?.totalTokens ?? 0 : 0), 0),
);

function goBack() {
  router.push({
    path: '/view/dashboard/report',
    query: { proj_key: route.query.proj_key, id: route.query.analysis },
  });
}

async function load() {
  const runId = route.query.runId;
  run.value = null;
  errorKey.value = '';
  if (typeof runId !== 'string' || runId === '') {
    errorKey.value = 'trace.noRun';
    return;
  }
  loading.value = true;
  const res = await fetchRun(route.query.analysis, runId);
  loading.value = false;
  if (!res?.success || !res.data) {
    errorKey.value = 'trace.notFound';
    return;
  }
  run.value = res.data;
  await nextTick();
  document.querySelector('[data-step="submitted"]')?.scrollIntoView({ block: 'start' });
}

watch(() => [route.query.runId, route.query.claim], load, { immediate: true });
</script>

<style lang="less" scoped>
.trace-page {
  min-height: calc(100vh - 64px);
  padding: 20px 24px 60px;
  box-sizing: border-box;
  max-width: 1100px;
  margin: 0 auto;
}

.top-row {
  display: flex;
  align-items: center;
  min-height: 28px;
}

.top-row .switch {
  margin-left: auto;
}

h1 {
  margin: 4px 0 6px;
  font-size: 24px;
  font-weight: 650;
}

.meta-line,
.intro {
  margin: 0 0 6px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.banner {
  margin: 12px 0;
}

.eyebrow {
  display: block;
  margin: 8px 0 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.task {
  margin: 14px 0;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  background: var(--el-bg-color);
  font-size: 13px;
  line-height: 1.6;
}

.task p {
  margin: 0;
}

.rounds {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.round {
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  background: var(--el-bg-color);
  padding: 12px 16px;
}

.round.hit {
  border-color: color-mix(in srgb, var(--el-color-warning) 55%, transparent);
}

.round-head {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.round-no {
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.call {
  margin-top: 6px;
  padding: 4px 8px;
  border-radius: 6px;
}

.call.hit {
  background: rgba(251, 191, 36, 0.1);
}

.call.related {
  background: rgba(251, 191, 36, 0.045);
}

.call-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.skill {
  font-weight: 600;
}

.args {
  color: var(--el-text-color-regular);
  word-break: break-all;
}

.badge {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
}

.hit-badge {
  color: var(--el-color-warning);
  background: rgba(251, 191, 36, 0.16);
  font-weight: 600;
}

.error-badge {
  color: var(--el-color-danger);
  background: color-mix(in srgb, var(--el-color-danger) 12%, transparent);
}

.block {
  margin: 0;
  padding: 10px 12px;
  max-height: 420px;
  overflow: auto;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.45;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--rm-page, #0f1115);
  color: #d7dde5;
  white-space: pre-wrap;
  word-break: break-word;
}

.final {
  margin: 8px 0 0;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
</style>
