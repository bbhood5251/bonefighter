import type { GearSlot } from '../logic/build';
import { GEAR_SLOTS, SLOT_HIT, gearStage, type GearRegion } from '../logic/gear';
import { isEn } from '../i18n/lang';

// 部位破坏的画面这一半：装备的耐久在逻辑层（logic/gear.ts，进模拟、联机双方一致），
// 这里只是把耐久换成「画哪张图」，以及坏的那一下崩碎片要用的东西。

export type WearSlot = GearSlot;
/** 0 完好、1 破损（耐久剩一半以下：裂纹）、2 破坏（耐久归零：满是裂纹、崩掉几个角、不再发光，绑定的技能失效） */
export type WearStage = 0 | 1 | 2;
/** 各部位现在的状态 */
export type WearMap = Record<WearSlot, WearStage>;

/** 剩下的耐久 / 耐久上限（都按 GEAR_SLOTS 的顺序）→ 各部位画成什么样。没有耐久数据就都完好 */
export function wearFrom(left: readonly number[] | undefined, max: readonly number[] | undefined): WearMap {
  const out = {} as WearMap;
  GEAR_SLOTS.forEach((s, i) => (out[s] = left && max ? gearStage(left[i] ?? 0, max[i] ?? 0) : 0));
  return out;
}

/** 和上一次比，哪些部位坏得更厉害了（坏的那一下崩碎片）。没有上一次 = 不算 */
export function wearRises(prev: WearMap | undefined, next: WearMap): { slot: WearSlot; stage: WearStage }[] {
  if (!prev) return [];
  return GEAR_SLOTS.filter((s) => next[s] > prev[s]).map((s) => ({ slot: s, stage: next[s] }));
}

/** 这一段大概在多高（离地，像素，标准身材）：碎片从这里崩出来 */
export const REGION_HEIGHT: Record<GearRegion, number> = { high: 140, mid: 95, low: 40 };
export const slotHeight = (slot: WearSlot): number => REGION_HEIGHT[SLOT_HIT[slot].region];

/** HUD 上各部位的简称 */
export const SLOT_SHORT: Record<WearSlot, string> = isEn
  ? { head: 'Hd', torso: 'Bd', back: 'Bk', arms: 'Ar', hands: 'Hn', legs: 'Lg', feet: 'Ft' }
  : { head: '头', torso: '身', back: '背', arms: '臂', hands: '手', legs: '腿', feet: '足' };

/** 一个确定的小随机数发生器（同一个种子出同一串数）：破损的图、碎片都用它，免得每次不一样 */
export function seeded(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字符串 → 种子 */
export function hashText(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
