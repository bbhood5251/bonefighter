import { setOnlineAssets } from '../equipment/assets';
import { api } from './api';

// 在线素材库（服务器 /api/assets）：页面启动时取一次，存一份在本机，服务器连不上时用上次的。

const KEY = 'bf.onlineAssets';

/** 先用上次存的（立刻可用），再去服务器取新的 */
export function loadCachedAssets(): void {
  try {
    setOnlineAssets(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    setOnlineAssets([]);
  }
}

/** 取最新的在线素材（最多等 timeoutMs）。失败就保持现状，不抛错 */
export async function refreshOnlineAssets(timeoutMs = 2500): Promise<void> {
  try {
    const r = await api<{ assets: unknown[] }>('GET', '/api/assets', undefined, timeoutMs);
    setOnlineAssets(r.assets);
    try {
      localStorage.setItem(KEY, JSON.stringify(r.assets));
    } catch {
      // 存不下也没关系，下次再取
    }
  } catch {
    // 服务器没开 / 太慢：用缓存
  }
}
