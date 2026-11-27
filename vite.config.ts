import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// 不用 __dirname：新版 Vite 的原生配置加载器不支持（会打警告）
const root = dirname(fileURLToPath(import.meta.url));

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
        main: resolve(root, 'index.html'),
        editor: resolve(root, 'editor.html'),
        moves: resolve(root, 'moves.html'),
        play: resolve(root, 'play.html'),
        tower: resolve(root, 'tower.html'),
        assets: resolve(root, 'assets.html'),
      },
    },
  },
});
