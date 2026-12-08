<template>
  <div class="progress" :data-status="status">
    <div class="head">
      <span class="title">{{ title }}</span>
      <el-button
        v-if="status === 'running'"
        size="small"
        type="danger"
        plain
        class="stop"
        :loading="stopping"
        @click="$emit('stop')"
      >{{ stopping ? 'Stopping…' : 'Stop' }}</el-button>
    </div>

    <ol class="stages">
      <li v-for="stage in rows" :key="stage.key" class="stage" :data-stage="stage.key" :data-state="stage.state">
        <span class="mark" aria-hidden="true">{{ mark(stage.state) }}</span>
        <span class="label">{{ stage.label }}</span>
        <span class="state">{{ stateLabel(stage.state) }}</span>
        <span class="time" v-if="stage.duration">{{ stage.duration }}</span>
        <p v-if="stage.state === 'running' && activityFor(stage.key)" class="activity">
          {{ activityFor(stage.key).modelCalls }} model {{ activityFor(stage.key).modelCalls === 1 ? 'call' : 'calls' }} ·
          {{ activityFor(stage.key).skillCalls }} {{ activityFor(stage.key).skillCalls === 1 ? 'read' : 'reads' }}
          <template v-if="activityFor(stage.key).action">
            · now: <code>{{ activityFor(stage.key).action }}</code>
          </template>
        </p>
        <p v-else-if="stage.detail && stage.state !== 'done'" class="detail">{{ stage.detail }}</p>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

/**
 * The stages of an analysis and how far each one got. Shown while the
 * analysis runs, and afterwards when it did not finish.
 */
const props = defineProps({
  /** `running`, `failed` or `cancelled`. */
  status: { type: String, required: true },
  /** `{ key, state, startedAt, endedAt, detail }` for every stage, in order. */
  stages: { type: Array, default: () => [] },
  /** What the model run of the running stage has done so far. */
  activity: { type: Object, default: null },
  stopping: { type: Boolean, default: false },
});

defineEmits(['stop']);

const LABELS = {
  fetch: 'Fetch the repository',
  static: 'Read the code: stack, structure, dependencies, setup guide',
  architecture: 'Architecture, written by a model',
  flows: 'Core flows, written by a model',
  assemble: 'Write the report',
};

// Ticks once a second so that the running stage shows how long it has taken.
const now = ref(Date.now());
let ticker = null;
onMounted(() => {
  ticker = setInterval(() => {
    now.value = Date.now();
  }, 1000);
});
onBeforeUnmount(() => clearInterval(ticker));

function formatDuration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

const rows = computed(() =>
  props.stages.map((stage) => {
    let duration = '';
    if (stage.startedAt) {
      const end = stage.endedAt ? Date.parse(stage.endedAt) : stage.state === 'running' ? now.value : NaN;
      if (!Number.isNaN(end)) {
        duration = formatDuration(end - Date.parse(stage.startedAt));
      }
    }
    return { ...stage, label: LABELS[stage.key] ?? stage.key, duration };
  }),
);

const title = computed(() => {
  if (props.status === 'running') {
    const done = props.stages.filter((stage) => !['pending', 'running'].includes(stage.state)).length;
    return `Analysing: stage ${Math.min(done + 1, props.stages.length)} of ${props.stages.length}`;
  }
  if (props.status === 'cancelled') return 'Stopped. The parts that were ready are shown below.';
  return 'The analysis did not finish.';
});

function activityFor(key) {
  return props.activity?.stage === key ? props.activity : null;
}

function mark(state) {
  if (state === 'done') return '✓';
  if (state === 'running') return '●';
  if (state === 'failed') return '✕';
  if (state === 'skipped') return '–';
  if (state === 'stopped') return '■';
  return '○';
}

function stateLabel(state) {
  if (state === 'done') return 'Done';
  if (state === 'running') return 'Running';
  if (state === 'failed') return 'Failed';
  if (state === 'skipped') return 'Skipped';
  if (state === 'stopped') return 'Stopped';
  return 'Waiting';
}
</script>

<style lang="less" scoped>
.progress {
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  padding: 14px 16px;
  margin-bottom: 16px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.title {
  font-weight: 600;
  font-size: 14px;
}

.stages {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.stage {
  display: grid;
  grid-template-columns: 20px 1fr auto 80px;
  column-gap: 10px;
  align-items: baseline;
  font-size: 13px;
}

.mark {
  text-align: center;
  color: var(--el-text-color-placeholder);
}

.state,
.time {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.time {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.stage[data-state='pending'] .label {
  color: var(--el-text-color-secondary);
}

.stage[data-state='done'] .mark {
  color: #16a34a;
}

.stage[data-state='running'] .mark {
  color: var(--el-color-primary);
  animation: pulse 1.2s ease-in-out infinite;
}

.stage[data-state='running'] .label {
  font-weight: 600;
}

.stage[data-state='failed'] .mark,
.stage[data-state='failed'] .state {
  color: #dc2626;
}

.activity,
.detail {
  grid-column: 2 / -1;
  margin: 2px 0 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
  overflow-wrap: anywhere;
}

@keyframes pulse {
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .stage[data-state='running'] .mark {
    animation: none;
  }
}
</style>
