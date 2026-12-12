import { applyBuiltinOverrides, type BuiltinOverrides, type MovePatch, type RulePatch } from '../data/builtinOverrides';
import { api } from './api';

// 内置招式 / 技能规则的全服修改（服务器 /api/overrides）：页面启动时取一次，存一份在本机，
// 服务器连不上时用上次的。和在线素材库（onlineAssets.ts）一样在页面代码加载之前做完。

const KEY = 'bf.builtinOverrides';

function store(o: unknown): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {
    // 存不下也没关系，下次再取
  }
}

/** 先用上次存的（立刻生效） */
export function loadCachedOverrides(): void {
  try {
    applyBuiltinOverrides(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    applyBuiltinOverrides(null);
  }
}

/** 取最新的修改（最多等 timeoutMs）。失败就保持现状，不抛错 */
export async function refreshOverrides(timeoutMs = 2500): Promise<void> {
  try {
    const r = await api<BuiltinOverrides>('GET', '/api/overrides', undefined, timeoutMs);
    applyBuiltinOverrides(r);
    store(r);
  } catch {
    // 服务器没开 / 太慢：用缓存
  }
}

/** 管理员：保存一条修改（空修改 = 还原）。成功后本机马上生效 */
export async function putOverride(kind: 'move' | 'rule', id: string, patch: MovePatch | RulePatch): Promise<void> {
  if (Object.keys(patch).length) await api('PUT', `/api/overrides/${kind}/${id}`, { patch });
  else await api('DELETE', `/api/overrides/${kind}/${id}`);
  await refreshOverrides(5000);
}

/** 管理员：还原成出厂数据 */
export async function restoreOverride(kind: 'move' | 'rule', id: string): Promise<void> {
  await api('DELETE', `/api/overrides/${kind}/${id}`);
  await refreshOverrides(5000);
}
