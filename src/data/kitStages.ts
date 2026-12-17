import type { Kit } from './kits';

// 每个对手（套装）打的是哪个舞台（背景）。两层，后面的盖前面的：
//   1. 出厂配置：data/kits.ts 里套装的 `stage` 字段（写舞台 id，见 render/stage.ts 的 STAGES）
//   2. 全服修改：管理员在对战电脑的暂停菜单里挑，存在服务器（/api/overrides/kit/:id，见 server/overrides.mjs），
//      每个客户端启动时和内置招式的修改一起取一次（account/builtinSync.ts）
// 都没写 = 照旧按玩家自己选的舞台 / 「自动」。纯表现：不进模拟，也不进联机比对的指纹。

/** 一个套装的舞台修改：stage = 舞台 id */
export interface KitPatch {
  stage?: string;
}

const ID = /^[a-z][a-z0-9_]{0,39}$/;
let active: Record<string, KitPatch> = {};

/** 清洗服务器 / 本机缓存来的整份套装修改：只留格式对的 id 和舞台 id（舞台存不存在由调用的地方判断） */
export function cleanKitPatches(raw: unknown): Record<string, KitPatch> {
  const out: Record<string, KitPatch> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, p] of Object.entries(raw as Record<string, unknown>)) {
    if (!ID.test(id) || !p || typeof p !== 'object') continue;
    const stage = (p as Record<string, unknown>).stage;
    if (typeof stage === 'string' && ID.test(stage)) out[id] = { stage };
  }
  return out;
}

export function applyKitPatches(raw: unknown): void {
  active = cleanKitPatches(raw);
}

/** 全服修改里给这个套装定的舞台（没有 = undefined） */
export function kitStageOverride(id: string): string | undefined {
  return active[id]?.stage;
}

/** 这个对手该打的舞台：全服修改 > 出厂配置；都没有 = undefined（照玩家自己的设置） */
export function kitStage(kit: Pick<Kit, 'id' | 'stage'> | null | undefined): string | undefined {
  if (!kit) return undefined;
  return active[kit.id]?.stage ?? kit.stage;
}
