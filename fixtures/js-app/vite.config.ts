import { resolve } from 'node:path';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      // Defined here only, not in tsconfig.json: the analyzer does not run
      // this file, so imports through `~` stay unresolved.
      '~': resolve(__dirname, 'src/utils'),
    },
  },
});
