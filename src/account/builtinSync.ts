import { applyBuiltinOverrides, type BuiltinOverrides, type MovePatch, type RulePatch } from '../data/builtinOverrides';
import { applyKitPatches, type KitPatch } from '../data/kitStages';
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
    const o = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    applyBuiltinOverrides(o);
    applyKitPatches(o?.kits);
  } catch {
    applyBuiltinOverrides(null);
    applyKitPatches(null);
  }
}

/** 取最新的修改（最多等 timeoutMs）。失败就保持现状，不抛错 */
export async function refreshOverrides(timeoutMs = 2500): Promise<void> {
  try {
    const r = await api<BuiltinOverrides & { kits?: Record<string, KitPatch> }>('GET', '/api/overrides', undefined, timeoutMs);
    applyBuiltinOverrides(r);
    applyKitPatches(r.kits);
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

/** 管理员：给一个对手（套装）定舞台；stage 为空 = 还原成出厂配置（data/kits.ts 里的 stage） */
export async function putKitStage(id: string, stage: string | null): Promise<void> {
  if (stage) await api('PUT', `/api/overrides/kit/${id}`, { patch: { stage } });
  else await api('DELETE', `/api/overrides/kit/${id}`);
  await refreshOverrides(5000);
}

/** 管理员：还原成出厂数据 */
export async function restoreOverride(kind: 'move' | 'rule', id: string): Promise<void> {
  await api('DELETE', `/api/overrides/${kind}/${id}`);
  await refreshOverrides(5000);
}
