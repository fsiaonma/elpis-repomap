// Styles for the dashboard shell; see the file for what and why.
import './theme.css';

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
