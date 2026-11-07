import { pull, startSync } from './sync';

/**
 * 页面入口：先和账户服务器同步一次存档（没登录就跳过；最多等 3 秒），再加载页面代码。
 * 这样游戏和编辑器启动时同步读到的就是最新的存档。
 */
export function boot(load: () => Promise<unknown>): void {
  startSync();
  void pull()
    .catch(() => false)
    .finally(() => void load());
}
