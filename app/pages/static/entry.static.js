// Entry of an exported report (scripts/export.js): the report page and the
// replay page, without the dashboard around them and without a server.
//
// The address of a page is kept after the `#`, so the export works from any
// directory of any static host.

import { createApp } from 'vue';
import ElementPlus from 'element-plus';
import 'element-plus/theme-chalk/index.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import '$elpisPages/asserts/custom.css';
import '../common/theme.css';
import { createRouter, createWebHashHistory } from 'vue-router';
import { applyFavicon } from '../common/brand.js';
import StaticApp from './static-app.vue';

applyFavicon();

const REPORT = '/view/dashboard/report';
const exported = window.__REPOMAP_STATIC__ || {};

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: REPORT, component: () => import('../dashboard/report/report.vue') },
    { path: '/view/dashboard/trace', component: () => import('../dashboard/trace/trace.vue') },
    { path: '/:rest(.*)*', redirect: { path: REPORT, query: { id: exported.id } } },
  ],
});

// The page shows one report. Whatever the address says, that is the one.
router.beforeEach((to) => {
  if (to.path === REPORT && to.query.id !== exported.id) {
    return { path: REPORT, query: { id: exported.id } };
  }
  return true;
});

const app = createApp(StaticApp);
app.use(ElementPlus);
app.use(router);
router.isReady().then(() => app.mount('#root'));
