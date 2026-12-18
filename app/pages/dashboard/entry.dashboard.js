// Overrides elpis's built-in dashboard entry so the header uses our BrandMark
// link (clicking returns to the analyses list) instead of the single-item menu.

import boot from '$elpisPages/boot.js';
import businessDashboardRouterConfig from '$businessDashboardRouterConfig';
import { applyFavicon } from '../common/brand.js';
import dashboard from './dashboard.vue';

applyFavicon();

const routes = [
  {
    path: '/view/dashboard/iframe',
    component: () => import('$elpisPages/dashboard/complex-view/iframe-view/iframe-view.vue'),
  },
  {
    path: '/view/dashboard/schema',
    component: () => import('$elpisPages/dashboard/complex-view/schema-view/schema-view.vue'),
  },
];

const siderRoutes = [
  {
    path: 'iframe',
    component: () => import('$elpisPages/dashboard/complex-view/iframe-view/iframe-view.vue'),
  },
  {
    path: 'schema',
    component: () => import('$elpisPages/dashboard/complex-view/schema-view/schema-view.vue'),
  },
];

routes.push({
  path: '/view/dashboard/sider',
  component: () => import('$elpisPages/dashboard/complex-view/sider-view/sider-view.vue'),
  children: siderRoutes,
});

if (typeof businessDashboardRouterConfig === 'function') {
  businessDashboardRouterConfig({ routes, siderRoutes });
}

routes.push({
  path: '/view/dashboard/sider/:chapters+',
  component: () => import('$elpisPages/dashboard/complex-view/sider-view/sider-view.vue'),
});

boot(dashboard, { routes });
