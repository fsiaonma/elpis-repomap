<template>
  <div class="lang-switch" role="group" aria-label="Language / 语言">
    <button
      v-for="option in LANGUAGES"
      :key="option.value"
      type="button"
      class="option"
      :class="{ active: lang === option.value }"
      :aria-pressed="lang === option.value"
      :data-lang="option.value"
      :title="option.label"
      @click="setLang(option.value)"
    >{{ option.value === 'zh' ? '中文' : 'EN' }}</button>
  </div>
</template>

<script setup>
import { LANGUAGES, lang, setLang } from './i18n.js';

/** Picks the language of the interface and report. The choice is kept in the browser. */
</script>

<style lang="less" scoped>
.lang-switch {
  display: inline-flex;
  flex: none;
  height: 30px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  overflow: hidden;
}

.option {
  padding: 0 11px;
  border: 0;
  background: transparent;
  color: var(--el-text-color-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.15s, background-color 0.15s;
}

.option + .option {
  border-left: 1px solid var(--el-border-color);
}

.option:hover {
  color: var(--el-text-color-primary);
  background: rgba(160, 186, 232, 0.08);
}

.option.active {
  color: var(--rm-page, #070b14);
  background: var(--el-text-color-primary, #e8eefc);
  font-weight: 600;
}

.option:focus-visible {
  outline: 2px solid var(--rm-accent, var(--el-color-primary));
  outline-offset: -2px;
}
</style>
