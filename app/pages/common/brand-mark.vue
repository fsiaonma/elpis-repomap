<template>
  <span class="brand-mark-inline">
    <svg :width="size" :height="size" viewBox="0 0 32 32" class="mark" aria-hidden="true">
      <defs>
        <linearGradient :id="gradId" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stop-color="#4d8ff5" />
          <stop offset="100%" stop-color="#8b7bff" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" :fill="`url(#${gradId})`" />
      <path
        d="M16 11v5M10.5 20.5V18a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2.5"
        fill="none"
        stroke="#fff"
        stroke-width="2.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <rect x="12.5" y="7" width="7" height="5" rx="1.6" fill="#fff" />
      <circle cx="10.5" cy="22" r="2.75" fill="#fff" />
      <circle cx="21.5" cy="22" r="2.75" fill="#fff" />
    </svg>
    <span v-if="name" class="text">{{ name }}</span>
  </span>
</template>

<script>
let nextGradientId = 0;
</script>

<script setup>
defineProps({
  name: { type: String, default: 'elpis-repomap' },
  size: { type: [Number, String], default: 26 },
});

const gradId = `rm-logo-${++nextGradientId}`;
</script>

<style scoped>
.brand-mark-inline {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--el-text-color-primary);
}

.mark {
  display: block;
  flex-shrink: 0;
  border-radius: 7px;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14), 0 4px 14px rgba(104, 130, 255, 0.35);
}

.text {
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -0.01em;
  white-space: nowrap;
}
</style>
