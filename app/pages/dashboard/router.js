export default ({ routes }) => {
  routes.push({
    path: '/view/dashboard/report',
    component: () => import('./report/report.vue'),
  });
};
