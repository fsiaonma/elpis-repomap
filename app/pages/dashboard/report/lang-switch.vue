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
      @click="setLang(option.value)"
    >{{ option.label }}</button>
  </div>
</template>

<script setup>
import { LANGUAGES, lang, setLang } from './i18n.js';

/** Picks the language the report is read in. The choice is kept in the browser. */
</script>

<style lang="less" scoped>
.lang-switch {
  display: inline-flex;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
  flex-shrink: 0;
}

.option {
  padding: 3px 10px;
  border: 0;
  background: transparent;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}

.option + .option {
  border-left: 1px solid var(--el-border-color);
}

.option.active {
  background: var(--el-color-primary);
  color: #fff;
}

.option:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}
</style>
