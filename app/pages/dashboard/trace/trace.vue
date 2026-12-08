<template>
  <div class="trace-page" v-loading="loading">
    <header class="page-header">
      <el-button v-if="route.query.analysis" text @click="goBack">← Report</el-button>
      <h1>Model run</h1>
      <p v-if="run" class="meta-line">
        <span>agent <code>{{ run.agentName }}</code></span>
        <span>· {{ modelCalls }} model calls</span>
        <span>· {{ skillCalls }} skill calls</span>
        <span v-if="tokens">· {{ tokens.toLocaleString('en-US') }} tokens</span>
        <span>· run <code>{{ run.runId }}</code></span>
      </p>
      <p class="intro">
        Everything the model did in this run, in order: what it asked for, what it was given, what it
        submitted and what the checker answered, as elpis recorded it while it happened.
      </p>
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
        <div class="eyebrow">Task given to the model</div>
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
            <span class="round-no">Step {{ round.iteration }}</span>
            <span v-if="round.usage" class="usage">
              {{ round.usage.inputTokens.toLocaleString('en-US') }} tokens in,
              {{ round.usage.outputTokens.toLocaleString('en-US') }} out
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
              <span v-if="call.hit" class="badge hit-badge">this claim was submitted here</span>
              <span v-else-if="call.related" class="badge">a file this claim cites</span>
              <span v-if="call.error" class="badge error-badge">failed</span>
              <el-button text size="small" @click="call.open = !call.open">
                {{ call.open ? 'Hide' : 'Show' }} details
              </el-button>
            </div>
            <template v-if="call.open">
              <div class="eyebrow">Asked for</div>
              <pre class="block">{{ call.argsText }}</pre>
              <div class="eyebrow">{{ call.error ? 'Error' : 'Was given' }}</div>
              <pre class="block">{{ call.resultText }}</pre>
            </template>
          </div>

          <p v-if="round.output" class="final">
            <span class="eyebrow">The model's closing message (not part of the report)</span>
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
import $curl from '$elpisCommon/curl.js';

/**
 * Replays one agent run from the copy kept with its analysis; runs recorded
 * before that copy existed are read from the elpis trace.
 * Opened from a claim, it marks the step where that claim was submitted and
 * the earlier steps that read the files it cites.
 */
const route = useRoute();
const router = useRouter();

const loading = ref(false);
const error = ref('');
const run = ref(null);

const MAX_RESULT_CHARS = 20000;

const claimId = computed(() => (typeof route.query.claim === 'string' ? route.query.claim : ''));
/** The id the model used: the report puts a prefix and a colon before it. */
const modelClaimId = computed(() => claimId.value.slice(claimId.value.indexOf(':') + 1));

function summarize(name, args) {
  if (!args || typeof args !== 'object') return '';
  if (name === 'submit-claims') {
    const claims = Array.isArray(args.claims) ? args.claims : [];
    return `${claims.length} ${claims.length === 1 ? 'claim' : 'claims'}: ${claims.map((claim) => claim?.id).filter(Boolean).join(', ')}`;
  }
  if (name === 'read-file') {
    const range = args.startLine || args.endLine ? ` lines ${args.startLine ?? 1}–${args.endLine ?? 'end'}` : '';
    return `${args.path ?? ''}${range}`;
  }
  if (name === 'search-code') return `"${args.query ?? ''}"${args.path ? ` in ${args.path}` : ''}`;
  return args.path ? String(args.path) : '(top level)';
}

function resultText(step) {
  if (step.error) {
    return typeof step.error === 'string' ? step.error : JSON.stringify(step.error, null, 2);
  }
  const result = step.result;
  // Code reads better as text than as an escaped JSON string.
  let text = result && typeof result.content === 'string'
    ? `${result.path}  (lines ${result.startLine}–${result.endLine} of ${result.totalLines})\n\n${result.content}`
    : JSON.stringify(result, null, 2) ?? '';
  if (text.length > MAX_RESULT_CHARS) {
    text = `${text.slice(0, MAX_RESULT_CHARS)}\n… (${text.length - MAX_RESULT_CHARS} more characters not shown)`;
  }
  return text;
}

function ownSubmission(step, id) {
  const claims = step.args?.claims ?? [];
  const claim = claims.find((candidate) => candidate?.id === id);
  const others = claims.length - 1;
  const args = `${JSON.stringify(claim, null, 2)}${others > 0 ? `\n\n(sent together with ${others} other ${others === 1 ? 'claim' : 'claims'})` : ''}`;
  const rejection = (step.result?.rejected ?? []).find((entry) => entry?.id === id);
  let result = 'No answer was recorded for this claim.';
  if ((step.result?.accepted ?? []).includes(id)) {
    result = 'Accepted: the files exist, the lines are in range, and each quote appears in the lines it cites.';
  } else if (rejection) {
    result = `Rejected:\n${(rejection.problems ?? []).map((problem) => `- ${problem}`).join('\n')}`;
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
    return `Claim ${claimId.value} was not found in this run.`;
  }
  const where = submittedAt.value.map((iteration) => `step ${iteration}`).join(', ');
  return `Claim ${claimId.value} was submitted in ${where}. The steps that read the files it cites are marked.`;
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
  error.value = '';
  if (typeof runId !== 'string' || runId === '') {
    error.value = 'No run was given.';
    return;
  }
  loading.value = true;
  const analysis = route.query.analysis;
  let res = null;
  if (typeof analysis === 'string' && analysis !== '') {
    res = await $curl({
      method: 'get',
      url: `/api/proj/analysis/${encodeURIComponent(analysis)}/run/${encodeURIComponent(runId)}`,
    });
  }
  if (!res?.success || !res.data) {
    res = await $curl({ method: 'get', url: `/api/ai/trace/${encodeURIComponent(runId)}` });
  }
  loading.value = false;
  if (!res?.success || !res.data) {
    error.value = 'The record of this run was not found. Traces are kept in the data directory of the server that ran the analysis.';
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
  padding: 10px 14px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  font-size: 13px;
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
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 10px 14px;
}

.round.hit {
  border-color: #b45309;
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
  background: rgba(180, 120, 0, 0.12);
}

.call.related {
  background: rgba(180, 120, 0, 0.05);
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
  color: #8a5b00;
  background: rgba(180, 120, 0, 0.2);
  font-weight: 600;
}

.error-badge {
  color: #b91c1c;
  background: rgba(185, 28, 28, 0.1);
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
  background: #0f1115;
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
