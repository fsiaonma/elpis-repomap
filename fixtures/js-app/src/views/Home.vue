<script lang="ts">
import type { User } from '../api/types';

export interface HomeProps {
  users: User[];
}
</script>

<script setup lang="ts">
import { ElButton } from 'element-plus';
import logo from '@/assets/logo.png';
import { useUserStore } from '@/stores/user';

const store = useUserStore();
</script>

<template>
  <img :src="logo" alt="logo" />
  <ElButton @click="store.load()">Reload</ElButton>
</template>
