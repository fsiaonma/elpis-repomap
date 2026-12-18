<template>
  <header ref="rootRef" class="list-head">
    <h1>{{ t('list.title') }}</h1>
    <p>{{ t('list.subtitle') }}</p>
  </header>
</template>

<script setup>
// The heading of the list page. The list itself is drawn by elpis from the
// model (model/repomap/model.js), which shows every cell as plain text; this
// component adds what the model cannot say:
//   - the status cell carries its value as `data-status`, so that the theme
//     can colour it (app/pages/common/theme.css), and localized `data-display`;
//   - the source cell, created time, and actions column header carry localized
//     `data-display` so elpis's own text nodes remain untouched;
//   - a click anywhere on a row opens its report, as its "Open" button does.

import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { lang, t, tOr } from '../../../../report/i18n.js';

const name = 'listHead';
const rootRef = ref(null);

const timeFormats = {
  en: new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }),
  zh: new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }),
};

let view = null;
let observer = null;
let frame = 0;

function setDisplay(cell, value) {
  if (cell.dataset.display !== value) {
    cell.dataset.display = value;
  }
}

function decorate() {
  frame = 0;
  if (!view) return;
  const format = timeFormats[lang.value] ?? timeFormats.en;

  for (const cell of view.querySelectorAll('th.el-table-fixed-column--right .cell')) {
    setDisplay(cell, t('list.col.actions'));
  }

  for (const cell of view.querySelectorAll('td.col-status .cell')) {
    const status = cell.textContent.trim();
    if (cell.dataset.status !== status) {
      cell.dataset.status = status;
    }
    setDisplay(cell, tOr(`report.status.${status}`, status));
  }

  for (const cell of view.querySelectorAll('td.col-source .cell')) {
    const source = cell.textContent.trim();
    setDisplay(cell, tOr(`report.source.${source}`, source));
  }

  for (const cell of view.querySelectorAll('td.col-created .cell')) {
    const iso = cell.textContent.trim();
    const time = new Date(iso);
    if (Number.isNaN(time.getTime())) {
      delete cell.dataset.display;
      cell.removeAttribute('title');
      continue;
    }
    setDisplay(cell, format.format(time));
    if (cell.title !== iso) {
      cell.title = iso;
    }
  }
}

function schedule() {
  if (!frame) {
    frame = requestAnimationFrame(decorate);
  }
}

function onClick(event) {
  const row = event.target.closest?.('.el-table__row');
  if (!row || event.target.closest('button, a, input')) return;
  // Someone selecting a commit or a name to copy is not asking for the report.
  if (String(window.getSelection?.() ?? '') !== '') return;
  row.querySelector('td:last-child button')?.click();
}

watch(lang, schedule);

onMounted(() => {
  view = rootRef.value?.parentElement ?? null;
  if (!view) return;
  // Attributes are not watched, so what `decorate` sets does not call it again.
  observer = new MutationObserver(schedule);
  observer.observe(view, { childList: true, subtree: true, characterData: true });
  view.addEventListener('click', onClick);
  schedule();
});

onBeforeUnmount(() => {
  observer?.disconnect();
  view?.removeEventListener('click', onClick);
  if (frame) cancelAnimationFrame(frame);
});

// elpis looks components up by `name`, and calls `show` for a button that names one.
defineExpose({ name, show() {} });
</script>

<style lang="less" scoped>
.list-head {
  /* elpis renders the components of a page after its table: this one belongs above it. */
  order: -1;
  /* Room at the right for the "New analysis" button, which the theme places here. */
  padding-right: 180px;
  margin-bottom: 22px;
  min-height: 54px;
}

h1 {
  margin: 0 0 6px;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.25;
}

p {
  margin: 0;
  max-width: 720px;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
</style>
