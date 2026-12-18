<template>
  <el-config-provider :locale="elLocale">
    <el-container class="header-container">
      <el-header class="header">
        <el-row type="flex" align="middle" class="header-row">
          <router-link :to="homeRoute" class="title-panel" :aria-label="t('nav.home')">
            <brand-mark :name="projName || 'elpis-repomap'" :size="26" />
          </router-link>
          <nav class="crumbs" :aria-label="t('nav.breadcrumb')">
            <ol>
              <li v-for="(crumb, index) in crumbs" :key="crumb.key">
                <span v-if="index > 0" class="sep" aria-hidden="true">/</span>
                <router-link v-if="crumb.to" :to="crumb.to">{{ crumb.label }}</router-link>
                <span v-else class="here" aria-current="page" :title="crumb.label">{{ crumb.label }}</span>
              </li>
            </ol>
          </nav>
          <span class="spacer" />
          <lang-switch />
        </el-row>
      </el-header>
      <el-main class="main-container">
        <router-view />
      </el-main>
    </el-container>
  </el-config-provider>
</template>

<script setup>
// Dashboard shell for elpis-repomap (replaces elpis's default header-view).
// This is a single-project, single-list app: the project name returns to the
// analyses list, the crumbs beside it are the page path (list, report, replay),
// and the top-right switcher follows elpis-context's EN / 中文 toggle.
// `menuStore` is still populated because elpis's `schema-view` reads the table
// schema from the `analyses` entry in model/repomap/model.js.

import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import enLocale from 'element-plus/es/locale/lang/en';
import zhCnLocale from 'element-plus/es/locale/lang/zh-cn';
import $curl from '$elpisCommon/curl.js';
import { useMenuStore } from '$elpisStore/menu.js';
import { useProjectStore } from '$elpisStore/project.js';
import BrandMark from '../common/brand-mark.vue';
import { fetchAnalysis } from './report/data-source.js';
import LangSwitch from './report/lang-switch.vue';
import { lang, t, tOr } from './report/i18n.js';

const route = useRoute();
const menuStore = useMenuStore();
const projectStore = useProjectStore();

const projName = ref('');
let rawMenu = null;

const elLocale = computed(() => (lang.value === 'zh' ? zhCnLocale : enLocale));

const homeRoute = computed(() => ({
  path: '/view/dashboard/schema',
  query: {
    proj_key: route.query.proj_key || 'workspace',
    key: 'analyses',
  },
}));

// The analysis behind the open report or replay, so the crumb can name the repository.
const analysisId = computed(() => {
  if (route.path.endsWith('/report') && typeof route.query.id === 'string') return route.query.id;
  if (route.path.endsWith('/trace') && typeof route.query.analysis === 'string') return route.query.analysis;
  return '';
});

const repoName = ref('');
let repoRequest = 0;

watch(analysisId, async (id) => {
  const request = ++repoRequest;
  repoName.value = '';
  if (!id) return;
  const res = await fetchAnalysis(id);
  if (request !== repoRequest) return;
  repoName.value = res?.success ? (res.data?.meta?.repoName || '') : '';
}, { immediate: true });

const reportRoute = computed(() => (
  analysisId.value
    ? {
        path: '/view/dashboard/report',
        query: {
          proj_key: route.query.proj_key || 'workspace',
          id: analysisId.value,
        },
      }
    : null
));

// Ancestors are links. The page being read is text, so it is not a link to itself.
const crumbs = computed(() => {
  const onReport = route.path.endsWith('/report');
  const onTrace = route.path.endsWith('/trace');
  const items = [{
    key: 'list',
    label: t('list.title'),
    to: onReport || onTrace ? homeRoute.value : null,
  }];
  if (onReport || onTrace) {
    items.push({
      key: 'report',
      label: repoName.value || t('crumb.report'),
      to: onTrace ? reportRoute.value : null,
    });
  }
  if (onTrace) {
    items.push({ key: 'trace', label: t('trace.title'), to: null });
  }
  return items;
});

