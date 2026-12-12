import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

// 不用 __dirname：新版 Vite 的原生配置加载器不支持（会打警告）
const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    // 账户与分享接口由 npm run server（默认 8787）提供
    proxy: { '/api': 'http://localhost:8787' },
  },
  test: {
    // .claude/ 里可能有别的会话的 git worktree（整份仓库的副本），不要把它们的测试也跑进来
    exclude: [...configDefaults.exclude, '.claude/**'],
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        editor: resolve(root, 'editor.html'),
        moves: resolve(root, 'moves.html'),
        play: resolve(root, 'play.html'),
        tower: resolve(root, 'tower.html'),
        brawl: resolve(root, 'brawl.html'),
        mapedit: resolve(root, 'mapedit.html'),
        assets: resolve(root, 'assets.html'),
      },
    },
  },
});
