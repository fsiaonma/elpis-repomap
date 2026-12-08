<template>
  <div class="architecture">
    <el-alert
      v-if="section.status === 'failed'"
      type="warning"
      :title="section.reason || 'The model run did not produce an architecture.'"
      show-icon
      :closable="false"
    />
    <p v-else-if="section.status === 'pending'" class="unavailable" data-pending>
      A model is writing this part. It appears here when it is ready.
    </p>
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

      <agent-run-footer :report="report" section-key="architecture" :run="data.run" />
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import AgentRunFooter from './agent-run-footer.vue';
import ArchGraph from './arch-graph.vue';

const props = defineProps({
  report: { type: Object, required: true },
});

defineEmits(['select']);

const graphRef = ref(null);

const section = computed(() => props.report.sections.architecture);
const data = computed(() => section.value.data ?? null);
const graph = computed(() => {
  const id = section.value.graphIds?.[0];
  return id ? props.report.graphs?.find((candidate) => candidate.id === id) ?? null : null;
});
const endNote = computed(() => {
  const ended = data.value?.run?.ended;
  if (ended === 'timeout') return 'The model run was stopped at the time limit. What it had submitted by then is shown.';
  if (ended === 'max-iterations') return 'The model used up its steps. What it had submitted by then is shown.';
  if (ended === 'error') return `The model run failed part-way${data.value.run.error ? ` (${data.value.run.error})` : ''}. What it had submitted by then is shown.`;
  return '';
});

defineExpose({ graph: graphRef });
</script>

<style lang="less" scoped>
.summary,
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
</style>