const BUTTON_KEYS = {
  newAnalysis: 'list.new',
  openReport: 'list.open',
};

function localizeButtons(buttons) {
  if (!Array.isArray(buttons)) return buttons;
  return buttons.map((button) => {
    const key = BUTTON_KEYS[button.eventOption?.comName];
    return key ? { ...button, label: t(key) } : button;
  });
}

function localizeMenu(menu) {
  if (!Array.isArray(menu)) return menu;
  return menu.map((item) => {
    if (item.key !== 'analyses' || !item.schemaConfig) return item;
    const properties = item.schemaConfig.schema?.properties ?? {};
    const localizedProperties = {};
    for (const [field, def] of Object.entries(properties)) {
      localizedProperties[field] = {
        ...def,
        label: tOr(`list.col.${field}`, def.label),
      };
    }
    const tableConfig = item.schemaConfig.tableConfig
      ? {
          ...item.schemaConfig.tableConfig,
          headerButtons: localizeButtons(item.schemaConfig.tableConfig.headerButtons),
          rowButtons: localizeButtons(item.schemaConfig.tableConfig.rowButtons),
        }
      : item.schemaConfig.tableConfig;
    return {
      ...item,
      name: t('list.title'),
      schemaConfig: {
        ...item.schemaConfig,
        schema: {
          ...item.schemaConfig.schema,
          properties: localizedProperties,
        },
        tableConfig,
      },
    };
  });
}

async function getProjectList() {
  const res = await $curl({
    method: 'get',
    url: '/api/project/list',
    query: { proj_key: route.query.proj_key },
  });
  if (res?.success && res.data) {
    projectStore.setProjectList(res.data);
  }
}

async function getProjectConfig() {
  const res = await $curl({
    method: 'get',
    url: '/api/project',
    query: { proj_key: route.query.proj_key },
  });
  if (!res?.success || !res.data) return;
  projName.value = res.data.name;
  rawMenu = res.data.menu;
  menuStore.setMenuList(localizeMenu(rawMenu));
}

watch(lang, () => {
  if (rawMenu) {
    menuStore.setMenuList(localizeMenu(rawMenu));
  }
});

onMounted(() => {
  getProjectList();
  getProjectConfig();
});
</script>

<style lang="less" scoped>
.header-container {
  height: 100%;
  min-width: 0;
  overflow: hidden;

  .header {
    max-height: 120px;
    border-bottom: 1px solid var(--el-border-color-lighter);

    .header-row {
      height: 60px;
      padding: 0 24px;
      flex-wrap: nowrap;
      gap: 16px;
    }

    .title-panel {
      flex-shrink: 0;
    }

    .crumbs {
      min-width: 0;
      font-size: 13px;

      ol {
        display: flex;
        align-items: center;
        min-width: 0;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      li {
        display: inline-flex;
        align-items: center;
        min-width: 0;
        color: var(--el-text-color-secondary);
      }

      .sep {
        margin: 0 8px;
        color: var(--el-text-color-placeholder);
      }

      a,
      .here {
        padding: 2px 4px;
        border-radius: 6px;
        white-space: nowrap;
      }

      a {
        color: var(--el-text-color-regular);
        text-decoration: none;
        transition: color 0.18s, background-color 0.18s;

        &:hover {
          color: var(--el-text-color-primary);
          background: var(--el-fill-color);
        }

        &:focus-visible {
          outline: 2px solid var(--el-color-primary);
          outline-offset: 1px;
        }
      }

      .here {
        overflow: hidden;
        color: var(--el-text-color-primary);
        font-weight: 560;
        text-overflow: ellipsis;
      }
    }

    .spacer {
      flex: 1;
    }
  }
}

:deep(.el-header) {
  padding: 0;
}

:deep(.el-main) {
  padding: 0;
}
</style>
