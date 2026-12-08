<template>
  <div class="architecture">
    <el-alert
      v-if="section.status === 'failed'"
      type="warning"
      :title="section.reason || 'The model run did not produce an architecture.'"
      show-icon
      :closable="false"
    />
    <p v-else-if="section.status !== 'ready'" class="unavailable">
      {{ section.reason || section.status }}
    </p>

    <template v-if="data">
      <p v-if="section.status === 'ready'" class="summary">
        <strong>{{ data.components }}</strong> components ·
        <strong>{{ data.relations }}</strong> relations.
        A model concluded these from the code; a program checked every citation
        ({{ data.submissions.accepted }} accepted<template v-if="data.submissions.corrected">,
        {{ data.submissions.corrected }} of them after a correction</template>).
      </p>

      <el-alert
        v-if="section.status === 'ready' && endNote"
        type="info"
        :title="endNote"
        show-icon
        :closable="false"
        class="note"
      />

      <arch-graph
        v-if="section.status === 'ready' && graph"
        ref="graphRef"
        :graph="graph"
        @select="$emit('select', $event)"
      />

      <p class="run-line">
        <span v-if="data.run.model">Read by <code>{{ data.run.model }}</code></span>
        <span>· {{ data.run.modelCalls }} model calls</span>
        <span>· {{ data.run.skillCalls }} skill calls</span>
        <span v-if="data.run.usage">· {{ formatNumber(data.run.usage.totalTokens) }} tokens
          ({{ formatNumber(data.run.usage.inputTokens) }} in, {{ formatNumber(data.run.usage.outputTokens) }} out)</span>
        <span>· {{ formatDuration(data.run.durationMs) }}</span>
        <router-link v-if="data.run.runId" class="trace-link" :to="traceLink(data.run.runId)">
          Replay the run
        </router-link>
      </p>
      <p v-if="data.run.endpoint" class="privacy">
        The code the model read was sent to <code>{{ data.run.endpoint }}</code>, the model service set in
        your configuration.
      </p>

      <div v-if="rejected.length > 0" class="rejected">
        <el-button text type="warning" class="rejected-toggle" @click="showRejected = !showRejected">
          {{ rejected.length }} submitted {{ rejected.length === 1 ? 'claim was' : 'claims were' }} rejected
          and {{ rejected.length === 1 ? 'is' : 'are' }} not shown as fact
          <span class="caret">{{ showRejected ? '▲' : '▼' }}</span>
        </el-button>
        <ul v-if="showRejected" class="rejected-list">
          <li v-for="(item, index) in rejected" :key="index">
            <div class="rejected-head">
              <code v-if="item.id">{{ item.id }}</code>
              <span class="rejected-tag">rejected</span>
            </div>
            <p v-if="item.text" class="rejected-text">{{ item.text }}</p>
            <ul class="reasons">
              <li v-for="(reason, reasonIndex) in item.reasons" :key="reasonIndex">{{ reason.message }}</li>
            </ul>
          </li>
        </ul>
      </div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import ArchGraph from './arch-graph.vue';

const props = defineProps({
  report: { type: Object, required: true },
});

defineEmits(['select']);

const route = useRoute();
const showRejected = ref(false);
const graphRef = ref(null);

const section = computed(() => props.report.sections.architecture);
const data = computed(() => section.value.data ?? null);
const graph = computed(() => {
  const id = section.value.graphIds?.[0];
  return id ? props.report.graphs?.find((candidate) => candidate.id === id) ?? null : null;
});
const rejected = computed(() =>
  (props.report.rejected ?? []).filter((item) => item.section === 'architecture'),
);

const endNote = computed(() => {
  const ended = data.value?.run?.ended;
  if (ended === 'timeout') return 'The model run was stopped at the time limit. What it had submitted by then is shown.';
  if (ended === 'max-iterations') return 'The model used up its steps. What it had submitted by then is shown.';
  if (ended === 'error') return `The model run failed part-way${data.value.run.error ? ` (${data.value.run.error})` : ''}. What it had submitted by then is shown.`;
  return '';
});

function formatNumber(value) {
  return Number(value ?? 0).toLocaleString('en-US');
}

function formatDuration(ms) {
  const seconds = Math.round((ms ?? 0) / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

function traceLink(runId) {
  return {
    path: '/view/dashboard/trace',
    query: { proj_key: route.query.proj_key, runId, analysis: props.report.id },
  };
}

defineExpose({ graph: graphRef });
</script>

<style lang="less" scoped>
.summary,
.run-line,
.privacy,
.unavailable {
  margin: 0 0 10px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
}

.summary strong {
  color: var(--el-text-color-primary);
}

.note {
  margin-bottom: 10px;
}

.run-line {
  margin-top: 10px;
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

.rejected {
  margin-top: 4px;
}

.rejected-toggle {
  padding-left: 0;
}

.caret {
  margin-left: 6px;
  font-size: 10px;
}

.rejected-list {
  list-style: none;
  margin: 6px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rejected-list > li {
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
}

.rejected-head {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 12px;
}

.rejected-tag {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  color: #b91c1c;
  background: rgba(185, 28, 28, 0.1);
}

.rejected-text {
  margin: 6px 0;
  color: var(--el-text-color-secondary);
  text-decoration: line-through;
  font-size: 13px;
}

.reasons {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
</style>
