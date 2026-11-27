import manifest from '../data/gearAssets.json';
import slots from '../data/gearSlots.json';
import type { EquipItem, EquipLayer, EquipPart } from './types';

// 装备素材库：图片素材和装备数据分开管理。
// 素材放在 public/gear-assets/<素材名>/（侧面图 + 45 度图 + asset.json），scripts/gear-assets.mjs 检查后
// 生成清单 src/data/gearAssets.json；装备只引用素材的名字。说明见 docs/gear-assets.md。

/** 一个骨骼插槽的画布约定：多大、挂点在哪、贴上去怎么转 */
export interface GearSlotSpec {
  name: string;
  canvas: [number, number];
  pivot: [number, number];
  rotation: number;
  layer: EquipLayer;
  symmetric: boolean;
  note: string;
}

export const GEAR_SLOTS = slots as unknown as Record<string, GearSlotSpec>;

export interface GearAsset {
  id: string;
  name: string;
  /** 画的是哪个骨骼插槽（_R 的那一侧；对称的会自动贴到 _L） */
  bone: string;
  /** 侧面图 / 45 度图的地址 */
  side: string;
  quarter?: string;
  /** 图片的像素尺寸 */
  px: [number, number];
  /** 在游戏里画多大（游戏像素）。px 比它大 = 高清图，画的时候缩回去 */
  size: [number, number];
  /** 挂点：图上对准关节的那个点（游戏像素，从图的左上角算） */
  pivot: [number, number];
  /** 风格分组（素材选择器按它筛选） */
  style: string;
  author?: string;
  tags: string[];
  thrusters?: [number, number][];
  /** library = 素材库里的；generated = scripts/gen-gear.cjs 画的原版图 */
  source?: 'library' | 'generated';
}

export const LIBRARY: readonly GearAsset[] = (manifest as unknown as { assets: GearAsset[] }).assets.map((a) => ({ ...a, source: 'library' }));

const BY_ID = new Map(LIBRARY.map((a) => [a.id, a]));

export function libraryAsset(id: string): GearAsset | undefined {
  return BY_ID.get(id);
}

/** 同一个骨骼的左右两侧算一个插槽 */
export const boneKey = (slot: string): string => slot.replace(/_L$/, '_R');

/**
 * 素材 → 贴在骨骼上的部件。高清图按 size / px 缩回游戏尺寸，挂点换算成图片像素。
 * 旋转、图层、是否对称默认取这个插槽的约定，extra 里写了就用 extra 的
 */
export function assetPart(a: GearAsset, extra: Partial<EquipPart> = {}): EquipPart {
  const spec = GEAR_SLOTS[boneKey(a.bone)];
  const k = a.px[0] / a.size[0];
  const px = (p: readonly [number, number]): [number, number] => [p[0] * k, p[1] * k];
  return {
    slot: a.bone,
    image: a.side,
    ...(a.quarter ? { image45: a.quarter } : {}),
    pivot: px(a.pivot),
    offset: [0, 0],
    rotation: spec?.rotation ?? 0,
    scale: 1 / k,
    layer: spec?.layer ?? 'over',
    ...(spec?.symmetric ? { symmetric: true } : {}),
    ...(a.thrusters ? { thrusters: a.thrusters.map(px) } : {}),
    ...extra,
  };
}

/**
 * 设计装备时能选的全部素材：素材库里的，加上内置装备正在用的原版图（从装备数据里反推它画的是哪个插槽、挂点在哪）。
 * 同一张图只出现一次；素材库里和原版图同名的，已经把原版图顶掉了，所以原版那张不再列出
 */
export function allAssets(items: readonly EquipItem[]): GearAsset[] {
  const out: GearAsset[] = [...LIBRARY];
  const seen = new Set(out.map((a) => a.side));
  for (const it of items) {
    for (const p of [...it.parts, ...(it.wield ?? [])]) {
      if (seen.has(p.image) || !p.image.startsWith('/equipment/')) continue;
      seen.add(p.image);
      const id = p.image.split('/').pop()!.replace(/\.svg$/, '');
      if (BY_ID.has(id)) continue;
      const spec = GEAR_SLOTS[boneKey(p.slot)];
      out.push({
        id,
        name: `${it.name}${it.parts.length > 1 ? ` · ${spec?.name ?? p.slot}` : ''}`,
        bone: boneKey(p.slot),
        side: p.image,
        ...(p.image45 ? { quarter: p.image45 } : {}),
        // 原版图是 1:1 画的，尺寸要等图片加载了才知道；选的时候用部件自己的挂点和缩放
        px: [0, 0],
        size: [0, 0],
        pivot: p.pivot,
        style: '原版（赛博废土）',
        tags: it.tags,
        ...(p.thrusters ? { thrusters: p.thrusters } : {}),
        source: 'generated',
      });
    }
  }
  return out;
}

/** 把素材套到一个已有的部件上（装备编辑器里选素材时用）：换图、挂点、缩放，插槽不合适时也换掉 */
export function applyAsset(p: EquipPart, a: GearAsset, items: readonly EquipItem[]): void {
  delete p.pivot45;
  delete p.image45;
  delete p.thrusters;
  if (a.source === 'generated') {
    // 原版图：照内置装备里那个部件的摆法
    const src = items.flatMap((it) => [...it.parts, ...(it.wield ?? [])]).find((x) => x.image === a.side);
    if (!src) return;
    Object.assign(p, { ...src, slot: boneKey(p.slot) === a.bone ? p.slot : src.slot, pivot: [...src.pivot], offset: [...src.offset] });
    return;
  }
  const next = assetPart(a);
  Object.assign(p, next, { slot: boneKey(p.slot) === a.bone ? p.slot : a.bone, symmetric: !!next.symmetric });
}
