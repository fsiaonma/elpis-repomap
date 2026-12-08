import { defineStore } from 'pinia';
import { fetchUsers, type User } from '@/api';
import { legacyDelay } from '../utils/legacy';

export const useUserStore = defineStore('user', {
  state: () => ({ users: [] as User[] }),
  actions: {
    async load() {
      await legacyDelay(10);
      this.users = await fetchUsers();
    },
  },
});
