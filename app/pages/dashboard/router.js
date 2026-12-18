// The first file of this project that the dashboard loads, after elpis's own styles: the theme goes in here.
import '../common/theme.css';

export default ({ routes }) => {
  routes.push({
    path: '/view/dashboard/report',
    component: () => import('./report/report.vue'),
  });
  routes.push({
    path: '/view/dashboard/trace',
    component: () => import('./trace/trace.vue'),
  });
};
