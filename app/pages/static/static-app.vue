<template>
  <el-config-provider :locale="elLocale">
    <div class="static-app">
      <header class="static-bar">
        <a class="brand" href="https://github.com/fsiaonma/elpis-repomap" target="_blank" rel="noopener noreferrer">
          <brand-mark :size="20" />
        </a>
        <span class="note">
          {{ t('static.note') }}
        </span>
        <a v-if="indexUrl" class="more" :href="indexUrl">{{ t('static.all') }}</a>
        <lang-switch />
      </header>
      <router-view />
    </div>
  </el-config-provider>
</template>

<script setup>
import { computed } from 'vue';
import enLocale from 'element-plus/es/locale/lang/en';
import zhCnLocale from 'element-plus/es/locale/lang/zh-cn';
import BrandMark from '../common/brand-mark.vue';
import { staticInfo } from '../dashboard/report/data-source.js';
import { lang, t } from '../dashboard/report/i18n.js';
import LangSwitch from '../dashboard/report/lang-switch.vue';

const indexUrl = staticInfo?.indexUrl || '';
const elLocale = computed(() => (lang.value === 'zh' ? zhCnLocale : enLocale));
</script>

<style lang="less" scoped>
.static-app {
  min-height: 100vh;
  color: var(--el-text-color-primary);
}

.static-bar {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 48px;
  padding: 0 24px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: rgba(7, 11, 20, 0.78);
  font-size: 13px;
}

.brand {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  text-decoration: none;
  transition: opacity 0.15s var(--rm-ease);
}

.brand:hover {
  opacity: 0.85;
}

.brand :deep(.mark) {
  border-radius: 5px;
}

.brand :deep(.text) {
  font-size: 13.5px;
}

.note {
  flex: 1;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more {
  color: var(--el-color-primary);
  text-decoration: none;
  white-space: nowrap;
}
</style>
