<template>
  <div class="stack-section">
    <div class="languages" v-if="data?.languages?.length">
      <div v-for="lang in data.languages" :key="lang.name" class="lang">
        <div class="lang-top">
          <strong>{{ lang.name }}</strong>
          <span>{{ percent(lang.share) }}</span>
        </div>
        <div class="bar">
          <div class="fill" :style="{ width: `${Math.round(lang.share * 100)}%` }"></div>
        </div>
        <div class="lang-meta">{{ t('stack.languageMeta', { files: lang.files, lines: lang.lines }) }}</div>
      </div>
    </div>

    <el-table :data="items" size="small" class="items" :empty-text="t('stack.empty')">
      <el-table-column prop="name" :label="t('stack.column.name')" min-width="140" />
      <el-table-column :label="t('stack.column.category')" width="140">
        <template #default="{ row }">{{ tOr(`stack.category.${row.category}`, row.category) }}</template>
      </el-table-column>
      <el-table-column prop="version" :label="t('stack.column.version')" width="120" />
      <el-table-column :label="t('stack.column.scope')" width="110">
        <template #default="{ row }">{{ tOr(`stack.scope.${row.scope}`, row.scope) }}</template>
      </el-table-column>
      <el-table-column :label="t('stack.column.evidence')" min-width="220">
        <template #default="{ row }">
          <span class="claim">{{ claims.get(row.claimId)?.text || row.claimId }}</span>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { t, tOr } from './i18n.js';

const props = defineProps({
  data: { type: Object, required: true },
  claims: { type: Map, required: true },
});

const items = computed(() => props.data?.items ?? []);

function percent(share) {
  if (!share) return '—';
  return `${Math.round(share * 1000) / 10}%`;
}
</script>

<style lang="less" scoped>
.stack-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.languages {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 10px;
}

.lang {
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  padding: 11px 13px;
  background: var(--el-fill-color-extra-light);
}

.lang-top span {
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}

.lang-top {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}

.bar {
  height: 6px;
  margin: 8px 0 6px;
  border-radius: 999px;
  background: var(--el-fill-color);
  overflow: hidden;
}

.fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--rm-accent, #68a5fc), var(--rm-violet, #8b7bff));
}

.lang-meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.claim {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
