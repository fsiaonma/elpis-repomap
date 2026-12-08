<template>
  <ul>
    <li v-for="user in users" :key="user.id">{{ label(user) }}</li>
  </ul>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import {
  type User,
  describeUser,
} from '../api/index.js';

export default defineComponent({
  props: { users: { type: Array as () => User[], required: true } },
  methods: {
    label(user: User): string {
      return describeUser(user);
    },
  },
});
</script>
