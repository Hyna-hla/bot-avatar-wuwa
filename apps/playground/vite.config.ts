import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { markdown } from './plugins/markdown';

// base './' so the built site works from any sub-path (GitHub Pages, a folder on a server).
export default defineConfig({
  base: './',
  plugins: [markdown(), vue()],
  server: { port: 5173 },
  build: { chunkSizeWarningLimit: 2000 },
});
