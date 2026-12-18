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
      >{{ t(stopping ? 'progress.stopping' : 'progress.stop') }}</el-button>
    </div>

    <ol class="stages">
      <li v-for="stage in rows" :key="stage.key" class="stage" :data-stage="stage.key" :data-state="stage.state">
        <span class="mark" aria-hidden="true">{{ mark(stage.state) }}</span>
        <span class="label">{{ stage.label }}</span>
        <span class="state">{{ stateLabel(stage.state) }}</span>
        <span class="time" v-if="stage.duration">{{ stage.duration }}</span>
        <p v-if="stage.state === 'running' && activityFor(stage.key)" class="activity">
          {{ t('progress.activity', activityFor(stage.key)) }}
          <template v-if="activityFor(stage.key).action">
            {{ t('progress.now') }} <code>{{ activityFor(stage.key).action }}</code>
          </template>
        </p>
        <p v-else-if="detailOf(stage) && stage.state !== 'done'" class="detail">{{ detailOf(stage) }}</p>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { errorText, formatDuration, t } from './i18n.js';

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
  /** The report so far, with its texts in the language of the page. Null until the first parts exist. */
  report: { type: Object, default: null },
  /** Why the analysis failed, when it did: `{ code, message }`. */
  error: { type: Object, default: null },
});

defineEmits(['stop']);

/**
 * What a stage says about how it ended. The server writes it in the
 * language of the report; where the page knows the same thing in the
 * language it is shown in, it says it in that one.
 */
function detailOf(stage) {
  if (stage.key === 'architecture' || stage.key === 'flows') {
    return props.report?.sections?.[stage.key]?.reason || stage.detail || '';
  }
  if (stage.key === 'translate') {
    return stage.state === 'failed' ? t('progress.translate.partial') : '';
  }
  if (stage.state === 'failed' && props.error) {
    return errorText(props.error);
  }
  return stage.detail || '';
}

// Ticks once a second so that the running stage shows how long it has taken.
const now = ref(Date.now());
let ticker = null;
onMounted(() => {
  ticker = setInterval(() => {
    now.value = Date.now();
  }, 1000);
});
onBeforeUnmount(() => clearInterval(ticker));

const rows = computed(() =>
  props.stages.map((stage) => {
    let duration = '';
    if (stage.startedAt) {
      const end = stage.endedAt ? Date.parse(stage.endedAt) : stage.state === 'running' ? now.value : NaN;
      if (!Number.isNaN(end)) {
        duration = formatDuration(end - Date.parse(stage.startedAt));
      }
    }
    return { ...stage, label: t(`progress.stage.${stage.key}`), duration };
  }),
);

const title = computed(() => {
  if (props.status === 'running') {
    const done = props.stages.filter((stage) => !['pending', 'running'].includes(stage.state)).length;
    return t('progress.title', { current: Math.min(done + 1, props.stages.length), total: props.stages.length });
  }
  if (props.status === 'cancelled') return t('progress.cancelled');
  return t('progress.unfinished');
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
  return t(`progress.state.${['done', 'running', 'failed', 'skipped', 'stopped'].includes(state) ? state : 'pending'}`);
}
</script>

<style lang="less" scoped>
.progress {
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--rm-radius, 14px);
  background: var(--el-bg-color);
  padding: 16px 20px;
  margin-bottom: 16px;
}

.progress[data-status='running'] {
  border-color: color-mix(in srgb, var(--el-color-primary) 38%, transparent);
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
  color: var(--el-color-success);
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
  color: var(--el-color-danger);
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
