import { loadCachedOverrides, refreshOverrides } from './builtinSync';
import { loadCachedAssets, refreshOnlineAssets } from './onlineAssets';
import { pull, startSync } from './sync';

/**
 * 页面入口：先和账户服务器同步一次存档（没登录就跳过；最多等 3 秒），并取一次在线素材库和内置招式/技能的全服修改，再加载页面代码。
 * 这样游戏和编辑器启动时同步读到的就是最新的存档，内置装备也已经换上了在线素材
 */
export function boot(load: () => Promise<unknown>): void {
  startSync();
  loadCachedAssets();
  loadCachedOverrides();
  void Promise.all([pull().catch(() => false), refreshOnlineAssets(), refreshOverrides()]).finally(() => void load());
}
