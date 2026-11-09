import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    // 账户与分享接口由 npm run server（默认 8787）提供
    proxy: { '/api': 'http://localhost:8787' },
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        editor: resolve(__dirname, 'editor.html'),
        moves: resolve(__dirname, 'moves.html'),
        play: resolve(__dirname, 'play.html'),
        tower: resolve(__dirname, 'tower.html'),
      },
    },
  },
});
