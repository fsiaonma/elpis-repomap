<template>
  <div class="flows">
    <el-alert
      v-if="section.status === 'failed'"
      type="warning"
      :title="section.reason || 'The model run did not produce a flow.'"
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
      <template v-if="section.status === 'ready'">
        <p class="summary">
          <strong>{{ flows.length }}</strong> {{ flows.length === 1 ? 'flow' : 'flows' }}, each followed through the
          code from its entry point. A model read the code and wrote the steps; a program checked every citation
          ({{ data.submissions.accepted }} accepted<template v-if="data.submissions.corrected">,
          {{ data.submissions.corrected }} of them after a correction</template>).
          Nothing here was run: a flow says what the code would do, step by step.
        </p>

        <el-alert v-if="endNote" type="info" :title="endNote" show-icon :closable="false" class="note" />
        <el-alert
          v-if="data.incomplete > 0"
          type="info"
          :title="`${data.incomplete} more ${data.incomplete === 1 ? 'flow was' : 'flows were'} submitted but ${data.incomplete === 1 ? 'is' : 'are'} not shown: the first step, or all but one step, did not pass the check.`"
          show-icon
          :closable="false"
          class="note"
        />

        <article v-for="flow in flows" :key="flow.id" class="flow" :data-flow="flow.id">
          <header class="flow-head">
            <h3>{{ flow.title }}</h3>
            <span class="count">{{ flow.steps }} steps</span>
            <el-button size="small" text type="primary" class="entry" @click="selectFlow(flow)">
              Where it starts
            </el-button>
          </header>
          <p v-if="flow.text" class="flow-text">{{ flow.text }}</p>
          <el-alert
            v-if="flow.gaps > 0"
            type="info"
            :title="`${flow.gaps === 1 ? 'A step' : `${flow.gaps} steps`} in between did not pass the check and ${flow.gaps === 1 ? 'is' : 'are'} left out. No arrow is drawn across the gap.`"
            show-icon
            :closable="false"
            class="note"
          />
          <arch-graph
            v-if="flow.graph"
            :ref="(el) => setGraphRef(flow.id, el)"
            :graph="flow.graph"
            :flow-id="flow.graphId"
            :height="heightOf(flow)"
            :node-width="300"
            @select="$emit('select', $event)"
          />
        </article>
      </template>

      <agent-run-footer :report="report" section-key="flows" :run="data.run" />
    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import AgentRunFooter from './agent-run-footer.vue';
import ArchGraph from './arch-graph.vue';

/**
 * The core flows: one diagram per flow, a box per step, in order. Every
 * box and arrow is an `inferred` claim and opens the code behind it.
 */
const props = defineProps({
  report: { type: Object, required: true },
});

const emit = defineEmits(['select']);

const section = computed(() => props.report.sections.flows);
const data = computed(() => section.value.data ?? null);

const flows = computed(() => {
  const claims = new Map((props.report.claims ?? []).map((claim) => [claim.id, claim]));
  return (data.value?.flows ?? []).map((flow) => ({
    ...flow,
    text: claims.get(flow.claimId)?.text ?? '',
    graph: props.report.graphs?.find((candidate) => candidate.id === flow.graphId) ?? null,
  }));
});

const endNote = computed(() => {
  const ended = data.value?.run?.ended;
  if (ended === 'timeout') return 'The model run was stopped at the time limit. What it had submitted by then is shown.';
  if (ended === 'max-iterations') return 'The model used up its steps. What it had submitted by then is shown.';
  if (ended === 'error') return `The model run failed part-way${data.value.run.error ? ` (${data.value.run.error})` : ''}. What it had submitted by then is shown.`;
  return '';
});

/** Tall enough for the steps to be read without zooming, up to a limit. */
function heightOf(flow) {
  return Math.min(720, 120 + flow.steps * 96);
}

function selectFlow(flow) {
  emit('select', { kind: 'node', claimId: flow.claimId, title: flow.title });
}

// Used by verification scripts to select a step or an arrow without a mouse.
const graphRefs = {};
function setGraphRef(id, el) {
  if (el) graphRefs[id] = el;
  else delete graphRefs[id];
}
defineExpose({ graphs: graphRefs, selectFlow, flows });
</script>

<style lang="less" scoped>
.summary,
.unavailable,
.flow-text {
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

.flow {
  margin-top: 18px;
}

.flow-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 4px;
}

.flow-head h3 {
  margin: 0;
  font-size: 15px;
}

.count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.entry {
  margin-left: auto;
}

.flow-text {
  color: var(--el-text-color-regular);
}
</style>
