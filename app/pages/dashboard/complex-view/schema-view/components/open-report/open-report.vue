<template>
  <span class="open-report"></span>
</template>

<script setup>
import { useRoute, useRouter } from 'vue-router';

const router = useRouter();
const route = useRoute();
const name = 'openReport';

function show(rowData) {
  if (!rowData?.id) {
    return;
  }
  router.push({
    path: '/view/dashboard/report',
    query: {
      proj_key: route.query.proj_key,
      id: rowData.id,
    },
  });
}

defineExpose({ name, show });
</script>
