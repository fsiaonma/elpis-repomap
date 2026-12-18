<template>
  <div class="setup">
    <el-alert
      v-if="section.status === 'failed'"
      type="warning"
      :title="section.reason || t('setup.failed')"
      show-icon
      :closable="false"
    />
    <p v-else-if="section.status !== 'ready'" class="unavailable">
      {{ section.reason || t(`section.status.${section.status}`) }}
    </p>

    <template v-if="section.status === 'ready' && data">
      <p class="summary">
        {{ t('setup.summary') }}{{ zh ? '（' : ' (' }}{{ t(`setup.manager.${['python', 'go', 'java'].includes(data.ecosystem) ? data.ecosystem : 'node'}`) }}
        <code>{{ data.packageManager }}</code><template v-if="data.nodeRequirement">{{ zh ? '，' : ',' }}
        Node.js <code>{{ data.nodeRequirement }}</code></template><template v-if="data.pythonRequirement">{{ zh ? '，' : ',' }}
        Python <code>{{ data.pythonRequirement }}</code></template><template v-if="data.goRequirement">{{ zh ? '，' : ',' }}
        Go <code>{{ data.goRequirement }}</code></template><template v-if="data.javaRequirement">{{ zh ? '，' : ',' }}
        Java <code>{{ data.javaRequirement }}</code></template>{{ zh ? '）。' : ').' }}
        {{ t('setup.summaryEnd') }}
      </p>

      <ol class="steps">
        <li v-for="(step, index) in data.steps" :key="step.id" class="step" :data-step="step.id">
          <div class="step-head">
            <span class="number">{{ index + 1 }}</span>
            <span class="title">{{ step.title }}</span>
            <el-button size="small" text type="primary" class="why" @click="select(step)">{{ t('setup.why') }}</el-button>
          </div>
          <pre class="command"><code>{{ step.command }}</code></pre>

          <p v-if="step.note" class="note">{{ step.note }}</p>
        </li>
      </ol>

    </template>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { lang, t } from './i18n.js';

/**
 * The setup guide: the steps a repository declares, each with the command
 * to type and a way to see where it was read.
 */
const props = defineProps({
  report: { type: Object, required: true },
});

const emit = defineEmits(['select']);

const section = computed(() => props.report.sections.setup);
const data = computed(() => section.value.data ?? null);
const zh = computed(() => lang.value === 'zh');

function select(step) {
  emit('select', { kind: 'node', claimId: step.claimId, title: step.title });
}
</script>

<style lang="less" scoped>
.summary,
.unavailable {
  margin: 0 0 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
}

.steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.step {
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  padding: 12px 14px;
  background: var(--el-fill-color-extra-light);
}

.step-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.number {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--el-color-primary) 16%, transparent);
  color: var(--el-color-primary-dark-2);
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.title {
  font-weight: 600;
  font-size: 14px;
}

.why {
  margin-left: auto;
}

.command {
  margin: 8px 0 0;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--rm-page, var(--el-fill-color-light));
  color: #cfe0ff;
  font-size: 12.5px;
  line-height: 1.5;
  overflow: auto;
}

.note {
  margin: 8px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
</style>
