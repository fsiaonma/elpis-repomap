<template>
  <div class="flows">
    <el-alert
      v-if="section.status === 'failed'"
      type="warning"
      :title="section.reason || t('flows.failed')"
      show-icon
      :closable="false"
    />
    <p v-else-if="section.status === 'pending'" class="unavailable" data-pending>
      {{ t('section.pending') }}
    </p>
    <p v-else-if="section.status !== 'ready'" class="unavailable">
      {{ section.reason || t(`section.status.${section.status}`) }}
    </p>

    <template v-if="data">
      <template v-if="section.status === 'ready'">
        <p class="summary">
          <strong>{{ flows.length }}</strong> {{ t('flows.count', { count: flows.length }) }}{{ t('flows.summary') }}
          {{ t('model.checked', data.submissions) }}{{ lang === 'zh' ? '。' : '.' }}
          {{ t('flows.notRun') }}
        </p>

        <el-alert v-if="endNote" type="info" :title="endNote" show-icon :closable="false" class="note" />
        <el-alert
          v-if="data.incomplete > 0"
          type="info"
          :title="t('flows.incomplete', { count: data.incomplete })"
          show-icon
          :closable="false"
          class="note"
        />

        <article v-for="flow in flows" :key="flow.id" class="flow" :data-flow="flow.id">
          <header class="flow-head">
            <h3>{{ flow.title }}</h3>
            <span class="count">{{ t('flows.steps', { count: flow.steps }) }}</span>
            <el-button size="small" text type="primary" class="entry" @click="selectFlow(flow)">
              {{ t('flows.entry') }}
            </el-button>
          </header>
          <p v-if="flow.text" class="flow-text">{{ flow.text }}</p>
          <el-alert
            v-if="flow.gaps > 0"
            type="info"
            :title="t('flows.gaps', { count: flow.gaps })"
            show-icon
            :closable="false"
            class="note"
          />
          <arch-iso
            v-if="flow.graph"
            :ref="(el) => setGraphRef(flow.id, el)"
            mode="steps"
            :graph="flow.graph"
            :flow-id="flow.graphId"
            :height="heightOf(flow)"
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
import ArchIso from './arch-iso.vue';
import { lang, t } from './i18n.js';

/**
 * The core flows: one diagram per flow, a block per step, in order. Every
 * block and arrow is an `inferred` claim and opens the code behind it.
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
  return ['timeout', 'max-iterations', 'error'].includes(ended)
    ? t(`model.ended.${ended}`, { error: data.value.run.error })
    : '';
});

/** Tall enough for the names on the blocks to be read without zooming: more steps stand in more rows. */
function heightOf(flow) {
  if (flow.steps <= 3) return 440;
  return flow.steps <= 8 ? 540 : 620;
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
