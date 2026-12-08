import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { router } from '@/router';
import type { User } from '@/api';
import './styles/main.css';

const initialUsers: User[] = [];

createApp(App, { initialUsers }).use(createPinia()).use(router).mount('#app');
