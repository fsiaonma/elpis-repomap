import { formatName } from '~/format';

export const routes = [
  { path: '/', component: () => import('../views/Home.vue') },
  { path: '/about', component: () => import('../views/About.vue') },
];

export const router = {
  install() {
    return formatName('router');
  },
};
