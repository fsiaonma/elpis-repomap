<template>
  <div class="run-footer">
    <p class="run-line">
      <span v-if="run.model">Read by <code>{{ run.model }}</code></span>
      <span>· {{ run.modelCalls }} model calls</span>
      <span>· {{ run.skillCalls }} skill calls</span>
      <span v-if="run.usage">· {{ formatNumber(run.usage.totalTokens) }} tokens
        ({{ formatNumber(run.usage.inputTokens) }} in, {{ formatNumber(run.usage.outputTokens) }} out)</span>
      <span>· {{ formatDuration(run.durationMs) }}</span>
      <router-link v-if="run.runId" class="trace-link" :to="traceLink(run.runId)">
        Replay the run
      </router-link>
    </p>
    <p v-if="run.endpoint" class="privacy">
      The code the model read was sent to <code>{{ run.endpoint }}</code>, the model service set in
      {{ isStatic ? 'the configuration of whoever produced this report' : 'your configuration' }}.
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
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { isStatic } from './data-source.js';

/**
 * Under every part a model wrote: which model, what it cost, where the code
 * was sent, a link to replay the run, and the claims that were rejected.
 */
const props = defineProps({
  report: { type: Object, required: true },
  /** The part of the report: rejected claims are listed under the part they were submitted for. */
  sectionKey: { type: String, required: true },
  run: { type: Object, required: true },
});

const route = useRoute();
const showRejected = ref(false);

const rejected = computed(() =>
  (props.report.rejected ?? []).filter((item) => item.section === props.sectionKey),
);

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
</script>

<style lang="less" scoped>
.run-line,
.privacy {
  margin: 0 0 10px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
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
