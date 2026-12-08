<template>
  <main>
    <UserList :users="store.users" />
  </main>
</template>

<script setup lang="ts">
import { onMounted } from 'vue';
import UserList from '@/components/UserList.vue';
import { useUserStore } from '@/stores/user';

const store = useUserStore();
onMounted(() => store.load());
</script>

<style>
main {
  padding: 16px;
}
</style>
